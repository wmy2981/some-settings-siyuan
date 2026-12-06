/**
 * 设置面板布局（settings-panel-layout）。
 *
 * 这个功能没有自己的界面：它唯一的职责是把 `core/panel-mode.ts` 里的布局标记跟自己的
 * 挂载状态绑在一起，设置面板据此决定渲染页签还是平铺成一列。核心断言是
 * 「挂载即扁平化、卸载即退回多页签」；声明层面（plugin 分类、默认多页签）由
 * declarations.test.ts 与 pnpm run check 统一覆盖。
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
} from "../../src/core/panel-mode";
import definition from "../../src/features/settings-panel-layout/index";
import {
    mountFeature,
    type HostHarness,
} from "../helpers/feature-host";

const mounted: HostHarness[] = [];

afterEach(() => {
    mounted.splice(0).forEach((harness) => harness.dispose());
    setPanelLayoutMode("tabs");
});

describe("settings panel layout", () => {
    it("only ships on the Electron desktop", () => {
        // electron-desktop 是 desktop 的子集：浏览器里打开的桌面端与移动端不出现这个设置
        expect(definition.frontends).toEqual(["electron-desktop"]);
    });

    it("the core flag starts on the tabbed layout", () => {
        expect(panelLayoutMode()).toBe("tabs");
        expect(isFlatLayout()).toBe(false);
    });

    it("mounting switches to the flat layout and unmounting goes back to tabs", () => {
        const harness = mountFeature(definition, {config: {layout: "flat"}});
        mounted.push(harness);

        expect(isFlatLayout()).toBe(true);

        harness.dispose();
        expect(panelLayoutMode()).toBe("tabs");
    });

    it("its single select is the switch: only the flat value counts as enabled", () => {
        expect(definition.settings).toHaveLength(1);
        expect(definition.settings[0]).toMatchObject({kind: "select", key: "layout", default: "tabs"});
        const isEnabled = definition.isEnabled as (config: Record<string, unknown>) => boolean;
        expect(isEnabled({layout: "tabs"})).toBe(false);
        expect(isEnabled({layout: "flat"})).toBe(true);
        // 没存过配置时按声明里的默认值走：多页签
        expect(isEnabled({})).toBe(false);
    });

    it("mount and unmount each leave one log entry of their own", () => {
        const harness = mountFeature(definition, {config: {layout: "flat"}});
        mounted.push(harness);
        harness.dispose();

        const messages = harness.records.logs.map((entry) => String(entry[0]));
        expect(messages).toEqual([
            "settings panel layout set to flat",
            "settings panel layout set back to tabs",
        ]);
    });
});
