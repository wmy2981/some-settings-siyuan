/**
 * 外观：Ctrl + 滚轮调整编辑器字号。
 *
 * 思源的编辑器字号（外观里的「字体大小」，9–72）只能进设置面板拖；集市上的
 * `TCOTC/scroll-zoom` 给的是一条直接路：在正文上按住 Ctrl（macOS 为 ⌘）滚滚轮。
 * 思源自己早先也有过这一项（`fontSizeScrollZoom`），后来从前端拿掉了，配置里只剩兼容字段。
 *
 * 本功能只负责认手势：命中后调宿主导出的 `setEditorFontSize`，样式、代码块行号、
 * 标题编号的刷新和落盘都走思源自己的路，与设置面板里的滑块、字号快捷键是同一个函数。
 *
 * 只认「手势开始前就按着修饰键」的滚动：触摸板普通滚动带惯性，惯性没停就按 Ctrl
 * 复制个东西，剩下的滚动事件会全带上 Ctrl，不能被当成缩放。
 */
import {defineFeature} from "../../core/types";
import {mountEditorFontSizeWheel} from "./zoom";

export default defineFeature({
    id: "editor-font-size-wheel",
    category: "appearance",
    enabled: true,
    name: "feature.editorFontSizeWheel.title",
    description: "feature.editorFontSizeWheel.description",
    // 滚轮与修饰键是桌面端的事，移动端不挂载；宿主从 3.8.2 起导出 setEditorFontSize，
    // 早于本插件的最低支持版本，不用再限定版本
    frontends: ["desktop"],
    settings: [
        {
            kind: "switch",
            key: "enabled",
            title: "common.enabled",
            default: false,
        },
    ],
    mount: mountEditorFontSizeWheel,
});
