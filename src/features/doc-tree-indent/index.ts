/**
 * 界面：文档树的层级缩进宽度，可选「鼠标悬停时把这一行抹平到最左」。
 *
 * 思源 3.8.10 起把文档树每层的缩进算在 `--file-tree-indent` 这一个变量上（桌面端 16px，
 * 移动端 22px，移动端在 `.b3-list--mobile` 下另有一套），箭头的落点由它乘以行上的
 * `--file-tree-depth` 得来，后面的图标与文字跟着箭头排。本功能只改这一个变量，
 * 箭头大小、行高、悬停背景都还是宿主自己的。
 *
 * 悬停抹平：鼠标停在某一行上时把这一行的缩进临时记为 0，离开即恢复。层级太深点不到的
 * 那一行，悬停时箭头与标题都挪到最左边；第一层本来就没有缩进，不受影响。
 *
 * 只管文档树面板：书签、大纲等列表的缩进是行内写死的 `--file-toggle-width`，不经过
 * `--file-tree-indent`，因此不受本功能影响。
 */
import {defineFeature} from "../../core/types";
import {mountDocTreeIndent} from "./style";

export default defineFeature({
    id: "doc-tree-indent",
    category: "doc-tree",
    enabled: true,
    // `--file-tree-indent` 这套变量是 3.8.10-beta.2 才加进内核的，更早的思源上这份样式无事可做
    minAppVersion: "3.8.10-beta.2",
    name: "feature.docTreeIndent.title",
    description: "feature.docTreeIndent.description",
    settings: [
        {
            kind: "switch",
            key: "enabled",
            title: "common.enabled",
            default: false,
        },
        {
            kind: "number",
            key: "indent",
            title: "feature.docTreeIndent.indent",
            description: "feature.docTreeIndent.indentTip",
            default: 16,
            min: 4,
            max: 32,
            step: 1,
            unit: "px",
        },
        {
            kind: "number",
            key: "mobileIndent",
            title: "feature.docTreeIndent.mobileIndent",
            description: "feature.docTreeIndent.mobileIndentTip",
            default: 22,
            min: 6,
            max: 40,
            step: 1,
            unit: "px",
        },
        {
            kind: "select",
            key: "hoverFlatten",
            title: "feature.docTreeIndent.hoverFlatten",
            description: "feature.docTreeIndent.hoverFlattenTip",
            default: "off",
            options: [
                {value: "off", label: "feature.docTreeIndent.hoverFlatten.off"},
                {value: "on", label: "feature.docTreeIndent.hoverFlatten.on"},
            ],
        },
    ],
    mount: mountDocTreeIndent,
});
