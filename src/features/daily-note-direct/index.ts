/**
 * 功能：创建日记时不弹询问，直接写进设置里指定好的笔记本。
 *
 * 思源自己的「创建日记」在笔记本不唯一时会先弹一个选择弹窗
 * （`#sidebar`/顶栏的日记入口 → `openDailyNote`），只有唯一笔记本或
 * 「沿用上次笔记本」时才会直接创建。
 *
 * 这里不重写创建逻辑，也不去猜思源的内部函数：弹窗出现的瞬间，
 * 把它的下拉框设成配置的笔记本并替用户点一下「确定」，
 * 创建仍然是思源自己那条 `/api/filetree/createDailyNote` 通路。
 *
 * 弹窗由 MutationObserver 发现（观察器的回调是微任务，浏览器还没绘制），
 * 替用户确定之后再把弹窗同步摘掉，因此它不会出现在画面上。
 */
import {defineFeature} from "../../core/types";
import {mountDailyNoteDirect} from "./direct";

export default defineFeature({
    id: "daily-note-direct",
    category: "doc-tree",
    enabled: true,
    name: "feature.dailyNoteDirect.title",
    description: "feature.dailyNoteDirect.description",
    settings: [
        {
            kind: "switch",
            key: "enabled",
            title: "common.enabled",
            default: false,
        },
        {
            kind: "entity",
            key: "notebook",
            title: "feature.dailyNoteDirect.notebook",
            description: "feature.dailyNoteDirect.notebookTip",
            entityType: "notebook",
            default: "",
            includeClosed: false,
            clearable: true,
            placeholder: "feature.dailyNoteDirect.notebookPlaceholder",
        },
    ],
    mount: mountDailyNoteDirect,
});
