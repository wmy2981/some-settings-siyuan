/**
 * 插件自己的弹窗与确认框统一从这里开。
 *
 * 思源 3.9.0-rc.1 起给插件导出了 `openMobileSheetDialog(options)`：移动端用它打开的就是宿主自己的
 * 底部抽屉 —— 抓手、自然高度与共享上限、软键盘与安全区避让、下拉 / 遮罩 / 系统返回关闭，
 * 放在 `.b3-dialog__action` 里的 `.b3-button` 也会被宿主换成触控尺寸与主次按钮布局；
 * 桌面端则按同一份配置打开普通弹窗，宽度照旧由调用方给。
 *
 * 旧宿主没有导出它：`siyuan` 模块上读到的是 `undefined`，这时照旧 `new Dialog(options)`，
 * 行为与适配之前完全一致（移动端仍是调用方给出的 `92vw` 居中弹窗）。功能里不要自己
 * `new Dialog()`，否则每开一个弹窗都要把这段判断再抄一遍。
 *
 * **独立设置窗口下必须传 `target`。** 宿主并没有在设置窗口里跑插件：插件的 `onload`、动作行回调
 * 全都执行在主窗口，设置窗口里只有宿主替它建出来的那份面板 DOM。于是从这里直接开出来的弹窗
 * 一律落在主窗口 —— 用户在设置窗口里点「导入」，弹窗却从主窗口冒出来。调用方把面板所属文档
 * （动作行的 `context.ownerDocument`）或触发事件的元素传作 `target`，弹窗就落到它所在的那个窗口；
 * 不传、或传的就是当前窗口时，行为与以前完全一致。
 */
import {
    confirmInDocument,
    openDialogInDocument,
    openMobileSheetDialogInDocument,
    type DialogTarget,
} from "@wmy2981/plugin-settings-panel-siyuan";
import {
    Dialog,
    openMobileSheetDialog,
} from "siyuan";
import type {MobileSheetOptions} from "siyuan";
import {logInfo} from "./log";

/** 弹窗配置；`mobileSheet` 只在移动端的抽屉上生效，桌面端忽略。 */
export type SheetDialogOptions = ConstructorParameters<typeof Dialog>[0] & {
    mobileSheet?: MobileSheetOptions;
};

/** 确认框配置，与宿主 `confirm` 对象参数的同名字段一一对应。 */
export interface SheetConfirmOptions {
    title: string;
    text: string;
    /** 点了「确定」之后要做的事；返回 false 保持确认框打开。 */
    confirm?: (dialog?: Dialog) => boolean | void | Promise<boolean | void>;
    cancel?: (dialog: Dialog) => void;
    /** 为 true 时确认按钮使用删除样式和删除文案。 */
    isDelete?: boolean;
    /** 确认按钮文字，优先于 `isDelete` 的默认文案。 */
    confirmLabel?: string;
    /** 是否在移动端用底部抽屉；默认用。 */
    mobileSheet?: boolean | MobileSheetOptions;
}

/** 宿主有没有导出移动端抽屉入口（思源 3.9.0-rc.1 起）。 */
const hostExportsMobileSheet = (): boolean => typeof openMobileSheetDialog === "function";

/**
 * 打开一个弹窗：移动端是宿主的底部抽屉，桌面端是普通弹窗；旧宿主一律是普通弹窗。
 *
 * 移动端抽屉不使用 `width` / `height` / `positionId`，调用方仍按桌面端的尺寸给，
 * 旧宿主的移动端则靠这份尺寸显示（所以移动端宽度照旧传 `92vw`）。
 *
 * `target` 是弹窗要落在的那个窗口里的文档、元素或宿主弹窗（见文件头）；不传就是当前窗口。
 */
export const openSheetDialog = (options: SheetDialogOptions, target?: DialogTarget): Dialog => {
    if (hostExportsMobileSheet()) {
        return openMobileSheetDialogInDocument(target, options);
    }
    logInfo("core.dialog", "the host does not export openMobileSheetDialog, opening a regular dialog");
    return openDialogInDocument(target, options);
};

/**
 * 打开一个确认框：移动端是宿主的底部抽屉，桌面端是普通确认框。
 *
 * 宿主 `confirm` 的对象参数（`mobileSheet` 就在里面）与 `openMobileSheetDialog` 是同一次
 * 上游改动导出的，所以旧宿主仍按位置参数调用它，行为与适配之前一致。
 *
 * `target` 的含义与 `openSheetDialog` 相同。返回宿主或依赖包建出来的确认框对象，
 * 旧宿主按位置参数调用时宿主不返回它，此时是 `undefined`。
 */
export const showSheetConfirm = (options: SheetConfirmOptions, target?: DialogTarget): Dialog | undefined => {
    if (hostExportsMobileSheet()) {
        const {mobileSheet = true, ...rest} = options;
        return confirmInDocument(target, {...rest, mobileSheet});
    }
    confirmInDocument(target, options.title, options.text, options.confirm, options.cancel, options.isDelete);
    return undefined;
};
