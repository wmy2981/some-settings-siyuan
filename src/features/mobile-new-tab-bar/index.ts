/**
 * 新版页签交互（移动端）。
 *
 * 位于「插件自身」页签，仅适用于移动端（`frontends: ["mobile"]`），默认关闭：
 * - 关闭：保持原版移动端顶部页签栏；
 * - 开启：按内容自适应页签宽度自然露出后续分类，溢出边缘显示更强渐隐与左右快捷滚动箭头，并支持在内容区左右滑动切换分类页签。
 *
 * 挂载即开启、卸载即关闭；设置面板订阅 `core/mobile-tab-bar.ts` 里的标记，
 * 改完当场切换样式，不必关掉重开。
 */
import {setPanelOption} from "../../core/panel-options";
import {defineFeature} from "../../core/types";

export default defineFeature({
    id: "mobile-new-tab-bar",
    category: "plugin",
    enabled: true,
    frontends: ["mobile"],
    name: "feature.mobileNewTabBar.title",
    description: "feature.mobileNewTabBar.description",
    settings: [
        {
            kind: "switch",
            key: "enabled",
            title: "common.enabled",
            description: "feature.mobileNewTabBar.enabledTip",
            default: false,
        },
    ],
    mount: (host) => {
        setPanelOption("mobileNewTabBar", true);
        host.log.info("mobile new tab bar enabled");
        return {
            destroy: () => {
                setPanelOption("mobileNewTabBar", false);
                host.log.info("mobile new tab bar disabled");
            },
        };
    },
});
