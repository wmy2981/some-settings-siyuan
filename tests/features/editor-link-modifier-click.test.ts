/**
 * 编辑态链接需要修饰键才跳转。
 *
 * 守四件事：
 * 1. **只拦该拦的**：可编辑正文里的网页链接、块链接、块引用，没按修饰键的真实点击才拦；
 *    Ctrl / Cmd / Alt / Shift 点击、选中文字后的点击、只读正文、预览、嵌入块、数据库、
 *    程序补发的 click 一律放行。
 * 2. **拦的方式**：事件不再到达正文自己的 click 监听（宿主在那里打开链接），而不是替宿主
 *    做任何事；打开放行时也完全不插手。
 * 3. **全局处理照常**：拦下后在正文父节点补发一次 click，挂在 window 上的全局处理收得到。
 * 4. **卸载干净**：监听拆掉后点击原样到达正文。
 */
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
} from "vitest";
import definition from "../../src/features/editor-link-modifier-click";
import {
    hasLinkModifier,
    LINK_SELECTOR,
    shouldBlockLinkClick,
} from "../../src/features/editor-link-modifier-click/policy";
import {
    mountFeature,
    type HostHarness,
} from "../helpers/feature-host";

interface EditorFixture {
    content: HTMLElement;
    wysiwyg: HTMLElement;
    /** 模拟宿主挂在正文上的冒泡监听。 */
    editorClicks: MouseEvent[];
    /** 正文父节点与 window 收到的补发 click（原事件冒泡经过它们的那次不计）。 */
    parentClicks: MouseEvent[];
    windowClicks: MouseEvent[];
}

const mounted: HostHarness[] = [];

/** 造一份正文：一个段落，里面是链接（或块引用）。 */
const buildEditor = (
    options: {link?: string; editable?: boolean; ref?: boolean; region?: "embed" | "av";} = {},
): EditorFixture => {
    const content = document.createElement("div");
    content.className = "protyle-content";
    const wysiwyg = document.createElement("div");
    wysiwyg.className = "protyle-wysiwyg";
    wysiwyg.setAttribute("contenteditable", options.editable === false ? "false" : "true");
    const paragraph = document.createElement("div");
    paragraph.setAttribute("data-node-id", "20260104000000-abcdefg");
    // 只读区域包在段落里：嵌入块 / 数据库都是正文里的一个块
    const region = document.createElement("div");
    if (options.region === "av") {
        region.className = "av";
        region.setAttribute("data-type", "NodeAttributeView");
    } else if (options.region === "embed") {
        region.className = "protyle-wysiwyg__embed";
    }
    const link = document.createElement("span");
    if (options.ref) {
        link.setAttribute("data-type", "block-ref");
        link.setAttribute("data-subtype", "d");
        link.setAttribute("data-id", "20260101000000-abcdefg");
    } else {
        link.setAttribute("data-type", "a");
        link.setAttribute("data-href", options.link ?? "https://example.com/path?q=1");
    }
    link.textContent = "link text";
    region.append(link);
    paragraph.append("before ", options.region ? region : link, " after");
    wysiwyg.append(paragraph);
    content.append(wysiwyg);
    document.body.append(content);

    const fixture: EditorFixture = {
        content,
        wysiwyg,
        editorClicks: [],
        parentClicks: [],
        windowClicks: [],
    };
    wysiwyg.addEventListener("click", (event) => fixture.editorClicks.push(event as MouseEvent));
    // 原事件从链接冒泡上来时 target 是链接；补发的那一次 target 才是正文父节点
    const reDispatched = (event: Event): boolean => event.target === content;
    content.addEventListener("click", (event) => {
        if (reDispatched(event)) {
            fixture.parentClicks.push(event as MouseEvent);
        }
    });
    window.addEventListener("click", (event) => {
        if (reDispatched(event)) {
            fixture.windowClicks.push(event as MouseEvent);
        }
    });
    return fixture;
};

/** 在指定元素上派发一次 click。`detail` 默认 1，即鼠标真实点的一下。 */
const click = (target: Element, init: MouseEventInit = {}): MouseEvent => {
    const event = new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        detail: 1,
        ...init,
    });
    target.dispatchEvent(event);
    return event;
};

const selectParagraph = (): void => {
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(document.querySelector(".protyle-wysiwyg") as Node);
    selection?.removeAllRanges();
    selection?.addRange(range);
};

const clickTarget = (): Element => document.querySelector(LINK_SELECTOR) as HTMLElement;

beforeEach(() => {
    window.getSelection()?.removeAllRanges();
});

afterEach(() => {
    mounted.splice(0).forEach((harness) => harness.dispose());
});

describe("editor-link-modifier-click: declaration", () => {
    it("the category is editor, desktop only, and the switch defaults to off", () => {
        expect(definition.category).toEqual(["editor"]);
        expect(definition.frontends).toEqual(["desktop"]);
        expect(definition.minAppVersion).toBeUndefined();
        expect(definition.settings).toEqual([
            {kind: "switch", key: "enabled", title: "common.enabled", default: false},
        ]);
    });
});

describe("editor-link-modifier-click: policy", () => {
    const base = {
        modifier: false,
        inEditableEditor: true,
        selectionEmpty: true,
        realClick: true,
    };

    it("blocks a plain real click on a link inside the editable editor", () => {
        expect(shouldBlockLinkClick(base)).toBe(true);
    });

    it.each([
        ["a modifier is held", {modifier: true}],
        ["the editor is not editable", {inEditableEditor: false}],
        ["text is selected", {selectionEmpty: false}],
        ["the click was dispatched programmatically", {realClick: false}],
    ])("lets the click through when %s", (_name, patch) => {
        expect(shouldBlockLinkClick({...base, ...patch})).toBe(false);
    });

    it("accepts Ctrl, Cmd, Alt and Shift as modifiers", () => {
        expect(hasLinkModifier({altKey: false, ctrlKey: false, metaKey: false, shiftKey: false})).toBe(false);
        expect(hasLinkModifier({altKey: false, ctrlKey: true, metaKey: false, shiftKey: false})).toBe(true);
        expect(hasLinkModifier({altKey: false, ctrlKey: false, metaKey: true, shiftKey: false})).toBe(true);
        // 思源自己拿 Alt / Shift 当「分屏打开」的快捷键，不能被当成普通点击拦下
        expect(hasLinkModifier({altKey: true, ctrlKey: false, metaKey: false, shiftKey: false})).toBe(true);
        expect(hasLinkModifier({altKey: false, ctrlKey: false, metaKey: false, shiftKey: true})).toBe(true);
    });
});

describe("editor-link-modifier-click: mounted", () => {
    const mount = (): HostHarness => {
        const harness = mountFeature(definition);
        mounted.push(harness);
        return harness;
    };

    it("mounts and unmounts with one document listener and a log line each", () => {
        const harness = mount();
        expect(harness.records.logs).toEqual([
            ["mounted (links and block refs open with Ctrl/Cmd + click)"],
        ]);
        const fixture = buildEditor();
        click(clickTarget());
        expect(fixture.editorClicks).toHaveLength(0);
        harness.dispose();
        mounted.pop();
        click(clickTarget());
        expect(fixture.editorClicks).toHaveLength(1);
    });

    it("keeps a plain click on a web link from reaching the editor and logs it", () => {
        const harness = mount();
        const fixture = buildEditor();
        const event = click(clickTarget(), {clientX: 10, clientY: 20});
        expect(event.defaultPrevented).toBe(false);
        expect(fixture.editorClicks).toHaveLength(0);
        expect(harness.records.logs.slice(1)).toEqual([
            ["plain click blocked on https://example.com/path?q=1; use Ctrl/Cmd + click to open"],
        ]);
        // 全局处理靠补发的那一次 click
        expect(fixture.parentClicks).toHaveLength(1);
        expect(fixture.windowClicks).toHaveLength(1);
        expect(fixture.parentClicks[0].ctrlKey).toBe(false);
        expect(fixture.parentClicks[0].clientX).toBe(10);
        expect(fixture.parentClicks[0].clientY).toBe(20);
    });

    it("treats a siyuan:// block link and a block ref the same way", () => {
        const harness = mount();
        const link = buildEditor({link: "siyuan://blocks/20260101000000-abcdefg"});
        click(clickTarget());
        expect(link.editorClicks).toHaveLength(0);
        const ref = buildEditor({ref: true});
        click(ref.wysiwyg.querySelector("[data-type~='block-ref']") as HTMLElement);
        expect(ref.editorClicks).toHaveLength(0);
        expect(harness.records.logs.slice(1)).toEqual([
            ["plain click blocked on siyuan://blocks/20260101000000-abcdefg; use Ctrl/Cmd + click to open"],
            ["plain click blocked on block 20260101000000-abcdefg; use Ctrl/Cmd + click to open"],
        ]);
        expect(link.parentClicks).toHaveLength(1);
        expect(ref.parentClicks).toHaveLength(1);
    });

    it("lets Ctrl + click and Cmd + click through untouched", () => {
        mount();
        const fixture = buildEditor();
        const withCtrl = click(clickTarget(), {ctrlKey: true});
        const withMeta = click(clickTarget(), {metaKey: true});
        expect(fixture.editorClicks).toEqual([withCtrl, withMeta]);
        expect(fixture.parentClicks).toHaveLength(0);
        expect(fixture.windowClicks).toHaveLength(0);
    });

    it("leaves the host's split-screen shortcuts (Alt + click, Shift + click) alone, on refs too", () => {
        mount();
        const link = buildEditor();
        const withAlt = click(clickTarget(), {altKey: true});
        const withShift = click(clickTarget(), {shiftKey: true});
        expect(link.editorClicks).toEqual([withAlt, withShift]);
        expect(link.parentClicks).toHaveLength(0);

        const ref = buildEditor({ref: true});
        const refAlt = click(ref.wysiwyg.querySelector("[data-type~='block-ref']") as HTMLElement, {altKey: true});
        expect(ref.editorClicks).toEqual([refAlt]);
        expect(ref.parentClicks).toHaveLength(0);
    });

    it("stays out of the way outside links and outside the editable editor", () => {
        mount();
        const editable = buildEditor();
        click(editable.wysiwyg.querySelector("[data-node-id]") as HTMLElement);
        const readonly = buildEditor({editable: false});
        click(readonly.wysiwyg.querySelector(LINK_SELECTOR) as HTMLElement);
        // 预览等正文之外的链接标记不归本功能管
        const preview = document.createElement("div");
        preview.className = "protyle-preview";
        preview.innerHTML = '<span data-type="a" data-href="https://example.com">p</span>';
        document.body.append(preview);
        const previewClicks: Event[] = [];
        preview.addEventListener("click", (event) => previewClicks.push(event));
        click(preview.querySelector(LINK_SELECTOR) as HTMLElement);
        expect(editable.editorClicks).toHaveLength(1);
        expect(readonly.editorClicks).toHaveLength(1);
        expect(previewClicks).toHaveLength(1);
        expect(editable.parentClicks).toHaveLength(0);
        expect(readonly.parentClicks).toHaveLength(0);
    });

    it("leaves links inside embeds and attribute views alone", () => {
        mount();
        const embed = buildEditor({region: "embed"});
        const embedEvent = click(clickTarget());
        const av = buildEditor({region: "av", ref: true});
        const avEvent = click(av.wysiwyg.querySelector("[data-type~='block-ref']") as HTMLElement);
        expect(embed.editorClicks).toEqual([embedEvent]);
        expect(av.editorClicks).toEqual([avEvent]);
        expect(embed.parentClicks).toHaveLength(0);
        expect(av.parentClicks).toHaveLength(0);
    });

    it("lets the host decide when text is selected", () => {
        mount();
        const fixture = buildEditor();
        selectParagraph();
        const event = click(clickTarget());
        expect(fixture.editorClicks).toEqual([event]);
        expect(fixture.parentClicks).toHaveLength(0);
    });

    it("lets a programmatically dispatched click through for other features", () => {
        // 「外链跳转前确认」在用户确认后会补发一次不带修饰键的 click 让宿主重放跳转
        mount();
        const fixture = buildEditor();
        const event = click(clickTarget(), {detail: 0});
        expect(fixture.editorClicks).toEqual([event]);
        expect(fixture.parentClicks).toHaveLength(0);
    });

    it("blocks the first click of a double click and lets the second one through", () => {
        // 浏览器在第二下的 mousedown 就选中了词，宿主那时本来就不跳，本功能跟着放手
        mount();
        const fixture = buildEditor();
        click(clickTarget());
        selectParagraph();
        const second = click(clickTarget(), {detail: 2});
        expect(fixture.editorClicks).toEqual([second]);
        expect(fixture.parentClicks).toHaveLength(1);
    });

    it("re-dispatches from the editor's parent without touching a second editor", () => {
        mount();
        const first = buildEditor();
        const second = buildEditor();
        click(second.wysiwyg.querySelector(LINK_SELECTOR) as HTMLElement);
        expect(first.editorClicks).toHaveLength(0);
        expect(second.editorClicks).toHaveLength(0);
        expect(first.parentClicks).toHaveLength(0);
        expect(second.parentClicks).toHaveLength(1);
    });
});
