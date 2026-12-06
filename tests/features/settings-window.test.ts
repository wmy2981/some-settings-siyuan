/**
 * `features/settings-window`：「插件自身」页签里的「设置面板打开方式」功能测试。
 *
 * 主行下拉就是开关：选「跟随思源」时不挂载，面板照旧读思源自己的
 * `window.siyuan.config.system.settingsWindow`；选「独立窗口」/「非独立（弹窗）」时挂载，
 * 把模式写进 `core/settings-window.ts`，面板不再看思源那边的开关。
 */
import {
    afterEach,
    describe,
    expect,
    it,
} from "vitest";
import {defaultConfig} from "../../src/core/config";
import {
    openSettingsInWindow,
    SETTINGS_WINDOW_FEATURE_ID,
    setSettingsWindowMode,
    settingsWindowMode,
} from "../../src/core/settings-window";
import type {SettingField} from "../../src/core/types";
import definition from "../../src/features/settings-window/index";
import {
    mountFeature,
    type HostHarness,
} from "../helpers/feature-host";

const mounted: HostHarness[] = [];

const siyuanSettingsWindow = (on: boolean): void => {
    (window.siyuan.config.system as unknown as {settingsWindow?: boolean;}).settingsWindow = on;
};

afterEach(() => {
    mounted.splice(0).forEach((harness) => harness.dispose());
    setSettingsWindowMode("follow");
    siyuanSettingsWindow(false);
});

describe("settings window feature", () => {
    it("is a plugin-category feature whose select is the switch and defaults to follow", () => {
        expect(definition.id).toBe(SETTINGS_WINDOW_FEATURE_ID);
        expect(definition.category).toEqual(["plugin"]);
        expect(definition.enabled).toBe(true);
        expect(definition.minAppVersion).toBe("3.8.7-alpha.2");
        const mode = definition.settings[0] as Extract<SettingField, {kind: "select";}>;
        expect(mode).toMatchObject({
            kind: "select",
            key: "mode",
            default: "follow",
        });
        expect(mode.options?.map((option) => option.value)).toEqual([
            "follow",
            "window",
            "dialog",
        ]);
        // 「跟随」就是这个功能的关闭态：不挂载，面板照旧读思源的开关
        expect(definition.isEnabled?.(defaultConfig(definition.settings))).toBe(false);
        expect(definition.isEnabled?.({mode: "window"})).toBe(true);
        expect(definition.isEnabled?.({mode: "dialog"})).toBe(true);
    });

    it("follows SiYuan while the feature is not mounted", () => {
        siyuanSettingsWindow(false);
        expect(openSettingsInWindow()).toBe(false);
        siyuanSettingsWindow(true);
        expect(openSettingsInWindow()).toBe(true);
    });

    it("mounting pins the panel to a window and unmounting falls back to SiYuan", () => {
        const harness = mountFeature(definition, {config: {mode: "window"}});
        mounted.push(harness);

        siyuanSettingsWindow(false);
        expect(settingsWindowMode()).toBe("window");
        expect(openSettingsInWindow()).toBe(true);

        harness.dispose();
        expect(settingsWindowMode()).toBe("follow");
        expect(openSettingsInWindow()).toBe(false);
    });

    it("a config change flips between window and dialog without remounting", async () => {
        const harness = mountFeature(definition, {config: {mode: "window"}});
        mounted.push(harness);
        siyuanSettingsWindow(true);

        await harness.host.setConfig({mode: "dialog"});
        expect(settingsWindowMode()).toBe("dialog");
        expect(openSettingsInWindow()).toBe(false);

        await harness.host.setConfig({mode: "window"});
        expect(openSettingsInWindow()).toBe(true);
    });

    it("mount, config change and unmount each leave one log entry of their own", async () => {
        const harness = mountFeature(definition, {config: {mode: "dialog"}});
        mounted.push(harness);
        await harness.host.setConfig({mode: "window"});
        harness.dispose();

        const messages = harness.records.logs.map((entry) => String(entry[0]));
        expect(messages).toEqual([
            "settings window mode applied",
            "settings window mode applied",
            "settings window mode reset to follow SiYuan",
        ]);
        expect(harness.records.logLevels).toEqual(["info", "info", "info"]);
    });
});
