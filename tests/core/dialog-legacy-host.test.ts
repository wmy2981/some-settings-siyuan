/**
 * `core/dialog.ts`：宿主没有导出 `openMobileSheetDialog` 时（思源 3.9.0-rc.1 之前）的回退。
 *
 * 旧宿主上 `siyuan` 模块里没有这个名字，入口必须照旧 `new Dialog()`、按位置参数调用
 * `confirm`，不能因为少了一个导出就让功能报错。
 */
import {
    describe,
    expect,
    it,
    vi,
} from "vitest";

// 模拟旧宿主：抽屉入口不是函数。宿主用一个对象提供 `siyuan` 模块，缺的导出读出来就是 undefined；
// 这里不能直接删掉这个键 —— 测试框架会对替身上缺失的具名导出直接报错
vi.mock("siyuan", async (importOriginal) => {
    const actual = await importOriginal<Record<string, unknown>>();
    return {...actual, openMobileSheetDialog: undefined};
});

const {openSheetDialog, showSheetConfirm} = await import("../../src/core/dialog");
const {Dialog, mockState} = await import("../mocks/siyuan");

describe("dialogs on a host without openMobileSheetDialog", () => {
    it("falls back to a regular dialog with the same options", () => {
        const options = {title: "Title", content: "content", width: "92vw"};
        const dialog = openSheetDialog(options);

        expect(dialog).toBeInstanceOf(Dialog);
        expect(dialog.element.querySelector(".b3-dialog__content")?.textContent).toBe("content");
        // 没有经过抽屉入口，移动端也不会被标成抽屉
        mockState.frontend = "mobile";
        expect(mockState.sheetDialogs).toEqual([]);
        expect(dialog.element.classList.contains("mobile-bottom-sheet-dialog")).toBe(false);
    });

    it("falls back to the positional confirm call, including the delete-style flag", () => {
        const confirm = vi.fn();
        const cancel = vi.fn();
        showSheetConfirm({title: "Title", text: "Text", confirm, cancel, isDelete: true});

        expect(mockState.confirms).toEqual([{title: "Title", text: "Text", accepted: true}]);
        expect(confirm).toHaveBeenCalledTimes(1);
        expect(cancel).not.toHaveBeenCalled();
        // 位置参数形态：isDelete 不再出现在对象参数里
        expect(mockState.confirmOptions[0]).not.toHaveProperty("mobileSheet");
    });
});
