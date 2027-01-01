/**
 * `core/dialog.ts`：插件自己的弹窗与确认框的统一入口。
 *
 * 宿主导出 `openMobileSheetDialog` 时（思源 3.9.0-rc.1 起）：
 * - 弹窗交给宿主的抽屉入口，配置原样传过去，桌面端与移动端都由宿主决定呈现方式；
 * - 确认框走 `confirm` 的对象参数，默认在移动端启用抽屉。
 * - 给了 `target`（面板所属文档）且它不是当前窗口时，弹窗落到那个文档所在的窗口
 *   （独立设置窗口），不再从主窗口冒出来。
 * 旧宿主的回退见 `dialog-legacy-host.test.ts`。
 */
import {
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import {
    openSheetDialog,
    showSheetConfirm,
} from "../../src/core/dialog";
import {mockState} from "../mocks/siyuan";

describe("dialogs on a host that exports openMobileSheetDialog", () => {
    beforeEach(() => {
        vi.spyOn(console, "info").mockImplementation(() => undefined);
    });

    it("hands the dialog options to the host sheet entry untouched", () => {
        const options = {title: "Title", content: "content", width: "92vw", mobileSheet: {initiallyExpanded: true}};
        const dialog = openSheetDialog(options);

        expect(mockState.sheetDialogs).toEqual([options]);
        expect(dialog.element.isConnected).toBe(true);
    });

    it("marks the dialog as a bottom sheet only on the mobile frontend", () => {
        const desktop = openSheetDialog({content: ""});
        expect(desktop.element.classList.contains("mobile-bottom-sheet-dialog")).toBe(false);

        mockState.frontend = "browser-mobile";
        const mobile = openSheetDialog({content: ""});
        expect(mobile.element.classList.contains("mobile-bottom-sheet-dialog")).toBe(true);
    });

    it("opens confirmations through the object options with the sheet enabled by default", () => {
        const confirm = vi.fn();
        showSheetConfirm({title: "Title", text: "Text", confirm, isDelete: true});

        expect(mockState.confirms).toEqual([{title: "Title", text: "Text", accepted: true}]);
        expect(confirm).toHaveBeenCalledTimes(1);
        expect(mockState.confirmOptions[0]).toMatchObject({isDelete: true, mobileSheet: true});
    });

    it("passes an explicit mobileSheet configuration through", () => {
        mockState.confirmAnswer = false;
        const cancel = vi.fn();
        const mobileSheet = {initiallyExpanded: true};
        showSheetConfirm({title: "Title", text: "Text", cancel, mobileSheet});

        expect(cancel).toHaveBeenCalledTimes(1);
        expect(mockState.confirmOptions[0]).toMatchObject({mobileSheet});
    });

    it("opens the dialog in the standalone settings window when the target is another document", () => {
        // 宿主把插件跑在主窗口、只在设置窗口里建面板 DOM；不传 target 时弹窗会落在主窗口
        const winDoc = document.implementation.createHTMLDocument("Some Settings");
        const content = '<div class="b3-dialog__content">content</div>';
        const dialog = openSheetDialog({title: "Title", content, width: "640px"}, winDoc);

        expect(dialog.element.ownerDocument).toBe(winDoc);
        expect(winDoc.querySelector(".b3-dialog__content")?.textContent).toBe("content");
        expect(winDoc.querySelector(".b3-dialog__header")?.textContent).toBe("Title");
        expect(document.body.contains(dialog.element)).toBe(false);
        // 另一个窗口里没有宿主的抽屉入口可用，不经过主窗口那一份
        expect(mockState.sheetDialogs).toEqual([]);

        dialog.destroy();
        expect(winDoc.body.contains(dialog.element)).toBe(false);
    });

    it("opens the confirmation in the standalone settings window and runs its callbacks there", async () => {
        const winDoc = document.implementation.createHTMLDocument("Some Settings");
        const confirm = vi.fn();
        const dialog = showSheetConfirm({title: "Title", text: "Text", confirm, isDelete: true}, winDoc)!;

        expect(dialog.element.ownerDocument).toBe(winDoc);
        const button = winDoc.querySelector<HTMLButtonElement>("#confirmDialogConfirmBtn")!;
        expect(button.classList.contains("b3-button--remove")).toBe(true);
        // 主窗口没有多出任何确认框
        expect(mockState.confirms).toEqual([]);

        button.click();
        await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
        await vi.waitFor(() => expect(winDoc.body.contains(dialog.element)).toBe(false));
    });

    it("keeps using the host entry when the target is the current document", () => {
        const options = {title: "Title", content: "content"};
        const dialog = openSheetDialog(options, document);

        expect(mockState.sheetDialogs).toEqual([options]);
        expect(dialog.element.ownerDocument).toBe(document);
    });
});
