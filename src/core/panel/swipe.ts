/**
 * 移动端设置面板内容区左右滑动切换分类页签。
 *
 * 绑定在「新版页签交互」（`mobile-new-tab-bar`）开关之下，只在移动端多页签非搜索态
 * 且该开关开启时生效：
 * - 触摸监听挂在滚动容器 `.b3-dialog__content` 上（排除顶部搜索框与页签栏），
 *   内容较少的页签下方大片空白区同样可以顺畅左右滑动；
 * - 单指触摸启动，按位移阈值与水平占比锁定方向：纵向滚动完全交还宿主内容区与底部抽屉；
 * - 忽略文本 / 数字 / 下拉等输入控件以及自身可横向滚动的容器，避免与光标拖动或横向滚动冲突；
 * - 水平拖动期间启用双页舞台（当前页跟手平移、相邻页按页签栏吸顶位置精准对齐并临时撑开
 *   容器最小高度，从少内容页滑向多内容页时不会被裁断），首 / 尾页签施加橡皮筋阻尼；
 * - 过渡期间关闭滚动锚定（`overflow-anchor: none`）并按搜索框高度作为吸顶阈值对齐滚动位置，
 *   防止切换不同高度的页签时搜索框跳动或遮挡首行；
 * - 松手按滑动距离或惯性速度决定切换或回弹，走 240ms 原生减速曲线完成过渡，
 *   同时让页签栏平滑居中滚入目标分类并同步边缘渐隐与滚动箭头；
 * - 系统开启 `prefers-reduced-motion: reduce` 时跳过跟手与位移动画，仅保留手势切页；
 * - 连续快速滑动、点击页签、进入搜索、关闭开关、切换布局或关闭面板时均可随时打断并清理舞台。
 */
import {createLogger} from "../log";
import {isMobileNewTabBarEnabled} from "../mobile-tab-bar";
import {isFlatLayout} from "../panel-mode";
import type {FeatureCategory} from "../types";
import {
    isMobileFrontend,
    PANEL_CLASS,
    PANES_SWIPING_CLASS,
    VIEW_SWIPE_ACTIVE_CLASS,
    VIEW_SWIPE_ADJACENT_CLASS,
    VIEW_SWIPE_SETTLING_CLASS,
} from "../ui";

const log = createLogger("core.panel");

/** 判定手势主方向前的最小移动距离（像素），尽早响应横滑同时过滤轻触抖动。 */
const LOCK_DISTANCE = 5;

/** 锁定为纵向滚动前所需的最小垂直位移（像素），避免单手拇指横滑起步弧线被误锁成竖滑。 */
const VERTICAL_LOCK_DISTANCE = 8;

/** 水平分量相对垂直分量的判定倍率：允许单手拇指自然弧线横滑优先进入切页。 */
const HORIZONTAL_LOCK_RATIO = 0.85;

/** 确认切换页签的距离比例（相对内容区宽度），同时设较宽松的像素上限便于单手轻划。 */
const COMMIT_DISTANCE_RATIO = 0.14;
const COMMIT_DISTANCE_CAP = 52;

/** 快速轻拂（flick）判定：较短距离 + 轻快划动即可切页。 */
const FLICK_MIN_DISTANCE = 18;
const FLICK_MIN_VELOCITY = 0.18;

/** 计算瞬时速度的历史触点窗口（毫秒）。 */
const VELOCITY_WINDOW_MS = 100;

/** 首 / 尾页签边界橡皮筋阻尼系数与最大拉伸位移（像素）。 */
const RUBBER_DAMPING = 0.25;
const MAX_RUBBER_OFFSET = 48;

/** 松手后自适应过渡时长范围（毫秒）与兜底清理余量。 */
const SWIPE_SETTLE_MIN_MS = 140;
const SWIPE_SETTLE_SPAN_MS = 140;
const SWIPE_SETTLE_FALLBACK_PADDING_MS = 60;

/** 水平拖动结束后抑制合成 click 的时间窗口（毫秒），防止误触开关或折叠行。 */
const SUPPRESS_CLICK_MS = 300;

/** 结算过渡的运行态，便于在动画结束、被打断或面板关闭时统一收尾。 */
interface SettleState {
    panes: HTMLElement;
    currentPane: HTMLElement;
    adjacentPane?: HTMLElement;
    committed: boolean;
    fromId: string;
    targetId?: string;
    scrollContainer: HTMLElement | null;
    previousOverflowAnchor: string;
    stickyThreshold: number;
    timer?: number;
    view?: Window;
    onTransitionEnd: (event: TransitionEvent) => void;
}

/** 一次正在追踪中的单指触摸。 */
interface DragState {
    panes: HTMLElement;
    currentId: string;
    currentPane: HTMLElement;
    tabIds: string[];
    currentIndex: number;
    rtl: boolean;
    reducedMotion: boolean;
    startX: number;
    startY: number;
    startTime: number;
    lastX: number;
    lastTime: number;
    samples: {x: number; t: number;}[];
    axis: "pending" | "x" | "y";
    width: number;
    scrollContainer: HTMLElement | null;
    previousOverflowAnchor: string;
    stickyThreshold: number;
    stickyOffset: number;
    offset: number;
    visualDir: -1 | 0 | 1;
    adjacentId?: string;
    adjacentPane?: HTMLElement;
    staged: boolean;
}

/** 滑动手势需要从设置面板拿到的最小宿主能力。 */
export interface PanelSwipeHost {
    readonly root: HTMLElement | undefined;
    readonly currentTab: FeatureCategory | undefined;
    isSearchActive(): boolean;
    activateTab(id: string): void;
    commitSwipeTab(id: string): void;
}

const prefersReducedMotion = (doc: Document): boolean => {
    try {
        return doc.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
    } catch {
        return false;
    }
};

const isRtl = (element: HTMLElement): boolean => {
    try {
        const view = element.ownerDocument.defaultView;
        if (view && typeof view.getComputedStyle === "function") {
            return view.getComputedStyle(element).direction === "rtl";
        }
    } catch {
        // 退回 dir 属性判定
    }
    return element.closest("[dir]")?.getAttribute("dir") === "rtl";
};

/**
 * 触摸起点落在搜索框、页签栏、滑块控件或正在聚焦编辑的输入控件内时不劫持手势。
 * 未聚焦的文本框 / 数字框 / 多行框与下拉框在移动端通常占满整行，放行左右滑动切页。
 */
const shouldIgnoreTouchTarget = (target: EventTarget | null, boundary: HTMLElement): boolean => {
    if (!(target instanceof Element)) {
        return false;
    }
    if (target.closest(`.${PANEL_CLASS}__search`) || target.closest(".layout-tab-bar")) {
        return true;
    }
    const active = target.ownerDocument.activeElement;
    let node: Element | null = target;
    while (node && node !== boundary) {
        const tag = node.tagName;
        if (tag === "INPUT" && (node as HTMLInputElement).type.toLowerCase() === "range") {
            return true;
        }
        const isEditableText = tag === "TEXTAREA" ||
            (node as HTMLElement).isContentEditable ||
            (tag === "INPUT" &&
                !["checkbox", "radio", "button", "submit"].includes((node as HTMLInputElement).type.toLowerCase()));
        if (isEditableText && node === active && !(node as HTMLInputElement | HTMLTextAreaElement).disabled) {
            return true;
        }
        if (
            !isEditableText &&
            tag !== "SELECT" &&
            node instanceof HTMLElement &&
            node.scrollWidth > node.clientWidth + 4
        ) {
            const view = node.ownerDocument.defaultView;
            const overflowX = view?.getComputedStyle?.(node)?.overflowX;
            if (overflowX === "auto" || overflowX === "scroll") {
                return true;
            }
        }
        node = node.parentElement;
    }
    return false;
};

/**
 * 计算页签栏吸顶的临界滚动值（即顶部搜索框占据的高度）。
 *
 * 移动端页签栏 `position: sticky; top: 0`：
 * - `scrollTop <= stickyThreshold` 时搜索框仍在视口内，页签内容从 `top: 0` 紧贴页签栏下沿；
 * - `scrollTop > stickyThreshold` 时页签栏已吸顶，视口内页签栏下沿正对着 `panes` 内
 *   `scrollTop - stickyThreshold` 处。切页后复位到 `stickyThreshold` 既不会把新页首行
 *   卷进吸顶页签栏下面，也不会让搜索框突然跳出来。
 */
const computeStickyThreshold = (
    panes: HTMLElement,
    tabBar: HTMLElement | null,
    scrollContainer: HTMLElement | null,
): number => {
    if (!scrollContainer) {
        return 0;
    }
    const panesRect = panes.getBoundingClientRect();
    const containerRect = scrollContainer.getBoundingClientRect();
    const tabBarHeight = tabBar ? (tabBar.getBoundingClientRect().height || tabBar.offsetHeight) : 0;
    if (panesRect.height > 0 || containerRect.height > 0) {
        const panesTop = Math.max(0, Math.round(panesRect.top - containerRect.top + scrollContainer.scrollTop));
        return Math.max(0, Math.round(panesTop - tabBarHeight));
    }
    const search = scrollContainer.querySelector<HTMLElement>(`.${PANEL_CLASS}__search`);
    return search && !search.classList.contains("fn__none") ? search.offsetHeight : 0;
};

/** 取面板实测高度（综合 offsetHeight / scrollHeight / rect.height，避免短页滑向长页被裁断）。 */
const measureHeight = (element: HTMLElement): number =>
    Math.max(element.offsetHeight, element.scrollHeight, Math.round(element.getBoundingClientRect().height));

export class PanelSwipe {
    private boundSurface?: HTMLElement;
    private drag?: DragState;
    private settle?: SettleState;
    private suppressClickUntil = 0;

    private readonly onTouchStart = (event: TouchEvent): void => this.handleTouchStart(event);
    private readonly onTouchMove = (event: TouchEvent): void => this.handleTouchMove(event);
    private readonly onTouchEnd = (event: TouchEvent): void => this.handleTouchEnd(event, false);
    private readonly onTouchCancel = (event: TouchEvent): void => this.handleTouchEnd(event, true);
    private readonly onClickCapture = (event: MouseEvent): void => this.handleClickCapture(event);

    constructor(private readonly host: PanelSwipeHost) {}

    /**
     * 在移动端弹窗滚动区绑定触摸监听（重复调用先清理旧监听）。
     * 绑在 `.b3-dialog__content` 上而非 `.some-settings-panel__views` 上，
     * 这样内容较少的页签下方大片空白区域也能直接左右滑动切页。
     */
    bind(panel: HTMLElement): void {
        this.dispose();
        if (!isMobileFrontend() || isFlatLayout()) {
            return;
        }
        const surface = panel.closest<HTMLElement>(".b3-dialog__content") ?? panel;
        this.boundSurface = surface;
        surface.addEventListener("touchstart", this.onTouchStart, {passive: true});
        surface.addEventListener("touchmove", this.onTouchMove, {passive: false});
        surface.addEventListener("touchend", this.onTouchEnd, {passive: true});
        surface.addEventListener("touchcancel", this.onTouchCancel, {passive: true});
        surface.addEventListener("click", this.onClickCapture, true);
    }

    /** 立即中止任何进行中的拖动或结算过渡，并把 DOM 还原到干净状态。 */
    cancel(): void {
        if (this.settle) {
            this.finishSettle(this.settle);
        }
        if (this.drag) {
            this.cleanupDrag(this.drag);
            this.drag = undefined;
        }
    }

    /** 解绑事件并清理所有运行态与定时器；幂等。 */
    dispose(): void {
        this.cancel();
        this.suppressClickUntil = 0;
        const surface = this.boundSurface;
        if (!surface) {
            return;
        }
        surface.removeEventListener("touchstart", this.onTouchStart);
        surface.removeEventListener("touchmove", this.onTouchMove);
        surface.removeEventListener("touchend", this.onTouchEnd);
        surface.removeEventListener("touchcancel", this.onTouchCancel);
        surface.removeEventListener("click", this.onClickCapture, true);
        this.boundSurface = undefined;
    }

    private handleClickCapture(event: MouseEvent): void {
        if (Date.now() < this.suppressClickUntil) {
            this.suppressClickUntil = 0;
            event.preventDefault();
            event.stopPropagation();
        }
    }

    private handleTouchStart(event: TouchEvent): void {
        if (!this.canSwipe() || event.touches.length !== 1) {
            if (this.drag) {
                this.cleanupDrag(this.drag);
                this.drag = undefined;
            }
            return;
        }
        const surface = this.boundSurface;
        const root = this.host.root;
        if (!surface || !root || shouldIgnoreTouchTarget(event.target, surface)) {
            return;
        }
        // 上一次切换的结算动画还没跑完就再次滑动：先立刻落位，再以新页为起点接管
        if (this.settle) {
            this.finishSettle(this.settle);
        }
        const tabIds = [...root.querySelectorAll<HTMLElement>("[data-ss-tab]")]
            .map((item) => item.dataset.ssTab)
            .filter((id): id is string => Boolean(id));
        if (tabIds.length < 2) {
            return;
        }
        const currentId = this.host.currentTab ?? tabIds[0];
        const currentIndex = tabIds.indexOf(currentId);
        if (currentIndex < 0) {
            return;
        }
        const panes = root.querySelector<HTMLElement>(`.${PANEL_CLASS}__panes`);
        const currentPane = panes?.querySelector<HTMLElement>(`[data-ss-tab-panel="${currentId}"]`);
        if (!panes || !currentPane) {
            return;
        }
        const touch = event.touches[0];
        const now = Date.now();
        const scrollContainer = root.querySelector<HTMLElement>(".b3-dialog__content");
        const tabBar = root.querySelector<HTMLElement>(`.${PANEL_CLASS}--mobile > .layout-tab-bar`);
        const stickyThreshold = computeStickyThreshold(panes, tabBar, scrollContainer);
        const stickyOffset = scrollContainer ? Math.max(0, scrollContainer.scrollTop - stickyThreshold) : 0;
        const width = panes.clientWidth || surface.clientWidth || root.clientWidth || 320;
        this.drag = {
            panes,
            currentId,
            currentPane,
            tabIds,
            currentIndex,
            rtl: isRtl(panes),
            reducedMotion: prefersReducedMotion(panes.ownerDocument),
            startX: touch.clientX,
            startY: touch.clientY,
            startTime: now,
            lastX: touch.clientX,
            lastTime: now,
            samples: [{x: touch.clientX, t: now}],
            axis: "pending",
            width,
            scrollContainer,
            previousOverflowAnchor: scrollContainer?.style.overflowAnchor ?? "",
            stickyThreshold,
            stickyOffset,
            offset: 0,
            visualDir: 0,
            staged: false,
        };
    }

    private handleTouchMove(event: TouchEvent): void {
        const drag = this.drag;
        if (!drag) {
            return;
        }
        if (!this.canSwipe() || event.touches.length !== 1) {
            this.cleanupDrag(drag);
            this.drag = undefined;
            return;
        }
        const touch = event.touches[0];
        const dx = touch.clientX - drag.startX;
        const dy = touch.clientY - drag.startY;
        const now = Date.now();

        if (drag.axis === "pending") {
            const absX = Math.abs(dx);
            const absY = Math.abs(dy);
            if (absX >= LOCK_DISTANCE && absX >= absY * HORIZONTAL_LOCK_RATIO) {
                drag.axis = "x";
            } else if (absY >= VERTICAL_LOCK_DISTANCE && absY > absX) {
                drag.axis = "y";
                return;
            } else {
                return;
            }
        }
        if (drag.axis !== "x") {
            return;
        }

        // 锁定水平切页后阻止浏览器斜向滚动与页面回弹
        if (event.cancelable) {
            event.preventDefault();
        }
        drag.lastX = touch.clientX;
        drag.lastTime = now;
        drag.samples.push({x: touch.clientX, t: now});
        while (drag.samples.length > 2 && now - drag.samples[0].t > VELOCITY_WINDOW_MS) {
            drag.samples.shift();
        }

        // 1:1 真实手指位移跟手，不扣死区、零滞后
        const visualDir: -1 | 0 | 1 = dx < 0 ? 1 : (dx > 0 ? -1 : 0);
        const targetId = this.resolveAdjacentTabId(drag, visualDir);
        drag.visualDir = visualDir;

        if (drag.reducedMotion) {
            drag.offset = dx;
            drag.adjacentId = targetId;
            return;
        }

        this.ensureStaged(drag);
        this.syncAdjacentPane(drag, targetId);

        if (drag.adjacentPane && targetId) {
            const clamped = Math.max(-drag.width, Math.min(drag.width, dx));
            drag.offset = clamped;
            drag.currentPane.style.transform = `translate3d(${clamped}px, 0, 0)`;
            drag.adjacentPane.style.transform = `translate3d(${clamped + visualDir * drag.width}px, 0, 0)`;
        } else {
            const damped = Math.sign(dx) * Math.min(MAX_RUBBER_OFFSET, Math.abs(dx) * RUBBER_DAMPING);
            drag.offset = damped;
            drag.currentPane.style.transform = `translate3d(${damped}px, 0, 0)`;
        }
    }

    private handleTouchEnd(_event: TouchEvent, cancelled: boolean): void {
        const drag = this.drag;
        if (!drag) {
            return;
        }
        this.drag = undefined;
        if (drag.axis !== "x") {
            return;
        }
        // 锁定过水平手势：松手后短窗口内抑制可能紧随其后的合成 click
        this.suppressClickUntil = Date.now() + SUPPRESS_CLICK_MS;

        const rawDx = drag.lastX - drag.startX;
        const firstSample = drag.samples[0] ?? {x: drag.startX, t: drag.startTime};
        const recentDx = drag.lastX - firstSample.x;
        const recentDt = Math.max(1, drag.lastTime - firstSample.t);
        const totalDt = Math.max(1, drag.lastTime - drag.startTime);
        const sameDirection = recentDx === 0 || Math.sign(recentDx) === Math.sign(rawDx);
        const recentVelocity = sameDirection ? Math.abs(recentDx) / recentDt : 0;
        const averageVelocity = sameDirection ? Math.abs(rawDx) / totalDt : 0;
        const velocity = Math.max(recentVelocity, averageVelocity);
        const distanceThreshold = Math.min(drag.width * COMMIT_DISTANCE_RATIO, COMMIT_DISTANCE_CAP);
        const passedDistance = Math.abs(rawDx) >= distanceThreshold;
        const passedFlick = Math.abs(rawDx) >= FLICK_MIN_DISTANCE && velocity >= FLICK_MIN_VELOCITY;
        const shouldCommit = !cancelled && Boolean(drag.adjacentId) && (passedDistance || passedFlick);

        if (drag.reducedMotion) {
            if (shouldCommit && drag.adjacentId) {
                this.host.activateTab(drag.adjacentId);
                this.alignScrollAfterCommit(drag.scrollContainer, drag.stickyThreshold);
                log.info("switched tab via swipe", {
                    from: drag.currentId,
                    to: drag.adjacentId,
                    reducedMotion: true,
                });
            }
            return;
        }

        if (!drag.staged) {
            return;
        }
        if (shouldCommit && drag.adjacentPane && drag.adjacentId) {
            this.startSettle(drag, true);
        } else {
            this.startSettle(drag, false);
        }
    }

    private canSwipe(): boolean {
        return isMobileFrontend() && isMobileNewTabBarEnabled() && !isFlatLayout() && !this.host.isSearchActive();
    }

    /** 按滑动方向与书写方向（LTR / RTL）解析相邻分类页签 id。 */
    private resolveAdjacentTabId(drag: DragState, visualDir: -1 | 0 | 1): string | undefined {
        if (visualDir === 0) {
            return undefined;
        }
        const indexDelta = drag.rtl ? -visualDir : visualDir;
        const nextIndex = drag.currentIndex + indexDelta;
        return drag.tabIds[nextIndex];
    }

    /** 进入双页拖动舞台：锁定水平裁剪、关闭滚动锚定并给当前页开启合成层提示。 */
    private ensureStaged(drag: DragState): void {
        if (drag.staged) {
            return;
        }
        drag.staged = true;
        if (drag.scrollContainer) {
            drag.scrollContainer.style.overflowAnchor = "none";
        }
        drag.panes.classList.add(PANES_SWIPING_CLASS);
        drag.currentPane.classList.add(VIEW_SWIPE_ACTIVE_CLASS);
    }

    /**
     * 切换或卸载跟手拖动的相邻页签（用户在一次拖动中反向划过原点时无缝替换）。
     * 同时把 `panes` 的 `minHeight` 临时撑开到足以容纳相邻页的高度，避免从少内容页滑向
     * 多内容页时因 `overflow-x: hidden` 连带裁剪掉相邻页下半部分。
     */
    private syncAdjacentPane(drag: DragState, targetId: string | undefined): void {
        if (drag.adjacentId === targetId) {
            return;
        }
        if (drag.adjacentPane) {
            drag.adjacentPane.classList.remove(VIEW_SWIPE_ADJACENT_CLASS, VIEW_SWIPE_SETTLING_CLASS);
            drag.adjacentPane.classList.add("fn__none");
            drag.adjacentPane.style.transform = "";
            drag.adjacentPane.style.top = "";
            drag.adjacentPane = undefined;
        }
        drag.adjacentId = targetId;
        if (!targetId) {
            drag.panes.style.minHeight = "";
            return;
        }
        const pane = drag.panes.querySelector<HTMLElement>(`[data-ss-tab-panel="${targetId}"]`);
        if (!pane) {
            drag.adjacentId = undefined;
            drag.panes.style.minHeight = "";
            return;
        }
        pane.classList.remove("fn__none");
        pane.classList.add(VIEW_SWIPE_ADJACENT_CLASS);
        pane.style.top = `${drag.stickyOffset}px`;
        drag.adjacentPane = pane;
        const currentHeight = measureHeight(drag.currentPane);
        const adjacentHeight = measureHeight(pane);
        const neededHeight = Math.max(currentHeight, drag.stickyOffset + adjacentHeight);
        drag.panes.style.minHeight = neededHeight > 0 ? `${neededHeight}px` : "";
    }

    /** 播放松手后的平推切页或回弹过渡动画，结束后交由 `finishSettle` 清理舞台。 */
    private startSettle(drag: DragState, committed: boolean): void {
        const {panes, currentPane, adjacentPane, width, visualDir} = drag;
        if (committed && drag.adjacentId) {
            this.host.commitSwipeTab(drag.adjacentId);
        }

        const targetCurrentOffset = committed && adjacentPane ? -visualDir * width : 0;
        const settle: SettleState = {
            panes,
            currentPane,
            adjacentPane,
            committed,
            fromId: drag.currentId,
            targetId: committed ? drag.adjacentId : undefined,
            scrollContainer: drag.scrollContainer,
            previousOverflowAnchor: drag.previousOverflowAnchor,
            stickyThreshold: drag.stickyThreshold,
            onTransitionEnd: (event: TransitionEvent): void => {
                if (event.target !== currentPane || event.propertyName !== "transform") {
                    return;
                }
                this.finishSettle(settle);
            },
        };
        this.settle = settle;

        // 松手时已紧贴终点（例如拖满整屏宽）：值无变化不会派发 transitionend，直接落位
        if (Math.abs(targetCurrentOffset - drag.offset) < 0.5) {
            this.finishSettle(settle);
            return;
        }

        const remainingRatio = Math.min(1, Math.abs(targetCurrentOffset - drag.offset) / Math.max(1, width));
        const durationMs = Math.round(SWIPE_SETTLE_MIN_MS + remainingRatio * SWIPE_SETTLE_SPAN_MS);

        currentPane.classList.add(VIEW_SWIPE_SETTLING_CLASS);
        currentPane.style.transitionDuration = `${durationMs}ms`;
        if (adjacentPane) {
            adjacentPane.classList.add(VIEW_SWIPE_SETTLING_CLASS);
            adjacentPane.style.transitionDuration = `${durationMs}ms`;
        }
        // 强制一次回流，确保浏览器以松手时的 transform 作为过渡起点
        void panes.offsetWidth;

        if (committed && adjacentPane) {
            currentPane.style.transform = `translate3d(${targetCurrentOffset}px, 0, 0)`;
            adjacentPane.style.transform = "translate3d(0, 0, 0)";
        } else {
            currentPane.style.transform = "translate3d(0, 0, 0)";
            if (adjacentPane) {
                adjacentPane.style.transform = `translate3d(${visualDir * width}px, 0, 0)`;
            }
        }

        currentPane.addEventListener("transitionend", settle.onTransitionEnd);
        const view = panes.ownerDocument.defaultView;
        if (view && typeof view.setTimeout === "function") {
            settle.view = view;
            settle.timer = view.setTimeout(
                () => this.finishSettle(settle),
                durationMs + SWIPE_SETTLE_FALLBACK_PADDING_MS,
            );
        }
    }

    /** 过渡结束或被打断时清理所有临时样式并完成最终页签落位。 */
    private finishSettle(settle: SettleState): void {
        if (this.settle !== settle) {
            return;
        }
        this.settle = undefined;
        settle.currentPane.removeEventListener("transitionend", settle.onTransitionEnd);
        if (settle.timer !== undefined) {
            settle.view?.clearTimeout(settle.timer);
            settle.timer = undefined;
        }
        settle.panes.classList.remove(PANES_SWIPING_CLASS);
        settle.panes.style.minHeight = "";
        settle.currentPane.classList.remove(VIEW_SWIPE_ACTIVE_CLASS, VIEW_SWIPE_SETTLING_CLASS);
        settle.currentPane.style.transform = "";
        settle.currentPane.style.transitionDuration = "";

        if (settle.adjacentPane) {
            settle.adjacentPane.classList.remove(VIEW_SWIPE_ADJACENT_CLASS, VIEW_SWIPE_SETTLING_CLASS);
            settle.adjacentPane.style.transform = "";
            settle.adjacentPane.style.transitionDuration = "";
            settle.adjacentPane.style.top = "";
        }

        if (settle.committed && settle.adjacentPane && settle.targetId) {
            settle.currentPane.classList.add("fn__none");
            settle.adjacentPane.classList.remove("fn__none");
            this.alignScrollAfterCommit(settle.scrollContainer, settle.stickyThreshold);
            log.info("switched tab via swipe", {from: settle.fromId, to: settle.targetId});
        } else if (settle.adjacentPane) {
            settle.adjacentPane.classList.add("fn__none");
        }
        if (settle.scrollContainer) {
            settle.scrollContainer.style.overflowAnchor = settle.previousOverflowAnchor;
        }
    }

    /** 拖动中途被异常打断（多指、关开关、关面板、进搜索等）时立即恢复 DOM。 */
    private cleanupDrag(drag: DragState): void {
        if (drag.staged) {
            drag.panes.classList.remove(PANES_SWIPING_CLASS);
            drag.panes.style.minHeight = "";
            drag.currentPane.classList.remove(VIEW_SWIPE_ACTIVE_CLASS, VIEW_SWIPE_SETTLING_CLASS);
            drag.currentPane.style.transform = "";
            if (drag.scrollContainer) {
                drag.scrollContainer.style.overflowAnchor = drag.previousOverflowAnchor;
            }
        }
        if (drag.adjacentPane) {
            drag.adjacentPane.classList.remove(VIEW_SWIPE_ADJACENT_CLASS, VIEW_SWIPE_SETTLING_CLASS);
            drag.adjacentPane.classList.add("fn__none");
            drag.adjacentPane.style.transform = "";
            drag.adjacentPane.style.top = "";
            drag.adjacentPane = undefined;
        }
    }

    /**
     * 仅在用户先前已滚过顶部搜索框（页签栏处于吸顶态）时，将新页签复位到吸顶临界点，
     * 让首行紧贴页签栏下沿且避免搜索框来回跳动；未滚过搜索框时完全保持当前滚动位置。
     */
    private alignScrollAfterCommit(scrollContainer: HTMLElement | null, stickyThreshold: number): void {
        if (!scrollContainer) {
            return;
        }
        if (scrollContainer.scrollTop > stickyThreshold) {
            scrollContainer.scrollTop = stickyThreshold;
        }
    }
}
