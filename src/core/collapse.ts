/**
 * 设置面板的「设置项折叠」状态管理与持久化。
 *
 * - 折叠状态按功能 id 存在插件私有目录的单文件 `collapse-state` 中
 *   （`/data/storage/petal/<插件名>/collapse-state`），通过 `plugin.loadData` / `saveData` /
 *   `removeData` 读写，天然跟随思源工作空间同步；
 * - 数据形状为 `Record<string, boolean>`：`true` 表示折叠、`false` 表示展开、
 *   未记录的 id（新功能或从未操作过的功能）回落到「新功能默认折叠状态」；
 * - 写入按队列串行执行并做写后读回校验：失败时将未被更晚改动覆盖的键回退到最近一次
 *   已确认落盘的快照（`committedStates`），避免界面与磁盘各说各话；
 * - 只读 / 发布模式下跳过写盘，但仍允许在本次会话中临时折叠 / 展开以方便浏览。
 */
import type {Plugin} from "siyuan";
import {createLogger} from "./log";
import {
    readStoredFile,
    removeStoredFile,
    writeStoredFile,
} from "./storage";
import type {
    FeatureDefinition,
    SettingField,
} from "./types";

const log = createLogger("core.collapse");

/** 折叠状态的单文件存储名（落在 `/data/storage/petal/<插件名>/collapse-state`）。 */
export const COLLAPSE_STATE_STORAGE = "collapse-state";

/** 承载「设置项折叠」默认状态与批量按钮的功能 id。 */
export const COLLAPSE_FEATURE_ID = "settings-collapse";

/** 合法的功能 id 字符集，与 `core/config.ts` 保持一致。 */
const ID_PATTERN = /^[a-z0-9-]+$/;

/** 功能 id → 是否折叠的持久化映射。 */
export type CollapseStateMap = Record<string, boolean>;

/** 设置项折叠功能的运行模式：禁用、新功能默认展开、新功能默认折叠。 */
export type CollapseMode = "disabled" | "expanded" | "collapsed";

/** 当前折叠模式；未挂载配置功能时默认为 `"expanded"`（启用且默认展开）。 */
let collapseMode: CollapseMode = "expanded";
const modeListeners = new Set<() => void>();

/** 读取当前折叠模式。 */
export const getCollapseMode = (): CollapseMode => collapseMode;

/** 设置项折叠功能当前是否启用（非 `"disabled"`）。 */
export const isCollapseEnabled = (): boolean => collapseMode !== "disabled";

/** 读取当前「新功能默认折叠」标记（仅在 `"collapsed"` 模式下为真）。 */
export const isDefaultCollapsed = (): boolean => collapseMode === "collapsed";

/** 设置当前折叠模式并通知监听者（仅在值真的变化时通知）。 */
export const setCollapseMode = (mode: CollapseMode): void => {
    if (collapseMode === mode) {
        return;
    }
    collapseMode = mode;
    log.info("collapse mode updated", {mode});
    modeListeners.forEach((listener) => listener());
};

/** 便捷切换默认折叠态（保持启用状态）；`true` → `"collapsed"`，`false` → `"expanded"`。 */
export const setDefaultCollapsed = (value: boolean): void => {
    setCollapseMode(value ? "collapsed" : "expanded");
};

/** 订阅折叠模式变化（含启用/禁用与默认折叠态切换），返回退订函数。 */
export const subscribeCollapseMode = (listener: () => void): () => void => {
    modeListeners.add(listener);
    return () => modeListeners.delete(listener);
};

/** 订阅默认折叠状态变化（`subscribeCollapseMode` 的别名）。 */
export const subscribeDefaultCollapsed = subscribeCollapseMode;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * 将磁盘读回的任意值归一化为合法的 `CollapseStateMap`。
 *
 * 非法结构整体回落为空映射；单个非法 key 或非布尔值跳过并记录告警，绝不阻塞面板打开。
 */
export const parseCollapseStates = (raw: unknown): CollapseStateMap => {
    if (raw === null || typeof raw === "undefined" || raw === "") {
        return {};
    }
    if (!isPlainObject(raw)) {
        log.warn("collapse-state is not a plain object, ignoring stored data", raw);
        return {};
    }
    const result: CollapseStateMap = {};
    let skipped = 0;
    for (const [id, value] of Object.entries(raw)) {
        if (!ID_PATTERN.test(id) || typeof value !== "boolean") {
            skipped += 1;
            continue;
        }
        result[id] = value;
    }
    if (skipped > 0) {
        log.warn(`ignored ${skipped} invalid entr(y/ies) in ${COLLAPSE_STATE_STORAGE}`);
    }
    return result;
};

/** 计算某个功能此刻是否应处于折叠状态：显式记录优先，未记录则跟随默认折叠状态。 */
export const isFeatureCollapsed = (
    states: Readonly<CollapseStateMap>,
    featureId: string,
    fallbackDefault = isDefaultCollapsed(),
): boolean => {
    if (Object.prototype.hasOwnProperty.call(states, featureId)) {
        return states[featureId] === true;
    }
    return fallbackDefault;
};

/**
 * 判断一个功能是否包含可折叠的子设置行。
 *
 * 与 `core/panel/render.ts` 的 `featureBlockHtml()` 同一口径：除提到功能主行的 `enabled` 开关或
 * `isEnabled` 对应的首个 `select` 外，其余设置行均渲染为子行；有任意子行即可折叠。
 */
export const hasCollapsibleSettings = (feature: FeatureDefinition): boolean => {
    const toggle = feature.settings.find(
        (field): field is Extract<SettingField, {kind: "switch";}> =>
            field.kind === "switch" && field.key === "enabled",
    );
    const inlineSelect = !toggle && feature.isEnabled ?
        feature.settings.find((field): field is Extract<SettingField, {kind: "select";}> => field.kind === "select") :
        undefined;
    return feature.settings.some((field) => field !== toggle && field !== inlineSelect);
};

const isReadonly = (): boolean => Boolean(window.siyuan?.config?.readonly || window.siyuan?.isPublish);

/**
 * 折叠状态的单文件持久化存储。
 *
 * 所有写操作经由 `writeQueue` 串行执行并做写后读回校验；失败时仅将本次改动里
 * 尚未被更晚操作覆盖的键回退到最近一次已确认落盘的快照，并把错误抛给调用方。
 */
export class CollapseStateStore {
    private readonly plugin: Plugin;
    private states: CollapseStateMap = {};
    /** 最近一次已确认落盘的快照：写盘或读回失败时按此基线回退，避免乐观态与磁盘分叉。 */
    private committedStates: CollapseStateMap = {};
    private loaded = false;
    private loading?: Promise<void>;
    private writeQueue: Promise<void> = Promise.resolve();
    /** 清空代数：`clearAll()` 每执行一次加一，在途的读盘据此丢掉自己手里清空前的旧快照。 */
    private clearGeneration = 0;
    /** 记录每个功能 id 最近一次被用户/批量写入的序号，避免旧写入失败时误回滚新改动。 */
    private readonly keySeq = new Map<string, number>();
    private editSeq = 0;
    private readonly listeners = new Set<() => void>();

    constructor(plugin: Plugin) {
        this.plugin = plugin;
    }

    get isLoaded(): boolean {
        return this.loaded;
    }

    /** 当前内存态快照（只读副本）。 */
    snapshot(): CollapseStateMap {
        return {...this.states};
    }

    /** 查询某个功能当前是否折叠（已记录按记录，未记录按默认状态）。 */
    isCollapsed(featureId: string): boolean {
        if (!isCollapseEnabled()) {
            return false;
        }
        return isFeatureCollapsed(this.states, featureId, isDefaultCollapsed());
    }

    /** 订阅折叠状态变化（单条切换、批量折叠/展开、清空或失败回滚后触发）。 */
    subscribe(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    private notify(): void {
        this.listeners.forEach((listener) => listener());
    }

    /**
     * 从插件 petal 目录加载单文件 `collapse-state`。
     *
     * 多次并发调用复用同一次读盘；读盘期间若已有用户手动改动，保留这些改动不被旧快照覆盖。
     * 读盘途中被 `clearAll()` 清过的话，手里那份快照已经作废：`clearAll()` 已把内存清空并标记
     * 加载完成，这里直接丢掉快照，不能把清空前的旧记录写回来。
     */
    async load(): Promise<void> {
        if (this.loaded) {
            return;
        }
        if (this.loading) {
            return this.loading;
        }
        const pending = (async () => {
            const generation = this.clearGeneration;
            const raw = await readStoredFile(this.plugin, COLLAPSE_STATE_STORAGE);
            if (generation !== this.clearGeneration) {
                log.info(`${COLLAPSE_STATE_STORAGE} was cleared while loading; stale snapshot dropped`);
                return;
            }
            const parsed = parseCollapseStates(raw);
            this.committedStates = {...parsed};
            // 读盘期间如果用户已经手动点过某几项，保留用户的最新操作
            this.states = {...parsed, ...this.states};
            this.loaded = true;
            log.info(`loaded ${Object.keys(this.states).length} collapse state(s) from ${COLLAPSE_STATE_STORAGE}`);
            this.notify();
        })().finally(() => {
            if (this.loading === pending) {
                this.loading = undefined;
            }
        });
        this.loading = pending;
        return pending;
    }

    /**
     * 设置单个功能的折叠状态并落盘。
     *
     * 返回实际生效的折叠状态；写盘失败时回退内存态并抛出错误。
     */
    async setCollapsed(featureId: string, collapsed: boolean): Promise<boolean> {
        if (!ID_PATTERN.test(featureId)) {
            return false;
        }
        await this.applyUpdate({[featureId]: collapsed});
        return this.isCollapsed(featureId);
    }

    /**
     * 批量设置多个功能的折叠状态并一次性写入单文件。
     *
     * 返回实际处理过的有效功能数量。
     */
    async setAllCollapsed(featureIds: readonly string[], collapsed: boolean): Promise<number> {
        const patch: CollapseStateMap = {};
        let count = 0;
        for (const id of featureIds) {
            if (ID_PATTERN.test(id) && !(id in patch)) {
                patch[id] = collapsed;
                count += 1;
            }
        }
        if (count === 0) {
            return 0;
        }
        await this.applyUpdate(patch);
        return count;
    }

    /**
     * 清空折叠状态文件（供「清除本插件配置」联动调用）。
     *
     * 先排空在途写盘再删除文件，避免晚到的写入把文件重新建出来；在途的读盘由
     * `clearGeneration` 作废，不会把清空前的旧快照写回内存。
     */
    async clearAll(): Promise<void> {
        if (isReadonly()) {
            this.clearGeneration += 1;
            this.states = {};
            this.committedStates = {};
            this.keySeq.clear();
            this.loaded = true;
            log.info("readonly mode: cleared collapse state in memory only");
            this.notify();
            return;
        }
        const task = this.writeQueue.catch((): void => undefined).then(async () => {
            const status = await removeStoredFile(this.plugin, COLLAPSE_STATE_STORAGE);
            if (!status.ok) {
                throw new Error(status.detail);
            }
            this.clearGeneration += 1;
            this.states = {};
            this.committedStates = {};
            this.keySeq.clear();
            this.loaded = true;
            log.info(`cleared ${COLLAPSE_STATE_STORAGE}`);
            this.notify();
        });
        this.writeQueue = task;
        return task;
    }

    private applyUpdate(patch: CollapseStateMap): Promise<void> {
        const entries = Object.entries(patch);
        const changed = entries.some(([id, value]) =>
            !Object.prototype.hasOwnProperty.call(this.states, id) || this.states[id] !== value
        );
        if (!changed) {
            return Promise.resolve();
        }
        const seq = ++this.editSeq;
        const touchedIds: string[] = [];
        for (const [id, value] of entries) {
            this.states[id] = value;
            this.keySeq.set(id, seq);
            touchedIds.push(id);
        }
        this.notify();
        if (isReadonly()) {
            log.info("readonly mode: updated collapse state in memory only", patch);
            return Promise.resolve();
        }
        const task = this.writeQueue.catch((): void => undefined).then(async () => {
            // 若首次读盘尚未完成，先等读盘合并完磁盘上的已有记录，避免把其他功能的折叠状态盖掉
            if (!this.loaded) {
                await this.load();
            }
            const target: CollapseStateMap = {...this.states};
            const status = await writeStoredFile(this.plugin, COLLAPSE_STATE_STORAGE, target);
            if (!status.ok) {
                this.rollbackKeys(touchedIds, seq);
                throw new Error(status.detail);
            }
            const readBack = parseCollapseStates(await readStoredFile(this.plugin, COLLAPSE_STATE_STORAGE));
            for (const id of touchedIds) {
                const expected = target[id];
                if (readBack[id] !== expected) {
                    this.rollbackKeys(touchedIds, seq);
                    throw new Error(
                        `${COLLAPSE_STATE_STORAGE} read back mismatch on "${id}": wrote ${
                            String(expected)
                        } / read back ${String(readBack[id])}`,
                    );
                }
            }
            this.committedStates = {...target};
            log.info(`saved ${COLLAPSE_STATE_STORAGE}`, {updated: entries.length});
        });
        this.writeQueue = task;
        return task;
    }

    /** 仅将尚未被更晚改动覆盖的键回退到最近一次已确认落盘的基线。 */
    private rollbackKeys(ids: readonly string[], seq: number): void {
        let reverted = false;
        for (const id of ids) {
            if (this.keySeq.get(id) !== seq) {
                continue;
            }
            if (Object.prototype.hasOwnProperty.call(this.committedStates, id)) {
                this.states[id] = this.committedStates[id];
            } else {
                delete this.states[id];
            }
            reverted = true;
        }
        if (reverted) {
            this.notify();
        }
    }

    dispose(): void {
        this.listeners.clear();
    }
}
