/**
 * 设置面板的页签：桌面端左侧一列 / 移动端顶部一条，点条目或回车 / 空格切换，
 * 切到某个页签后把它滚进可见范围，并记住上一次关闭时的页签（`panel-state`，与功能配置
 * 同样写后读回校验）。
 *
 * 页签的 HTML 由 `core/ui.ts` 的行构造器拼、`panel/render.ts` 调用；这里只管切换、滚动与持久化。
 * 桌面端与移动端用的是两套标记与选中类，这里同时切换两者，不必知道面板此刻是哪种布局。
 */
import type {Plugin} from "siyuan";
import {storageNameOf} from "../config";
import {reportError} from "../error";
import {createLogger} from "../log";
import {isMobileNewTabBarEnabled} from "../mobile-tab-bar";
import {isFlatLayout} from "../panel-mode";
import {
    readStoredFile,
    writeStoredFile,
} from "../storage";
import type {
    FeatureCategory,
    FeatureDefinition,
} from "../types";
import {FEATURE_CATEGORIES} from "../types";
import {
    isMobileFrontend,
    TAB_BAR_ARROW_VISIBLE_CLASS,
    TAB_BAR_MORE_END_CLASS,
    TAB_BAR_MORE_START_CLASS,
    TAB_BAR_SCROLL_CLASS,
    VIEW_ENTER_NEXT_CLASS,
    VIEW_ENTER_PREV_CLASS,
} from "../ui";

const log = createLogger("core.panel");

/** 页签顺序即面板顺序：与 `core/types.ts` 的分类清单一致。 */
const CATEGORY_ORDER: FeatureCategory[] = FEATURE_CATEGORIES;

/** 页签栏两端「还有没有页签没露出来」的判定容差：亚像素布局下滚到头也可能差零点几像素。 */
const EDGE_TOLERANCE = 1;

/** 点击移动端页签栏左右箭头时，单次滚动距离占可视宽度的比例。 */
const TAB_BAR_SCROLL_RATIO = 0.7;

/** 点击移动端页签时内容区轻入场动画的兜底清理时长（毫秒）。 */
const VIEW_ENTER_CLEANUP_MS = 220;

/** 面板自身的状态与功能配置放在一起，导出、导入和清除时也会一并处理。 */
const PANEL_STATE_ID = "panel-state";
const PANEL_STATE_FILE = storageNameOf(PANEL_STATE_ID);

const isReadonly = (): boolean => Boolean(window.siyuan?.config?.readonly || window.siyuan?.isPublish);

interface PanelState {
    tab?: string;
}

/** 页签条目上表示「当前选中」的类名：桌面端与移动端各一个。 */
const TAB_FOCUS_CLASSES = ["b3-list-item--focus", "item--focus"];

/** 页签需要从面板拿到的东西。 */
export interface PanelTabsHost {
    readonly root: HTMLElement | undefined;
    readonly plugin: Plugin;
    /** 面板此刻是否打开着（`show()` 已返回且对话框还没被宿主收掉）。 */
    readonly isOpen: boolean;
    /** 这一次打开是否还是当前面板（连续关闭 / 重开时旧的异步结果不能写进新面板）。 */
    isCurrentGeneration(generation: number): boolean;
    /** 某个分类下要显示设置界面的功能。 */
    visibleFeatures(category: FeatureCategory): FeatureDefinition[];
    /** 某个分类下不可用的功能，顺序与注册表一致。 */
    unavailableFeatures(category: FeatureCategory): FeatureDefinition[];
    /** 页签切换会改掉搜索结果视图的显隐：正在搜索时按当前查询再过滤一遍，否则什么都不做。 */
    refilterSearch(): void;
    /** 主动切换页签前收掉任何进行中的移动端内容区滑动过渡。 */
    cancelSwipe?(): void;
}

/** 切换页签时的过渡与页签栏滚动选项。 */
export interface ActivateTabOptions {
    /** 是否播放指示条与移动端内容区轻入场过渡。 */
    animate?: boolean;
    /** 页签栏滚入可见范围时是否使用平滑滚动。 */
    smooth?: boolean;
    /** 是否优先将选中页签滚至页签栏居中舒适位（用于内容区滑动切页）。 */
    center?: boolean;
}

export class PanelTabs {
    /** 当前页签；内存里先更新，关闭面板时再落盘。 */
    private currentTab?: FeatureCategory;
    /**
     * 用户真正落到过的最后一页（由 `activateTab()` 记下，恢复上次页签也算）。
     *
     * 切到扁平化布局再切回来时，用户应该回到原来那一页，而不是被扔回第一个页签：
     * 扁平化下没有「当前页签」，`currentTab` 会变成 `undefined`，所以这里单独记一份。
     */
    private lastTab?: FeatureCategory;
    /** 上一次打开面板时从磁盘读到的状态，用来挡掉没有变化的重复写盘。 */
    private storedTab?: FeatureCategory;
    /** 用户已经手动选过页签后，迟到的读盘结果不能再抢回旧页签。 */
    private tabTouched = false;
    /** 连续关闭 / 重开时页签写入按顺序完成，旧写入不能覆盖新值。 */
    private tabWriteQueue: Promise<void> = Promise.resolve();
    /** 页签栏还没量到宽度时，下一帧补滚的那一次，以及那一帧排在哪个窗口上。 */
    private revealFrame?: number;
    private revealView?: Window;
    /** 盯着移动端页签栏的尺寸：抽屉刚挂上、横竖屏切换、字号变了都要重算两端的渐隐与指示条。 */
    private edgeObserver?: ResizeObserver;
    /** 点击移动端页签时内容区轻入场动画的收尾回调。 */
    private enterCleanup?: () => void;

    constructor(private readonly host: PanelTabsHost) {}

    /** 面板这一次打开用到的页签：恢复出来的、或用户后来切过去的那个。 */
    get current(): FeatureCategory | undefined {
        return this.currentTab;
    }

    /** 面板重绘会换掉所有页签：默认打开的页签由渲染结果给出（扁平化布局下没有页签，传 `undefined`）。 */
    setCurrent(tab: FeatureCategory | undefined): void {
        this.currentTab = tab;
    }

    /** 扁平化 → 多页签：回到切走之前那一页（它还在时）。 */
    restoreLastTab(): void {
        const root = this.host.root;
        if (!this.lastTab || !root?.querySelector(`[data-ss-tab="${this.lastTab}"]`)) {
            return;
        }
        this.activateTab(this.lastTab);
    }

    /** 每次打开面板：上一次打开留下的页签状态属于那一次，先清掉。 */
    resetForShow(): void {
        this.tabTouched = false;
        this.storedTab = undefined;
        this.lastTab = undefined;
        this.cancelRevealFrame();
        this.unwatchTabBarEdges();
        this.clearEnterAnimation();
    }

    /**
     * 页签的交互：点条目切换，键盘上与内核设置页一致 —— 回车与空格都算。
     * 条目自带 `tabindex="0"`，所以 Tab 键能在页签之间移动。
     */
    bindTabs(scope: HTMLElement): void {
        scope.querySelectorAll<HTMLElement>("[data-ss-tab]").forEach((item) => {
            const id = item.dataset.ssTab as string;
            item.addEventListener("click", () => {
                this.tabTouched = true;
                this.activateTab(id, {animate: true, smooth: true});
            });
            item.addEventListener("keydown", (event) => {
                if (event.isComposing || (event.key !== "Enter" && event.key !== " ")) {
                    return;
                }
                event.preventDefault();
                event.stopPropagation();
                this.tabTouched = true;
                this.activateTab(id, {animate: true, smooth: true});
            });
        });
        this.watchTabBarEdges(scope);
    }

    /**
     * 移动端页签栏：按滚动位置给两端打上「这一侧还有页签没露出来」的标记，那一端才做渐隐。
     *
     * 分类有八个、一屏只放得下三个左右，不滑动的话看不出后面还有。整条都放得下时两端都不标；
     * 滑到头的那一端也把标记摘掉 —— 留着就成了永远淡着的一条死边。
     * 滚动时重算，尺寸变化（抽屉刚挂上、横竖屏切换、字号变了）也重算。
     * 桌面端左侧列表与扁平化布局没有这一层，什么都不做。
     */
    private watchTabBarEdges(scope: HTMLElement): void {
        this.unwatchTabBarEdges();
        const bar = scope.querySelector<HTMLElement>(`.${TAB_BAR_SCROLL_CLASS}`);
        if (!bar) {
            return;
        }
        bar.parentElement?.querySelectorAll<HTMLButtonElement>("[data-ss-tabbar-scroll]").forEach((arrow) => {
            const direction = arrow.dataset.ssTabbarScroll;
            if (direction !== "start" && direction !== "end") {
                return;
            }
            arrow.addEventListener("click", () => this.scrollTabBar(bar, direction));
        });
        // 被动监听：这里只切类名，不会调 preventDefault
        bar.addEventListener("scroll", () => this.syncTabBarEdges(bar), {passive: true});
        this.syncTabBarEdges(bar);
        if (typeof ResizeObserver === "undefined") {
            return;
        }
        this.edgeObserver = new ResizeObserver(() => this.syncTabBarEdges(bar));
        this.edgeObserver.observe(bar);
    }

    /** 关面板与重画时收掉尺寸监听，它抓着上一次的页签栏。 */
    unwatchTabBarEdges(): void {
        this.edgeObserver?.disconnect();
        this.edgeObserver = undefined;
    }

    /** 切换新版页签栏样式时主动重算两端溢出与箭头显隐。 */
    refreshTabBarEdges(): void {
        const bar = this.host.root?.querySelector<HTMLElement>(`.${TAB_BAR_SCROLL_CLASS}`);
        if (!bar) {
            return;
        }
        this.syncTabBarEdges(bar);
    }

    /** 页签栏此刻哪一端还有没露出来的页签：有就打上标记类做渐隐，没有就摘掉；只在变化时记一行。 */
    private syncTabBarEdges(bar: HTMLElement): void {
        // 还没排版（抽屉刚挂上、宽度为 0）：量出来的都是假的，等尺寸出来再算
        const view = bar.clientWidth;
        const start = view > 0 && bar.scrollLeft > EDGE_TOLERANCE;
        const end = view > 0 && bar.scrollLeft < bar.scrollWidth - view - EDGE_TOLERANCE;
        const arrowsEnabled = isMobileNewTabBarEnabled();
        this.syncTabBarArrows(bar, arrowsEnabled && start, arrowsEnabled && end);
        if (
            start === bar.classList.contains(TAB_BAR_MORE_START_CLASS) &&
            end === bar.classList.contains(TAB_BAR_MORE_END_CLASS)
        ) {
            return;
        }
        bar.classList.toggle(TAB_BAR_MORE_START_CLASS, start);
        bar.classList.toggle(TAB_BAR_MORE_END_CLASS, end);
        log.info("tab bar overflow hint updated", {start, end});
    }

    /** 同步页签栏左右指示箭头的显隐与无障碍属性：仅对应侧仍有溢出时可见、可聚焦。 */
    private syncTabBarArrows(bar: HTMLElement, start: boolean, end: boolean): void {
        const container = bar.parentElement;
        if (!container) {
            return;
        }
        const toggle = (direction: "start" | "end", visible: boolean): void => {
            const arrow = container.querySelector<HTMLButtonElement>(`[data-ss-tabbar-scroll="${direction}"]`);
            if (!arrow) {
                return;
            }
            arrow.classList.toggle(TAB_BAR_ARROW_VISIBLE_CLASS, visible);
            arrow.setAttribute("aria-hidden", String(!visible));
            arrow.tabIndex = visible ? 0 : -1;
        };
        toggle("start", start);
        toggle("end", end);
    }

    private prefersReducedMotion(doc: Document): boolean {
        try {
            return doc.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
        } catch {
            return false;
        }
    }

    /** 点击左右轻指示箭头：按约 70% 可视宽度平滑滚动，尊重 prefers-reduced-motion。 */
    private scrollTabBar(bar: HTMLElement, direction: "start" | "end"): void {
        if (!isMobileNewTabBarEnabled()) {
            return;
        }
        const view = bar.clientWidth;
        if (view <= 0) {
            return;
        }
        const step = Math.max(1, Math.round(view * TAB_BAR_SCROLL_RATIO));
        const delta = direction === "start" ? -step : step;
        const behavior: ScrollBehavior = this.prefersReducedMotion(bar.ownerDocument) ? "auto" : "smooth";
        if (typeof bar.scrollBy === "function") {
            bar.scrollBy({left: delta, behavior});
        } else {
            bar.scrollLeft += delta;
            this.syncTabBarEdges(bar);
        }
        log.info("scrolled tab bar via arrow", {direction, delta, behavior});
    }

    /**
     * 切到某个页签。
     *
     * 桌面端与移动端用的是两套标记，选中类也各有一个（`b3-list-item--focus` /
     * `item--focus`），这里同时切换两者：另一套类名在当前结构里没有任何样式，无害，
     * 换来的是这一段不必知道面板此刻是哪种布局。
     */
    activateTab(id: string, options: ActivateTabOptions = {}): void {
        const root = this.host.root;
        if (!root) {
            return;
        }
        this.host.cancelSwipe?.();
        const previousId = this.currentTab;
        const tabItems = [...root.querySelectorAll<HTMLElement>("[data-ss-tab]")];
        const prevIndex = previousId ? tabItems.findIndex((item) => item.dataset.ssTab === previousId) : -1;
        const nextIndex = tabItems.findIndex((item) => item.dataset.ssTab === id);
        this.applyTabFocus(root, id);
        let targetPane: HTMLElement | undefined;
        root.querySelectorAll<HTMLElement>("[data-ss-tab-panel]").forEach((pane) => {
            const active = pane.dataset.ssTabPanel === id;
            pane.classList.toggle("fn__none", !active);
            if (active) {
                targetPane = pane;
            }
        });
        this.currentTab = id as FeatureCategory;
        // 记住用户真正落到过的那一页：扁平化下 currentTab 会变成 undefined，切回来时靠它找回
        this.lastTab = id as FeatureCategory;
        const shouldAnimate = Boolean(options.animate) && !this.prefersReducedMotion(root.ownerDocument);
        if (
            shouldAnimate &&
            isMobileFrontend() &&
            isMobileNewTabBarEnabled() &&
            targetPane &&
            prevIndex >= 0 &&
            nextIndex >= 0 &&
            prevIndex !== nextIndex
        ) {
            this.playViewEnterAnimation(targetPane, nextIndex > prevIndex ? "next" : "prev");
        } else {
            this.clearEnterAnimation();
        }
        this.revealTab(id, options);
    }

    /**
     * 移动端内容区滑动确认切页时由 `PanelSwipe` 调用：立即同步页签高亮与
     * 页签栏平滑居中滚动，但保留旧页签面板可见直到双页滑动过渡播完。
     */
    commitSwipeTab(id: string): void {
        const root = this.host.root;
        if (!root) {
            return;
        }
        this.clearEnterAnimation();
        this.tabTouched = true;
        this.applyTabFocus(root, id);
        this.currentTab = id as FeatureCategory;
        this.lastTab = id as FeatureCategory;
        this.revealTab(id, {smooth: true, center: true});
    }

    private applyTabFocus(root: HTMLElement, id: string): void {
        root.querySelectorAll<HTMLElement>("[data-ss-tab]").forEach((item) => {
            const active = item.dataset.ssTab === id;
            TAB_FOCUS_CLASSES.forEach((name) => item.classList.toggle(name, active));
            item.setAttribute("aria-selected", String(active));
        });
    }

    private playViewEnterAnimation(pane: HTMLElement, direction: "next" | "prev"): void {
        this.clearEnterAnimation();
        const className = direction === "next" ? VIEW_ENTER_NEXT_CLASS : VIEW_ENTER_PREV_CLASS;
        pane.classList.remove(VIEW_ENTER_NEXT_CLASS, VIEW_ENTER_PREV_CLASS);
        void pane.offsetWidth;
        pane.classList.add(className);
        const view = pane.ownerDocument.defaultView;
        let timer: number | undefined;
        const cleanup = (): void => {
            pane.removeEventListener("animationend", cleanup);
            if (timer !== undefined) {
                view?.clearTimeout(timer);
                timer = undefined;
            }
            pane.classList.remove(VIEW_ENTER_NEXT_CLASS, VIEW_ENTER_PREV_CLASS);
            if (this.enterCleanup === cleanup) {
                this.enterCleanup = undefined;
            }
        };
        pane.addEventListener("animationend", cleanup);
        if (view && typeof view.setTimeout === "function") {
            timer = view.setTimeout(cleanup, VIEW_ENTER_CLEANUP_MS);
        }
        this.enterCleanup = cleanup;
    }

    private clearEnterAnimation(): void {
        this.enterCleanup?.();
        this.enterCleanup = undefined;
    }

    /**
     * 把页签滚到看得见的位置：恢复上次的页签时，选中的那一项往往还在屏幕外。
     *
     * 移动端的页签栏是一整条横向滚动区（八个分类一屏放不下），一打开总是停在最左边；
     * 桌面端左侧列表也会纵向滚。类名换到第 4、5 个页签上，用户看到的却还是开头那几个，
     * 于是「记住了页签」看起来等于没记住 —— 所以切页之后要把它滚出来。
     *
     * 量不到尺寸时（抽屉刚挂上、页签栏宽度还是 0）下一帧再补一次，只补这一次。
     */
    private revealTab(id: string, options: ActivateTabOptions = {}): void {
        // 上一帧要补滚的是别的页签：撤掉，按这一次的页签重新判断。
        this.cancelRevealFrame();
        if (this.putTabInView(id, options)) {
            return;
        }
        // 帧要排在面板所属的窗口上：独立设置窗口模式下主窗口被挡住时它的帧会停，
        // 排到主窗口上这一帧就一直不跑
        const view = this.host.root?.ownerDocument.defaultView;
        if (!view || typeof view.requestAnimationFrame !== "function") {
            return;
        }
        this.revealView = view;
        this.revealFrame = view.requestAnimationFrame(() => {
            this.revealFrame = undefined;
            this.revealView = undefined;
            this.putTabInView(id, options);
        });
    }

    /**
     * 让页签在它自己的滚动容器里完整可见：
     * - 常规恢复与点击取最小位移（已经看得见就不动，只露出一半就贴到最近的边）；
     * - 内容区滑动切页时（`center: true`）优先将当前页签平滑滚至舒适居中位，
     *   让相邻页签自然露出，便于用户感知左右还可继续滑动。
     *
     * 不用 `scrollIntoView()`：它会连带滚动所有祖先（弹窗内容区、宿主抽屉、整个页面），
     * 恢复一个页签就把整页带偏。这里只改页签栏自己的 `scrollLeft` / `scrollTop`。
     *
     * 返回 false 表示这次没量到尺寸（容器还没排版），调用方可以下一帧再试。
     */
    private putTabInView(id: string, options: ActivateTabOptions = {}): boolean {
        const root = this.host.root;
        const item = root?.querySelector<HTMLElement>(`[data-ss-tab="${id}"]`);
        if (!root || !item) {
            return true;
        }
        // 移动端页签条横向滚（滚的是里面那一层），桌面端左侧列表纵向滚，两种容器互斥。
        const bar = item.closest<HTMLElement>(`.${TAB_BAR_SCROLL_CLASS}`);
        const scroller = bar ?? item.closest<HTMLElement>(".some-settings-panel__tabs");
        if (!scroller) {
            return true;
        }
        const axis: "x" | "y" = bar ? "x" : "y";
        const view = axis === "x" ? scroller.clientWidth : scroller.clientHeight;
        const content = axis === "x" ? scroller.scrollWidth : scroller.scrollHeight;
        if (view <= 0) {
            return false;
        }
        if (content <= view) {
            // 整条都放得下：没有可滚的余量，本来就不需要动。
            return true;
        }
        const box = scroller.getBoundingClientRect();
        const rect = item.getBoundingClientRect();
        const start = axis === "x" ? rect.left - box.left : rect.top - box.top;
        const size = axis === "x" ? rect.width : rect.height;
        if (size <= 0) {
            return false;
        }
        const maxScroll = Math.max(0, content - view);
        let delta: number;
        if (axis === "x" && options.center) {
            const target = Math.max(
                0,
                Math.min(maxScroll, Math.round(scroller.scrollLeft + start - (view - size) / 2)),
            );
            delta = target - scroller.scrollLeft;
        } else {
            delta = start < 0 ? start : Math.max(0, start + size - view);
        }
        if (Math.abs(delta) < 1) {
            return true;
        }
        if (axis === "x") {
            const nextLeft = Math.max(0, Math.min(maxScroll, scroller.scrollLeft + delta));
            const useSmooth = Boolean(options.smooth) &&
                !this.prefersReducedMotion(scroller.ownerDocument) &&
                typeof scroller.scrollTo === "function";
            if (useSmooth) {
                scroller.scrollTo({left: nextLeft, behavior: "smooth"});
            } else {
                scroller.scrollLeft = nextLeft;
            }
        } else {
            scroller.scrollTop += delta;
        }
        log.info("revealed the active tab", {tab: id, axis, delta});
        // 滚过去之后两端还有没有页签没露出来变了：不等 scroll 事件，当场把渐隐对齐
        if (bar) {
            this.syncTabBarEdges(bar);
        }
        return true;
    }

    cancelRevealFrame(): void {
        if (this.revealFrame === undefined) {
            return;
        }
        this.revealView?.cancelAnimationFrame(this.revealFrame);
        this.revealFrame = undefined;
        this.revealView = undefined;
    }

    /**
     * 恢复上一次关闭时的页签。
     *
     * show() 保持同步：先画出默认页签，再读状态，存储慢也不会拖住对话框。
     * 页签可能因功能退役或前端不同而消失，只恢复当前确实存在的页签。
     */
    async restoreTab(generation: number): Promise<void> {
        // 扁平化布局下没有页签：这里一个都不激活，否则会把其它分类整页藏起来。
        if (isFlatLayout()) {
            return;
        }
        const stored = await readStoredFile(this.host.plugin, PANEL_STATE_FILE);
        if (!this.host.isCurrentGeneration(generation) || !this.host.isOpen || this.tabTouched) {
            return;
        }
        const tab = typeof stored === "object" && stored !== null && !Array.isArray(stored) ?
            (stored as PanelState).tab :
            undefined;
        if (typeof tab !== "string") {
            return;
        }
        // 一个分类只要有可用的功能、或有不可用的功能（页签会显示空状态文案 / 灰显条目），
        // 它就仍然是一个存在的页签。
        const available = CATEGORY_ORDER.some((category) =>
            category === tab &&
            (this.host.visibleFeatures(category).length > 0 || this.host.unavailableFeatures(category).length > 0)
        );
        if (!available) {
            return;
        }
        this.storedTab = tab as FeatureCategory;
        this.activateTab(tab);
        // 读盘慢时用户可能已经开始搜了：页签切换会把结果视图的显隐改掉，按当前查询再过滤一遍。
        // 清空搜索时恢复的仍是这个页签（`currentTab` 已经跟着改了）。
        this.host.refilterSearch();
    }

    /** 关闭面板时记住当前页签；与功能配置一样写后读回，失败必须可见。 */
    saveTab(generation: number): Promise<void> {
        const tab = this.currentTab;
        const task = this.tabWriteQueue.catch((): void => undefined).then(async () => {
            if (isReadonly() || !tab || tab === this.storedTab) {
                return;
            }
            const value: PanelState = {tab};
            const status = await writeStoredFile(this.host.plugin, PANEL_STATE_FILE, value);
            if (!status.ok) {
                throw new Error(status.detail);
            }
            const readBack = await readStoredFile(this.host.plugin, PANEL_STATE_FILE);
            const actual = typeof readBack === "object" && readBack !== null && !Array.isArray(readBack) ?
                (readBack as PanelState).tab :
                undefined;
            if (actual !== tab) {
                throw new Error(`tab: wrote ${JSON.stringify(tab)} / read back ${JSON.stringify(actual)}`);
            }
            if (this.host.isCurrentGeneration(generation)) {
                this.storedTab = tab;
            }
        });
        this.tabWriteQueue = task;
        return task.catch((error: unknown) => reportError("settings.panel-state", error));
    }
}
