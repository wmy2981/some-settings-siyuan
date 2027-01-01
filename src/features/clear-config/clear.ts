/**
 * 「清除本插件配置」动作行的实现。
 *
 * 清除本身由 core 完成（ConfigStore.clearAll：列出存储目录下的每一个配置文件、
 * 逐个删除、回落默认值、通知各功能），这里只负责问一句、调一次，然后重新载入前端。
 *
 * 清的是目录里的文件，不是代码里注册的功能：当前客户端不加载的功能、已经退役的、
 * 甚至已经从插件里删掉的功能留下的配置文件同样会被清掉，这与声明里的 enabled 无关。
 *
 * 为什么必须重新载入：设置面板此刻还开着，上面显示的还是清除之前的值，
 * 已经挂载的功能也不会自己回到默认配置。重新载入是让面板、各功能与磁盘重新对齐的
 * 唯一可靠做法。
 */
import {showSheetConfirm} from "../../core/dialog";
import {reportError} from "../../core/error";
import {logInfo} from "../../core/log";
import type {FeatureActionContext} from "../../core/types";

/** 重新载入前的等待：让「已清除」的提示先显示出来，用户能确认这一步做完了。 */
const RELOAD_DELAY_MS = 600;

/**
 * 取消删除型确认按钮「聚焦、但指针不在它上面」时的填充底色。
 *
 * `b3-button--remove` 只在 `:hover` / `:focus` 下填浅红底色，而 `confirm` 一打开就把焦点
 * 放在确认按钮上 —— 红色线框于是看起来像一颗实心红按钮。这里只覆盖这一种状态：
 * 悬停与按下仍旧走内核原本的样式，删除按钮该有的反馈一个都不少。
 *
 * 弹窗是宿主创建的，事先没有给它加类名的机会，所以把这段规则作为 `<style>` 塞进这个弹窗
 * 元素里：弹窗销毁时规则跟着一起消失，不会影响别的确认框。
 */
const flattenFocusedRemoveButton = (dialog: HTMLElement): void => {
    const style = dialog.ownerDocument.createElement("style");
    style.textContent = "#confirmDialogConfirmBtn:focus:not(:hover):not(:active) { background-color: transparent; }";
    dialog.append(style);
};

/**
 * 旧宿主按位置参数调 `confirm`、拿不到它建的弹窗时，退回面板所属文档里最后一个
 * `[data-key="dialog-confirm"]`（弹窗可以叠加，最后进 DOM 的才是这次创建的）。
 */
const lastConfirmDialog = (ownerDocument: Document): HTMLElement | undefined => {
    const dialogs = ownerDocument.querySelectorAll<HTMLElement>('[data-key="dialog-confirm"]');
    return dialogs[dialogs.length - 1];
};

export const clearAllConfigs = (context: FeatureActionContext): void => {
    const ownerDocument = context.ownerDocument ?? document;
    // 清除配置是破坏性操作：确认按钮用思源自己的删除按钮（b3-button--remove），
    // 而不是默认的蓝色文字按钮。isDelete 为 true 时内核还会把文案换成「删除」。
    // 面板开在独立设置窗口时，确认框也要落在那个窗口（见 core/dialog.ts 的文件头）
    const dialog = showSheetConfirm({
        title: context.i18n("feature.clearConfig.confirmTitle"),
        text: context.i18n("feature.clearConfig.confirmText"),
        confirm: () => {
            context.clearAllConfigs().then(() => {
                logInfo("clear-config", "cleared every configuration file, reloading the frontend");
                context.showMessage(context.i18n("feature.clearConfig.done"), 3000);
                window.setTimeout(() => window.location.reload(), RELOAD_DELAY_MS);
            }).catch((error: unknown) => {
                // 有的文件删不掉时不能装作清干净了：重新载入会把没删掉的那份又读回来
                reportError("clear-config.clear", error, true, ownerDocument);
            });
        },
        isDelete: true,
    }, ownerDocument);
    // confirm 是同步创建并聚焦的，这一行一定作用在刚打开的那个弹窗上
    if (dialog) {
        flattenFocusedRemoveButton(dialog.element);
    } else {
        const fallback = lastConfirmDialog(ownerDocument);
        if (fallback) {
            flattenFocusedRemoveButton(fallback);
        }
    }
};
