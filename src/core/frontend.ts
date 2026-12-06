/**
 * 前端判别。
 *
 * 插件里到处都要回答「现在是桌面端还是移动端」，但 `getFrontend()` 会返回五个值
 * （desktop / desktop-window / mobile / browser-desktop / browser-mobile），每处各写一遍判断迟早会漏。
 * 这里收敛成二元结论，并把它带来的两个后果（面板要不要显示、功能要不要挂载）
 * 一并放在同一个文件里，避免两处判定不一致导致「显示了但没挂载」。
 *
 * 声明里还有一个更细的标识：`electron-desktop` 是 `desktop` 的子集，只有思源自己的桌面程序
 * （Electron 外壳）才满足它。浏览器里打开的桌面端不满足，平板上开着「桌面模式」的移动端 App 也不满足。
 */
import {getFrontend} from "siyuan";
import type {
    FeatureDefinition,
    FeatureFrontend,
} from "./types";

/**
 * 宿主是不是思源自己的桌面程序（Electron 外壳）。
 *
 * `getFrontend()` 分不出这件事：平板上的移动端 App 开着「桌面模式」时加载的是桌面端构建，
 * UA 同样以 `SiYuan/` 开头，又没有 Electron 的标题栏（`isWindow()` 因此报 `desktop-window`），
 * 于是 `getFrontend()` 返回 desktop / desktop-window —— 与真正的桌面程序一模一样。
 * 唯一可靠的差别是 Electron 外壳的 UA 带 `Electron` 标识（内核自己也是按它决定发哪个构建），
 * 移动端 App 与浏览器都没有。
 */
const isElectronShell = (): boolean => /\bElectron\b/.test(navigator.userAgent);

/**
 * 这台设备满足的全部前端标识。
 *
 * 只有桌面端的 Electron 程序同时满足两个：`getFrontend()` 返回 desktop / desktop-window 且
 * 宿主是 Electron 外壳时既是 `desktop` 也是 `electron-desktop`。认不出来的取值按桌面端处理，
 * 与 `currentFrontend()` 的兜底一致。
 */
export const currentFrontends = (): FeatureFrontend[] => {
    const frontend = getFrontend();
    if (frontend === "mobile" || frontend === "browser-mobile") {
        return ["mobile"];
    }
    if (frontend === "desktop" || frontend === "desktop-window") {
        return isElectronShell() ? ["desktop", "electron-desktop"] : ["desktop"];
    }
    return ["desktop"];
};

/** 当前前端，只区分桌面端与移动端。 */
export const currentFrontend = (): FeatureFrontend => currentFrontends().includes("mobile") ? "mobile" : "desktop";

export const isMobile = (): boolean => currentFrontend() === "mobile";

/**
 * 移动端打开宿主浮层期间，临时禁止程序性聚焦可输入控件。
 *
 * 宿主的 `Setting.open()` 会把焦点交给正文里的第一个 `input` / `textarea`（挂载前由
 * `dialog.bindInput()` 放一次，挂载后再放一次）。移动端 WebView 一拿到焦点就顶起软键盘、
 * 压缩可视视口，浮层跟着重排 —— 这是「打开设置面板时键盘弹起 / 界面抖动」的来源。
 *
 * 只在本插件自己的**同步**打开流程内接管 `HTMLElement.prototype.focus`，`finally` 立刻还原：
 * - 只挡 `input` / `textarea`，容器等非输入控件的聚焦照常放行（宿主靠它把焦点收进对话框）；
 * - 只包住 `open()` 那一次调用，用户随后点输入框仍然能正常编辑、正常弹键盘；
 * - 桌面端直接执行，不碰宿主行为。
 */
export const withoutMobileInputFocus = <T>(run: () => T): T => {
    if (!isMobile()) {
        return run();
    }
    const originalFocus = HTMLElement.prototype.focus;
    HTMLElement.prototype.focus = function(this: HTMLElement, options?: FocusOptions): void {
        if (this instanceof HTMLInputElement || this instanceof HTMLTextAreaElement) {
            return;
        }
        originalFocus.call(this, options);
    };
    try {
        return run();
    } finally {
        HTMLElement.prototype.focus = originalFocus;
    }
};

/**
 * 该功能是否适用于当前前端。
 *
 * 不写 `frontends` 表示两端都适用；显式写空数组表示**两端都不适用**（用户级补丁用它把功能
 * 彻底关掉，见 `core/patch.ts`），所以这里不能把空数组当成「不写」——两者含义正好相反。
 *
 * 判定是「声明与当前设备有交集」：声明 `desktop` 的功能在 Electron 桌面端也适用，
 * 因为那台设备同时满足 `desktop` 与 `electron-desktop`。
 */
export const supportsCurrentFrontend = (definition: FeatureDefinition): boolean => {
    if (!definition.frontends) {
        return true;
    }
    const current = currentFrontends();
    return definition.frontends.some((frontend) => current.includes(frontend));
};
