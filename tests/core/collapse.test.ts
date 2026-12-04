/**
 * `core/collapse.ts` 与设置面板折叠交互测试。
 */
import type {Plugin} from "siyuan";
import {
    afterEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import {setShowUnavailable} from "../../src/core/availability";
import {
    COLLAPSE_STATE_STORAGE,
    CollapseStateStore,
    hasCollapsibleSettings,
    isCollapseEnabled,
    isDefaultCollapsed,
    isFeatureCollapsed,
    parseCollapseStates,
    setCollapseMode,
    setDefaultCollapsed,
    subscribeDefaultCollapsed,
} from "../../src/core/collapse";
import {ConfigStore} from "../../src/core/config";
import {ExternalControlManager} from "../../src/core/external-api";
import {
    resetEffectiveFeatures,
    setEffectiveFeatures,
} from "../../src/core/registry";
import {setSearchEnabled} from "../../src/core/search";
import {SettingsPanel} from "../../src/core/setting-dialog";
import {defineFeature} from "../../src/core/types";
import {
    COLLAPSE_DISABLED_CLASS,
    COLLAPSED_CHILD_CLASS,
    COLLAPSED_SUB_CLASS,
} from "../../src/core/ui";
import {mockState} from "../mocks/siyuan";

class FakePlugin {
    readonly name = "some-settings-siyuan";
    readonly displayName = "Some Settings";
    readonly files = new Map<string, unknown>();
    i18n: Record<string, string> = {
        "category.editor": "Editor",
        "category.appearance": "Appearance",
        "common.enabled": "Enable",
        "panel.empty": "Empty",
        "panel.categoryEmpty": "Category empty",
        "panel.unavailable.group": "Unavailable",
        "panel.unavailable.disabled": "Disabled",
        "panel.search.placeholder": "Search...",
        "panel.search.clear": "Clear",
        "panel.search.empty": "No results",
        "panel.collapse.collapse": "Collapse sub-settings",
        "panel.collapse.expand": "Expand sub-settings",
        "panel.readonlyTip": "Read-only",
        "panel.external.takeoverEnabled": 'Managed by "{plugin}" (on)',
        "panel.external.takeoverDisabled": 'Managed by "{plugin}" (off)',
        "alpha.title": "Alpha Feature",
        "alpha.desc": "Alpha description",
        "alpha.size": "Size",
        "alpha.label": "Label",
        "simple.title": "Simple Feature",
        "unavailable.title": "Unavailable Feature",
        "unavailable.size": "Unavailable Size",
    };

    loadData = vi.fn(async (name: string): Promise<unknown> => this.files.get(name) ?? "");
    saveData = vi.fn(async (name: string, value: unknown): Promise<unknown> => {
        this.files.set(name, JSON.parse(JSON.stringify(value)));
        return {code: 0};
    });
    removeData = vi.fn(async (name: string): Promise<unknown> => {
        this.files.delete(name);
        return {code: 0};
    });
}

const flushMicrotasks = async (): Promise<void> => {
    await Promise.resolve();
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
};

const closeOpenSettings = (): void => {
    mockState.settings.slice().forEach((setting) => setting.close());
};

describe("parseCollapseStates", () => {
    it("returns an empty map for missing, empty, or non-object values", () => {
        expect(parseCollapseStates(null)).toEqual({});
        expect(parseCollapseStates(undefined)).toEqual({});
        expect(parseCollapseStates("")).toEqual({});
        expect(parseCollapseStates([])).toEqual({});
        expect(parseCollapseStates(42)).toEqual({});
    });

    it("keeps valid feature id booleans and skips invalid keys or values", () => {
        expect(parseCollapseStates({
            "modal-blur": true,
            "doc-tree-indent": false,
            Invalid_ID: true,
            "../escape": true,
            "bad-value": "yes",
            "null-value": null,
        })).toEqual({
            "modal-blur": true,
            "doc-tree-indent": false,
        });
    });
});

describe("isFeatureCollapsed & default collapse state", () => {
    afterEach(() => {
        setDefaultCollapsed(false);
    });

    it("prefers explicit stored entries and falls back to defaultCollapsed for unknown ids", () => {
        const states = {"feature-a": true, "feature-b": false};
        expect(isFeatureCollapsed(states, "feature-a", false)).toBe(true);
        expect(isFeatureCollapsed(states, "feature-b", true)).toBe(false);
        expect(isFeatureCollapsed(states, "new-feature", false)).toBe(false);
        expect(isFeatureCollapsed(states, "new-feature", true)).toBe(true);
    });

    it("notifies subscribers only when defaultCollapsed actually changes", () => {
        const listener = vi.fn();
        const unsubscribe = subscribeDefaultCollapsed(listener);
        try {
            expect(isDefaultCollapsed()).toBe(false);
            setDefaultCollapsed(false);
            expect(listener).not.toHaveBeenCalled();

            setDefaultCollapsed(true);
            expect(isDefaultCollapsed()).toBe(true);
            expect(listener).toHaveBeenCalledTimes(1);

            setDefaultCollapsed(true);
            expect(listener).toHaveBeenCalledTimes(1);
        } finally {
            unsubscribe();
        }
    });
});

describe("hasCollapsibleSettings", () => {
    it("returns false for a feature with only an enabled switch or inline select", () => {
        const switchOnly = defineFeature({
            id: "switch-only",
            category: "editor",
            enabled: true,
            name: "feature.switchOnly.title",
            settings: [{kind: "switch", key: "enabled", title: "common.enabled", default: false}],
        });
        const selectOnly = defineFeature({
            id: "select-only",
            category: "editor",
            enabled: true,
            name: "feature.selectOnly.title",
            isEnabled: (config) => config.mode !== "off",
            settings: [{
                kind: "select",
                key: "mode",
                title: "feature.selectOnly.mode",
                default: "off",
                options: [{value: "off", label: "feature.selectOnly.mode.off"}],
            }],
        });
        expect(hasCollapsibleSettings(switchOnly)).toBe(false);
        expect(hasCollapsibleSettings(selectOnly)).toBe(false);
    });

    it("returns true when a feature has child parameters, notes, or buttons", () => {
        const withParam = defineFeature({
            id: "with-param",
            category: "editor",
            enabled: true,
            name: "feature.withParam.title",
            settings: [
                {kind: "switch", key: "enabled", title: "common.enabled", default: false},
                {kind: "number", key: "size", title: "feature.withParam.size", default: 12},
            ],
        });
        const actionOnly = defineFeature({
            id: "action-only",
            category: "plugin",
            enabled: true,
            name: "feature.actionOnly.title",
            isEnabled: () => false,
            settings: [
                {
                    kind: "button",
                    key: "run",
                    title: "feature.actionOnly.run",
                    label: "feature.actionOnly.run",
                    onClick: () => undefined,
                },
            ],
        });
        expect(hasCollapsibleSettings(withParam)).toBe(true);
        expect(hasCollapsibleSettings(actionOnly)).toBe(true);
    });
});

describe("CollapseStateStore", () => {
    afterEach(() => {
        setDefaultCollapsed(false);
        window.siyuan.config.readonly = false;
        window.siyuan.isPublish = false;
    });

    it("loads and persists collapse states in a single petal file by feature id", async () => {
        const plugin = new FakePlugin();
        await plugin.saveData(COLLAPSE_STATE_STORAGE, {"modal-blur": true});

        const store = new CollapseStateStore(plugin as unknown as Plugin);
        await store.load();
        expect(store.isCollapsed("modal-blur")).toBe(true);
        expect(store.isCollapsed("doc-tree-indent")).toBe(false);

        await store.setCollapsed("doc-tree-indent", true);
        expect(store.isCollapsed("doc-tree-indent")).toBe(true);
        expect(await plugin.loadData(COLLAPSE_STATE_STORAGE)).toEqual({
            "modal-blur": true,
            "doc-tree-indent": true,
        });
    });

    it("supports bulk setAllCollapsed and clearAll", async () => {
        const plugin = new FakePlugin();
        const store = new CollapseStateStore(plugin as unknown as Plugin);
        await store.load();

        const count = await store.setAllCollapsed(["feat-a", "feat-b", "feat-a", "BAD_ID"], true);
        expect(count).toBe(2);
        expect(store.snapshot()).toEqual({"feat-a": true, "feat-b": true});
        expect(await plugin.loadData(COLLAPSE_STATE_STORAGE)).toEqual({"feat-a": true, "feat-b": true});

        await store.setAllCollapsed(["feat-a", "feat-b"], false);
        expect(store.snapshot()).toEqual({"feat-a": false, "feat-b": false});

        await store.clearAll();
        expect(store.snapshot()).toEqual({});
        expect(await plugin.loadData(COLLAPSE_STATE_STORAGE)).toBe("");
    });

    it.each([
        ["writable", false],
        ["readonly", true],
    ])("clearAll during an in-flight load never lets the stale snapshot come back (%s)", async (_name, readonly) => {
        const plugin = new FakePlugin();
        window.siyuan.config.readonly = readonly;
        await plugin.saveData(COLLAPSE_STATE_STORAGE, {"modal-blur": true});
        // 第一次读盘卡住：模拟启动预读还没回来时用户点了「清除本插件配置」
        const originalLoad = plugin.loadData.bind(plugin);
        let releaseLoad: () => void = () => undefined;
        plugin.loadData = vi.fn((name: string) => {
            // 磁盘内容在读的那一刻就定下来了，只是响应迟迟不回来
            const value = plugin.files.get(name) ?? "";
            return new Promise((resolve) => {
                releaseLoad = () => resolve(value);
            });
        });

        const store = new CollapseStateStore(plugin as unknown as Plugin);
        const loading = store.load();
        await store.clearAll();
        expect(store.snapshot()).toEqual({});

        releaseLoad();
        await loading;
        expect(store.snapshot()).toEqual({});
        expect(store.isLoaded).toBe(true);
        // 只读模式只清内存，磁盘上的文件原样留着
        expect(await originalLoad(COLLAPSE_STATE_STORAGE)).toEqual(readonly ? {"modal-blur": true} : "");
    });

    it("rolls back only the failed key when write fails without clobbering newer updates", async () => {
        const plugin = new FakePlugin();
        const originalSave = plugin.saveData.bind(plugin);
        let callCount = 0;
        plugin.saveData = vi.fn(async (name: string, data: unknown) => {
            callCount += 1;
            if (callCount === 1) {
                return {code: -1, msg: "disk error", data: null};
            }
            return originalSave(name, data);
        });

        const store = new CollapseStateStore(plugin as unknown as Plugin);
        await store.load();

        const first = store.setCollapsed("feat-a", true);
        const second = store.setCollapsed("feat-b", true);

        await expect(first).rejects.toThrow("disk error");
        await expect(second).resolves.toBe(true);

        expect(store.isCollapsed("feat-a")).toBe(false);
        expect(store.isCollapsed("feat-b")).toBe(true);
    });

    it("allows in-memory toggling in readonly mode without writing to disk", async () => {
        const plugin = new FakePlugin();
        window.siyuan.config.readonly = true;

        const store = new CollapseStateStore(plugin as unknown as Plugin);
        await store.load();
        await store.setCollapsed("feat-a", true);

        expect(store.isCollapsed("feat-a")).toBe(true);
        expect(plugin.saveData).not.toHaveBeenCalled();
    });

    it("rolls back to committedStates when a second concurrent write on the same key fails", async () => {
        const plugin = new FakePlugin();
        const originalSave = plugin.saveData.bind(plugin);
        let callCount = 0;
        plugin.saveData = vi.fn(async (name: string, data: unknown) => {
            callCount += 1;
            if (callCount === 2) {
                return {code: -1, msg: "second write failed", data: null};
            }
            return originalSave(name, data);
        });

        const store = new CollapseStateStore(plugin as unknown as Plugin);
        await store.load();

        await store.setCollapsed("feat-a", true);
        expect(store.isCollapsed("feat-a")).toBe(true);

        await expect(store.setCollapsed("feat-a", false)).rejects.toThrow("second write failed");
        // 回滚到已落盘的 true，与磁盘一致
        expect(store.isCollapsed("feat-a")).toBe(true);
        expect(await plugin.loadData(COLLAPSE_STATE_STORAGE)).toEqual({"feat-a": true});
    });

    it("rolls back when read-back verification detects a mismatch", async () => {
        const plugin = new FakePlugin();
        plugin.saveData = vi.fn(async () => ({code: 0})); // 不写入 files，读回为空

        const store = new CollapseStateStore(plugin as unknown as Plugin);
        await store.load();

        await expect(store.setCollapsed("feat-a", true)).rejects.toThrow("read back mismatch");
        expect(store.isCollapsed("feat-a")).toBe(false);
    });
});

describe("SettingsPanel collapse integration", () => {
    const alphaFeature = defineFeature({
        id: "alpha-feature",
        category: ["editor", "appearance"],
        enabled: true,
        name: "alpha.title",
        description: "alpha.desc",
        settings: [
            {kind: "switch", key: "enabled", title: "common.enabled", default: false},
            {kind: "number", key: "size", title: "alpha.size", default: 14},
            {kind: "text", key: "label", title: "alpha.label", default: "hello"},
        ],
    });
    const simpleFeature = defineFeature({
        id: "simple-feature",
        category: "editor",
        enabled: true,
        name: "simple.title",
        settings: [
            {kind: "switch", key: "enabled", title: "common.enabled", default: false},
        ],
    });
    const unavailableFeature = defineFeature({
        id: "unavailable-feature",
        category: "editor",
        enabled: false,
        name: "unavailable.title",
        settings: [
            {kind: "switch", key: "enabled", title: "common.enabled", default: false},
            {kind: "number", key: "size", title: "unavailable.size", default: 10},
        ],
    });

    afterEach(() => {
        closeOpenSettings();
        setDefaultCollapsed(false);
        setShowUnavailable(false);
        setSearchEnabled(true);
        resetEffectiveFeatures();
        window.siyuan.config.readonly = false;
        window.siyuan.isPublish = false;
    });

    const openPanel = async (host: FakePlugin) => {
        const plugin = host as unknown as Plugin;
        const store = new ConfigStore(plugin);
        const collapseStore = new CollapseStateStore(plugin);
        const externalControl = new ExternalControlManager(plugin, store, Promise.resolve());
        await store.register(alphaFeature);
        await store.register(simpleFeature);
        await collapseStore.load();
        const panel = new SettingsPanel({
            plugin,
            store,
            features: [alphaFeature, simpleFeature],
            allFeatures: [alphaFeature, simpleFeature, unavailableFeature],
            collapseStore,
            externalControl,
        });
        panel.show();
        await flushMicrotasks();
        const dialog = mockState.settings[mockState.settings.length - 1]?.dialog;
        expect(dialog).toBeDefined();
        return {panel, store, collapseStore, externalControl, root: dialog!.element};
    };

    it("renders a collapse button only for features with child settings and clicking it does not toggle the switch", async () => {
        const host = new FakePlugin();
        const {root, store} = await openPanel(host);

        const editorPane = root.querySelector<HTMLElement>('[data-ss-tab-panel="editor"]')!;
        const alphaToggle = editorPane.querySelector<HTMLButtonElement>('[data-ss-collapse-toggle="alpha-feature"]');
        const simpleToggle = editorPane.querySelector<HTMLButtonElement>('[data-ss-collapse-toggle="simple-feature"]');
        expect(alphaToggle).not.toBeNull();
        expect(simpleToggle).toBeNull();
        expect(alphaToggle!.getAttribute("aria-expanded")).toBe("true");

        const switchInput = editorPane.querySelector<HTMLInputElement>('[data-ss-switch="alpha-feature::enabled"]')!;
        expect(switchInput.checked).toBe(false);

        alphaToggle!.click();
        await flushMicrotasks();

        // 点击折叠箭头不应误触开关
        expect(switchInput.checked).toBe(false);
        expect(store.get("alpha-feature").enabled).toBe(false);
        expect(alphaToggle!.getAttribute("aria-expanded")).toBe("false");
        expect(host.files.get(COLLAPSE_STATE_STORAGE)).toEqual({"alpha-feature": true});

        const childRows = editorPane.querySelectorAll<HTMLElement>(
            '[data-ss-feature="alpha-feature"].some-settings-panel__child',
        );
        expect(childRows.length).toBe(2);
        childRows.forEach((row) => expect(row.classList.contains(COLLAPSED_CHILD_CLASS)).toBe(true));

        // 多分类功能在另一个页签中同步折叠
        const appearancePane = root.querySelector<HTMLElement>('[data-ss-tab-panel="appearance"]')!;
        const appearanceSub = appearancePane.querySelector<HTMLElement>(
            '[data-ss-feature="alpha-feature"].some-settings-panel__sub',
        )!;
        expect(appearanceSub.classList.contains(COLLAPSED_SUB_CLASS)).toBe(true);
        // 作为该页最后一个可见功能被折叠后，主行获得 last-visible 标记去掉多余底边
        expect(appearanceSub.classList.contains("config-item--last-visible")).toBe(true);
    });

    it("supports ArrowLeft to collapse and ArrowRight to expand on the toggle button", async () => {
        const host = new FakePlugin();
        const {root} = await openPanel(host);
        const toggle = root.querySelector<HTMLButtonElement>('[data-ss-collapse-toggle="alpha-feature"]')!;

        toggle.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowLeft", bubbles: true}));
        await flushMicrotasks();
        expect(toggle.getAttribute("aria-expanded")).toBe("false");

        toggle.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowRight", bubbles: true}));
        await flushMicrotasks();
        expect(toggle.getAttribute("aria-expanded")).toBe("true");
    });

    it("ignores the click that ends a text drag-selection on a collapsible header", async () => {
        const host = new FakePlugin();
        const {root} = await openPanel(host);

        const editorPane = root.querySelector<HTMLElement>('[data-ss-tab-panel="editor"]')!;
        const toggleBtn = editorPane.querySelector<HTMLButtonElement>('[data-ss-collapse-toggle="alpha-feature"]')!;
        const mainText = editorPane.querySelector<HTMLElement>(
            '[data-ss-feature="alpha-feature"].some-settings-panel__sub .config-name',
        )!;

        // 在标题上拖选文字，松手时浏览器补发的那次 click 不该把功能折起来
        const selection = window.getSelection()!;
        const range = document.createRange();
        range.selectNodeContents(mainText);
        selection.removeAllRanges();
        selection.addRange(range);
        try {
            mainText.click();
            await flushMicrotasks();
            expect(toggleBtn.getAttribute("aria-expanded")).toBe("true");
            expect(host.files.get(COLLAPSE_STATE_STORAGE)).toBeUndefined();
        } finally {
            selection.removeAllRanges();
        }

        // 选区没了之后普通点击照常折叠
        mainText.click();
        await flushMicrotasks();
        expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");
    });

    it("temporarily expands collapsed features during search and restores persisted collapse state on clear", async () => {
        const host = new FakePlugin();
        host.files.set(COLLAPSE_STATE_STORAGE, {"alpha-feature": true});
        const {root} = await openPanel(host);

        const editorPane = root.querySelector<HTMLElement>('[data-ss-tab-panel="editor"]')!;
        const childRows = [...editorPane.querySelectorAll<HTMLElement>(
            '[data-ss-feature="alpha-feature"].some-settings-panel__child',
        )];
        expect(childRows.every((row) => row.classList.contains(COLLAPSED_CHILD_CLASS))).toBe(true);

        const searchInput = root.querySelector<HTMLInputElement>("[data-ss-search]")!;
        searchInput.value = "Size";
        searchInput.dispatchEvent(new Event("input", {bubbles: true}));

        // 搜索命中时临时展开子设置
        expect(childRows.every((row) => !row.classList.contains(COLLAPSED_CHILD_CLASS))).toBe(true);

        // 清空搜索后恢复持久化折叠状态
        searchInput.value = "";
        searchInput.dispatchEvent(new Event("input", {bubbles: true}));
        expect(childRows.every((row) => row.classList.contains(COLLAPSED_CHILD_CLASS))).toBe(true);
        expect(host.files.get(COLLAPSE_STATE_STORAGE)).toEqual({"alpha-feature": true});
    });

    it("keeps collapse toggle enabled when a feature is taken over by an external plugin", async () => {
        const host = new FakePlugin();
        const {root, externalControl} = await openPanel(host);

        setEffectiveFeatures([alphaFeature, simpleFeature, unavailableFeature]);
        const api = externalControl.createPublicApi();
        await api.enableFeature("other-plugin", "alpha-feature", {takeover: true});
        await flushMicrotasks();

        const editorPane = root.querySelector<HTMLElement>('[data-ss-tab-panel="editor"]')!;
        const toggle = editorPane.querySelector<HTMLButtonElement>('[data-ss-collapse-toggle="alpha-feature"]')!;
        const switchInput = editorPane.querySelector<HTMLInputElement>('[data-ss-switch="alpha-feature::enabled"]')!;
        expect(switchInput.disabled).toBe(true);
        expect(toggle.disabled).toBe(false);

        toggle.click();
        await flushMicrotasks();
        expect(toggle.getAttribute("aria-expanded")).toBe("false");
    });

    it("splits click semantics on collapsible rows (header folds, switch toggles) and auto-expands when enabling a collapsed feature", async () => {
        const host = new FakePlugin();
        const {root, store} = await openPanel(host);

        const editorPane = root.querySelector<HTMLElement>('[data-ss-tab-panel="editor"]')!;
        const toggleBtn = editorPane.querySelector<HTMLButtonElement>('[data-ss-collapse-toggle="alpha-feature"]')!;
        const switchInput = editorPane.querySelector<HTMLInputElement>('[data-ss-switch="alpha-feature::enabled"]')!;
        const mainText = editorPane.querySelector<HTMLElement>(
            '[data-ss-feature="alpha-feature"].some-settings-panel__sub .config-name',
        )!;
        const descText = editorPane.querySelector<HTMLElement>(
            '[data-ss-feature="alpha-feature"].some-settings-panel__sub .b3-label__text',
        )!;

        // 折叠按钮紧邻标题且不得位于 <label> 内部
        expect(toggleBtn.closest("label")).toBeNull();
        expect(toggleBtn.previousElementSibling).toBe(mainText);

        // 点击可折叠主行的标题 / 说明文字只切换折叠，不误触开关
        mainText.click();
        await flushMicrotasks();
        expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");
        expect(switchInput.checked).toBe(false);
        expect(store.get("alpha-feature").enabled).toBe(false);

        // 将已折叠的功能从关闭拨到开启，自动展开其子设置
        switchInput.click();
        await flushMicrotasks();
        expect(switchInput.checked).toBe(true);
        expect(store.get("alpha-feature").enabled).toBe(true);
        expect(toggleBtn.getAttribute("aria-expanded")).toBe("true");
        expect(host.files.get(COLLAPSE_STATE_STORAGE)).toEqual({"alpha-feature": false});

        // 再次点击说明文字将其折叠，再把开关从开启拨到关闭，折叠状态保持不变
        descText.click();
        await flushMicrotasks();
        expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");

        switchInput.click();
        await flushMicrotasks();
        expect(switchInput.checked).toBe(false);
        expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");

        // 无子设置项的主行仍保持整行 <label> 点击切换开关
        const simpleRow = editorPane.querySelector<HTMLElement>(
            '[data-ss-feature="simple-feature"].some-settings-panel__sub',
        )!;
        const simpleSwitch = editorPane.querySelector<HTMLInputElement>('[data-ss-switch="simple-feature::enabled"]')!;
        expect(simpleRow.tagName).toBe("LABEL");
        simpleRow.querySelector<HTMLElement>(".config-name")!.click();
        await flushMicrotasks();
        expect(simpleSwitch.checked).toBe(true);
    });

    it("dynamically adds and removes the collapse button when an external notice is added/removed on a switch-only feature", async () => {
        const host = new FakePlugin();
        const {root, externalControl} = await openPanel(host);
        setEffectiveFeatures([alphaFeature, simpleFeature, unavailableFeature]);

        const editorPane = root.querySelector<HTMLElement>('[data-ss-tab-panel="editor"]')!;
        expect(editorPane.querySelector('[data-ss-collapse-toggle="simple-feature"]')).toBeNull();

        const api = externalControl.createPublicApi();
        await api.enableFeature("other-plugin", "simple-feature", {takeover: true});
        await flushMicrotasks();

        const toggleBtn = editorPane.querySelector<HTMLButtonElement>('[data-ss-collapse-toggle="simple-feature"]');
        expect(toggleBtn).not.toBeNull();
        expect(toggleBtn!.closest("label")).toBeNull();

        api.release("other-plugin", "simple-feature");
        await flushMicrotasks();
        expect(editorPane.querySelector('[data-ss-collapse-toggle="simple-feature"]')).toBeNull();
    });

    it("reverses ArrowLeft/ArrowRight behavior in RTL direction", async () => {
        const host = new FakePlugin();
        const {root} = await openPanel(host);
        const toggle = root.querySelector<HTMLButtonElement>('[data-ss-collapse-toggle="alpha-feature"]')!;
        const prevDir = root.ownerDocument.documentElement.getAttribute("dir");
        root.ownerDocument.documentElement.setAttribute("dir", "rtl");
        toggle.style.direction = "rtl";
        try {
            toggle.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowRight", bubbles: true}));
            await flushMicrotasks();
            expect(toggle.getAttribute("aria-expanded")).toBe("false");

            toggle.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowLeft", bubbles: true}));
            await flushMicrotasks();
            expect(toggle.getAttribute("aria-expanded")).toBe("true");
        } finally {
            if (prevDir === null) {
                root.ownerDocument.documentElement.removeAttribute("dir");
            } else {
                root.ownerDocument.documentElement.setAttribute("dir", prevDir);
            }
        }
    });

    it("does not overwrite persisted collapse state when toggling inside search results and marks last child in unavailable search group", async () => {
        const host = new FakePlugin();
        host.files.set(COLLAPSE_STATE_STORAGE, {"unavailable-feature": true});
        setShowUnavailable(true);
        const {root} = await openPanel(host);

        const searchInput = root.querySelector<HTMLInputElement>("[data-ss-search]")!;
        searchInput.value = "Unavailable";
        searchInput.dispatchEvent(new Event("input", {bubbles: true}));

        const dedicated = root.querySelector<HTMLElement>('[data-ss-tab-panel="__unavailable"]')!;
        const lastChild = dedicated.querySelector<HTMLElement>(".some-settings-panel__child--last");
        expect(lastChild).not.toBeNull();

        // 搜索视图中手动折叠不覆盖持久化文件
        const toggle = dedicated.querySelector<HTMLButtonElement>('[data-ss-collapse-toggle="unavailable-feature"]')!;
        toggle.click();
        await flushMicrotasks();
        expect(toggle.getAttribute("aria-expanded")).toBe("false");
        expect(host.files.get(COLLAPSE_STATE_STORAGE)).toEqual({"unavailable-feature": true});
    });

    it("does not force inline opacity=1 when animating unavailable rows open or closed", async () => {
        const host = new FakePlugin();
        host.files.set(COLLAPSE_STATE_STORAGE, {"unavailable-feature": true});
        setShowUnavailable(true);
        const {root} = await openPanel(host);

        const editorPane = root.querySelector<HTMLElement>('[data-ss-tab-panel="editor"]')!;
        const childRows = [...editorPane.querySelectorAll<HTMLElement>(
            '[data-ss-feature="unavailable-feature"].some-settings-panel__child',
        )];
        expect(childRows.length).toBeGreaterThan(0);
        // 模拟真实浏览器布局高度以触发过渡动画分支
        childRows.forEach((row) => {
            Object.defineProperty(row, "offsetHeight", {configurable: true, value: 48});
        });

        const toggle = editorPane.querySelector<HTMLButtonElement>('[data-ss-collapse-toggle="unavailable-feature"]')!;
        toggle.click();
        // 展开过渡期间不得写死行内 opacity: 1，避免覆盖不可用条目的 CSS opacity: .5 导致闪烁
        childRows.forEach((row) => {
            expect(row.style.opacity).toBe("");
        });
    });

    it("hides collapse arrows, expands all rows without losing saved state, and restores row-click switch toggling when collapse is disabled", async () => {
        const host = new FakePlugin();
        host.files.set(COLLAPSE_STATE_STORAGE, {"alpha-feature": true});
        const {root, store} = await openPanel(host);

        const panelEl = root.querySelector<HTMLElement>(".some-settings-panel")!;
        const editorPane = root.querySelector<HTMLElement>('[data-ss-tab-panel="editor"]')!;
        const childRows = [...editorPane.querySelectorAll<HTMLElement>(
            '[data-ss-feature="alpha-feature"].some-settings-panel__child',
        )];
        expect(childRows.every((row) => row.classList.contains(COLLAPSED_CHILD_CLASS))).toBe(true);

        setCollapseMode("disabled");
        expect(isCollapseEnabled()).toBe(false);
        expect(panelEl.classList.contains(COLLAPSE_DISABLED_CLASS)).toBe(true);
        expect(childRows.every((row) => !row.classList.contains(COLLAPSED_CHILD_CLASS))).toBe(true);
        expect(host.files.get(COLLAPSE_STATE_STORAGE)).toEqual({"alpha-feature": true});

        const mainText = editorPane.querySelector<HTMLElement>(
            '[data-ss-feature="alpha-feature"].some-settings-panel__sub .config-name',
        )!;
        const switchInput = editorPane.querySelector<HTMLInputElement>('[data-ss-switch="alpha-feature::enabled"]')!;
        mainText.click();
        await flushMicrotasks();
        expect(switchInput.checked).toBe(true);
        expect(store.get("alpha-feature").enabled).toBe(true);

        setCollapseMode("expanded");
        expect(panelEl.classList.contains(COLLAPSE_DISABLED_CLASS)).toBe(false);
        expect(childRows.every((row) => row.classList.contains(COLLAPSED_CHILD_CLASS))).toBe(true);
    });
});
