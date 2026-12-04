/**
 * 编辑器：编辑态的链接与块引用需要修饰键才跳转。
 *
 * 写字时光标常落在链接文字上，一不留神点一下就跳走了。开了这个功能后，正文里的网页链接、
 * 块链接和块引用单击不再跳转，光标留在文字里；按住 Ctrl（macOS 为 ⌘）点击才打开，
 * 打开方式仍由思源决定，Alt + 点击分屏到右侧、Shift + 点击分屏到下方这两个思源自带的
 * 快捷键照常可用。右键菜单、悬停预览、拖选文字不受影响；只读文档、预览模式、
 * 嵌入块和数据库里的链接照常单击跳转。
 *
 * 与「外链跳转前确认」可以同时开：修饰键点击后，外链仍会按它的规则先问一次。
 */
import {defineFeature} from "../../core/types";
import {mountEditorLinkModifierClick} from "./guard";

export default defineFeature({
    id: "editor-link-modifier-click",
    category: "editor",
    enabled: true,
    name: "feature.editorLinkModifierClick.title",
    description: "feature.editorLinkModifierClick.description",
    // 修饰键是桌面端的事，移动端不挂载
    frontends: ["desktop"],
    settings: [
        {
            kind: "switch",
            key: "enabled",
            title: "common.enabled",
            default: false,
        },
    ],
    mount: mountEditorLinkModifierClick,
});
