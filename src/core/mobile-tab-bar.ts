/**
 * 移动端设置面板的页签栏样式开关。
 *
 * - 关闭（默认）：保持原版移动端页签栏（每项最小宽度 6.5rem、1.5rem 边缘渐隐、无滚动箭头）；
 * - 开启：启用新版页签交互（按内容自适应宽度自然露出后续分类、更强边缘渐隐净空、
 *   两侧轻提示滚动箭头，以及在内容区左右滑动切换分类页签）。
 *
 * 开关是「插件自身」页签的 `mobile-new-tab-bar` 功能（仅适用于移动端）：
 * 挂载即开启、卸载即关闭（与 `core/panel-mode.ts`、`core/availability.ts` 同一套做法）。
 * 面板在渲染时读它，并订阅它的变化 —— 用户改完当场切换样式并重算溢出状态，不必重开面板。
 */
import {createLogger} from "./log";

const log = createLogger("core.panel");

/** 当前是否启用新版移动端页签栏；没有功能挂载时为默认的原版样式。 */
let enabled = false;

const listeners = new Set<() => void>();

/** 读取当前是否启用新版移动端页签栏。 */
export const isMobileNewTabBarEnabled = (): boolean => enabled;

/** 切换新版移动端页签栏开关并通知面板（只在值真的变化时通知）。 */
export const setMobileNewTabBarEnabled = (next: boolean): void => {
    if (enabled === next) {
        return;
    }
    enabled = next;
    log.info("mobile new tab bar state updated", {enabled});
    listeners.forEach((listener) => listener());
};

/** 订阅新版移动端页签栏开关变化，返回退订函数。 */
export const subscribeMobileNewTabBar = (listener: () => void): () => void => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};
