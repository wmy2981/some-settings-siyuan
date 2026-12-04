/**
 * 缩放手势的判定规则（纯函数，可单测）。
 *
 * 「一次手势」的定义：相邻两次 wheel 事件间隔不超过 `gap` 就算同一次。一次手势算不算缩放，
 * 只看它的**第一个**事件上有没有修饰键 —— 之后才按下修饰键的不算（见 index.ts 的说明）。
 */
export const MIN_FONT_SIZE = 9;
export const MAX_FONT_SIZE = 72;

/** 相邻两次 wheel 事件间隔超过它就视为新的一次手势。 */
export const GESTURE_GAP_MS = 400;

/** 像素单位的滚动量多少算一步；鼠标滚轮一格通常是 100–120px，触摸板按这个累计。 */
export const STEP_PIXELS = 100;
/** 行单位的滚动量（Firefox 的滚轮）几行算一步；一格通常是 3 行。 */
export const STEP_LINES = 3;

export interface WheelSample {
    deltaX: number;
    deltaY: number;
    /** 事件的 `deltaMode`：0 像素、1 行、2 页。 */
    deltaMode: number;
    ctrlKey: boolean;
    metaKey: boolean;
    /** 指针是否落在编辑器正文区（`.protyle-content`，不含列表脑图）里。 */
    inEditor: boolean;
}

export interface GestureOptions {
    now?: () => number;
    gap?: number;
    isMac: boolean;
}

/** 宿主在 macOS 上用的是 ⌘，其它平台用 Ctrl，与思源自己的快捷键约定一致。 */
export const isMacPlatform = (platform: string): boolean => /Mac|iPhone|iPad|iPod/.test(platform);

export const clampFontSize = (size: number): number =>
    Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(size)));

const stepThreshold = (deltaMode: number): number => (deltaMode === 1 ? STEP_LINES : deltaMode === 2 ? 1 : STEP_PIXELS);

/** 一次 wheel 事件的判定结果。 */
export interface WheelDecision {
    /** 这一步的方向：1 放大、-1 缩小、0 还没凑够一步或不算缩放。 */
    step: -1 | 0 | 1;
    /**
     * 这一事件是否属于缩放手势（应当吃掉：`preventDefault` + `stopPropagation`）。
     * 触摸板按住修饰键一次会连发几十个没凑够一步的小事件，浏览器对每一个都会做页面缩放，
     * 所以只要手势成立、指针在正文里、以纵向为主就得吃掉，与凑没凑够一步无关。
     */
    consume: boolean;
}

/**
 * 建一个手势判定器。每次 wheel 事件喂一个样本，返回这一步的方向与是否要吃掉事件。
 *
 * 滚动量按单位累计，凑够一步才记一步：触摸板一次 Ctrl + 滚动会连发几十个小delta 的事件，
 * 不累计的话一秒就能从最小滚到最大。
 */
export const createWheelGesture = (options: GestureOptions): (sample: WheelSample) => WheelDecision => {
    const now = options.now ?? (() => Date.now());
    const gap = options.gap ?? GESTURE_GAP_MS;
    let lastAt = Number.NEGATIVE_INFINITY;
    let burstIsZoom = false;
    let pending = 0;

    const keep = (step: -1 | 0 | 1): WheelDecision => ({step, consume: true});
    const pass = (): WheelDecision => ({step: 0, consume: false});

    return (sample: WheelSample): WheelDecision => {
        const modifier = options.isMac ? sample.metaKey : sample.ctrlKey;
        const at = now();
        if (at - lastAt > gap) {
            // 新的一次手势：算不算缩放由第一个事件上有没有修饰键决定
            burstIsZoom = modifier;
            pending = 0;
        }
        lastAt = at;
        if (!modifier) {
            // 手势开始前没按修饰键，或者中途松开了修饰键：这次手势到此为止，
            // 剩下的滚动（多是惯性）即使再带上修饰键也不算
            burstIsZoom = false;
            pending = 0;
            return pass();
        }
        if (!burstIsZoom || !sample.inEditor || Math.abs(sample.deltaY) <= Math.abs(sample.deltaX)) {
            return pass();
        }
        // 方向反了就从头累计，别把两个方向的量抵掉
        if (pending !== 0 && Math.sign(pending) !== Math.sign(sample.deltaY)) {
            pending = 0;
        }
        pending += sample.deltaY;
        const threshold = stepThreshold(sample.deltaMode);
        if (Math.abs(pending) < threshold) {
            return keep(0);
        }
        pending += sample.deltaY < 0 ? threshold : -threshold;
        // 向上滚放大，与浏览器和思源自己的快捷键一致
        return keep(sample.deltaY < 0 ? 1 : -1);
    };
};
