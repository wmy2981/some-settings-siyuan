/**
 * 设置面板的打开方式：独立原生窗口，还是主窗口里的弹窗。
 *
 * 默认跟随思源自己的「设置 - 应用 - 常规 - 在独立窗口中打开设置界面」；「插件自身」页签里的
 * `settings-window` 功能可以改成「独立窗口」或「非独立（弹窗）」。模式由那个功能挂载时写进来
 * （选「跟随」时它不挂载，卸载即退回跟随），面板每次打开现读 `openSettingsInWindow()`。
 */
export const SETTINGS_WINDOW_FEATURE_ID = "settings-window";

export type SettingsWindowMode = "follow" | "window" | "dialog";

let mode: SettingsWindowMode = "follow";

export const setSettingsWindowMode = (next: SettingsWindowMode): void => {
    mode = next;
};

/** 此刻的模式（`settings-window` 功能没挂载时恒为 `"follow"`）。 */
export const settingsWindowMode = (): SettingsWindowMode => mode;

/**
 * 这一次打开要不要请宿主开独立窗口。
 *
 * 跟随模式下读用户在思源里的开关（`window.siyuan.config.system.settingsWindow`，仅桌面
 * Electron 客户端生效）；仓库固定的 SDK 类型里还没有这个字段，按可选读取，旧宿主上它是
 * `undefined`，照旧开弹窗。固定成「独立窗口」时非桌面端也由宿主兜底：`Setting.open()` 只在
 * desktop 前端才真的开窗，移动端与浏览器仍是弹窗。
 */
export const openSettingsInWindow = (): boolean => {
    if (mode === "window") {
        return true;
    }
    if (mode === "dialog") {
        return false;
    }
    return (window.siyuan?.config?.system as {settingsWindow?: boolean;} | undefined)?.settingsWindow === true;
};
