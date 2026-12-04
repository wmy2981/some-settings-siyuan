/**
 * 设置面板里「设置项折叠」的 DOM 侧：把 `core/collapse.ts` 里持久化的折叠状态画到行上，
 * 并处理折叠按钮、键盘、过渡动画与外部提示行增删后的主行结构同步。
 *
 * - 折叠 / 展开的过渡按实测高度做 200ms 动画（`setFeatureDomCollapsed()`），连续点击可随时打断；
 *   系统「减少动效」或无布局环境（jsdom）退化为即时切换；
 * - 搜索期间只临时切换视图、不写盘（`setFeatureCollapse()`），清空搜索后由 `syncAllCollapseStates()`
 *   按存储里的状态整体还原；
 * - 没有子行的功能平时没有折叠箭头；外部插件动态写入黄色提示行后由 `syncFeatureCollapsibleHeader()`
 *   补建（主行原为 `<label>` 时转成外层 `<div>` + 内部 `<label>`，保持开关整行可点）。
 *
 * 折叠状态本身（单文件 `collapse-state` 的读写）在 `core/collapse.ts`，这里只持有它。
 */
import {
    COLLAPSE_FEATURE_ID,
    type CollapseStateStore,
    isCollapseEnabled,
} from "../collapse";
import {reportError} from "../error";
import {createLogger} from "../log";
import {
    ANIMATING_CHILD_CLASS,
    CHILD_CLASS,
    COLLAPSE_BTN_CLASS,
    COLLAPSE_DISABLED_CLASS,
    COLLAPSED_CHILD_CLASS,
    COLLAPSED_SUB_CLASS,
    COLLAPSIBLE_SUB_CLASS,
    INTERACTIVE_ROW_CLASS,
    PANEL_CLASS,
    SUB_SWITCH_CLASS,
    TITLE_ROW_CLASS,
} from "../ui";
import {
    bindKey,
    featureRowsCache,
    refreshChildMarks,
    refreshLastRow,
    rowsByFeature,
} from "./rows";

const log = createLogger("core.panel");

const isReadonly = (): boolean => Boolean(window.siyuan?.config?.readonly || window.siyuan?.isPublish);

/** 子设置行折叠 / 展开过渡动画时长（毫秒），与 `PANEL_CSS` 里的 `ANIMATING_CHILD_CLASS` 一致。 */
const COLLAPSE_ANIM_MS = 200;

/** 折叠的 DOM 侧需要从面板拿到的东西。 */
export interface PanelCollapseHost {
    readonly root: HTMLElement | undefined;
    t(key: string, fallback?: string): string;
    /** 正在整体替换配置（清空 / 导入）：这期间不接受折叠。 */
    isFrozen(): boolean;
    isSearchActive(): boolean;
    /** 这一次打开是否还是当前面板（连续关闭 / 重开时旧的异步结果不能写进新面板）。 */
    isCurrentGeneration(generation: number): boolean;
}

export class PanelCollapse {
    /** 设置项折叠状态的持久化存储（单文件 `collapse-state`）。 */
    readonly store: CollapseStateStore;
    /** 进行中的折叠/展开过渡定时器，键为 `<paneId>::<featureId>`。 */
    private readonly collapseTimers = new Map<string, number>();
    /** 进行中的折叠/展开过渡涉及的子行，取消动画时一并还原行内样式。 */
    private readonly animatingRows = new Map<string, HTMLElement[]>();

    constructor(
        private readonly host: PanelCollapseHost,
        store: CollapseStateStore,
    ) {
        this.store = store;
    }

    /** 折叠按钮上此刻的文案：`aria-label`、`title` 与折叠箭头的提示共用。 */
    collapseLabel(collapsed: boolean): string {
        return this.host.t(collapsed ? "panel.collapse.expand" : "panel.collapse.collapse");
    }

    private prefersReducedMotion(doc: Document): boolean {
        try {
            return doc.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
        } catch {
            return false;
        }
    }

    /** 面板独立使用时按需加载单文件 `collapse-state`，加载完原地同步。 */
    async loadCollapseStates(generation: number): Promise<void> {
        await this.store.load();
        if (!this.host.isCurrentGeneration(generation) || !this.host.root) {
            return;
        }
        this.syncAllCollapseStates();
    }

    /** 焦点所在的书写方向是不是从右到左：折叠箭头的左右方向键随之对调。 */
    isRtlDirection(element: HTMLElement): boolean {
        try {
            const dir = element.ownerDocument.defaultView?.getComputedStyle?.(element)?.direction;
            if (dir === "rtl" || dir === "ltr") {
                return dir === "rtl";
            }
        } catch {
            // ignore
        }
        return element.ownerDocument.documentElement.getAttribute("dir") === "rtl";
    }

    /**
     * 外部提示行动态增删后，同步功能主行的可折叠状态与左侧折叠按钮。
     *
     * 仅含开关/下拉的功能平时无子行、无折叠箭头；当外部插件动态写入黄色提示行时，
     * 补建左侧折叠按钮（若主行原为 `<label>` 则转为外层 `<div>` + 内部 `<label>` 保持开关整行可点）；
     * 当提示行被移除且不再有其他子行时，移除多余的折叠按钮。
     *
     * 整行点击的悬停底色跟着走：拿 selector 当开关的主行只有可折叠时整行才响应点击，
     * 没有子行时整行点了没反应，不能留着底色（开关主行的底色来自开关本身，始终保留）。
     */
    syncFeatureCollapsibleHeader(pane: HTMLElement, featureId: string): void {
        const rows = rowsByFeature(pane).get(featureId);
        if (!rows || rows.length === 0) {
            return;
        }
        let subRow = rows.find((row) => row.classList.contains(`${PANEL_CLASS}__sub`));
        if (!subRow) {
            return;
        }
        const children = rows.filter((row) => row.classList.contains(CHILD_CLASS));
        const hasChildren = children.length > 0;
        const existingToggle = subRow.querySelector<HTMLButtonElement>("[data-ss-collapse-toggle]");

        if (hasChildren && !existingToggle) {
            const doc = pane.ownerDocument;
            const collapsed = !this.host.isSearchActive() && this.store.isCollapsed(featureId);
            // `<label>` 是没有子行的开关主行，转成 <div> 后仍由开关撑着底色
            if (subRow.tagName !== "LABEL" && !subRow.classList.contains(SUB_SWITCH_CLASS)) {
                subRow.classList.add(INTERACTIVE_ROW_CLASS);
            }
            const button = doc.createElement("button");
            button.className = COLLAPSE_BTN_CLASS;
            button.type = "button";
            button.dataset.ssCollapseToggle = featureId;
            const label = this.collapseLabel(collapsed);
            button.setAttribute("aria-expanded", collapsed ? "false" : "true");
            button.setAttribute("aria-label", label);
            button.setAttribute("title", label);
            button.innerHTML = '<svg aria-hidden="true"><use xlink:href="#iconRight"></use></svg>';

            // 原为整行 <label>（带内联开关）时，外层换为 <div> + SUB_SWITCH_CLASS，避免 <button> 落在 <label> 内劫持点击
            if (subRow.tagName === "LABEL") {
                const wrapper = doc.createElement("div");
                wrapper.className = `${subRow.className} ${SUB_SWITCH_CLASS}`;
                for (const attr of [...subRow.attributes]) {
                    if (attr.name !== "class") {
                        wrapper.setAttribute(attr.name, attr.value);
                    }
                }
                while (subRow.firstChild) {
                    wrapper.append(subRow.firstChild);
                }
                subRow.replaceWith(wrapper);
                subRow = wrapper;
                featureRowsCache.delete(pane);
            }
            const nameEl = subRow.querySelector<HTMLElement>(".config-name");
            if (nameEl) {
                const titleRow = doc.createElement("div");
                titleRow.className = TITLE_ROW_CLASS;
                nameEl.replaceWith(titleRow);
                titleRow.append(nameEl, button);
            } else {
                subRow.prepend(button);
            }
            subRow.classList.add(COLLAPSIBLE_SUB_CLASS);
            subRow.classList.toggle(COLLAPSED_SUB_CLASS, collapsed);
            children.forEach((child) => child.classList.toggle(COLLAPSED_CHILD_CLASS, collapsed));
            return;
        }

        if (!hasChildren && existingToggle) {
            const titleRow = existingToggle.closest<HTMLElement>(`.${TITLE_ROW_CLASS}`);
            existingToggle.remove();
            if (titleRow) {
                const nameEl = titleRow.querySelector<HTMLElement>(".config-name");
                if (nameEl) {
                    titleRow.replaceWith(nameEl);
                }
            }
            subRow.classList.remove(COLLAPSIBLE_SUB_CLASS, COLLAPSED_SUB_CLASS);
            if (!subRow.classList.contains(SUB_SWITCH_CLASS)) {
                subRow.classList.remove(INTERACTIVE_ROW_CLASS);
            }
            if (subRow.classList.contains(SUB_SWITCH_CLASS)) {
                subRow.classList.remove(SUB_SWITCH_CLASS);
                const restored = pane.ownerDocument.createElement("label");
                restored.className = subRow.className;
                for (const attr of [...subRow.attributes]) {
                    if (attr.name !== "class") {
                        restored.setAttribute(attr.name, attr.value);
                    }
                }
                while (subRow.firstChild) {
                    restored.append(subRow.firstChild);
                }
                subRow.replaceWith(restored);
                featureRowsCache.delete(pane);
            }
        }
    }

    /** 判断某个功能当前在面板 DOM 中是否处于折叠态（存在折叠按钮且 `aria-expanded="false"`）。 */
    isFeatureCollapsedInDom(featureId: string): boolean {
        const root = this.host.root;
        if (!root) {
            return false;
        }
        for (const button of root.querySelectorAll<HTMLButtonElement>("[data-ss-collapse-toggle]")) {
            if (button.dataset.ssCollapseToggle === featureId && button.getAttribute("aria-expanded") === "false") {
                return true;
            }
        }
        return false;
    }

    /** 折叠功能禁用时同步禁用「全部折叠 / 全部展开」批量动作按钮（仍尊重只读模式）。 */
    syncCollapseActionButtons(): void {
        const root = this.host.root;
        if (!root) {
            return;
        }
        const disabled = isReadonly() || !isCollapseEnabled();
        for (const key of ["collapseAll", "expandAll"]) {
            const encoded = bindKey(COLLAPSE_FEATURE_ID, key);
            root.querySelectorAll<HTMLButtonElement>(`[data-ss-button="${encoded}"]`).forEach((button) => {
                button.disabled = disabled;
            });
        }
    }

    /** 响应折叠模式变化（启用 / 禁用 / 默认态切换）：切换面板根类并原地同步全部行的折叠态。 */
    applyCollapseAvailability(): void {
        const root = this.host.root;
        if (!root) {
            return;
        }
        const enabled = isCollapseEnabled();
        root.querySelector<HTMLElement>(`.${PANEL_CLASS}`)?.classList.toggle(COLLAPSE_DISABLED_CLASS, !enabled);
        this.syncCollapseActionButtons();
        this.syncAllCollapseStates();
        log.info("collapse availability applied", {enabled});
    }

    /** 切换单个功能的折叠状态：冻结期间忽略；搜索模式下仅临时切换视图不写盘，普通模式下持久化到单文件。 */
    setFeatureCollapse(featureId: string, collapsed: boolean): void {
        if (this.host.isFrozen() || !isCollapseEnabled()) {
            return;
        }
        log.info("toggling feature collapse state", {featureId, collapsed, searchActive: this.host.isSearchActive()});
        this.applyFeatureCollapse(featureId, collapsed, true);
        if (this.host.isSearchActive()) {
            return;
        }
        void this.store.setCollapsed(featureId, collapsed).catch((error: unknown) => {
            reportError("settings.collapse-state", error);
        });
    }

    /** 将单个功能的折叠态同步到面板里所有包含该功能的页签（含多分类与不可用汇总页）。 */
    private applyFeatureCollapse(featureId: string, collapsed: boolean, animate: boolean): void {
        const root = this.host.root;
        if (!root) {
            return;
        }
        root.querySelectorAll<HTMLElement>("[data-ss-tab-panel]").forEach((pane) => {
            const featureRows = rowsByFeature(pane);
            const rows = featureRows.get(featureId);
            if (!rows || rows.length === 0) {
                return;
            }
            const visiblePane = !pane.classList.contains("fn__none");
            this.setFeatureDomCollapsed(pane, featureId, rows, collapsed, animate && visiblePane);
            refreshChildMarks(featureRows);
            refreshLastRow(pane);
        });
    }

    /** 按存储中的最新状态同步整个面板（批量折叠/展开、默认折叠变化、失败回滚、退出搜索后调用）。 */
    syncAllCollapseStates(forceDuringSearch = false): void {
        const root = this.host.root;
        if (!root || (this.host.isSearchActive() && !forceDuringSearch)) {
            return;
        }
        root.querySelectorAll<HTMLElement>("[data-ss-tab-panel]").forEach((pane) => {
            const featureRows = rowsByFeature(pane);
            featureRows.forEach((rows, featureId) => {
                const subRow = rows.find((row) => row.classList.contains(COLLAPSIBLE_SUB_CLASS));
                if (!subRow) {
                    return;
                }
                const collapsed = this.store.isCollapsed(featureId);
                if (subRow.classList.contains(COLLAPSED_SUB_CLASS) === collapsed) {
                    return;
                }
                this.setFeatureDomCollapsed(pane, featureId, rows, collapsed, false);
            });
            refreshChildMarks(featureRows);
            refreshLastRow(pane);
        });
    }

    /** 在指定页签内更新单个功能的折叠 DOM 与平滑过渡动画。 */
    setFeatureDomCollapsed(
        pane: HTMLElement,
        featureId: string,
        rows: HTMLElement[],
        collapsed: boolean,
        animate: boolean,
    ): void {
        const subRow = rows.find((row) => row.classList.contains(COLLAPSIBLE_SUB_CLASS));
        if (!subRow) {
            return;
        }
        const children = rows.filter((row) => row.classList.contains(CHILD_CLASS));
        if (children.length === 0) {
            return;
        }
        const animKey = `${pane.dataset.ssTabPanel ?? ""}::${featureId}`;
        this.cancelCollapseAnimation(animKey);

        subRow.classList.toggle(COLLAPSED_SUB_CLASS, collapsed);
        const toggle = subRow.querySelector<HTMLButtonElement>("[data-ss-collapse-toggle]");
        if (toggle) {
            const label = this.collapseLabel(collapsed);
            toggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
            toggle.setAttribute("aria-label", label);
            toggle.setAttribute("title", label);
        }

        const shouldAnimate = animate && !this.prefersReducedMotion(pane.ownerDocument);
        if (!shouldAnimate) {
            children.forEach((child) => child.classList.toggle(COLLAPSED_CHILD_CLASS, collapsed));
            return;
        }

        const targetChildren = children.filter((child) => !child.classList.contains("fn__none"));
        if (targetChildren.length === 0) {
            children.forEach((child) => child.classList.toggle(COLLAPSED_CHILD_CLASS, collapsed));
            return;
        }

        if (collapsed) {
            const heights = targetChildren.map((child) => child.offsetHeight);
            // jsdom 等无布局引擎环境里 offsetHeight 为 0，直接切换类名即可
            if (heights.every((height) => height <= 0)) {
                children.forEach((child) => child.classList.add(COLLAPSED_CHILD_CLASS));
                return;
            }
            targetChildren.forEach((child, index) => {
                child.classList.add(ANIMATING_CHILD_CLASS);
                child.style.height = `${heights[index]}px`;
            });
            // 强制一次回流，确保浏览器把起始高度与收起态分成两次样式计算
            void targetChildren[0].offsetHeight;
            targetChildren.forEach((child) => {
                child.style.height = "0px";
                child.style.paddingTop = "0px";
                child.style.paddingBottom = "0px";
                child.style.opacity = "0";
                child.style.borderBottomColor = "transparent";
            });
            this.animatingRows.set(animKey, targetChildren);
            const timer = window.setTimeout(() => {
                this.collapseTimers.delete(animKey);
                this.animatingRows.delete(animKey);
                this.resetAnimatingStyles(targetChildren);
                children.forEach((child) => child.classList.add(COLLAPSED_CHILD_CLASS));
                if (pane.isConnected) {
                    refreshChildMarks(rowsByFeature(pane));
                    refreshLastRow(pane);
                }
            }, COLLAPSE_ANIM_MS);
            this.collapseTimers.set(animKey, timer);
            return;
        }

        // 展开：先移出隐藏类量出自然高度，再从 0 过渡到自然高度
        children.forEach((child) => child.classList.remove(COLLAPSED_CHILD_CLASS));
        const heights = targetChildren.map((child) => child.offsetHeight);
        if (heights.every((height) => height <= 0)) {
            return;
        }
        targetChildren.forEach((child) => {
            child.style.height = "0px";
            child.style.paddingTop = "0px";
            child.style.paddingBottom = "0px";
            child.style.opacity = "0";
            child.style.borderBottomColor = "transparent";
            child.classList.add(ANIMATING_CHILD_CLASS);
        });
        void targetChildren[0].offsetHeight;
        targetChildren.forEach((child, index) => {
            child.style.height = `${heights[index]}px`;
            child.style.removeProperty("padding-top");
            child.style.removeProperty("padding-bottom");
            child.style.removeProperty("border-bottom-color");
            child.style.removeProperty("opacity");
        });
        this.animatingRows.set(animKey, targetChildren);
        const timer = window.setTimeout(() => {
            this.collapseTimers.delete(animKey);
            this.animatingRows.delete(animKey);
            this.resetAnimatingStyles(targetChildren);
        }, COLLAPSE_ANIM_MS);
        this.collapseTimers.set(animKey, timer);
    }

    private resetAnimatingStyles(rows: HTMLElement[]): void {
        rows.forEach((row) => {
            row.classList.remove(ANIMATING_CHILD_CLASS);
            row.style.removeProperty("height");
            row.style.removeProperty("padding-top");
            row.style.removeProperty("padding-bottom");
            row.style.removeProperty("opacity");
            row.style.removeProperty("border-bottom-color");
        });
    }

    cancelCollapseAnimation(animKey: string): void {
        const timer = this.collapseTimers.get(animKey);
        if (timer !== undefined) {
            window.clearTimeout(timer);
            this.collapseTimers.delete(animKey);
        }
        const rows = this.animatingRows.get(animKey);
        if (rows) {
            this.animatingRows.delete(animKey);
            this.resetAnimatingStyles(rows);
        }
    }

    clearAllCollapseAnimations(): void {
        for (const animKey of [...this.collapseTimers.keys()]) {
            this.cancelCollapseAnimation(animKey);
        }
    }
}
