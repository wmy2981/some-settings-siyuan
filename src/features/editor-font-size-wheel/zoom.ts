/**
 * Ctrl + 滚轮调整编辑器字号的实现。
 *
 * 一条挂在 `document` 捕获阶段、`passive: false` 的 wheel 监听：命中缩放手势就
 * `preventDefault`（浏览器里 Ctrl + 滚轮是页面缩放，不能让它和字号缩放一起发生；触摸板
 * 一次手势里没凑够一步的小事件同样要吃掉），然后调宿主自己导出的 `setEditorFontSize`：
 * 样式、代码块行号、标题编号的刷新和落盘都由它走原生的路（设置面板拖滑块、快捷键调字号
 * 用的是同一个函数），这里不另写一份。
 */
import {setEditorFontSize} from "siyuan";
import type {
    FeatureHost,
    FeatureInstance,
} from "../../core/types";
import {
    clampFontSize,
    createWheelGesture,
    GESTURE_GAP_MS,
    isMacPlatform,
} from "./policy";

const EDITOR_REGION = ".protyle-content";
/** 列表脑图在正文区里，它自己也要 Ctrl + 滚轮缩放，不能抢。 */
const MINDMAP_REGION = ".mindmap-view";

const currentSize = (): number => Number(window.siyuan.config.editor?.fontSize);

export const mountEditorFontSizeWheel = (host: FeatureHost): FeatureInstance => {
    const isMac = isMacPlatform(navigator.platform ?? "");
    const gesture = createWheelGesture({isMac});
    let logTimer: number | undefined;
    /** 这一次手势改了几步、从多少开始；手势停下时记一行日志。 */
    let steps = 0;
    let startSize = 0;

    const scheduleLog = (): void => {
        window.clearTimeout(logTimer);
        logTimer = window.setTimeout(() => {
            logTimer = undefined;
            if (steps > 0) {
                host.log.info(`font size ${startSize} -> ${currentSize()} (${steps} step(s))`);
                steps = 0;
            }
        }, GESTURE_GAP_MS);
    };

    host.log.info(`mounted (modifier ${isMac ? "Cmd" : "Ctrl"})`);
    const onWheel = (event: WheelEvent): void => {
        const target = event.target;
        const element = target instanceof Element ? target : null;
        const {step, consume} = gesture({
            deltaX: event.deltaX,
            deltaY: event.deltaY,
            deltaMode: event.deltaMode,
            ctrlKey: event.ctrlKey,
            metaKey: event.metaKey,
            inEditor: element !== null && element.closest(EDITOR_REGION) !== null &&
                element.closest(MINDMAP_REGION) === null,
        });
        if (!consume) {
            return;
        }
        // 触摸板一次手势里的每个小事件浏览器都会做页面缩放，没凑够一步的那些也得吃掉
        event.preventDefault();
        event.stopPropagation();
        if (step === 0) {
            return;
        }
        // 只读模式下宿主自己会拒绝改字号；事件已经吃掉，这里直接收手
        if (window.siyuan.config.readonly) {
            return;
        }
        const size = currentSize();
        const next = clampFontSize(size + step);
        // 到头了或拿不到当前字号：事件照样吃掉，省得浏览器接着做页面缩放
        if (!Number.isFinite(size) || next === size) {
            return;
        }
        if (steps === 0) {
            startSize = size;
        }
        steps += 1;
        // notify 让宿主用它自己的提示条报当前字号（带重置按钮，同一条不堆叠）
        setEditorFontSize(next, {notify: true});
        scheduleLog();
    };

    document.addEventListener("wheel", onWheel, {capture: true, passive: false});
    return {
        destroy: () => {
            document.removeEventListener("wheel", onWheel, true);
            window.clearTimeout(logTimer);
        },
    };
};
