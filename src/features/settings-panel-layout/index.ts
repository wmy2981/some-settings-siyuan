/**
 * 设置面板布局。
 *
 * 位于「插件自身」页签，只有一个分段选择器，它就是开关（声明了 `isEnabled`）：
 * - 多页签（默认）：分类各占一个页签，与加这个功能之前完全一样；
 * - 扁平化：不分页签，全部功能按分类顺序平铺在一列里，分类名作为分组小标题 ——
 *   就是搜索结果的排布，只是不过滤。
 *
 * 挂载即扁平化、卸载即退回多页签；面板订阅 `core/panel-options.ts` 里的布局标记，
 * 改完当场重排，不必关掉重开。
 *
 * 只在 Electron 桌面端启用（`electron-desktop` 是 `desktop` 的子集）：浏览器里打开的桌面端
 * 与移动端不出现这个设置，面板按各自的默认排布。
 */
import {setPanelOption} from "../../core/panel-options";
import {defineFeature} from "../../core/types";

export default defineFeature({
    id: "settings-panel-layout",
    category: "plugin",
    enabled: true,
    frontends: ["electron-desktop"],
    name: "feature.settingsPanelLayout.title",
    description: "feature.settingsPanelLayout.description",
    isEnabled: (config) => config.layout === "flat",
    settings: [
        {
            kind: "segmented",
            key: "layout",
            title: "feature.settingsPanelLayout.layout",
            description: "feature.settingsPanelLayout.layoutTip",
            default: "tabs",
            layout: "row",
            options: [
                {value: "tabs", label: "feature.settingsPanelLayout.layout.tabs"},
                {value: "flat", label: "feature.settingsPanelLayout.layout.flat"},
            ],
        },
    ],
    mount: (host) => {
        setPanelOption("layout", "flat");
        host.log.info("settings panel layout set to flat");
        return {
            destroy: () => {
                setPanelOption("layout", "tabs");
                host.log.info("settings panel layout set back to tabs");
            },
        };
    },
});
