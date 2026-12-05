/**
 * 编辑态链接需要修饰键才跳转的实现。
 *
 * 一条挂在 `document` 捕获阶段的 click 监听。宿主处理正文点击的监听挂在 `.protyle-wysiwyg`
 * 的冒泡阶段，捕获阶段先经过这里：命中「可编辑正文里、没按修饰键、点在链接上」的真实点击，
 * 就 `stopPropagation()`，宿主那段打开链接的代码整段不跑，光标停在链接文字里。
 *
 * 拦下之后在正文的父节点上补发一次同样的 click。宿主在 `window` 上还有一条全局 click
 * 处理（点击别处时收起悬浮 dock、字体浮层等），直接吃掉事件会让它们留着不收；补发的事件
 * 从正文之外开始冒泡，到不了正文自己的监听，只走全局那一段。宿主自己的 `preventClick`
 * 路径（按下时已经处理过、click 阶段跳过）就是这个语义，这里对齐它。
 *
 * 与那条路径的两处已知差别，都无害：全局处理会把这次点击当成「点在编辑器空白处」，
 * 向正文补派一次 focusin（面板本来就在前台，等于重复激活）；宿主派发给插件的
 * click-editorcontent 事件由正文那段监听发出，被拦下的这一次不会有。
 */
import type {
    FeatureHost,
    FeatureInstance,
} from "../../core/types";
import {
    hasLinkModifier,
    LINK_SELECTOR,
    READONLY_REGION_SELECTOR,
    shouldBlockLinkClick,
} from "./policy";

/** 可编辑的正文。只读文档、预览模式里它的 contenteditable 不是 "true"。 */
const EDITOR_SELECTOR = ".protyle-wysiwyg";

export const mountEditorLinkModifierClick = (host: FeatureHost): FeatureInstance => {
    host.log.info("mounted (links and block refs open with Ctrl/Cmd + click)");

    const onClick = (event: MouseEvent): void => {
        const target = event.target instanceof Element ? event.target : null;
        const link = target?.closest<HTMLElement>(LINK_SELECTOR) ?? null;
        // 链接以外的地方与本功能无关，下面那几样都不用查
        if (!link) {
            return;
        }
        const editor = link.closest<HTMLElement>(EDITOR_SELECTOR);
        const blocked = shouldBlockLinkClick({
            modifier: hasLinkModifier(event),
            inEditableEditor: editor !== null && editor.getAttribute("contenteditable") === "true" &&
                link.closest(READONLY_REGION_SELECTOR) === null,
            selectionEmpty: window.getSelection()?.isCollapsed !== false,
            realClick: event.detail > 0,
        });
        if (!blocked) {
            return;
        }
        event.stopPropagation();
        const kind = link.getAttribute("data-href") ?? `block ${link.getAttribute("data-id")}`;
        host.log.info(`plain click blocked on ${kind}; use Ctrl/Cmd + click to open`);
        editor?.parentElement?.dispatchEvent(
            new MouseEvent("click", {
                bubbles: true,
                cancelable: true,
                view: window,
                ctrlKey: event.ctrlKey,
                shiftKey: event.shiftKey,
                altKey: event.altKey,
                metaKey: event.metaKey,
                button: event.button,
                clientX: event.clientX,
                clientY: event.clientY,
            }),
        );
    };

    document.addEventListener("click", onClick, true);
    return {
        destroy: () => {
            document.removeEventListener("click", onClick, true);
        },
    };
};
