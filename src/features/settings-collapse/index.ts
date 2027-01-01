/**
 * 设置项折叠管理。
 *
 * 位于「插件自身」页签：
 * - 主行下拉支持「禁用 / 默认展开 / 默认折叠」（默认「默认折叠」，随 `defaultOn: true` 默认启用）；
 * - 两个动作按钮分别将当前全部包含子设置项的已有功能一次性折叠或展开并写入 `collapse-state`。
 */
import {setPanelOption} from "../../core/panel-options";
import {defineFeature} from "../../core/types";
import {
    collapseAllFeatures,
    expandAllFeatures,
} from "./actions";

export default defineFeature({
    id: "settings-collapse",
    category: "plugin",
    enabled: true,
    defaultOn: true,
    name: "feature.settingsCollapse.title",
    description: "feature.settingsCollapse.description",
    isEnabled: (config) => config.defaultState !== "disabled",
    settings: [
        {
            kind: "select",
            key: "defaultState",
            title: "feature.settingsCollapse.defaultState",
            description: "feature.settingsCollapse.defaultStateTip",
            default: "collapsed",
            options: [
                {value: "disabled", label: "feature.settingsCollapse.defaultState.disabled"},
                {value: "expanded", label: "feature.settingsCollapse.defaultState.expanded"},
                {value: "collapsed", label: "feature.settingsCollapse.defaultState.collapsed"},
            ],
        },
        {
            kind: "button",
            key: "collapseAll",
            title: "feature.settingsCollapse.collapseAll",
            description: "feature.settingsCollapse.collapseAllTip",
            label: "feature.settingsCollapse.collapseAllAction",
            onClick: collapseAllFeatures,
        },
        {
            kind: "button",
            key: "expandAll",
            title: "feature.settingsCollapse.expandAll",
            description: "feature.settingsCollapse.expandAllTip",
            label: "feature.settingsCollapse.expandAllAction",
            onClick: expandAllFeatures,
        },
    ],
    mount: (host) => {
        const apply = () => {
            const mode = host.config.defaultState === "expanded" ? "expanded" : "collapsed";
            setPanelOption("collapseMode", mode);
            host.log.info("settings collapse mode applied", {mode});
        };
        apply();
        host.onConfigChange(apply);
        return {
            destroy: () => {
                setPanelOption("collapseMode", "disabled");
                host.log.info("settings collapse disabled");
            },
        };
    },
});
