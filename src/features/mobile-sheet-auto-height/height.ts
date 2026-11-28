/**
 * 让移动端底部抽屉的高度回到「按内容自适应」。
 *
 * 宿主把面板高度算成 `min(可用高度, 完整视口高 / 2)` 并写成**内联**样式，CSS 追不上，
 * 所以这里逐个面板观察它的 `style`：宿主一重算（内容变化、键盘起落、旋转、抓手拖动），
 * 就把高度改回 `auto`，并按 3.8.11 的规则把上限放到「完整视口高的 56%」。
 *
 * 当内容在 `auto` 下已经顶到上限时，再把 `height` 写回确定的像素值 `cap`：
 * 保留 `height: auto` 会让 `.b3-dialog__body` 的高度变成不确定值，使 `.b3-dialog__content`
 * 的 `flex: 1`（`flex-basis: 0%`）退化为按内容固有高度分配，连带把 `flex-shrink: 1`
 * 的底部操作栏 `.mobile-sheet-action-bar` 挤扁。
 *
 * 三条边界不能碰：
 * - 用户已经把抓手拖到全屏（宿主把上限放到了可用高度）时，高度归用户所有，保持原样；
 * - 抽屉正在关闭（`data-dialog-closing`）时宿主已经冻结了高度，再改会让退出动画重排；
 * - OCR 抽屉（包含 `.image-ocr`）保持宿主原本的半屏高度，避免 56% 上限把预览图撑出来。
 */
import type {
    FeatureHost,
    FeatureInstance,
} from "../../core/types";

/** 宿主给抽屉面板加的类：底部对话框与独立进度面板都带它。 */
const SHEET_SELECTOR = ".mobile-sheet-panel";
/** 面板外层：宿主在它身上写 top / bottom / 高度，并承担安全区的内边距。 */
const OVERLAY_SELECTOR = ".mobile-sheet-layout";
/** OCR 抽屉内容区：跳过自适应与 56% 封顶，完全交还宿主。 */
const OCR_CONTENT_SELECTOR = ".image-ocr";
/** 3.8.11 及以前的标准上限：完整视口高的 56%。 */
const STANDARD_RATIO = 0.56;
const RESCAN_INTERVAL_MS = 2000;

interface MobileSize {
    isLandscape?: boolean;
    landscape?: {height1?: number;};
    portrait?: {height1?: number;};
}

interface SheetWatcher {
    style: MutationObserver;
    resize?: ResizeObserver;
}

/**
 * 完整视口高度。
 *
 * 软键盘弹起时安卓会压缩 `innerHeight`，宿主用当前方向记录的高度兜底，
 * 这里取同一份值，封顶才不会在键盘弹起期间突然变小。
 */
const fullHeight = (): number => {
    const size = (window.siyuan as unknown as {mobile?: {size?: MobileSize;};})?.mobile?.size;
    const direction = size?.isLandscape ? size.landscape : size?.portrait;
    const recorded = Number(direction?.height1);
    return Math.max(window.innerHeight, Number.isFinite(recorded) ? recorded : 0);
};

/** 面板可用的高度：外层高度减去上下安全区，与宿主的算法一致。 */
const availableHeight = (overlay: HTMLElement): number => {
    const style = getComputedStyle(overlay);
    const padding = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
    return Math.max(0, overlay.getBoundingClientRect().height - padding);
};

/** 抽屉是否被用户拖到了全屏：宿主此时把上限放到了可用高度。 */
const isExpanded = (hostMaxHeight: number, available: number, full: number): boolean =>
    Number.isFinite(hostMaxHeight) && hostMaxHeight >= available - 1 && available > full / 2 + 1;

const isClosing = (sheet: HTMLElement): boolean => Boolean(sheet.closest('[data-dialog-closing="true"]'));

const isOcrSheet = (sheet: HTMLElement): boolean => Boolean(sheet.querySelector(OCR_CONTENT_SELECTOR));

/** 内容在 `height: auto` 下是否已经顶到上限。 */
const hitsCap = (sheet: HTMLElement, capPx: number): boolean =>
    capPx > 0 && (sheet.scrollHeight >= capPx || sheet.getBoundingClientRect().height >= capPx - 1);

/** 内联高度与上限的快照，用来判断宿主是否真的重算过。 */
const signatureOf = (sheet: HTMLElement): string => `${sheet.style.height}|${sheet.style.maxHeight}`;

export const mountMobileSheetAutoHeight = (host: FeatureHost): FeatureInstance => {
    const watchers = new Map<HTMLElement, SheetWatcher>();
    const seen = new WeakMap<HTMLElement, string>();
    const skipped = new WeakSet<HTMLElement>();

    const fix = (sheet: HTMLElement, force = false) => {
        if (!sheet.isConnected || isClosing(sheet) || isOcrSheet(sheet)) {
            return;
        }
        // 抓手拖动只改 transform / transition，值没变就不必量尺寸
        if (!force && seen.get(sheet) === signatureOf(sheet)) {
            return;
        }
        const overlay = sheet.closest<HTMLElement>(OVERLAY_SELECTOR);
        if (!overlay) {
            return;
        }
        const full = fullHeight();
        const available = availableHeight(overlay);
        if (isExpanded(Number.parseFloat(sheet.style.maxHeight), available, full)) {
            seen.set(sheet, signatureOf(sheet));
            host.log.info(`kept the expanded height of a sheet (${Math.round(available)}px available)`);
            return;
        }
        const capPx = Math.round(Math.min(available, full * STANDARD_RATIO));
        const cap = `${capPx}px`;
        if (sheet.style.maxHeight !== cap) {
            sheet.style.maxHeight = cap;
        }
        if (sheet.style.height !== "auto") {
            sheet.style.height = "auto";
        }
        if (hitsCap(sheet, capPx)) {
            sheet.style.height = cap;
        }
        seen.set(sheet, signatureOf(sheet));
    };

    const disconnect = (watcher: SheetWatcher) => {
        watcher.style.disconnect();
        watcher.resize?.disconnect();
    };

    const track = (sheet: HTMLElement) => {
        if (watchers.has(sheet)) {
            return;
        }
        if (isOcrSheet(sheet)) {
            if (!skipped.has(sheet)) {
                skipped.add(sheet);
                host.log.info("skipped an OCR sheet");
            }
            return;
        }
        const style = new MutationObserver(() => fix(sheet));
        style.observe(sheet, {attributes: true, attributeFilter: ["style"]});
        const resize = typeof ResizeObserver === "undefined" ?
            undefined :
            new ResizeObserver(() => {
                // 仅在当前仍为 auto 时复检：异步内容（如图片加载完）把抽屉撑到上限后补锁为定高
                if (!sheet.isConnected || isClosing(sheet) || isOcrSheet(sheet) || sheet.style.height !== "auto") {
                    return;
                }
                const before = sheet.style.height;
                fix(sheet, true);
                if (sheet.style.height !== before) {
                    host.log.info(`locked a capped sheet to definite height (${sheet.style.height})`);
                }
            });
        resize?.observe(sheet);
        watchers.set(sheet, {style, resize});
        fix(sheet);
        host.log.info(
            `fitted a sheet to its content (height ${sheet.style.height}, max-height ${sheet.style.maxHeight})`,
        );
    };

    const scan = () => {
        watchers.forEach((watcher, sheet) => {
            if (sheet.isConnected) {
                return;
            }
            disconnect(watcher);
            watchers.delete(sheet);
        });
        document.querySelectorAll<HTMLElement>(SHEET_SELECTOR).forEach(track);
    };

    const discover = new MutationObserver((records) => {
        records.forEach((record) => {
            record.addedNodes.forEach((node) => {
                if (!(node instanceof HTMLElement)) {
                    return;
                }
                if (node.matches(SHEET_SELECTOR)) {
                    track(node);
                    return;
                }
                node.querySelectorAll<HTMLElement>(SHEET_SELECTOR).forEach(track);
            });
        });
    });

    scan();
    discover.observe(document.body, {childList: true});
    const timer = window.setInterval(scan, RESCAN_INTERVAL_MS);
    host.log.info("mounted: mobile drawers follow their content again");

    return {
        destroy: () => {
            const fitted = watchers.size;
            window.clearInterval(timer);
            discover.disconnect();
            watchers.forEach(disconnect);
            watchers.clear();
            host.log.info(`unmounted: stopped fitting ${fitted} sheet(s)`);
        },
    };
};
