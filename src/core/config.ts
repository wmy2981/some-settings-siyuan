/**
 * 每个功能的配置持久化。
 *
 * 底层持久化与写后读回校验由 `@wmy2981/plugin-settings-panel-siyuan` 的
 * `MultiFileConfigStore` 提供（一个功能一个文件：`feature-<id>`）。
 * 这里只负责把本插件的 `FeatureDefinition` 与注册表视图接入该存储层，
 * 并保持本插件严格的小写连字符功能 id 规则。
 */
import {
    attachProblems,
    defaultConfig as packageDefaultConfig,
    describeMismatch,
    MultiFileConfigStore,
    normalizeConfig as packageNormalizeConfig,
    sameConfig,
    type SettingField as PackageSettingField,
    type SettingsGroupItem,
} from "@wmy2981/plugin-settings-panel-siyuan";
import type {Plugin} from "siyuan";
import {createLogger} from "./log";
import {
    effectiveFeatures,
    featureById,
} from "./registry";
import type {
    FeatureConfig,
    FeatureDefinition,
    SettingField,
} from "./types";

export { attachProblems, describeMismatch, sameConfig };

/** 根据 schema 把任意输入归一化成合法配置，非法字段回落默认值。 */
export const normalizeConfig = (
    settings: readonly SettingField[],
    input: unknown,
    warn?: (message: string) => void,
): FeatureConfig => packageNormalizeConfig(settings as readonly PackageSettingField[], input, warn);

/** 只要 schema 默认值，不读盘。 */
export const defaultConfig = (settings: readonly SettingField[]): FeatureConfig =>
    packageDefaultConfig(settings as readonly PackageSettingField[]);

/** 配置文件名前缀：一个功能一个文件。 */
const FILE_PREFIX = "feature-";

/** 本插件内部维护的非功能配置文件：列目录时按正常文件静默跳过，不打 WARN。 */
const INTERNAL_STORAGE_FILES = ["external-notices", "collapse-state"] as const;

/** 一个功能对应一个存储文件名。只用小写字母、数字与连字符，天然安全。 */
export const storageNameOf = (id: string): string => `${FILE_PREFIX}${id}`;

/** 功能 id 的合法字符集，与功能文件夹名的规则一致。 */
const ID_PATTERN = /^[a-z0-9-]+$/;

const log = createLogger("core.config");

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

/** 把本插件的 `FeatureDefinition` 转为依赖包存储层需要的 `SettingsGroupItem`。 */
const toStoreItem = (definition: FeatureDefinition): SettingsGroupItem => ({
    kind: "group",
    id: definition.id,
    category: definition.category,
    title: definition.name,
    description: definition.description,
    enabled: definition.enabled,
    frontends: definition.frontends,
    minAppVersion: definition.minAppVersion,
    maxAppVersion: definition.maxAppVersion,
    isEnabled: definition.isEnabled,
    settings: definition.settings as SettingsGroupItem["settings"],
});

export class ConfigStore {
    private readonly inner: MultiFileConfigStore;
    private readonly definitions = new Map<string, FeatureDefinition>();

    constructor(plugin: Plugin) {
        this.inner = new MultiFileConfigStore(plugin, {
            filePrefix: FILE_PREFIX,
            internalFiles: INTERNAL_STORAGE_FILES,
            allItems: effectiveFeatures().map(toStoreItem),
            logger: log,
        });
    }

    /** 并发预读一批功能的配置文件。 */
    async prefetch(definitions: FeatureDefinition[]): Promise<void> {
        await this.inner.prefetch(definitions.map(toStoreItem));
    }

    /** 用 schema 默认值建立内存态，并读回磁盘上已有的配置。 */
    async register(definition: FeatureDefinition): Promise<FeatureConfig> {
        this.definitions.set(definition.id, definition);
        return this.inner.register(toStoreItem(definition));
    }

    get(id: string): FeatureConfig {
        return this.inner.get(id);
    }

    definitionOf(id: string): FeatureDefinition | undefined {
        return this.definitions.get(id);
    }

    /** 订阅配置变化，返回取消订阅函数。 */
    subscribe(id: string, listener: () => void): () => void {
        return this.inner.subscribe(id, listener);
    }

    /** 按需读取磁盘上的原始配置（供不可用条目只读回显）。 */
    readRaw(id: string): Promise<unknown> {
        return this.inner.readRaw(id);
    }

    /** 合并 patch 后立即落盘并读回校验，失败回滚内存态。 */
    patch(id: string, patch: FeatureConfig): Promise<void> {
        return this.inner.patch(id, patch);
    }

    /** 清除存储目录下的全部功能配置文件，并回落默认值通知订阅者。 */
    clearAll(): Promise<void> {
        return this.inner.clearAll();
    }

    /** 导出存储目录下的全部功能配置，键是功能 id。 */
    async exportAll(): Promise<Record<string, FeatureConfig>> {
        const exported = await this.inner.exportAll();
        const result: Record<string, FeatureConfig> = {};
        for (const [id, value] of Object.entries(exported)) {
            if (ID_PATTERN.test(id)) {
                result[id] = value;
            }
        }
        return result;
    }

    /**
     * 批量导入配置。
     *
     * 保持本插件的严格规则：id 必须满足小写字母/数字/连字符；
     * 即使构造 store 之后才通过补丁/测试替换了声明视图，仍按当前 `effectiveFeatures()` 校验 schema。
     */
    async importMany(input: Record<string, unknown>): Promise<{applied: string[]; skipped: string[];}> {
        const skipped: string[] = [];
        const normalizedInput: Record<string, unknown> = {};
        const problems: string[] = [];
        for (const id of Object.keys(input)) {
            const raw = input[id];
            if (!ID_PATTERN.test(id) || !isPlainObject(raw)) {
                skipped.push(id);
                continue;
            }
            const definition = this.definitions.get(id) ?? featureById(id);
            if (definition) {
                const warnings: string[] = [];
                normalizedInput[id] = normalizeConfig(definition.settings, raw, (msg) => warnings.push(msg));
                warnings.forEach((warning) => problems.push(`${id}: ${warning}`));
            } else {
                normalizedInput[id] = raw;
            }
        }
        if (problems.length > 0) {
            throw attachProblems(problems);
        }
        const outcome = await this.inner.importMany(normalizedInput);
        return {
            applied: outcome.applied,
            skipped: [...skipped, ...outcome.skipped],
        };
    }

    /** 插件卸载时释放订阅与预读缓存。 */
    dispose(): void {
        this.inner.dispose();
    }
}
