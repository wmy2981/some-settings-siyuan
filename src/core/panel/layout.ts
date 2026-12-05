/**
 * 设置面板的布局：桌面端弹窗 / 独立设置窗口的宽度与内边距，移动端底部抽屉的内边距，
 * 以及桌面端的视口轮询。
 *
 * 对话框元素由宿主建，这里只往它身上写行内样式，不碰面板内容。每次打开面板拿到新的
 * 对话框后调用，关面板时 `stopViewportWatch()` 收掉轮询。
 */
/** 窄屏阈值，与内核折行 .config-item 的断点一致。 */
const NARROW_WIDTH = 750;
/** 窄屏时视口两侧各留的空白。 */
const NARROW_GUTTER = 24;
/** 面板的最小可用宽度，比这更窄排版就没意义了。 */
const MIN_PANEL_WIDTH = 280;
/** 宽屏下的面板宽度上限。桌面端是「侧栏 + 内容」两栏，侧栏那 220px 直接吃掉行宽，
 *  所以上限比单栏的移动端放宽一档（内核自己的设置弹窗也是这样，上限 900px）。 */
const MAX_DESKTOP_PANEL_WIDTH = 900;

/** 取布局视口宽度。移动端的 vw 与 innerWidth 在个别内核上会不一致，用 clientWidth 更稳。 */
const viewportWidth = (): number => document.documentElement.clientWidth || window.innerWidth || 0;

/** 视口变化轮询间隔。 */
const VIEWPORT_POLL_MS = 250;

/** 面板布局需要的东西：宿主建的对话框元素（没打开时为 `undefined`）。 */
export interface PanelLayoutHost {
    readonly root: HTMLElement | undefined;
}

export class PanelLayout {
    private viewportTimer?: number;

    constructor(private readonly host: PanelLayoutHost) {}

    /**
     * 桌面端布局。
     *
     * 独立设置窗口（宿主给 `.b3-dialog` 加了 `--window`，容器被铺成 100%）只处理内边距：
     * 那里的宽高由宿主决定，插件再写定值只会让面板缩在窗口一角。
     * 普通弹窗才自己量视口定宽度，见 `applyPanelWidth()`。
     */
    applyDesktopLayout(): void {
        const root = this.host.root;
        if (!root) {
            return;
        }
        // 内边距不能交给媒体查询：它挂在容器类作用下，类一旦没挂上就整段落空
        // （实测真机就是这样，padding 一直是内核的 16px 24px）。这里直接写行内样式。
        //
        // 内容区取 0 内边距、不滚动：页签结构自己撑满这块地方，
        // 滚动交给每一页（`.some-settings-panel__view`），页签栏才不会被一起滚走。
        const content = root.querySelector<HTMLElement>(".b3-dialog__content");
        if (content) {
            content.style.padding = "0";
            content.style.overflow = "hidden";
        }
        if (root.querySelector(".b3-dialog--window")) {
            return;
        }
        this.applyPanelWidth();
        this.watchViewport();
    }

    /**
     * 按当前视口把面板宽度写成容器上的行内样式（唯一可信的宽度来源）。
     * 只在桌面端的普通弹窗里用：移动端是宿主的底部抽屉，宽度 100vw 由宿主写死；
     * 独立设置窗口由宿主铺满整个窗口。
     *
     * 面板宽度必须由插件自己定，不能交给 CSS：`Dialog` 把宽度写成容器上的行内样式，
     * 而内核给 `.b3-dialog__container` 设了 `flex-shrink: 0`。行内宽度 + 不收缩，
     * 只要视口窄于这个宽度，容器就整块溢出屏幕：一侧被裁掉、另一侧贴边；
     * 容器里空间不足又让标题挤成竖排、连 "ms" 都被 `.b3-dialog__content` 的
     * `word-break: break-all` 从中间断成两行。之前两次都靠 CSS（作用域类 + 媒体查询）
     * 纠正，真机上都不生效 —— 直接量视口写行内样式，优先级最高。
     *
     * 同时把量到的事实挂到容器属性上：判断「修没修上」只要长按 →「检查元素」，
     * 不必依赖控制台。
     */
    private applyPanelWidth(): void {
        const container = this.host.root?.querySelector<HTMLElement>(".b3-dialog__container");
        if (!container) {
            return;
        }
        const viewport = viewportWidth();
        const narrow = viewport <= NARROW_WIDTH;
        const width = Math.max(
            Math.min(narrow ? viewport - NARROW_GUTTER : viewport - 48, MAX_DESKTOP_PANEL_WIDTH),
            MIN_PANEL_WIDTH,
        );
        container.style.width = `${width}px`;
        container.style.maxWidth = `${width}px`;
        container.style.minWidth = "0";

        container.dataset.ssViewport = String(viewport);
        container.dataset.ssWidth = String(width);
        container.dataset.ssNarrow = String(narrow);
    }

    /**
     * 移动端（宿主把 `Setting` 渲染成底部抽屉）的布局。
     *
     * 抽屉高度由宿主按**内容的自然高度**量出来，再按可视视口裁限（拖动还能改），
     * 所以这里**不能**给容器写行内宽度和高度：写死高度要么一打开就空出一截，
     * 要么把内容裁掉。面板按内容自然排版（见 `PANEL_CSS` 里 `--mobile` 那一段），
     * 整块由宿主的内容区滚动，页签栏吸顶。
     */
    applySheetLayout(): void {
        const content = this.host.root?.querySelector<HTMLElement>(".b3-dialog__content");
        if (content) {
            // 内容区取 0 内边距，行自己的内边距由面板给；滚动仍交给宿主的内容区。
            content.style.padding = "0";
            content.style.overflow = "auto";
        }
    }

    /**
     * 面板宽度是按视口算出来的定值，改窗口大小后必须重算（桌面端专用）。
     * 用轮询而不是 resize 事件：桌面窗口的最大化 / 还原在个别内核上只改布局视口、
     * 不派发（或延迟派发）resize，轮询更可靠；250ms 只为改一个字符串。
     */
    private watchViewport(): void {
        if (this.viewportTimer !== undefined) {
            return;
        }
        let last = viewportWidth();
        this.viewportTimer = window.setInterval(() => {
            // 对话框已经不在页面里（宿主收掉了它、页面正在拆除）就没有量视口的必要：
            // 继续轮询只会在没有 document 的环境里抛错，也白留一个定时器。
            if (!this.host.root || !this.host.root.isConnected) {
                this.stopViewportWatch();
                return;
            }
            const current = viewportWidth();
            if (Math.abs(current - last) >= 1) {
                last = current;
                this.applyPanelWidth();
            }
        }, VIEWPORT_POLL_MS);
    }

    stopViewportWatch(): void {
        if (this.viewportTimer === undefined) {
            return;
        }
        window.clearInterval(this.viewportTimer);
        this.viewportTimer = undefined;
    }
}
