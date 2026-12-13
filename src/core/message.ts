/**
 * 跨窗口提示条（toast）统一入口。
 *
 * 思源 Electron 独立设置窗口是一个独立的 `BrowserWindow`，有自己的 `document`、
 * `window.siyuan` 与 `#message` 容器。主窗口里的插件实例直接调用 `import {showMessage} from "siyuan"`
 * 时，思源只会往主窗口的 `document.getElementById("message")` 里插节点，独立设置窗口里完全看不到。
 *
 * 这里按目标 `Document` 自动路由：
 * 1. 目标就是当前文档（普通弹窗 / 移动端 / 浏览器）：直接走宿主的 `showMessage`；
 * 2. 目标是独立窗口文档，且该窗口里已经加载了本插件注册的桥接函数：直接调用目标窗口自己的原生 `showMessage`；
 * 3. 目标窗口尚未完成插件加载（例如刚建出对话框时的只读/补丁提示），但宿主 `initMessage()` 已建好 `#message`：
 *    直接往目标文档的 `#message` 渲染与思源同构的 `.b3-snackbar`（定时器挂在目标窗口上，
 *    点击关闭仍由目标窗口的 `initMessage()` 原生接管）；
 * 4. 目标文档连 `#message` 也没有时，退回主窗口 `showMessage`，绝不静默丢提示。
 */
import {showMessage} from "siyuan";
import {logInfo} from "./log";

export type MessageType = "info" | "error";

type ShowMessageFn = (text: string, timeout?: number, type?: MessageType) => void;

interface TargetWindow extends Window {
    [SHOW_MESSAGE_BRIDGE]?: ShowMessageFn;
}

const SHOW_MESSAGE_BRIDGE = Symbol.for("some-settings-siyuan:showMessage");
const HIDE_ANIMATION_MS = 250;

let fallbackSeq = 0;
let registeredBridge: ShowMessageFn | undefined;

/**
 * 在当前窗口登记本窗口的原生 `showMessage`，供主窗口里的设置面板在跨窗口时调用。
 * `plugin.json` 声明了 `settingsWindow: true`，独立设置窗口加载插件时会执行这里。
 */
export const registerWindowShowMessage = (): void => {
    if (typeof window === "undefined") {
        return;
    }
    const bridge: ShowMessageFn = (text, timeout, type) => {
        showMessage(text, timeout, type);
    };
    registeredBridge = bridge;
    (window as TargetWindow)[SHOW_MESSAGE_BRIDGE] = bridge;
};

/** 卸载时撤掉本插件在当前窗口登记的 `showMessage` 桥接。 */
export const unregisterWindowShowMessage = (): void => {
    if (typeof window === "undefined" || !registeredBridge) {
        return;
    }
    const target = window as TargetWindow;
    if (target[SHOW_MESSAGE_BRIDGE] === registeredBridge) {
        delete target[SHOW_MESSAGE_BRIDGE];
    }
    registeredBridge = undefined;
};

const hideFallbackMessage = (targetDoc: Document, id: string): void => {
    const container = targetDoc.getElementById("message");
    const list = container?.firstElementChild as HTMLElement | null;
    if (!container || !list) {
        return;
    }
    const timerHost = targetDoc.defaultView ?? window;
    const item = list.querySelector<HTMLElement>(`[data-id="${id}"]`);
    if (item) {
        item.classList.add("b3-snackbar--hide");
        const timeoutId = Number.parseInt(item.getAttribute("data-timeoutid") ?? "", 10);
        if (Number.isFinite(timeoutId)) {
            timerHost.clearTimeout(timeoutId);
        }
        timerHost.setTimeout(() => {
            item.remove();
            if (list.childElementCount === 0) {
                container.classList.remove("b3-snackbars--show");
                list.innerHTML = "";
            }
        }, HIDE_ANIMATION_MS);
    }
    const hasVisible = Array.from(list.children).some((child) => !child.classList.contains("b3-snackbar--hide"));
    container.classList.toggle("b3-snackbars--show", hasVisible);
};

/** 独立窗口尚未注册桥接时，直接按思源 `#message` 结构渲染一条原生样式的 snackbar。 */
const showFallbackInDocument = (
    targetDoc: Document,
    text: string,
    timeout: number,
    type: MessageType,
): boolean => {
    const container = targetDoc.getElementById("message");
    const list = container?.firstElementChild as HTMLElement | null;
    if (!container || !list) {
        return false;
    }
    const targetWin = targetDoc.defaultView as TargetWindow | null;
    const timerHost = targetWin ?? window;
    const id = `ss-toast-${++fallbackSeq}`;

    const snackbar = targetDoc.createElement("div");
    snackbar.setAttribute("data-id", id);
    snackbar.className = `b3-snackbar--hide b3-snackbar${type === "error" ? " b3-snackbar--error" : ""}`;

    const content = targetDoc.createElement("div");
    content.setAttribute("data-type", "textMenu");
    content.className = `b3-snackbar__content${timeout === 0 ? " b3-snackbar__content--close" : ""}`;
    content.textContent = text;
    snackbar.append(content);

    if (timeout === 0) {
        const closeIcon = targetDoc.createElementNS("http://www.w3.org/2000/svg", "svg");
        closeIcon.setAttribute("class", "b3-snackbar__close");
        const use = targetDoc.createElementNS("http://www.w3.org/2000/svg", "use");
        use.setAttribute("xlink:href", "#iconCloseRound");
        closeIcon.append(use);
        snackbar.append(closeIcon);
    } else if (timeout > 0) {
        const timeoutId = timerHost.setTimeout(() => {
            hideFallbackMessage(targetDoc, id);
        }, timeout);
        snackbar.setAttribute("data-timeoutid", String(timeoutId));
    }

    container.classList.add("b3-snackbars--show");
    if (targetWin?.siyuan && typeof targetWin.siyuan.zIndex === "number") {
        container.style.zIndex = String(++targetWin.siyuan.zIndex);
    } else {
        container.style.zIndex = "999999";
    }

    list.prepend(snackbar);
    timerHost.setTimeout(() => {
        snackbar.classList.remove("b3-snackbar--hide");
    }, 0);

    if (snackbar.nextElementSibling && snackbar.nextElementSibling.textContent === snackbar.textContent) {
        snackbar.nextElementSibling.remove();
    }
    if (typeof list.scrollTo === "function") {
        list.scrollTo({top: 0, behavior: "smooth"});
    }
    return true;
};

/** 在指定文档所属的窗口里显示一条 toast；不传或就是当前文档时直接走宿主 `showMessage`。 */
export const showMessageInDocument = (
    targetDoc: Document | undefined,
    text: string,
    timeout = 6000,
    type: MessageType = "info",
): void => {
    if (!text) {
        return;
    }
    if (!targetDoc || (typeof document !== "undefined" && targetDoc === document)) {
        showMessage(text, timeout, type);
        return;
    }
    const targetWin = targetDoc.defaultView as TargetWindow | null;
    const bridge = targetWin?.[SHOW_MESSAGE_BRIDGE];
    if (typeof bridge === "function") {
        bridge(text, timeout, type);
        return;
    }
    if (showFallbackInDocument(targetDoc, text, timeout, type)) {
        logInfo("core.message", "rendered toast directly in target window #message container", {type});
        return;
    }
    showMessage(text, timeout, type);
};
