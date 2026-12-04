/**
 * `core/panel-mode.ts`：设置面板的布局模式标记。
 *
 * 它只是「当前用哪种布局」这一条模块级状态，外加一个订阅口；面板在渲染时读它、
 * 订阅它的变化当场重排。开关本身由 `settings-panel-layout` 功能承载（见那个功能的测试）。
 */
import {
    afterEach,
    describe,
    expect,
    it,
} from "vitest";
import {
    isFlatLayout,
    panelLayoutMode,
    setPanelLayoutMode,
    subscribePanelLayoutMode,
} from "../../src/core/panel-mode";

afterEach(() => setPanelLayoutMode("tabs"));

describe("panel layout mode", () => {
    it("defaults to the tabbed layout", () => {
        expect(panelLayoutMode()).toBe("tabs");
        expect(isFlatLayout()).toBe(false);
    });

    it("switches between the two layouts", () => {
        setPanelLayoutMode("flat");
        expect(panelLayoutMode()).toBe("flat");
        expect(isFlatLayout()).toBe(true);

        setPanelLayoutMode("tabs");
        expect(isFlatLayout()).toBe(false);
    });

    it("notifies subscribers only when the value really changes", () => {
        const calls: string[] = [];
        const unsubscribe = subscribePanelLayoutMode(() => calls.push(panelLayoutMode()));

        setPanelLayoutMode("flat");
        // 同一个值再设一次不算变化，面板不会白重排一遍
        setPanelLayoutMode("flat");
        setPanelLayoutMode("tabs");

        expect(calls).toEqual(["flat", "tabs"]);

        unsubscribe();
        setPanelLayoutMode("flat");
        expect(calls).toEqual(["flat", "tabs"]);
    });
});
