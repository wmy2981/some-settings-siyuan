/**
 * 设置面板的控件事件委托与动作行。
 *
 * - 控件事件统一委托给面板根节点：打开时只绑 `input` / `change` / `keydown` / `click` 四种事件，
 *   不为每个控件各建一组闭包与监听器；面板整块销毁时这些监听器也随 DOM 一起释放；
 * - 值控件（开关 / 下拉 / 文本 / 数字 / 多行）的改动交给 `panel/edits.ts` 落盘，
 *   折叠按钮与可折叠主行的点击交给 `panel/collapse-dom.ts`，说明块里的链接走 `core/link.ts`；
 * - 动作行（`button`）与说明块底部的按钮**不参与挂载**、拿不到 `FeatureHost`，需要 i18n、
 *   全部功能 id、「清空本插件配置」这类全局能力时只能从 `actionContext()` 现搭的那个上下文取。
 *   点击统一经 `core/click.ts` 的 `runPendingClick` 防重。
 */
import type {Plugin} from "siyuan";
import {unavailableReasons} from "../availability";
import {runPendingClick} from "../click";
import {
    COLLAPSE_FEATURE_ID,
    hasCollapsibleSettings,
    isCollapseEnabled,
} from "../collapse";
import type {ConfigStore} from "../config";
import {
    guardAsync,
    guardSilent,
} from "../error";
import type {ExternalControlManager} from "../external-api";
import {openExternalLink} from "../link";
import {createLogger} from "../log";
import type {
    FeatureActionContext,
    FeatureConfig,
    FeatureDefinition,
} from "../types";
import {
    COLLAPSIBLE_SUB_CLASS,
    PANEL_CLASS,
    SUB_SWITCH_CLASS,
} from "../ui";
import type {PanelCollapse} from "./collapse-dom";
import type {PanelEdits} from "./edits";
import {
    parseBindKey,
    UNAVAILABLE_CLASS,
} from "./rows";

const log = createLogger("core.panel");

/** 动作与事件委托需要从面板拿到的东西。 */
export interface PanelActionsHost {
    readonly root: HTMLElement | undefined;
    readonly plugin: Plugin;
    /** 面板里会出现的全部（可用）功能，每次现读（面板渲染完之后声明可能被改掉）。 */
    readonly features: FeatureDefinition[];
    /** 整份声明视图（应用用户补丁之后的）；没有时取可用功能那一份。 */
    readonly allFeatures: FeatureDefinition[] | undefined;
    readonly store: ConfigStore;
    readonly externalControl: ExternalControlManager | undefined;
    t(key: string, fallback?: string): string;
    showMessage(text: string, timeout?: number, type?: "info" | "error"): void;
    isSearchActive(): boolean;
    /** 一个功能此刻要展示的外部接管 / 修改提示文案。 */
    externalNoticeLinesOf(feature: FeatureDefinition): string[];
    /** 搜索期间的批量折叠 / 展开要立刻画到临时视图上。 */
    syncAllCollapseStatesDuringSearch(): void;
}

export class PanelActions {
    /** 动作行注册的「插件卸载时」清理回调。 */
    private readonly unloadListeners = new Set<() => void>();

    constructor(
        private readonly host: PanelActionsHost,
        private readonly edits: PanelEdits,
        private readonly collapse: PanelCollapse,
    ) {}

    /**
     * 插件卸载：执行动作行注册的清理回调（它们打开的窗口不在挂载实例里）。
     * 与关面板分开：用户关面板只收面板，动作行开的窗口仍然留着。
     */
    dispose(): void {
        const listeners = [...this.unloadListeners];
        this.unloadListeners.clear();
        listeners.forEach((listener) => guardSilent("panel.unload", listener));
    }

    /**
     * 控件事件统一委托给面板根节点：打开时只绑四种事件，不为每个控件各建一组闭包与监听器。
     * 面板整块销毁时这些监听器也随 DOM 一起释放，行为与逐控件绑定一致。
     */
    bindControls(scope: HTMLElement): void {
        scope.addEventListener("input", (event) => {
            const input = event.target as HTMLInputElement | HTMLTextAreaElement | null;
            const encoded = input?.dataset.ssNumber ?? input?.dataset.ssText ?? input?.dataset.ssTextarea;
            if (encoded) {
                this.edits.typeInput(encoded, input.value);
            }
        });
        scope.addEventListener("change", (event) => {
            const control = event.target as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null;
            const switchKey = control?.dataset.ssSwitch;
            if (switchKey) {
                this.edits.commitControl(switchKey, (control as HTMLInputElement).checked);
                return;
            }
            const selectKey = control?.dataset.ssSelect;
            if (selectKey) {
                this.edits.commitControl(selectKey, control.value);
                return;
            }
            const inputKey = control?.dataset.ssNumber ?? control?.dataset.ssText ?? control?.dataset.ssTextarea;
            if (inputKey) {
                this.edits.commitInput(inputKey, control.value);
            }
        });
        scope.addEventListener("keydown", (event) => {
            if (event.isComposing || !isCollapseEnabled()) {
                return;
            }
            const target = event.target as Element | null;
            const collapseButton = target?.closest?.("[data-ss-collapse-toggle]") as
                | HTMLButtonElement
                | null
                | undefined;
            if (!collapseButton || !scope.contains(collapseButton)) {
                return;
            }
            const featureId = collapseButton.dataset.ssCollapseToggle;
            if (!featureId) {
                return;
            }
            const currentlyCollapsed = collapseButton.getAttribute("aria-expanded") === "false";
            const rtl = this.collapse.isRtlDirection(collapseButton);
            const collapseKey = rtl ? "ArrowRight" : "ArrowLeft";
            const expandKey = rtl ? "ArrowLeft" : "ArrowRight";
            if (event.key === collapseKey && !currentlyCollapsed) {
                event.preventDefault();
                event.stopPropagation();
                this.collapse.setFeatureCollapse(featureId, true);
            } else if (event.key === expandKey && currentlyCollapsed) {
                event.preventDefault();
                event.stopPropagation();
                this.collapse.setFeatureCollapse(featureId, false);
            }
        });
        scope.addEventListener("click", (event) => {
            // 不用 instanceof Element：独立设置窗口里的元素属于另一份 window。
            const target = event.target as Element | null;
            const collapseButton = target?.closest?.("[data-ss-collapse-toggle]") as
                | HTMLButtonElement
                | null
                | undefined;
            if (collapseButton && scope.contains(collapseButton)) {
                event.preventDefault();
                event.stopPropagation();
                if (!isCollapseEnabled()) {
                    return;
                }
                const featureId = collapseButton.dataset.ssCollapseToggle;
                if (featureId) {
                    const currentlyCollapsed = collapseButton.getAttribute("aria-expanded") === "false";
                    this.collapse.setFeatureCollapse(featureId, !currentlyCollapsed);
                }
                return;
            }
            // 语义拆分：折叠启用时，包含子设置项的可折叠主行点击标题 / 说明 / 空白区域即折叠或展开子设置；
            // 折叠禁用时，带开关的主行回归「点击整行切换开关」。
            const collapsibleHeader = target?.closest?.(`.${COLLAPSIBLE_SUB_CLASS}`) as HTMLElement | null | undefined;
            if (
                collapsibleHeader &&
                scope.contains(collapsibleHeader) &&
                !collapsibleHeader.classList.contains(UNAVAILABLE_CLASS) &&
                !target?.closest?.("a, button, input, select, textarea, label")
            ) {
                // 在标题 / 说明上拖选文字，松手时浏览器照样补一次 click：有选区就不是要点这一行
                const selection = collapsibleHeader.ownerDocument.defaultView?.getSelection();
                if (selection && !selection.isCollapsed) {
                    return;
                }
                if (!isCollapseEnabled()) {
                    if (collapsibleHeader.classList.contains(SUB_SWITCH_CLASS)) {
                        const switchInput = collapsibleHeader.querySelector<HTMLInputElement>("[data-ss-switch]");
                        if (switchInput && !switchInput.disabled) {
                            switchInput.click();
                        }
                    }
                    return;
                }
                const headerToggle = collapsibleHeader.querySelector<HTMLButtonElement>("[data-ss-collapse-toggle]");
                const featureId = headerToggle?.dataset.ssCollapseToggle;
                if (headerToggle && featureId) {
                    const currentlyCollapsed = headerToggle.getAttribute("aria-expanded") === "false";
                    this.collapse.setFeatureCollapse(featureId, !currentlyCollapsed);
                    return;
                }
            }
            const anchor = target?.closest?.(`.${PANEL_CLASS}__note a[href]`) as HTMLAnchorElement | null | undefined;
            if (anchor && scope.contains(anchor)) {
                event.preventDefault();
                openExternalLink(anchor.href, event);
                return;
            }
            const button = target?.closest?.("[data-ss-button]") as HTMLButtonElement | null | undefined;
            if (!button || !scope.contains(button)) {
                return;
            }
            const encoded = button.dataset.ssButton as string;
            runPendingClick(button, encoded, () => {
                const [featureId, key] = parseBindKey(encoded);
                if (this.host.externalControl?.isTakenOver(featureId)) {
                    log.info(`action "${encoded}" blocked because ${featureId} is taken over`);
                    return;
                }
                const action = this.actionOf(featureId, key);
                if (!action) {
                    log.warn(`action "${encoded}" has no matching onClick, ignoring it`);
                    return;
                }
                log.info(`action "${encoded}" triggered`);
                return guardAsync(
                    `${featureId}.${key}`,
                    () => Promise.resolve(action.onClick(this.actionContext(featureId))),
                    true,
                    this.host.root?.ownerDocument,
                );
            });
        });
    }

    /**
     * 动作按钮的文案：字符串是 i18n key；函数型每次打开面板求值，返回值直接当文案。
     * 动作行与说明块底部的按钮都从这里取，两处不各写一份。
     */
    actionLabel(
        label: string | ((context: FeatureActionContext) => string),
        featureId: string,
    ): string {
        return typeof label === "function" ? label(this.actionContext(featureId)) : this.host.t(label);
    }

    /**
     * 按「功能 id + key」找一个动作：独立的动作行与说明块底部的按钮都能找到。
     */
    private actionOf(
        featureId: string,
        key: string,
    ): {onClick: (context: FeatureActionContext) => void | Promise<void>;} | undefined {
        const feature = this.host.features.find((item) => item.id === featureId);
        for (const field of feature?.settings ?? []) {
            if (field.kind === "button" && field.key === key) {
                return field;
            }
            if (field.kind === "note") {
                const action = field.actions?.find((item) => item.key === key);
                if (action) {
                    return action;
                }
            }
        }
        return undefined;
    }

    /**
     * 动作行能拿到的平台能力。动作行不参与挂载，拿不到 FeatureHost，
     * 所以它需要的东西只能由面板在这里现搭一个。
     */
    actionContext(featureId: string): FeatureActionContext {
        return {
            i18n: (key: string) => this.host.t(key),
            featureId,
            pluginName: this.host.plugin.name,
            onUnload: (listener: () => void) => {
                this.unloadListeners.add(listener);
                return () => this.unloadListeners.delete(listener);
            },
            configOf: (id: string) => ({...this.host.store.get(id)}),
            updateConfig: async (id: string, patch: FeatureConfig) => {
                if (this.host.externalControl?.isTakenOver(id)) {
                    log.info(`updateConfig on "${id}" blocked because it is taken over`);
                    return;
                }
                await this.host.store.patch(id, patch);
                await this.host.externalControl?.clearNotice(id);
                // 开关状态变了就把面板上的控件一起改掉，不让界面和磁盘各说各话
                this.edits.syncControls(id);
            },
            clearAllConfigs: async () => {
                // 清空是全量重置：静默期里还没落盘的输入属于要被清掉的那一份，直接丢掉。
                // 留着它会在删除完成之后写盘，把刚清掉的配置又带回来。
                this.edits.discardAll();
                // 清空成功后窗口很快会重新载入，这期间面板上还是清空前的值：继续接受输入
                // 会把旧值当成新值写回文件。清空失败（不会重载）时解除封锁。
                this.edits.freeze();
                try {
                    await this.host.store.clearAll();
                    await this.host.externalControl?.clearAllNotices();
                    await this.collapse.store.clearAll();
                } catch (error) {
                    this.edits.unfreeze();
                    throw error;
                }
            },
            exportConfigs: async () => {
                // 导出读的是磁盘：静默期里还没落盘的输入先写掉，导出的才是用户此刻看到的值
                await this.edits.flushPending();
                return this.host.store.exportAll();
            },
            importConfigs: async (config: Record<string, unknown>) => {
                // 导入是整体替换：静默期里还没落盘的输入先写掉（导入会覆盖同一批文件，
                // 留在队列里反而会在导入完成后再写一次旧值）。成功后窗口很快重新载入，
                // 这期间不再接受输入；失败时解除封锁。
                this.edits.freeze();
                try {
                    await this.edits.flushPending();
                    const outcome = await this.host.store.importMany(config);
                    await this.host.externalControl?.clearAllNotices();
                    return outcome;
                } catch (error) {
                    this.edits.unfreeze();
                    throw error;
                }
            },
            setAllFeaturesCollapsed: async (collapsed: boolean) => {
                const all = this.host.allFeatures ?? this.host.features;
                const ids = all
                    .filter((feature) =>
                        // 点击「全部折叠」时不把 settings-collapse 自身收起，方便用户随时点下方的「全部展开」
                        (!collapsed || feature.id !== COLLAPSE_FEATURE_ID) &&
                        (hasCollapsibleSettings(feature) ||
                            unavailableReasons(feature).length > 0 ||
                            this.host.externalNoticeLinesOf(feature).length > 0)
                    )
                    .map((feature) => feature.id);
                const count = await this.collapse.store.setAllCollapsed(ids, collapsed);
                if (this.host.isSearchActive()) {
                    this.host.syncAllCollapseStatesDuringSearch();
                }
                log.info("applied bulk collapse state to existing features", {collapsed, count});
                return count;
            },
            showMessage: (text: string, timeout?: number, type?: "info" | "error") => {
                this.host.showMessage(text, timeout, type);
            },
        };
    }
}
