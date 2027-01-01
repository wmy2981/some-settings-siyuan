/**
 * 设置面板的打开方式。
 *
 * 位于「插件自身」页签，主行下拉就是这个功能的开关：
 * - 「跟随思源设置」时不挂载，面板按思源自己的「在独立窗口中打开设置界面」打开（默认）；
 * - 「独立窗口」/「非独立（弹窗）」时挂载，把模式写进 `core/panel-options.ts` 的 `windowMode`，不再看思源那边的开关。
 *
 * 模式在面板每次打开时现读，所以改完是**下次打开**生效，当前开着的面板不动。
 */
import type {SettingsWindowMode} from "@wmy2981/plugin-settings-panel-siyuan";
import {setPanelOption} from "../../core/panel-options";
import {defineFeature} from "../../core/types";

export default defineFeature({
    id: "settings-window",
    category: "plugin",
    enabled: true,
    // 独立设置窗口（`Setting({openInWindow})` 与 `config.system.settingsWindow`）自 3.8.7-alpha.2 起才有
    minAppVersion: "3.8.7-alpha.2",
    name: "feature.settingsWindow.title",
    description: "feature.settingsWindow.description",
    isEnabled: (config) => config.mode === "window" || config.mode === "dialog",
    settings: [
        {
            kind: "select",
            key: "mode",
            title: "feature.settingsWindow.mode",
            description: "feature.settingsWindow.modeTip",
            default: "follow",
            options: [
                {value: "follow", label: "feature.settingsWindow.mode.follow"},
                {value: "window", label: "feature.settingsWindow.mode.window"},
                {value: "dialog", label: "feature.settingsWindow.mode.dialog"},
            ],
        },
    ],
    mount: (host) => {
        const apply = () => {
            // 能走到这里说明 isEnabled 已经放行，只剩这两种值
            const mode: SettingsWindowMode = host.config.mode === "window" ? "window" : "dialog";
            setPanelOption("windowMode", mode);
            host.log.info("settings window mode applied", {mode});
        };
        apply();
        host.onConfigChange(apply);
        return {
            destroy: () => {
                setPanelOption("windowMode", "follow");
                host.log.info("settings window mode reset to follow SiYuan");
            },
        };
    },
});
