/**
 * 设置面板的「改完即落盘」：控件一变就写进该功能自己的配置文件，没有草稿、也没有「保存」。
 *
 * - 开关 / 下拉改一次写一次（`commitControl()`）；文本 / 数字框在打字过程中按静默期合并写盘
 *   （`typeInput()` → `schedule()`），失焦立即写（`commitInput()`），关面板时把还没落地的那一次
 *   补上（`flushPending()`）；
 * - 写盘是异步的（`saveData` + 读回校验）：有在途改动的控件在回显时跳过，否则会把用户
 *   正在输入的内容覆盖掉（`dirtyControls` / `markEdits()` / `settleEdits()`）；
 * - 写盘失败时 store 已把内存态退回改动之前，这里再把控件改回磁盘上的值（`applyConfig()`），
 *   错误交给 `reportError` 让用户看见，不允许界面停在「看着改了、其实没存」的状态；
 * - 整体替换配置（清空 / 导入）期间封锁输入（`freeze()`），否则旧值会被当成新值写回文件。
 */
import {isCollapseEnabled} from "../collapse";
import type {ConfigStore} from "../config";
import {reportError} from "../error";
import type {ExternalControlManager} from "../external-api";
import {createLogger} from "../log";
import type {
    FeatureConfig,
    FeatureDefinition,
} from "../types";
import {
    bindKey,
    parseBindKey,
} from "./rows";

const log = createLogger("core.panel");

/** 文本 / 数字框的静默期：连续敲字时把改动合并成一次写盘。 */
const TYPING_QUIET_MS = 400;

/** 「改完即写」需要从面板拿到的东西；声明清单每次现读（面板渲染完之后声明可能被改掉）。 */
export interface PanelEditsHost {
    readonly root: HTMLElement | undefined;
    readonly features: FeatureDefinition[];
    readonly store: ConfigStore;
    /** 外部插件接管与修改提示管理器；没有时为 `undefined`。 */
    readonly externalControl: ExternalControlManager | undefined;
    /** 插件卸载中：宿主已经不再接受写入。 */
    isDisposed(): boolean;
    /** 某个功能此刻在面板 DOM 里是否处于折叠态（有折叠按钮且 `aria-expanded="false"`）。 */
    isFeatureCollapsedInDom(featureId: string): boolean;
    setFeatureCollapse(featureId: string, collapsed: boolean): void;
}

export class PanelEdits {
    /**
     * 静默期里还没落盘的改动，键是功能 id。
     *
     * 只收文本 / 数字框的在途输入：开关与下拉改一次写一次，不进这里。
     * 关面板时把这里剩下的内容补写出去。
     */
    private pending = new Map<string, FeatureConfig>();
    /**
     * 用户已经改了、但对应的那次写盘还没回显过的控件（键是编码键 `功能 id::字段 key`，值是改动序号）。
     *
     * 写盘是异步的（`saveData` + 读回校验）：文本 / 数字框在写盘途中继续输入时，新内容只进了
     * `pending`，store 里还是上一批的值。这时若按 store 回写控件，会把用户正在输入的内容覆盖掉，
     * 接着打字还会按被截断的值落盘。所以有在途改动的控件一律不回写，等它自己那次写盘完成再对齐。
     */
    private readonly dirtyControls = new Map<string, number>();
    /** 每次用户改动自增；写盘开始时取一份快照，用来判断「写完之后有没有更新的输入」。 */
    private editSeq = 0;
    private flushTimer?: number;
    /**
     * 正在整体替换配置（清空 / 导入）。
     *
     * 成功后窗口很快会重新载入，这期间面板上显示的还是替换前的值：继续接受输入
     * 会把旧值当成新值写回文件（替换等于没做）。操作失败时（不会重载）解除封锁。
     */
    private frozen = false;

    constructor(private readonly host: PanelEditsHost) {}

    get isFrozen(): boolean {
        return this.frozen;
    }

    /** 面板关闭：静默期里的改动已经补写过，在途状态一并清掉。 */
    reset(): void {
        this.pending = new Map();
        this.dirtyControls.clear();
        this.frozen = false;
        this.clearFlushTimer();
    }

    /**
     * 整体替换配置（清空 / 导入）开始前封锁输入：这期间面板上还是替换前的值，
     * 继续接受输入会把旧值当成新值写回文件。替换失败（窗口不会重载）时 `unfreeze()`。
     */
    freeze(): void {
        this.frozen = true;
    }

    unfreeze(): void {
        this.frozen = false;
    }

    /** 清空是全量重置：静默期里还没落盘的输入属于要被清掉的那一份，直接丢掉。 */
    discardAll(): void {
        this.clearFlushTimer();
        this.pending = new Map();
        this.dirtyControls.clear();
    }

    /** 功能刚被外部接管时丢掉它还在静默队列里的输入，避免旧输入晚到写盘。 */
    discardFeature(featureId: string): void {
        this.pending.delete(featureId);
        const prefix = `${featureId}::`;
        for (const key of [...this.dirtyControls.keys()]) {
            if (key.startsWith(prefix)) {
                this.dirtyControls.delete(key);
            }
        }
    }

    /** 开关 / 下拉的一次改动：立即落盘；若把已折叠的功能从关闭拨到开启，顺手自动展开其子设置。 */
    commitControl(encodedKey: string, value: unknown): void {
        const target = this.targetOf(encodedKey);
        if (!target) {
            return;
        }
        if (this.host.externalControl?.isTakenOver(target.featureId)) {
            this.syncControls(target.featureId);
            return;
        }
        const feature = this.host.features.find((item) => item.id === target.featureId);
        if (feature) {
            const prevConfig = this.host.store.get(target.featureId);
            const wasEnabled = feature.isEnabled ? feature.isEnabled(prevConfig) : prevConfig.enabled === true;
            const nextConfig = {...prevConfig, [target.key]: value};
            const willBeEnabled = feature.isEnabled ? feature.isEnabled(nextConfig) : nextConfig.enabled === true;
            if (
                isCollapseEnabled() && !wasEnabled && willBeEnabled &&
                this.host.isFeatureCollapsedInDom(target.featureId)
            ) {
                this.host.setFeatureCollapse(target.featureId, false);
            }
        }
        void this.commit(target.featureId, {[target.key]: value});
    }

    /**
     * 文本 / 数字框在打字过程中的一次输入：只进静默队列，等用户停下来再写。
     *
     * 数字框打到一半的形态（清空、只有一个负号、小数点）不是合法值，先不落盘；
     * 写完（失焦的 change）时再按 0 处理，与改动前「保存时被 min 夹住」的行为一致。
     */
    typeInput(encodedKey: string, raw: string): void {
        const target = this.targetOf(encodedKey);
        if (!target || this.host.externalControl?.isTakenOver(target.featureId)) {
            return;
        }
        if (!target.numeric) {
            this.schedule(target.featureId, {[target.key]: raw});
            return;
        }
        if (raw.trim() === "") {
            return;
        }
        const value = Number(raw);
        if (Number.isFinite(value)) {
            this.schedule(target.featureId, {[target.key]: value});
        }
    }

    /** 文本 / 数字框失焦（或回车）触发的提交：立即落盘。 */
    commitInput(encodedKey: string, raw: string): void {
        const target = this.targetOf(encodedKey);
        if (!target) {
            return;
        }
        if (this.host.externalControl?.isTakenOver(target.featureId)) {
            this.syncControls(target.featureId);
            return;
        }
        void this.commit(target.featureId, {[target.key]: target.numeric ? Number(raw) : raw});
    }

    /**
     * 把控件标识（`功能 id::字段 key`）解析成落盘需要的信息。
     *
     * 声明里找不到这个功能时只告警并丢弃这次改动：面板渲染完之后声明被改掉属于异常，
     * 没有 schema 就没有可写的东西。
     */
    private targetOf(encodedKey: string): {featureId: string; key: string; numeric: boolean;} | undefined {
        const [featureId, key] = parseBindKey(encodedKey);
        const feature = this.host.features.find((item) => item.id === featureId);
        if (!feature) {
            log.warn(`control "${encodedKey}" has no matching feature, change discarded`);
            return undefined;
        }
        const field = feature.settings.find((item) => item.key === key);
        return {featureId, key, numeric: field?.kind === "number"};
    }

    /** 立即写盘；同一功能还有排队中的输入时一起写掉，同一个文件不写两遍。 */
    private commit(featureId: string, patch: FeatureConfig): Promise<void> {
        if (this.frozen) {
            return Promise.resolve();
        }
        this.markEdits(featureId, patch);
        const queued = this.pending.get(featureId);
        this.pending.delete(featureId);
        // 立即提交后旧计时器必须失效，否则写入途中再次输入会留下一次没有新输入触发的静默写盘。
        this.clearFlushTimer();
        const writing = this.write(featureId, queued ? {...queued, ...patch} : patch);
        // 别的功能还有静默期里的输入：刚才清掉的计时器是共用的，这里把它重新排上，
        // 否则那些改动要等到关面板才落盘（彼此无关的两个输入框，改完 A 再去改 B 就会触发）。
        if (this.pending.size > 0) {
            this.armFlushTimer();
        }
        return writing;
    }

    /** 把一次改动放进静默队列；静默期结束后统一写盘。 */
    private schedule(featureId: string, patch: FeatureConfig): void {
        if (this.frozen) {
            return;
        }
        this.markEdits(featureId, patch);
        this.pending.set(featureId, {...this.pending.get(featureId), ...patch});
        this.clearFlushTimer();
        this.armFlushTimer();
    }

    /**
     * 记下这一次用户改动：这些控件在对应的写盘回显之前不能被 store 的值覆盖。
     *
     * 序号同时用来区分「这次写盘负责的改动」与「写盘途中又来的改动」，见 `settleEdits`。
     */
    private markEdits(featureId: string, patch: FeatureConfig): void {
        for (const key of Object.keys(patch)) {
            this.dirtyControls.set(bindKey(featureId, key), ++this.editSeq);
        }
    }

    /**
     * 一次写盘结束后，把这次负责的控件从「在途」里摘掉。
     *
     * 只摘没有更新改动的那些：写盘途中又被改过的控件保留在途状态，等它自己的写盘完成，
     * 否则这次回显仍然会覆盖用户正在输入的新内容。
     */
    private settleEdits(featureId: string, patch: FeatureConfig, editSeq: number): void {
        for (const key of Object.keys(patch)) {
            const encoded = bindKey(featureId, key);
            const last = this.dirtyControls.get(encoded);
            if (last !== undefined && last <= editSeq) {
                this.dirtyControls.delete(encoded);
            }
        }
    }

    /** 排一次静默期结束后的写盘（调用方负责先清掉旧计时器，这样每次 input 都重新计时）。 */
    private armFlushTimer(): void {
        this.flushTimer = window.setTimeout(() => {
            this.flushTimer = undefined;
            void this.flushPending();
        }, TYPING_QUIET_MS);
    }

    /** 把静默期里剩下的改动立刻写盘（定时器到点、失焦合并、关面板时调用）；幂等。 */
    async flushPending(): Promise<void> {
        this.clearFlushTimer();
        if (this.pending.size === 0) {
            return;
        }
        // 卸载途中宿主已经不再接受写入（saveData 会以 410 拒绝）：待落地的改动直接丢掉，
        // 不要让一次注定失败的写入再弹一个错误提示。
        if (this.host.isDisposed()) {
            this.pending = new Map();
            return;
        }
        const queued = [...this.pending];
        this.pending = new Map();
        for (const [featureId, patch] of queued) {
            await this.write(featureId, patch);
        }
    }

    clearFlushTimer(): void {
        if (this.flushTimer === undefined) {
            return;
        }
        window.clearTimeout(this.flushTimer);
        this.flushTimer = undefined;
    }

    /**
     * 写盘并处理失败。
     *
     * 写完后按 store 的归一化结果回显（例如数字被 min / max 夹取）；失败时 store 已回退内存态，
     * 这里把控件改回磁盘上的值，再把错误交给用户，不允许界面停在「看着改了、其实没存」的状态。
     */
    private async write(featureId: string, patch: FeatureConfig): Promise<void> {
        // 这次写盘只回显到此刻为止的输入：之后又来的改动序号更大，回显时必须跳过。
        const editSeq = this.editSeq;
        try {
            await this.host.store.patch(featureId, patch);
            // 非接管模式下，用户手动编辑该功能的设置后自动清除黄色提示
            await this.host.externalControl?.clearNotice(featureId);
        } catch (error) {
            reportError(`settings.${featureId}`, error, true, this.host.root?.ownerDocument);
        } finally {
            this.settleEdits(featureId, patch, editSeq);
            this.syncControls(featureId);
        }
    }

    /**
     * 把某个功能的控件改回存储里的值（写盘失败后使用）。
     *
     * 只动这一个功能的控件：别的功能没有改动，不该被动过。
     */
    syncControls(featureId: string): void {
        this.applyConfig(featureId, this.host.store.get(featureId));
    }

    /**
     * 把某个功能的控件改成给定配置里的值。
     *
     * 可用的功能拿 store 里的那份；不可用的功能拿从文件里读回来的那份（只读显示，控件是
     * `disabled`），两种情形共用这一段 —— 否则「界面上显示的值」会有两套走法。
     *
     * 有在途改动的控件跳过：写盘是异步的，用户可能在这次写盘途中又输入了新内容（还在
     * `pending` 里、没进 store），按存储回写会把他正在输入的内容覆盖掉，接着打字还会
     * 按被截断的值落盘。等它自己那次写盘完成时再对齐。
     * 值没变的控件也不赋值：给 `input.value` 赋值会把光标挪到末尾，等于打断正在编辑的输入。
     */
    applyConfig(featureId: string, config: FeatureConfig): void {
        const root = this.host.root;
        if (!root) {
            return;
        }
        const keyOf = (encoded: string | undefined): string | undefined => {
            if (typeof encoded !== "string") {
                return undefined;
            }
            const [id, key] = parseBindKey(encoded);
            return id === featureId ? key : undefined;
        };
        const inFlight = (encoded: string | undefined): boolean =>
            typeof encoded === "string" && this.dirtyControls.has(encoded);
        root.querySelectorAll<HTMLInputElement>("[data-ss-switch]").forEach((input) => {
            const key = keyOf(input.dataset.ssSwitch);
            if (key && !inFlight(input.dataset.ssSwitch)) {
                const next = config[key] === true;
                if (input.checked !== next) {
                    input.checked = next;
                }
            }
        });
        root.querySelectorAll<HTMLSelectElement>("[data-ss-select]").forEach((select) => {
            const key = keyOf(select.dataset.ssSelect);
            if (key && !inFlight(select.dataset.ssSelect)) {
                const next = String(config[key] ?? "");
                if (select.value !== next) {
                    select.value = next;
                }
            }
        });
        root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
            "[data-ss-number], [data-ss-text], [data-ss-textarea]",
        )
            .forEach((input) => {
                const encoded = input.dataset.ssNumber ?? input.dataset.ssText ?? input.dataset.ssTextarea;
                const key = keyOf(encoded);
                if (key && !inFlight(encoded)) {
                    const next = String(config[key] ?? "");
                    if (input.value !== next) {
                        input.value = next;
                    }
                }
            });
    }
}
