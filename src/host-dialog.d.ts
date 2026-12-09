/**
 * 思源 3.9.0-rc.1 起宿主导出、npm 包 `siyuan` 的类型声明还没有跟上的两处插件 API。
 * 运行期由 `core/dialog.ts` 判断宿主有没有导出它们，旧宿主回退到普通弹窗。
 * 等新版类型声明包含它们以后删掉本文件（声明重复时 `pnpm run typecheck` 会报错提示）。
 */

// 这一行让本文件成为模块：下面的 `declare module "siyuan"` 才是「在宿主原有声明上补充」，
// 而不是把整份声明换成只有这几项的空壳。
export {};

declare module "siyuan" {
    export type DialogCloseReason = "confirm" | "cancel" | "scrim" | "drag" | "back" | "escape" | "programmatic";
    export interface MobileSheetOptions {
        /** 初次打开时展开至可用高度，默认按内容和共享高度上限布局。 */
        initiallyExpanded?: boolean;
        /** 仅在移动端抽屉关闭前调用。返回或兑现为 false，或抛出错误时保留抽屉。 */
        beforeClose?: (reason: DialogCloseReason) => boolean | Promise<boolean>;
    }
    /**
     * 在移动端打开自定义内容的底部抽屉，桌面端以相同的 Dialog 配置打开普通对话框。
     * 移动端使用抽屉尺寸，忽略 width、height 和 positionId。
     */
    export function openMobileSheetDialog(
        options: ConstructorParameters<typeof Dialog>[0] & {
            mobileSheet?: MobileSheetOptions;
        },
    ): Dialog;
    /** 打开确认框。移动端传入 mobileSheet: true 或配置对象时使用底部抽屉。 */
    export function confirm(options: {
        title: string;
        text: string;
        confirm?: (dialog?: Dialog) => boolean | void | Promise<boolean | void>;
        cancel?: (dialog: Dialog) => void;
        isDelete?: boolean;
        extraAction?: {label: string; callback: () => void;};
        confirmLabel?: string;
        cancelLabel?: string;
        mobileSheet?: boolean | MobileSheetOptions;
    }): Dialog;
}
