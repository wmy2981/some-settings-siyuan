/**
 * Ctrl + 滚轮调整编辑器字号。
 *
 * 守三件事：
 * 1. **手势判定**：只有手势的第一个事件就带着修饰键才算缩放；普通滚动中途按 Ctrl
 *    （惯性滚动）不能被吃掉；修饰键中途松开也停；滚动量凑够一步才记一步，但手势里的
 *    每个事件（触摸板没凑够一步的小事件也在内）都要吃掉，不能漏给浏览器做页面缩放。
 * 2. **走宿主自己的函数**：命中后调宿主导出的 `setEditorFontSize`，样式、行号、落盘都由
 *    它负责；这里不另写一份，也不自己发请求。
 * 3. **吃掉事件但守边界**：命中就 preventDefault（浏览器页面缩放不能一起发生），只读模式、
 *    上下限、列表脑图里都不改字号；卸载后监听拆干净。
 */
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import type {FeatureHost} from "../../src/core/types";
import definition from "../../src/features/editor-font-size-wheel";
import {
    clampFontSize,
    createWheelGesture,
    GESTURE_GAP_MS,
    isMacPlatform,
    MAX_FONT_SIZE,
    MIN_FONT_SIZE,
    type WheelDecision,
    type WheelSample,
} from "../../src/features/editor-font-size-wheel/policy";
import {mountEditorFontSizeWheel} from "../../src/features/editor-font-size-wheel/zoom";
import {
    mountFeature,
    noopLogger,
} from "../helpers/feature-host";
import {mockState} from "../mocks/siyuan";

interface SiyuanWithEditor {
    config: {
        editor: {fontSize: number;};
        readonly: boolean;
    };
}

/** 只看判定结果的步数（放大 1 / 缩小 -1 / 没凑够或不算 0）。 */
const stepOf = (decision: WheelDecision): number => decision.step;

/** 鼠标滚轮一格的典型样本：像素单位、向上 100。 */
const sample = (patch: Partial<WheelSample> = {}): WheelSample => ({
    deltaX: 0,
    deltaY: -100,
    deltaMode: 0,
    ctrlKey: true,
    metaKey: false,
    inEditor: true,
    ...patch,
});

const setEditorConf = (fontSize: number): void => {
    (window.siyuan as unknown as SiyuanWithEditor).config.editor = {fontSize};
};

const sizeNow = (): number => (window.siyuan as unknown as SiyuanWithEditor).config.editor?.fontSize;

/** 在正文区里派发一次 wheel，返回「默认行为是否被取消」。 */
const wheel = (init: WheelEventInit & {inside?: boolean; mindmap?: boolean;} = {}): boolean => {
    const region = document.createElement("div");
    region.className = "protyle-content";
    const inner = document.createElement("div");
    if (init.mindmap) {
        inner.className = "mindmap-view";
    }
    region.append(inner);
    document.body.append(region);
    const target = init.inside === false ? document.body : inner;
    const event = new WheelEvent("wheel", {
        cancelable: true,
        bubbles: true,
        deltaX: 0,
        deltaY: -100,
        deltaMode: 0,
        ctrlKey: true,
        ...init,
    });
    const cancelled = !target.dispatchEvent(event);
    region.remove();
    return cancelled;
};

describe("ctrl + wheel changes the editor font size", () => {
    const mounted: {dispose: () => void;}[] = [];

    const mount = () => {
        const harness = mountFeature(definition);
        mounted.push(harness);
        return harness;
    };

    beforeEach(() => {
        vi.useFakeTimers();
        setEditorConf(16);
    });

    afterEach(() => {
        mounted.splice(0).forEach((harness) => harness.dispose());
        vi.useRealTimers();
    });

    it("declaration: the category is appearance, desktop only, and the switch defaults to off", () => {
        expect(definition.category).toEqual(["appearance"]);
        expect(definition.frontends).toEqual(["desktop"]);
        expect(definition.minAppVersion).toBeUndefined();
        expect(definition.settings).toEqual([
            {kind: "switch", key: "enabled", title: "common.enabled", default: false},
        ]);
    });

    it("helpers: clamp range and mac detection", () => {
        expect(clampFontSize(MIN_FONT_SIZE - 5)).toBe(MIN_FONT_SIZE);
        expect(clampFontSize(MAX_FONT_SIZE + 5)).toBe(MAX_FONT_SIZE);
        expect(clampFontSize(17.4)).toBe(17);
        expect(isMacPlatform("MacIntel")).toBe(true);
        expect(isMacPlatform("Linux x86_64")).toBe(false);
    });

    it("gesture: a burst that starts with ctrl zooms, one that starts without it never does even if ctrl lands mid-way", () => {
        let at = 0;
        const gesture = createWheelGesture({isMac: false, now: () => at});

        expect(stepOf(gesture(sample({ctrlKey: false})))).toBe(0);
        at += 100;
        expect(stepOf(gesture(sample()))).toBe(0);

        at += 10_000;
        expect(stepOf(gesture(sample()))).toBe(1);
        at += 100;
        expect(stepOf(gesture(sample({deltaY: 100})))).toBe(-1);
        // 中途松开修饰键：这次手势到此为止，再按下也不算
        at += 100;
        expect(stepOf(gesture(sample({ctrlKey: false})))).toBe(0);
        at += 100;
        expect(stepOf(gesture(sample()))).toBe(0);
    });

    it("gesture: horizontal, zero, out-of-editor and mindmap samples are not consumed; mac uses cmd", () => {
        const at = 0;
        const gesture = createWheelGesture({isMac: false, now: () => at});
        expect(stepOf(gesture(sample({deltaX: 40})))).toBe(1);
        expect(stepOf(gesture(sample({deltaX: 120})))).toBe(0);
        expect(stepOf(gesture(sample({deltaY: 0, deltaX: 0})))).toBe(0);
        expect(stepOf(gesture(sample({inEditor: false})))).toBe(0);
        expect(stepOf(gesture(sample({ctrlKey: false, metaKey: true})))).toBe(0);

        const mac = createWheelGesture({isMac: true, now: () => at});
        expect(stepOf(mac(sample({ctrlKey: false, metaKey: true})))).toBe(1);
        expect(stepOf(mac(sample()))).toBe(0);
    });

    it("gesture: small deltas accumulate to a step per 100px (3 lines in line mode), and a direction change restarts the count", () => {
        const at = 0;
        const gesture = createWheelGesture({isMac: false, now: () => at});
        expect(stepOf(gesture(sample({deltaY: -30})))).toBe(0);
        expect(stepOf(gesture(sample({deltaY: -30})))).toBe(0);
        expect(stepOf(gesture(sample({deltaY: -40})))).toBe(1);
        // 方向反了：从头累计
        expect(stepOf(gesture(sample({deltaY: 80})))).toBe(0);
        expect(stepOf(gesture(sample({deltaY: 20})))).toBe(-1);
        // 行单位：3 行一步
        expect(stepOf(gesture(sample({deltaY: -1, deltaMode: 1})))).toBe(0);
        expect(stepOf(gesture(sample({deltaY: -2, deltaMode: 1})))).toBe(1);
        // 没凑够一步的小事件也要吃掉；手势不成立（修饰键没按）的才放行
        expect(gesture(sample({deltaY: -30}))).toEqual({step: 0, consume: true});
        expect(gesture(sample({ctrlKey: false}))).toEqual({step: 0, consume: false});
    });

    it("trackpad: sub-threshold deltas are consumed without a step, so page zoom never leaks", () => {
        mount();

        // 每一下都没凑够 100px：字号不动，但事件照样吃掉
        expect(wheel({deltaY: -20})).toBe(true);
        expect(wheel({deltaY: -30})).toBe(true);
        expect(sizeNow()).toBe(16);
        expect(mockState.fontSizes).toEqual([]);
        // 凑够一步才改字号
        expect(wheel({deltaY: -50})).toBe(true);
        expect(sizeNow()).toBe(17);
        expect(mockState.fontSizes).toEqual([{fontSize: 17, options: {notify: true}}]);
    });

    it("ctrl + wheel over the editor hands the next size to the host function and logs one line per gesture", () => {
        const harness = mount();

        expect(wheel({deltaY: -100})).toBe(true);
        expect(wheel({deltaY: -100})).toBe(true);
        expect(sizeNow()).toBe(18);
        expect(mockState.fontSizes).toEqual([
            {fontSize: 17, options: {notify: true}},
            {fontSize: 18, options: {notify: true}},
        ]);
        // 手势没停之前不记日志
        expect(harness.records.logs).toEqual([["mounted (modifier Ctrl)"]]);

        vi.advanceTimersByTime(GESTURE_GAP_MS);
        expect(harness.records.logs[1]).toEqual(["font size 16 -> 18 (2 step(s))"]);

        wheel({deltaY: 100});
        vi.advanceTimersByTime(GESTURE_GAP_MS);
        expect(harness.records.logs[2]).toEqual(["font size 18 -> 17 (1 step(s))"]);
    });

    it("plain wheel, wheel outside the editor and the mindmap are left alone", () => {
        mount();

        // 不吃掉：浏览器自己的页面缩放照常
        expect(wheel({inside: false})).toBe(false);
        expect(wheel({mindmap: true})).toBe(false);
        expect(wheel({ctrlKey: false})).toBe(false);
        expect(sizeNow()).toBe(16);
        expect(mockState.fontSizes).toEqual([]);
    });

    it("readonly mode swallows the gesture without touching the size", () => {
        mount();
        (window.siyuan as unknown as SiyuanWithEditor).config.readonly = true;

        expect(wheel({deltaY: -100})).toBe(true);
        expect(sizeNow()).toBe(16);
        expect(mockState.fontSizes).toEqual([]);
    });

    it("the size never leaves the 9-72 range and a missing editor config is a no-op", () => {
        mount();
        setEditorConf(MAX_FONT_SIZE);
        expect(wheel({deltaY: -100})).toBe(true);
        expect(sizeNow()).toBe(MAX_FONT_SIZE);
        setEditorConf(MIN_FONT_SIZE);
        expect(wheel({deltaY: 100})).toBe(true);
        expect(sizeNow()).toBe(MIN_FONT_SIZE);

        delete (window.siyuan as unknown as SiyuanWithEditor).config.editor;
        expect(wheel({deltaY: -100})).toBe(true);
        expect(mockState.fontSizes).toEqual([]);
    });

    it("dispose removes the listener", () => {
        const harness = mount();
        harness.dispose();

        vi.advanceTimersByTime(GESTURE_GAP_MS + 1);
        expect(wheel({deltaY: -100})).toBe(false);
        expect(sizeNow()).toBe(16);
    });

    it("mount registers one non-passive capture listener and logs the modifier", () => {
        const log = {...noopLogger, info: vi.fn()};
        const instance = mountEditorFontSizeWheel({log} as unknown as FeatureHost);
        expect(log.info).toHaveBeenCalledWith("mounted (modifier Ctrl)");

        // 监听若被标成 passive，preventDefault 会被浏览器忽略，这里就吃不掉事件
        expect(wheel({deltaY: -100})).toBe(true);

        instance.destroy?.();
        vi.advanceTimersByTime(GESTURE_GAP_MS + 1);
        expect(wheel({deltaY: -100})).toBe(false);
    });
});
