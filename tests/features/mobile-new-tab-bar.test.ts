/**
 * 启用新版页签栏（mobile-new-tab-bar）。
 *
 * 这个功能没有自己的独立 DOM：它只把 `core/mobile-tab-bar.ts` 里的标记跟自己的挂载状态绑在一起，
 * 移动端设置面板据此当场切换新版页签栏样式（自适应宽度露出后续分类、增强边缘渐隐、左右滚动箭头）。
 * 声明层面（plugin 分类、仅移动端、默认关闭）由 declarations.test.ts 统一覆盖。
 */
import {
    afterEach,
    describe,
    expect,
    it,
} from "vitest";
import {
    getPanelOption,
    setPanelOption,
} from "../../src/core/panel-options";
import definition from "../../src/features/mobile-new-tab-bar/index";
import {
    type HostHarness,
    mountFeature,
} from "../helpers/feature-host";

const mounted: HostHarness[] = [];

afterEach(() => {
    mounted.splice(0).forEach((harness) => harness.dispose());
    setPanelOption("mobileNewTabBar", false);
});

describe("mobile new tab bar", () => {
    it("off by default", () => {
        expect(getPanelOption("mobileNewTabBar")).toBe(false);
    });

    it("is scoped to mobile frontend only", () => {
        expect(definition.frontends).toEqual(["mobile"]);
    });

    it("mounting turns it on and unmounting turns it back off", () => {
        const harness = mountFeature(definition, {config: {enabled: true}});
        mounted.push(harness);

        expect(getPanelOption("mobileNewTabBar")).toBe(true);

        harness.dispose();
        expect(getPanelOption("mobileNewTabBar")).toBe(false);
    });

    it("mount and unmount each leave one log entry of their own", () => {
        const harness = mountFeature(definition, {config: {enabled: true}});
        mounted.push(harness);
        harness.dispose();

        const messages = harness.records.logs.map((entry) => String(entry[0]));
        expect(messages).toEqual([
            "mobile new tab bar enabled",
            "mobile new tab bar disabled",
        ]);
        expect(harness.records.logLevels).toEqual(["info", "info"]);
    });
});
