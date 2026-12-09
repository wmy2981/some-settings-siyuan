/**
 * `core/dialog.ts`：插件自己的弹窗与确认框的统一入口。
 *
 * 宿主导出 `openMobileSheetDialog` 时（思源 3.9.0-rc.1 起）：
 * - 弹窗交给宿主的抽屉入口，配置原样传过去，桌面端与移动端都由宿主决定呈现方式；
 * - 确认框走 `confirm` 的对象参数，默认在移动端启用抽屉。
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
});
