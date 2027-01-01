/**
 * 设置面板的运行期偏好状态。
 *
 * 面板自身这六项可独立启停的功能（显示不可用设置、面板搜索、设置项折叠、布局模式、
 * 移动端新版页签交互、打开方式）挂载或配置变化时更新这里，由 `SettingsPanel` 订阅并
 * 热更新到 `@wmy2981/plugin-settings-panel-siyuan` 实例，避免把这六份开关拆成六个全局状态文件。
 */
import type {
    CollapseMode,
    PanelLayoutMode,
    SettingsWindowMode,
} from "@wmy2981/plugin-settings-panel-siyuan";
import {createLogger} from "./log";

const log = createLogger("core.panel");

/** 面板自身 6 项功能的固定 id。 */
export const SHOW_UNAVAILABLE_FEATURE_ID = "show-unavailable-settings";
export const SEARCH_FEATURE_ID = "settings-search";
export const COLLAPSE_FEATURE_ID = "settings-collapse";
export const PANEL_LAYOUT_FEATURE_ID = "settings-panel-layout";
export const MOBILE_NEW_TAB_BAR_FEATURE_ID = "mobile-new-tab-bar";
export const SETTINGS_WINDOW_FEATURE_ID = "settings-window";

export interface PanelOptionState {
    showUnavailable: boolean;
    searchEnabled: boolean;
    collapseMode: CollapseMode;
    layout: PanelLayoutMode;
    mobileNewTabBar: boolean;
    windowMode: SettingsWindowMode;
}

export type PanelOptionKey = keyof PanelOptionState;

const DEFAULT_OPTIONS: PanelOptionState = {
    showUnavailable: false,
    searchEnabled: false,
    collapseMode: "disabled",
    layout: "tabs",
    mobileNewTabBar: false,
    windowMode: "follow",
};

const state: PanelOptionState = {...DEFAULT_OPTIONS};
const listeners = new Set<(key: PanelOptionKey) => void>();

/** 读取当前全部面板偏好快照。 */
export const getPanelOptions = (): Readonly<PanelOptionState> => ({...state});

/** 读取单个面板偏好值。 */
export const getPanelOption = <K extends PanelOptionKey>(key: K): PanelOptionState[K] => state[key];

/** 更新单个面板偏好；值真的变化时才通知已打开的面板热更新。 */
export const setPanelOption = <K extends PanelOptionKey>(key: K, value: PanelOptionState[K]): void => {
    if (state[key] === value) {
        return;
    }
    state[key] = value;
    log.info(`panel option "${key}" changed`, {value});
    listeners.forEach((listener) => listener(key));
};

/** 订阅面板偏好变更；返回退订函数。 */
export const subscribePanelOptions = (listener: (key: PanelOptionKey) => void): () => void => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

/** 复位全部面板偏好为默认值（插件卸载与测试收尾用）。 */
export const resetPanelOptions = (): void => {
    Object.assign(state, DEFAULT_OPTIONS);
};
