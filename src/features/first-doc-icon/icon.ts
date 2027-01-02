/**
 * 首次添加文档图标的实现。
 *
 * 三个关键点：
 * 1. `icon` 属性存的是**码点的十六进制串**（📄 是 `1f4c4`），由内核的
 *    `unicode2Emoji()` 还原成字符；直接写入字符本身会让文件树/大纲的分支走错。
 *    所以这里把用户填的 emoji 转成码点串再写。
 * 2. 文档 ID 只能从 `getAllEditor()` 返回的 Protyle 上取：真正的编辑器对象在
 *    `protyle.protyle`（插件 API 的 Protyle 是外壳，`IProtyle` 在它里面），
 *    而 `.protyle-wysiwyg` 那个容器**没有** `data-node-id`。照后者取会永远拿到空串，
 *    功能看起来就是"完全不生效"。
 * 3. 内核「添加图标」按钮只负责打开 emoji 选择面板（3.8.9 起不再顺手写一个随机 emoji；
 *    更早的版本会写，那时与本功能的写入是两个并发请求，随机值经常会赢）。本功能要做的是
 *    「在面板打开之前就把配置好的图标写进去」，所以仍在捕获阶段拦下这次点击：
 *    先写图标、就地显形，再从内核自己的 `open-emoji` 入口把选择面板照常打开 ——
 *    想换随时能换的原生行为保持不变。
 */
import {isCustomEmojiImagePath} from "@wmy2981/plugin-settings-panel-siyuan";
import {
    fetchPost,
    getAllEditor,
} from "siyuan";
import type {
    FeatureHost,
    FeatureInstance,
} from "../../core/types";

/** 「添加图标」按钮：只有还没有图标时才会出现。 */
const ADD_ICON_BUTTON = "button[data-type='icon']";
/** 标题区显示文档图标的容器；它自己的 `open-emoji` 分支负责打开选择面板。 */
const ICON_ELEMENT = ".protyle-background__icon";
const DEFAULT_EMOJI = "📄";

const emojiOf = (host: FeatureHost): string => {
    const value = String(host.config.emoji ?? "").trim();
    return value || DEFAULT_EMOJI;
};

/** 字符 → 码点十六进制串，与内核 unicode2Emoji 的解析方式一一对应；自定义图片表情原样返回相对路径。 */
const toIconAttr = (value: string): string => {
    if (isCustomEmojiImagePath(value)) {
        return value;
    }
    return Array.from(value)
        .map((char) => char.codePointAt(0)?.toString(16) ?? "")
        .filter(Boolean)
        .join("-");
};

const renderIconInto = (element: HTMLElement, emoji: string): void => {
    if (isCustomEmojiImagePath(emoji)) {
        const img = element.ownerDocument.createElement("img");
        img.src = `/emojis/${emoji}`;
        img.alt = emoji;
        element.replaceChildren(img);
        return;
    }
    element.textContent = emoji;
};

export const mountFirstDocIcon = (host: FeatureHost): FeatureInstance => {
    /**
     * 文件树（含固定页签、移动端侧栏）与大纲里那个图标元素。
     * 内核在 `updateFileTreeEmoji` / `updateOutlineEmoji` 里做的也是同一件事，
     * 但那两个函数不对外暴露，只能照着它俩的选择器就地更新。
     */
    const paintListIcons = (rootID: string, emoji: string) => {
        document.querySelectorAll<HTMLElement>(
            `[data-node-id="${rootID}"] .b3-list-item__icon, [data-node-id="${rootID}"] .b3-list-item__graphic`,
        ).forEach((element) => {
            renderIconInto(element, emoji);
        });
    };

    /** 与"在选择面板里点一个 emoji"等价：写 `icon` 属性，再就地更新列表里的图标。 */
    const applyIcon = (rootID: string, emoji: string) => {
        const icon = toIconAttr(emoji);
        if (!icon) {
            return;
        }
        fetchPost("/api/attr/setBlockAttrs", {id: rootID, attrs: {icon}}, (response) => {
            if (response.code !== 0) {
                host.log.warn(`failed to write the document icon: ${response.msg}`);
                return;
            }
            paintListIcons(rootID, emoji);
        });
    };

    // 捕获阶段把这次点击拦下来：内核的处理器在冒泡阶段，捕获阶段一定能先拿到它，
    // 拦下之后就不会再走"先写一个随机 emoji"那条路
    const onClick = (event: Event) => {
        const target = event.target;
        if (!(target instanceof Element)) {
            return;
        }
        const button = target.closest(ADD_ICON_BUTTON);
        const background = button?.closest(".protyle-background");
        if (!button || !background) {
            return;
        }
        const iconElement = background.querySelector<HTMLElement>(ICON_ELEMENT);
        if (!iconElement) {
            return;
        }
        // 此刻内核还没处理这次点击，图标容器仍是隐藏的，正好用来判定「首次」
        if (!iconElement.classList.contains("fn__none")) {
            return;
        }
        const owner = getAllEditor().find((item) => item.protyle?.element?.contains(button));
        if (owner?.protyle.disabled) {
            // 只读文档里内核自己也不会加图标，跟着它一起不动
            return;
        }
        const rootID = owner?.protyle.block?.rootID || background.getAttribute("data-node-id") || "";
        if (!rootID) {
            host.log.info("no document ID available; skipping");
            return;
        }
        const emoji = emojiOf(host);
        event.preventDefault();
        event.stopPropagation();
        applyIcon(rootID, emoji);
        // 图标先就地显形：一是马上能看到，二是下面这步要用它的位置来定位选择面板
        renderIconInto(iconElement, emoji);
        iconElement.classList.remove("fn__none");
        button.classList.add("fn__none");
        // 走内核自己的 open-emoji 入口把选择面板打开，保留"想换随时能换"的原生行为
        iconElement.dispatchEvent(new MouseEvent("click", {bubbles: true, cancelable: true}));
    };

    document.addEventListener("click", onClick, true);

    return {
        destroy: () => document.removeEventListener("click", onClick, true),
    };
};
