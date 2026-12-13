/**
 * `core/message.ts`：跨窗口提示条（toast）路由。
 *
 * 重点覆盖 Electron 独立设置窗口场景：
 * - 同文档直接走宿主 `showMessage`；
 * - 跨文档优先调用目标窗口已注册的 `showMessage` 桥接；
 * - 目标窗口尚未注册桥接但存在 `#message` 容器时，按思源 `.b3-snackbar` 结构直接渲染并支持自动关闭与去重；
 * - 目标文档连 `#message` 也没有时退回主窗口 `showMessage`。
 */
import {
    afterEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import {
    registerWindowShowMessage,
    showMessageInDocument,
    unregisterWindowShowMessage,
} from "../../src/core/message";
import {mockState} from "../mocks/siyuan";

const SHOW_MESSAGE_BRIDGE = Symbol.for("some-settings-siyuan:showMessage");

const createSettingsDoc = (withMessageContainer = true): Document => {
    const doc = document.implementation.createHTMLDocument("Some Settings");
    if (withMessageContainer) {
        doc.body.innerHTML = '<div id="message" class="b3-snackbars"><div class="fn__flex-1"></div></div>';
    }
    return doc;
};

describe("core/message", () => {
    afterEach(() => {
        unregisterWindowShowMessage();
        vi.useRealTimers();
    });

    it("delegates to host showMessage when targetDoc is omitted or matches document", () => {
        showMessageInDocument(undefined, "Main toast", 3000, "info");
        showMessageInDocument(document, "Same doc toast", 4000, "error");
        showMessageInDocument(document, "");

        expect(mockState.messages).toEqual([
            {text: "Main toast", timeout: 3000, type: "info"},
            {text: "Same doc toast", timeout: 4000, type: "error"},
        ]);
    });

    it("uses the target window showMessage bridge when registered", () => {
        const targetDoc = createSettingsDoc();
        const bridge = vi.fn();
        Object.defineProperty(targetDoc, "defaultView", {
            configurable: true,
            value: {[SHOW_MESSAGE_BRIDGE]: bridge},
        });

        showMessageInDocument(targetDoc, "Bridged toast", 3000, "error");

        expect(bridge).toHaveBeenCalledWith("Bridged toast", 3000, "error");
        expect(mockState.messages).toHaveLength(0);
    });

    it("registers and unregisters the bridge on current window cleanly", () => {
        registerWindowShowMessage();
        const bridge = (window as unknown as Record<symbol, (t: string, ms?: number, type?: string) => void>)[
            SHOW_MESSAGE_BRIDGE
        ];
        expect(typeof bridge).toBe("function");
        bridge("Via bridge", 2000, "info");
        expect(mockState.messages).toEqual([{text: "Via bridge", timeout: 2000, type: "info"}]);

        unregisterWindowShowMessage();
        expect((window as unknown as Record<symbol, unknown>)[SHOW_MESSAGE_BRIDGE]).toBeUndefined();
    });

    it("renders a native-structured snackbar into targetDoc #message when bridge is absent and auto-hides it", async () => {
        vi.useFakeTimers();
        const targetDoc = createSettingsDoc();
        const targetSiyuan = {zIndex: 20};
        Object.defineProperty(targetDoc, "defaultView", {
            configurable: true,
            value: {
                siyuan: targetSiyuan,
                setTimeout: window.setTimeout.bind(window),
                clearTimeout: window.clearTimeout.bind(window),
            },
        });

        showMessageInDocument(targetDoc, "Collapsed 22 items", 3000, "info");
        // 相邻重复文案去重
        showMessageInDocument(targetDoc, "Collapsed 22 items", 3000, "info");

        expect(mockState.messages).toHaveLength(0);
        const container = targetDoc.getElementById("message")!;
        expect(container.classList.contains("b3-snackbars--show")).toBe(true);
        expect(container.style.zIndex).toBe("22");

        const items = container.querySelectorAll(".b3-snackbar");
        expect(items).toHaveLength(1);
        expect(items[0].querySelector(".b3-snackbar__content")?.textContent).toBe("Collapsed 22 items");
        expect(items[0].getAttribute("data-timeoutid")).toBeTruthy();

        await vi.advanceTimersByTimeAsync(1);
        expect(items[0].classList.contains("b3-snackbar--hide")).toBe(false);

        // 到期后自动收起并移除容器显示类
        await vi.advanceTimersByTimeAsync(3300);
        expect(container.querySelectorAll(".b3-snackbar")).toHaveLength(0);
        expect(container.classList.contains("b3-snackbars--show")).toBe(false);
    });

    it("falls back to main window showMessage when targetDoc has no #message container", () => {
        const targetDoc = createSettingsDoc(false);
        showMessageInDocument(targetDoc, "Fallback toast", 3000, "info");
        expect(mockState.messages).toEqual([{text: "Fallback toast", timeout: 3000, type: "info"}]);
    });
});
