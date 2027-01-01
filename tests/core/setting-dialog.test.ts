/**
 * `core/setting-dialog.ts`：插件设置面板。
 *
 * 面板的行为可以归成三件事，这里按这三块组织：
 * - 渲染：分类 → 页签，功能 → 功能行（开关跟名字走），字段 → 控件；
 * - 落盘：控件改完即写（文本 / 数字按静默期合并），写失败时控件回到磁盘上的值；
 * - 宿主交互：只读模式、动作行、说明块外链、布局与宽度、卸载清理。
 */
import {createPanelClasses} from "@wmy2981/plugin-settings-panel-siyuan";
import type {Plugin} from "siyuan";
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import {ConfigStore} from "../../src/core/config";
import {
    EXTERNAL_NOTICES_STORAGE,
    ExternalControlManager,
} from "../../src/core/external-api";
import {setDetailedLogging} from "../../src/core/log";
import {
    SEARCH_FEATURE_ID,
    setPanelOption,
} from "../../src/core/panel-options";
import {
    activeFeatures,
    FEATURES,
    resetEffectiveFeatures,
    setEffectiveFeatures,
} from "../../src/core/registry";
import {
    PANEL_CLASS,
    SettingsPanel,
} from "../../src/core/setting-dialog";
import type {
    FeatureActionContext,
    FeatureDefinition,
    SettingField,
} from "../../src/core/types";
import {mockState} from "../mocks/siyuan";

const CLASSES = createPanelClasses(PANEL_CLASS);
const COLLAPSIBLE_SUB_CLASS = CLASSES.collapsibleSub;
const INTERACTIVE_ROW_CLASS = CLASSES.interactiveRow;
const MOBILE_NEW_TAB_BAR_CLASS = CLASSES.mobileNewTabBar;
const TAB_BAR_ARROW_VISIBLE_CLASS = CLASSES.tabBarArrowVisible;
const PANES_SWIPING_CLASS = CLASSES.panesSwiping;
const TAB_BAR_MORE_END_CLASS = CLASSES.tabBarMoreEnd;
const TAB_BAR_MORE_START_CLASS = CLASSES.tabBarMoreStart;
const TAB_BAR_SCROLL_CLASS = CLASSES.tabBarScroll;
const VIEW_SWIPE_ACTIVE_CLASS = CLASSES.viewSwipeActive;
const VIEW_SWIPE_ADJACENT_CLASS = CLASSES.viewSwipeAdjacent;
const VIEW_SWIPE_SETTLING_CLASS = CLASSES.viewSwipeSettling;

const setShowUnavailable = (value: boolean): void => setPanelOption("showUnavailable", value);
const setSearchEnabled = (value: boolean): void => setPanelOption("searchEnabled", value);
const setPanelLayoutMode = (value: "tabs" | "flat"): void => setPanelOption("layout", value);
const setMobileNewTabBarEnabled = (value: boolean): void => setPanelOption("mobileNewTabBar", value);
const setSettingsWindowMode = (value: "follow" | "window" | "dialog"): void => setPanelOption("windowMode", value);

/** 宿主播件：存储放在 Map 里，可注入写盘失败。 */
class FakeHost {
    readonly name = "some-settings-siyuan";
    readonly displayName = "some settings";
    readonly files = new Map<string, unknown>();
    rejectWrites = false;
    i18n: Record<string, string> = {
        "alpha.name": "Alpha feature",
        "alpha.desc": "Alpha description",
        "alpha.enabled": "Turn on this feature",
        "alpha.enabled.desc": "Switch description",
        "alpha.size": "Size",
        "alpha.label": "Label",
        "alpha.label.ph": "Enter a label",
        "alpha.mode": "Mode",
        "alpha.auto": "Automatic",
        "alpha.manual": "Manual",
        "alpha.about": "Version {version}\nRepo {repo}",
        "alpha.repo": "Project repository",
        "alpha.run": "Run",
        "alpha.runLabel": "Run now",
        "area.name": "Area feature",
        "area.authors": "Author list",
        "area.authors.desc": "One author per line",
        "area.authors.ph": "Authors placeholder",
        "beta.name": "Unavailable feature",
        "beta.desc": "Description of an unavailable feature",
        "toggle.name": "Show unavailable settings",
        "secondary.name": "Secondary feature",
        "switch-mode.name": "Switch-mode feature",
        "switch-mode.scope": "Platform scope",
        "switch-mode.off": "Off",
        "switch-mode.on": "On",
        "category.editor": "Editor",
        "category.appearance": "Appearance",
        "category.settings": "Settings",
        "common.enabled": "启用",
        "common.scope.desktop": "Desktop",
        "common.scope.electronDesktop": "Electron desktop",
        "common.scope.mobile": "Mobile",
        "panel.empty": "No available settings on this host",
        "panel.categoryEmpty": "No available feature in this category.",
        "panel.unavailable.group": "Unavailable",
        "panel.unavailable.disabled": "Disabled by the developer",
        "panel.unavailable.userDisabled": "Disabled by your patch",
        "panel.unavailable.frontend": "Only available on {platform}",
        "panel.unavailable.frontendNone": "Not available on any frontend",
        "panel.unavailable.minVersion": "Requires SiYuan {version} or later",
        "panel.unavailable.maxVersion": "Only supported up to SiYuan {version}",
        "panel.search.placeholder": "Search...",
        "panel.search.clear": "Clear search",
        "panel.search.empty": "No results",
        "panel.readonlyTip": "Read-only workspace",
        "panel.external.takeoverEnabled": 'Managed by plugin "{plugin}" (enabled)',
        "panel.external.takeoverDisabled": 'Managed by plugin "{plugin}" (disabled)',
        "panel.external.takeoverValue": 'Managed by plugin "{plugin}" ({value})',
        "panel.external.changedEnabled": 'Enabled by plugin "{plugin}". Edit this setting to dismiss this notice',
        "panel.external.changedDisabled": 'Disabled by plugin "{plugin}". Edit this setting to dismiss this notice',
        "panel.external.changedValue":
            'Set to "{value}" by plugin "{plugin}". Edit this setting to dismiss this notice',
        "panel.external.withReason": "{message}: {reason}",
        "action.done": "Action done",
    };

    loadData = vi.fn(async (name: string): Promise<unknown> => this.files.get(name) ?? "");
    saveData = vi.fn(async (name: string, value: unknown): Promise<unknown> => {
        if (this.rejectWrites) {
            return {code: 1, msg: "readonly"};
        }
        this.files.set(name, JSON.parse(JSON.stringify(value)));
        return {code: 0};
    });
    removeData = vi.fn(async (name: string): Promise<unknown> => {
        this.files.delete(name);
        return {code: 0};
    });

    asPlugin(): Plugin {
        return this as unknown as Plugin;
    }
}

const alphaSettings = (onClick: (context: FeatureActionContext) => void = () => undefined): SettingField[] => [
    {kind: "switch", key: "enabled", title: "alpha.enabled", description: "alpha.enabled.desc", default: false},
    {kind: "number", key: "size", title: "alpha.size", default: 12, min: 8, max: 24, unit: "px"},
    {kind: "text", key: "label", title: "alpha.label", placeholder: "alpha.label.ph", default: "hi"},
    {
        kind: "select",
        key: "mode",
        title: "alpha.mode",
        default: "auto",
        options: [{value: "auto", label: "alpha.auto"}, {value: "manual", label: "alpha.manual"}],
    },
    {
        kind: "note",
        key: "about",
        text: "alpha.about",
        values: {version: "1.0.1", repo: "https://github.com/wmy2981/some-settings-siyuan"},
        labels: {repo: "owner/repo"},
    },
    {kind: "button", key: "run", title: "alpha.run", label: "alpha.runLabel", onClick},
];

const featureOf = (id: string, extra: Partial<FeatureDefinition> = {}): FeatureDefinition => ({
    id,
    category: ["editor"],
    name: `${id}.name`,
    description: `${id}.desc`,
    enabled: true,
    settings: alphaSettings(),
    ...extra,
});

interface Opened {
    host: FakeHost;
    store: ConfigStore;
    panel: SettingsPanel;
    /** 对话框根元素。 */
    root: HTMLElement;
    /** 面板根元素（`.some-settings-panel`）。 */
    panelElement: HTMLElement;
    q: <T extends HTMLElement>(selector: string) => T | null;
    qa: (selector: string) => HTMLElement[];
}

/** 建 store、注册功能、打开面板。 */
const open = async (
    definitions: FeatureDefinition[] = [featureOf("alpha")],
    stored: Record<string, unknown> = {},
    existingHost?: FakeHost,
    /** 注册表里的全部功能（含不可用的那些），不传就当没有不可用功能。 */
    allFeatures?: FeatureDefinition[],
): Promise<Opened> => {
    const host = existingHost ?? new FakeHost();
    Object.entries(stored).forEach(([id, value]) => host.files.set(`feature-${id}`, value));
    const store = new ConfigStore(host.asPlugin());
    for (const definition of definitions) {
        await store.register(definition);
    }
    const panel = new SettingsPanel({plugin: host.asPlugin(), store, features: definitions, allFeatures});
    panel.show();
    const root = mockState.settings[mockState.settings.length - 1]?.dialog?.element;
    if (!root) {
        throw new Error("panel did not open");
    }
    const panelElement = root.querySelector<HTMLElement>(`.${PANEL_CLASS}`) as HTMLElement;
    return {
        host,
        store,
        panel,
        root,
        panelElement,
        q: <T extends HTMLElement>(selector: string) => root.querySelector(selector) as T | null,
        qa: (selector) => [...root.querySelectorAll<HTMLElement>(selector)],
    };
};

const setViewport = (width: number): void => {
    Object.defineProperty(document.documentElement, "clientWidth", {value: width, configurable: true});
};

const fire = (element: HTMLElement, type: string): void => {
    element.dispatchEvent(new Event(type, {bubbles: true}));
};

/** jsdom 不排版，矩形必须自己造。 */
const rectOf = (left: number, top: number, width: number, height: number): DOMRect => ({
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    x: left,
    y: top,
    toJSON: () => ({}),
});

/**
 * 给页签栏与其中的页签摆一份几何：jsdom 里 `clientWidth` / `scrollWidth` 恒为 0，
 * 不先摆好，「页签要不要滚」这件事根本无从判断。
 *
 * `start` 是页签在滚动容器里的起始位置，`view` 是滚动容器看得见的那一段长度。
 */
const stubScrollBox = (
    scroller: HTMLElement,
    item: HTMLElement,
    geometry: {view: number; content: number; start: number; size: number; vertical?: boolean;},
): void => {
    const vertical = Boolean(geometry.vertical);
    Object.defineProperty(scroller, vertical ? "clientHeight" : "clientWidth", {
        value: geometry.view,
        configurable: true,
    });
    Object.defineProperty(scroller, vertical ? "scrollHeight" : "scrollWidth", {
        value: geometry.content,
        configurable: true,
    });
    Object.defineProperty(scroller, vertical ? "scrollTop" : "scrollLeft", {
        value: 0,
        writable: true,
        configurable: true,
    });
    scroller.getBoundingClientRect = () => rectOf(0, 0, vertical ? 40 : geometry.view, vertical ? geometry.view : 40);
    item.getBoundingClientRect = () =>
        vertical ?
            rectOf(0, geometry.start, 40, geometry.size) :
            rectOf(geometry.start, 0, geometry.size, 40);
};

/** 让面板读「上次的页签」这一步卡住，好在恢复之前把几何摆好。返回放行函数。 */
const gatePanelState = (host: FakeHost): () => void => {
    const original = host.loadData.getMockImplementation() as (name: string) => Promise<unknown>;
    let release: () => void = () => undefined;
    const blocked = new Promise<void>((resolve) => {
        release = resolve;
    });
    host.loadData.mockImplementation(async (name: string): Promise<unknown> => {
        if (name === "feature-panel-state") {
            await blocked;
        }
        return original(name);
    });
    return release;
};

/** 等一帧：页签栏量不到宽度时面板会在下一帧补滚一次。 */
const nextFrame = (): Promise<void> =>
    new Promise((resolve) => {
        requestAnimationFrame(() => resolve());
    });

beforeEach(() => {
    setViewport(1200);
    window.siyuan.config.system.kernelVersion = "3.8.7";
    // 「显示不可用的设置」是模块级的标记（由那个功能挂载 / 卸载翻转）：测试之间必须复位。
    setShowUnavailable(false);
    // 「设置面板搜索」同样由功能挂载翻转；真实插件里它默认开启，测试按同一状态起步。
    setSearchEnabled(true);
    setDetailedLogging(true);
    // 打开方式是模块级的模式（由 settings-window 功能挂载 / 卸载翻转）：测试之间必须复位。
    setSettingsWindowMode("follow");
    // 面板布局同样是模块级标记（由 settings-panel-layout 功能挂载 / 卸载翻转）：默认多页签。
    setPanelLayoutMode("tabs");
    setMobileNewTabBarEnabled(false);
});

afterEach(() => {
    setSearchEnabled(false);
    setDetailedLogging(false);
    setSettingsWindowMode("follow");
    setPanelLayoutMode("tabs");
});

describe("show: render", () => {
    it("opens the dialog through the host Setting, titled with the plugin display name", async () => {
        const {panel, root} = await open();
        expect(panel.isOpen).toBe(true);
        expect(mockState.settings).toHaveLength(1);
        expect(root.querySelector(".b3-dialog__container")).not.toBeNull();
    });

    it("repeated show does not open a second dialog", async () => {
        const {panel} = await open();
        panel.show();
        expect(mockState.settings).toHaveLength(1);
        expect(document.querySelectorAll(".b3-dialog")).toHaveLength(1);
    });

    it("one tab per non-empty category, the first one selected by default", async () => {
        const {qa, q} = await open([
            featureOf("alpha", {category: ["editor"]}),
            featureOf("secondary", {category: ["appearance"]}),
        ]);
        const tabs = qa("[data-psp-tab]");
        expect(tabs.map((tab) => tab.dataset.pspTab)).toEqual(["editor", "appearance"]);
        expect(tabs[0].classList.contains("b3-list-item--focus")).toBe(true);
        expect(tabs[0].getAttribute("aria-selected")).toBe("true");
        expect(tabs[1].getAttribute("aria-selected")).toBeNull();

        const panes = qa("[data-psp-tab-panel]");
        expect(panes.map((pane) => pane.dataset.pspTabPanel)).toEqual(["editor", "appearance"]);
        expect(panes[1].classList.contains("fn__none")).toBe(true);
        // 页签文案走 i18n
        expect(q('[data-psp-tab="editor"] .b3-list-item__text')?.textContent).toBe("Editor");
        // 页签按 FEATURE_CATEGORIES 的顺序排列，缺内容的分类不出现
        expect(qa("[data-psp-tab]")).toHaveLength(2);
    });

    it("a feature in several categories gets a full copy in each tab", async () => {
        const {qa} = await open([featureOf("alpha", {category: ["editor", "appearance"]})]);
        expect(qa("[data-psp-tab]").map((tab) => tab.dataset.pspTab)).toEqual(["editor", "appearance"]);
        const editor = qa('[data-psp-tab-panel="editor"]')[0];
        const appearance = qa('[data-psp-tab-panel="appearance"]')[0];
        const editorRows = editor.querySelectorAll('[data-psp-item="alpha"]');
        // 只断言「两份一样多、且不止一行」，不写死行数：fixture 加个字段不该让它变红
        expect(editorRows.length).toBeGreaterThan(1);
        expect(appearance.querySelectorAll('[data-psp-item="alpha"]')).toHaveLength(editorRows.length);
        expect(editor.querySelectorAll('[data-psp-row="alpha::enabled"]')).toHaveLength(1);
        expect(appearance.querySelectorAll('[data-psp-row="alpha::enabled"]')).toHaveLength(1);
    });

    it("changing the copy in one tab updates the copy in the other", async () => {
        const {qa, host} = await open([featureOf("alpha", {category: ["editor", "appearance"]})]);
        const switches = qa('[data-psp-switch="alpha::enabled"]') as HTMLInputElement[];
        expect(switches).toHaveLength(2);
        switches[0].checked = true;
        fire(switches[0], "change");
        await vi.waitFor(() => expect(switches[1].checked).toBe(true));
        await vi.waitFor(() => expect(host.files.get("feature-alpha")).toMatchObject({enabled: true}));
    });

    it("desktop uses the left tab list, not the mobile tab bar", async () => {
        const {panelElement, q} = await open();
        expect(panelElement.classList.contains(`${PANEL_CLASS}--mobile`)).toBe(false);
        expect(q(`.${PANEL_CLASS}__side`)).not.toBeNull();
        expect(q(".layout-tab-bar")).toBeNull();
    });

    it("mobile uses the top tab bar instead", async () => {
        mockState.frontend = "mobile";
        const {panelElement, q} = await open();
        expect(panelElement.classList.contains(`${PANEL_CLASS}--mobile`)).toBe(true);
        expect(q(".layout-tab-bar")).not.toBeNull();
        expect(q(`.${PANEL_CLASS}__side`)).toBeNull();
    });

    it("the feature row carries the name, description and switch, and the switch gets no row of its own", async () => {
        const {q, qa} = await open();
        const row = q('[data-psp-row="alpha::enabled"]');
        // 无折叠按钮的开关行用 <label>，带折叠按钮的开关行用 div.some-settings-panel__sub--switch 并委托点击切换开关
        expect(row?.tagName === "LABEL" || row?.classList.contains(`${PANEL_CLASS}__sub--switch`)).toBe(true);
        expect(row?.textContent).toContain("Alpha feature");
        expect(row?.textContent).toContain("Alpha description");
        // 整页里只有一处 enabled 开关
        expect(qa('[data-psp-switch="alpha::enabled"]')).toHaveLength(1);
    });

    it("a feature switched by a selector promotes that select to the feature row", async () => {
        const {q} = await open([featureOf("switch-mode", {
            category: ["settings"],
            settings: [{
                kind: "select",
                key: "scope",
                title: "switch-mode.scope",
                default: "off",
                options: [{value: "off", label: "switch-mode.off"}, {value: "on", label: "switch-mode.on"}],
            }],
            isEnabled: (config) => config.scope === "on",
        })]);
        const row = q('[data-psp-row="switch-mode::scope"]');
        expect(row?.tagName).toBe("DIV");
        const select = row?.querySelector("select");
        expect(select?.dataset.pspSelect).toBe("switch-mode::scope");
        expect(select?.value).toBe("off");
    });

    it("every field kind renders as its matching control", async () => {
        const {q} = await open();
        expect(q('[data-psp-number="alpha::size"]')?.getAttribute("value")).toBe("12");
        expect(q('[data-psp-number="alpha::size"]')?.closest(".config-item__number")?.textContent).toContain("px");
        const text = q<HTMLInputElement>('[data-psp-text="alpha::label"]');
        expect(text?.value).toBe("hi");
        expect(text?.getAttribute("placeholder")).toBe("Enter a label");
        const select = q<HTMLSelectElement>('[data-psp-select="alpha::mode"]');
        expect([...(select?.options ?? [])].map((option) => option.textContent)).toEqual(["Automatic", "Manual"]);
        expect(q('[data-psp-button="alpha::run"]')?.textContent).toBe("Run now");
    });

    it("a textarea renders full width with rows, placeholder and description", async () => {
        const {q} = await open([featureOf("area", {
            settings: [
                {kind: "switch", key: "enabled", title: "alpha.enabled", default: false},
                {
                    kind: "textarea",
                    key: "authors",
                    title: "area.authors",
                    description: "area.authors.desc",
                    placeholder: "area.authors.ph",
                    default: "acme\nfoo",
                    rows: 4,
                },
            ],
        })]);
        const area = q<HTMLTextAreaElement>('[data-psp-textarea="area::authors"]');
        expect(area?.value).toBe("acme\nfoo");
        expect(area?.getAttribute("rows")).toBe("4");
        expect(area?.getAttribute("placeholder")).toBe("Authors placeholder");
        const row = area?.closest(".config-item");
        expect(row?.classList.contains(`${PANEL_CLASS}__textarea-row`)).toBe(true);
        expect(row?.textContent).toContain("One author per line");
    });

    it("the last child row of each feature is marked so the guide line ends in a corner", async () => {
        const {qa} = await open([
            featureOf("alpha", {category: ["editor"]}),
            featureOf("secondary", {category: ["editor"]}),
        ]);
        const marked = qa(`.${PANEL_CLASS}__child--last`);
        // 两个功能各一个：末行是那个功能自己的最后一行，不是整页的最后一行
        expect(marked).toHaveLength(2);
        expect(marked.map((row) => row.dataset.pspRow)).toEqual(["alpha::run", "secondary::run"]);
    });

    it("the note block fills placeholders with values and shows links in short form", async () => {
        const {q} = await open();
        const note = q('[data-psp-row="alpha::about"]');
        expect(note?.textContent).toContain("Version 1.0.1");
        const anchor = note?.querySelector("a");
        expect(anchor?.textContent).toBe("owner/repo");
        expect(anchor?.getAttribute("href")).toBe("https://github.com/wmy2981/some-settings-siyuan");
    });

    it("shows an empty state when there is no feature", async () => {
        const host = new FakeHost();
        const store = new ConfigStore(host.asPlugin());
        const panel = new SettingsPanel({plugin: host.asPlugin(), store, features: []});
        panel.show();
        const root = mockState.settings[0].dialog!.element;
        expect(root.querySelector(`.${PANEL_CLASS}__empty`)?.textContent).toBe("No available settings on this host");
    });

    it("a function button label is evaluated each time the panel opens", async () => {
        const label = vi.fn((context: FeatureActionContext) => `${context.i18n("alpha.run")} (at runtime)`);
        const {q} = await open([featureOf("alpha", {
            settings: [{
                kind: "button",
                key: "run",
                title: "alpha.run",
                label,
                onClick: () => undefined,
            }],
        })]);
        expect(label).toHaveBeenCalledTimes(1);
        expect(q('[data-psp-button="alpha::run"]')?.textContent).toBe("Run (at runtime)");
    });

    it("an inline SVG icon (iconSvg) is passed through on an action row", async () => {
        const iconSvg = '<svg viewBox="0 0 32 32"><path fill="#01beff" d="M0 0h1v1H0z"/></svg>';
        const {q} = await open([featureOf("alpha", {
            settings: [{
                kind: "button",
                key: "run",
                title: "alpha.run",
                label: "alpha.runLabel",
                iconSvg,
                appearance: "block",
                onClick: () => undefined,
            }],
        })]);
        const button = q<HTMLButtonElement>('[data-psp-button="alpha::run"]')!;
        expect(button.querySelector("svg path")?.getAttribute("fill")).toBe("#01beff");
    });

    it("the feature row shows only the title when no description is declared", async () => {
        const {q} = await open([featureOf("alpha", {description: undefined})]);
        const row = q('[data-psp-row="alpha::enabled"]');
        expect(row?.textContent).toContain("Alpha feature");
        expect(row?.querySelector(".b3-label__text")).toBeNull();
    });

    it("a select with neither static options nor a provider renders empty", async () => {
        const {q} = await open([featureOf("alpha", {
            settings: [{kind: "select", key: "mode", title: "alpha.mode", default: "a"}],
        })]);
        const select = q<HTMLSelectElement>('[data-psp-select="alpha::mode"]');
        expect(select?.options).toHaveLength(0);
    });

    it("a dynamic select provider is re-evaluated each time the panel opens", async () => {
        let options = [{value: "a", label: "alpha.auto"}];
        const definitions = [featureOf("alpha", {
            settings: [{
                kind: "select",
                key: "mode",
                title: "alpha.mode",
                default: "a",
                optionsProvider: () => options,
            }],
        })];
        const {panel, q} = await open(definitions);
        expect(q<HTMLSelectElement>('[data-psp-select="alpha::mode"]')?.options).toHaveLength(1);

        panel.close();
        options = [{value: "a", label: "alpha.auto"}, {value: "b", label: "alpha.manual"}];
        panel.show();
        const root = mockState.settings[mockState.settings.length - 1].dialog!.element;
        expect(root.querySelectorAll('select[data-psp-select="alpha::mode"] option')).toHaveLength(2);
    });
});

describe("show: host structure differences", () => {
    it("adds the content region when the host omits it and leaves the action region alone", async () => {
        mockState.settingRegionsMissing = true;
        const {root} = await open();
        expect(root.querySelector(".b3-dialog__body > .b3-dialog__content")).not.toBeNull();
        // 面板没有保存 / 取消，宿主没建动作区时也不补
        expect(root.querySelector("[data-ss-save]")).toBeNull();
        expect(root.querySelector("[data-ss-cancel]")).toBeNull();
    });

    it("the title prefers the plugin display name and falls back to the package name", async () => {
        const host = new FakeHost();
        const store = new ConfigStore(host.asPlugin());
        await store.register(featureOf("alpha"));
        new SettingsPanel({plugin: host.asPlugin(), store, features: [featureOf("alpha")]}).show();
        expect(mockState.settingTitles[0]).toBe("some settings");

        const anonymous = new FakeHost() as unknown as {displayName?: string; asPlugin: () => Plugin;};
        delete anonymous.displayName;
        const secondStore = new ConfigStore(anonymous.asPlugin());
        await secondStore.register(featureOf("alpha"));
        new SettingsPanel({plugin: anonymous.asPlugin(), store: secondStore, features: [featureOf("alpha")]}).show();
        expect(mockState.settingTitles[1]).toBe("some-settings-siyuan");
    });
});

describe("show: host failures", () => {
    it("a throwing Setting.open() leaves clean state and is reported", async () => {
        mockState.settingOpenError = new Error("host refused");
        const host = new FakeHost();
        const store = new ConfigStore(host.asPlugin());
        await store.register(featureOf("alpha"));
        const panel = new SettingsPanel({plugin: host.asPlugin(), store, features: [featureOf("alpha")]});

        panel.show();

        expect(panel.isOpen).toBe(false);
        expect(mockState.messages[0].text).toContain("host refused");
    });

    it("leaves nothing behind when the host creates no dialog", async () => {
        mockState.settingDialogMissing = true;
        const host = new FakeHost();
        const store = new ConfigStore(host.asPlugin());
        const panel = new SettingsPanel({plugin: host.asPlugin(), store, features: [featureOf("alpha")]});

        panel.show();

        expect(panel.isOpen).toBe(false);
        expect(mockState.messages[0].text).toContain("the host did not create a settings dialog");
    });

    it("closes the dialog and reports when it has no body region", async () => {
        mockState.settingBodyMissing = true;
        const host = new FakeHost();
        const store = new ConfigStore(host.asPlugin());
        const panel = new SettingsPanel({plugin: host.asPlugin(), store, features: [featureOf("alpha")]});

        panel.show();

        expect(mockState.settings[0].closed).toBe(true);
        expect(mockState.messages[0].text).toContain("no body");
    });
});

/**
 * 独立设置窗口模式：打开方式跟随用户在思源里的「在独立窗口中打开设置界面」。
 *
 * 宿主的 `Setting.open()` 在这一模式下异步建对话框（窗口要先启动、加载完插件），
 * 所以面板必须先等 `setting.dialog` 出现，再把样式与内容画进**那个窗口的文档**。
 */
describe("standalone settings window", () => {
    const settingsWindowOf = (on: boolean): void => {
        (window.siyuan.config.system as unknown as {settingsWindow?: boolean;}).settingsWindow = on;
    };

    it("asks the host to open the panel in a window only when the user enabled it", async () => {
        settingsWindowOf(false);
        await open();
        expect(mockState.settings[0].openInWindow).toBe(false);

        settingsWindowOf(true);
        await open();
        expect(mockState.settings[1].openInWindow).toBe(true);
    });

    it("the settings-window feature can pin the panel to a window or a dialog, whatever SiYuan says", async () => {
        // 固定成独立窗口：思源没勾也开窗
        settingsWindowOf(false);
        setSettingsWindowMode("window");
        await open();
        expect(mockState.settings[0].openInWindow).toBe(true);

        // 固定成弹窗：思源勾了也不开窗
        settingsWindowOf(true);
        setSettingsWindowMode("dialog");
        await open();
        expect(mockState.settings[1].openInWindow).toBe(false);
    });

    it("waits for the window to create the dialog and then renders the panel", async () => {
        settingsWindowOf(true);
        mockState.settingAsWindow = true;
        mockState.settingWindowPending = true;
        const host = new FakeHost();
        const store = new ConfigStore(host.asPlugin());
        await store.register(featureOf("alpha"));
        const panel = new SettingsPanel({plugin: host.asPlugin(), store, features: [featureOf("alpha")]});

        panel.show();

        // 窗口还没启动完：面板算「开着」，但界面上什么都没有
        expect(panel.isOpen).toBe(true);
        expect(document.querySelector(`.${PANEL_CLASS}`)).toBeNull();

        mockState.settings[0].releaseDialog();

        await vi.waitFor(() => expect(document.querySelector(`.${PANEL_CLASS}`)).not.toBeNull());
        const root = mockState.settings[0].dialog!.element;
        expect(root.querySelector<HTMLElement>(".b3-dialog__container")?.dataset.pspWidth).toBeUndefined();
        expect(root.querySelector<HTMLInputElement>('[data-psp-switch="alpha::enabled"]')).not.toBeNull();
        // 面板样式表落在对话框自己那份文档里
        expect(
            (root.ownerDocument.getElementById(`${PANEL_CLASS}-css-${host.name}`) as HTMLElement | null)?.textContent,
        )
            .toContain(`.${PANEL_CLASS}__side`);
        panel.close();
    });

    it("stops waiting for the window the moment the panel is closed or disposed", async () => {
        settingsWindowOf(true);
        mockState.settingAsWindow = true;
        mockState.settingWindowPending = true;
        vi.useFakeTimers();
        try {
            const open = async () => {
                const host = new FakeHost();
                const store = new ConfigStore(host.asPlugin());
                await store.register(featureOf("alpha"));
                const panel = new SettingsPanel({
                    plugin: host.asPlugin(),
                    store,
                    features: [featureOf("alpha")],
                });
                panel.show();
                expect(panel.isOpen).toBe(true);
                return panel;
            };

            // 用户关面板：等窗口的轮询当场停掉，不等宿主回调、也不留到 30 秒超时
            const closed = await open();
            expect(vi.getTimerCount()).toBe(1);
            closed.close();
            expect(vi.getTimerCount()).toBe(0);

            // 插件卸载：同样当场停掉，之后不会再报「窗口没建出对话框」
            const disposed = await open();
            expect(vi.getTimerCount()).toBe(1);
            disposed.dispose();
            expect(vi.getTimerCount()).toBe(0);
            await vi.advanceTimersByTimeAsync(31_000);
            expect(mockState.messages).toHaveLength(0);
        } finally {
            vi.useRealTimers();
        }
    });

    it("routes panel toasts (readonly, queued, action, save error) to the standalone settings window", async () => {
        settingsWindowOf(true);
        mockState.settingAsWindow = true;
        mockState.settingWindowPending = true;
        const winDoc = document.implementation.createHTMLDocument("Some Settings");
        winDoc.body.innerHTML = '<div id="message" class="b3-snackbars"><div class="fn__flex-1"></div></div>';
        mockState.settingWindowDocument = winDoc;

        const host = new FakeHost();
        const feature: FeatureDefinition = {
            id: "alpha",
            category: ["editor"],
            name: "alpha.name",
            enabled: true,
            settings: [
                {kind: "switch", key: "enabled", title: "common.enabled", default: false},
                {
                    kind: "button",
                    key: "run",
                    title: "alpha.run",
                    label: "alpha.run",
                    onClick: (context) => {
                        context.showMessage("Action done", 3000);
                    },
                },
            ],
        };
        const store = new ConfigStore(host.asPlugin());
        await store.register(feature);
        const panel = new SettingsPanel({plugin: host.asPlugin(), store, features: [feature]});

        panel.show();
        // 对话框还没在独立窗口建出来前收到的提示（如补丁无效）会暂存，等挂上后在设置窗口显示
        panel.showMessage("Patch invalid", 6000, "error");
        expect(mockState.messages).toHaveLength(0);

        mockState.settings[0].releaseDialog();
        await vi.waitFor(() => expect(winDoc.querySelector(`.${PANEL_CLASS}`)).not.toBeNull());

        // 暂存的提示落在独立窗口的 #message，主窗口没有任何 toast
        expect(mockState.messages).toHaveLength(0);
        expect(winDoc.querySelector("#message .b3-snackbar--error .b3-snackbar__content")?.textContent)
            .toBe("Patch invalid");

        // 点击动作按钮触发的 context.showMessage 同样落在独立窗口的 #message
        winDoc.querySelector<HTMLButtonElement>('[data-psp-button="alpha::run"]')?.click();
        await vi.waitFor(() =>
            expect(winDoc.querySelector("#message .b3-snackbar__content")?.textContent).toBe("Action done")
        );
        expect(mockState.messages).toHaveLength(0);

        // 保存配置失败触发的 reportError 同样落在独立窗口的 #message
        host.rejectWrites = true;
        const toggle = winDoc.querySelector<HTMLInputElement>('[data-psp-switch="alpha::enabled"]')!;
        toggle.checked = true;
        toggle.dispatchEvent(new Event("change", {bubbles: true}));
        await vi.waitFor(() =>
            expect(winDoc.querySelector("#message .b3-snackbar--error .b3-snackbar__content")?.textContent)
                .toContain("[settings.alpha]")
        );
        expect(mockState.messages).toHaveLength(0);
        panel.close();
    });
});

describe("read-only mode", () => {
    it("every control is disabled and a read-only notice is shown", async () => {
        window.siyuan.config.readonly = true;
        const {q, qa} = await open();
        expect(mockState.messages[0].text).toBe("Read-only workspace");
        expect(q<HTMLInputElement>('[data-psp-switch="alpha::enabled"]')?.disabled).toBe(true);
        expect(q<HTMLSelectElement>('[data-psp-select="alpha::mode"]')?.disabled).toBe(true);
        expect(q<HTMLInputElement>('[data-psp-number="alpha::size"]')?.disabled).toBe(true);
        expect(q<HTMLInputElement>('[data-psp-text="alpha::label"]')?.disabled).toBe(true);
        expect(q<HTMLButtonElement>('[data-psp-button="alpha::run"]')?.disabled).toBe(true);
        // 底栏没有保存 / 取消，动作区整块收起
        expect(qa("[data-ss-cancel]")).toHaveLength(0);
        expect(qa("[data-ss-save]")).toHaveLength(0);
        expect(q(".b3-dialog__action")?.classList.contains("fn__none")).toBe(true);
    });

    it("publish mode is treated as read-only too", async () => {
        window.siyuan.isPublish = true;
        const {q} = await open();
        expect(q<HTMLInputElement>('[data-psp-switch="alpha::enabled"]')?.disabled).toBe(true);
    });
});

describe("tab interaction", () => {
    const twoTabs = (): FeatureDefinition[] => [
        featureOf("alpha", {category: ["editor"]}),
        featureOf("secondary", {category: ["appearance"]}),
    ];

    it("clicking a tab switches the selection and the visible pane", async () => {
        const {q, qa} = await open(twoTabs());
        (qa("[data-psp-tab]")[1] as HTMLElement).click();

        expect(qa("[data-psp-tab]")[1].classList.contains("b3-list-item--focus")).toBe(true);
        expect(qa("[data-psp-tab]")[0].classList.contains("b3-list-item--focus")).toBe(false);
        expect(q('[data-psp-tab-panel="editor"]')?.classList.contains("fn__none")).toBe(true);
        expect(q('[data-psp-tab-panel="appearance"]')?.classList.contains("fn__none")).toBe(false);
    });

    it("Enter and Space switch tabs while other keys do nothing", async () => {
        const {qa} = await open(twoTabs());
        const second = qa("[data-psp-tab]")[1];
        second.dispatchEvent(new KeyboardEvent("keydown", {key: "Tab"}));
        expect(second.getAttribute("aria-selected")).toBeNull();

        second.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter"}));
        expect(second.getAttribute("aria-selected")).toBe("true");

        qa("[data-psp-tab]")[0].dispatchEvent(new KeyboardEvent("keydown", {key: " "}));
        expect(qa("[data-psp-tab]")[0].getAttribute("aria-selected")).toBe("true");
    });

    it("keyboard switching is ignored while an IME composition is active", async () => {
        const {qa} = await open(twoTabs());
        const second = qa("[data-psp-tab]")[1];
        second.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", isComposing: true}));
        expect(second.getAttribute("aria-selected")).toBeNull();
    });

    it("closing saves the current tab and a new panel restores it", async () => {
        const first = await open(twoTabs());
        first.qa("[data-psp-tab]")[1].click();
        first.panel.close();
        await vi.waitFor(() => expect(first.host.files.get("feature-panel-state")).toEqual({tab: "appearance"}));

        const second = await open(twoTabs(), {}, first.host);
        await vi.waitFor(() =>
            expect(second.q('[data-psp-tab="appearance"]')?.getAttribute("aria-selected")).toBe("true")
        );
        expect(second.q('[data-psp-tab-panel="appearance"]')?.classList.contains("fn__none")).toBe(false);
        expect(second.q('[data-psp-tab-panel="editor"]')?.classList.contains("fn__none")).toBe(true);
    });

    it("falls back to the first tab when the remembered one is gone", async () => {
        const {qa} = await open(twoTabs(), {"panel-state": {tab: "settings"}});
        await Promise.resolve();
        await Promise.resolve();
        expect(qa("[data-psp-tab]")[0].getAttribute("aria-selected")).toBe("true");
    });

    it("closing without switching tabs does not rewrite the state", async () => {
        const {host, panel} = await open(twoTabs(), {"panel-state": {tab: "editor"}});
        await vi.waitFor(() => expect(host.loadData).toHaveBeenCalledWith("feature-panel-state"));
        await Promise.resolve();
        panel.close();
        await Promise.resolve();
        expect(host.saveData).not.toHaveBeenCalledWith("feature-panel-state", expect.anything());
    });

    it("unloading the plugin closes the panel and still saves the tab", async () => {
        const {host, panel, qa} = await open(twoTabs());
        qa("[data-psp-tab]")[1].click();
        panel.dispose();
        await vi.waitFor(() => expect(host.files.get("feature-panel-state")).toEqual({tab: "appearance"}));
    });

    it("a failed tab state write surfaces a visible error", async () => {
        const {host, panel, qa} = await open(twoTabs());
        host.rejectWrites = true;
        qa("[data-psp-tab]")[1].click();
        panel.close();
        await vi.waitFor(() =>
            expect(mockState.messages.some((message) => message.text.includes("settings.panel-state"))).toBe(true)
        );
        expect(host.files.get("feature-panel-state")).toBeUndefined();
    });

    it("a manual tab switch wins over a late read of the stored state", async () => {
        let releaseRead: (() => void) | undefined;
        const blocked = new Promise<void>((resolve) => {
            releaseRead = resolve;
        });
        const {host, panel} = await open(twoTabs());
        host.loadData.mockImplementation(async (name: string): Promise<unknown> => {
            if (name === "feature-panel-state") {
                await blocked;
            }
            return host.files.get(name) ?? "";
        });
        host.files.set("feature-panel-state", {tab: "editor"});
        panel.close();
        panel.show();
        const root = mockState.settings[mockState.settings.length - 1].dialog!.element;
        const tabs = [...root.querySelectorAll<HTMLElement>("[data-psp-tab]")];
        tabs[1].click();
        releaseRead?.();
        await Promise.resolve();
        await Promise.resolve();
        expect(tabs[1].getAttribute("aria-selected")).toBe("true");
    });

    it("an old panel's async read does not overwrite the reopened tab", async () => {
        let releaseRead: (() => void) | undefined;
        const blocked = new Promise<void>((resolve) => {
            releaseRead = resolve;
        });
        const first = await open(twoTabs());
        first.host.loadData.mockImplementation(async (name: string): Promise<unknown> => {
            if (name === "feature-panel-state") {
                await blocked;
            }
            return first.host.files.get(name) ?? "";
        });
        first.panel.close();
        first.panel.show();
        releaseRead?.();
        await Promise.resolve();
        await Promise.resolve();
        expect(first.qa("[data-psp-tab]")[0].getAttribute("aria-selected")).toBe("true");
    });

    it("restoring a remembered tab scrolls the mobile tab bar to it", async () => {
        mockState.frontend = "mobile";
        const host = new FakeHost();
        host.files.set("feature-panel-state", {tab: "appearance"});
        const release = gatePanelState(host);
        const {qa, q} = await open(twoTabs(), {}, host);
        const bar = q<HTMLElement>(`.${TAB_BAR_SCROLL_CLASS}`) as HTMLElement;
        // 页签栏一屏只放得下 300px，第二个页签在 520px 处：恢复之后必须滚过去。
        stubScrollBox(bar, qa("[data-psp-tab]")[1], {view: 300, content: 900, start: 520, size: 130});

        release();
        await vi.waitFor(() => expect(qa("[data-psp-tab]")[1].getAttribute("aria-selected")).toBe("true"));

        expect(bar.scrollLeft).toBe(350);
    });

    it("does not scroll the tab bar when the tab is already fully visible", async () => {
        mockState.frontend = "mobile";
        const {qa, q} = await open(twoTabs());
        const bar = q<HTMLElement>(`.${TAB_BAR_SCROLL_CLASS}`) as HTMLElement;
        stubScrollBox(bar, qa("[data-psp-tab]")[1], {view: 300, content: 900, start: 80, size: 130});

        qa("[data-psp-tab]")[1].click();

        expect(bar.scrollLeft).toBe(0);
    });

    it("does not scroll at all when the whole tab bar fits", async () => {
        mockState.frontend = "mobile";
        const {qa, q} = await open(twoTabs());
        const bar = q<HTMLElement>(`.${TAB_BAR_SCROLL_CLASS}`) as HTMLElement;
        stubScrollBox(bar, qa("[data-psp-tab]")[1], {view: 600, content: 600, start: 300, size: 130});

        qa("[data-psp-tab]")[1].click();

        expect(bar.scrollLeft).toBe(0);
    });

    it("scrolls on the next frame when the tab bar has no width yet", async () => {
        mockState.frontend = "mobile";
        const {qa, q} = await open(twoTabs());
        const bar = q<HTMLElement>(`.${TAB_BAR_SCROLL_CLASS}`) as HTMLElement;
        const target = qa("[data-psp-tab]")[1];
        // 抽屉刚挂上：宽度还是 0，这一帧量不出要不要滚。
        stubScrollBox(bar, target, {view: 0, content: 900, start: 520, size: 130});
        target.click();
        expect(bar.scrollLeft).toBe(0);

        stubScrollBox(bar, target, {view: 300, content: 900, start: 520, size: 130});
        await nextFrame();

        expect(bar.scrollLeft).toBe(350);
    });

    it("fades the end of the mobile tab bar while tabs remain past it", async () => {
        mockState.frontend = "mobile";
        const {qa, q} = await open(twoTabs());
        const bar = q<HTMLElement>(`.${TAB_BAR_SCROLL_CLASS}`) as HTMLElement;
        // 一屏 300px、内容 900px：停在最左边时只有右端还有页签没露出来
        stubScrollBox(bar, qa("[data-psp-tab]")[1], {view: 300, content: 900, start: 520, size: 130});
        bar.dispatchEvent(new Event("scroll"));
        expect(bar.classList.contains(TAB_BAR_MORE_END_CLASS)).toBe(true);
        expect(bar.classList.contains(TAB_BAR_MORE_START_CLASS)).toBe(false);

        // 滑到中间：两端都有
        bar.scrollLeft = 300;
        bar.dispatchEvent(new Event("scroll"));
        expect(bar.classList.contains(TAB_BAR_MORE_START_CLASS)).toBe(true);
        expect(bar.classList.contains(TAB_BAR_MORE_END_CLASS)).toBe(true);

        // 滑到头：右端的渐隐收掉，不能留一条永远淡着的死边
        bar.scrollLeft = 600;
        bar.dispatchEvent(new Event("scroll"));
        expect(bar.classList.contains(TAB_BAR_MORE_START_CLASS)).toBe(true);
        expect(bar.classList.contains(TAB_BAR_MORE_END_CLASS)).toBe(false);
    });

    it("does not fade either end when the whole tab bar fits", async () => {
        mockState.frontend = "mobile";
        const {qa, q} = await open(twoTabs());
        const bar = q<HTMLElement>(`.${TAB_BAR_SCROLL_CLASS}`) as HTMLElement;
        stubScrollBox(bar, qa("[data-psp-tab]")[1], {view: 600, content: 600, start: 300, size: 130});
        bar.dispatchEvent(new Event("scroll"));

        expect(bar.classList.contains(TAB_BAR_MORE_START_CLASS)).toBe(false);
        expect(bar.classList.contains(TAB_BAR_MORE_END_CLASS)).toBe(false);
    });

    it("does not fade an edge until the tab bar has been laid out", async () => {
        mockState.frontend = "mobile";
        const {qa, q} = await open(twoTabs());
        const bar = q<HTMLElement>(`.${TAB_BAR_SCROLL_CLASS}`) as HTMLElement;
        // 抽屉刚挂上：宽度还是 0，这时量出来的「右端还有」是假的
        stubScrollBox(bar, qa("[data-psp-tab]")[1], {view: 0, content: 900, start: 520, size: 130});
        bar.dispatchEvent(new Event("scroll"));
        expect(bar.classList.contains(TAB_BAR_MORE_END_CLASS)).toBe(false);

        // 量到宽度再滚一下，右端才渐隐
        stubScrollBox(bar, qa("[data-psp-tab]")[1], {view: 300, content: 900, start: 520, size: 130});
        bar.dispatchEvent(new Event("scroll"));
        expect(bar.classList.contains(TAB_BAR_MORE_END_CLASS)).toBe(true);
    });

    it("revealing a remembered tab keeps the fade in step with the new scroll position", async () => {
        mockState.frontend = "mobile";
        const host = new FakeHost();
        host.files.set("feature-panel-state", {tab: "appearance"});
        const release = gatePanelState(host);
        const {qa, q} = await open(twoTabs(), {}, host);
        const bar = q<HTMLElement>(`.${TAB_BAR_SCROLL_CLASS}`) as HTMLElement;
        stubScrollBox(bar, qa("[data-psp-tab]")[1], {view: 300, content: 900, start: 520, size: 130});

        release();
        await vi.waitFor(() => expect(qa("[data-psp-tab]")[1].getAttribute("aria-selected")).toBe("true"));

        // 滚到 350，离头（600）还有余量：不等 scroll 事件，两端当场都渐隐
        expect(bar.scrollLeft).toBe(350);
        expect(bar.classList.contains(TAB_BAR_MORE_START_CLASS)).toBe(true);
        expect(bar.classList.contains(TAB_BAR_MORE_END_CLASS)).toBe(true);
    });

    it("keeps mobile tab bar arrows hidden by default and applies the new tab bar style immediately on toggle", async () => {
        mockState.frontend = "mobile";
        const {qa, q} = await open(twoTabs());
        const panel = q<HTMLElement>(`.${PANEL_CLASS}`) as HTMLElement;
        const bar = q<HTMLElement>(`.${TAB_BAR_SCROLL_CLASS}`) as HTMLElement;
        const startArrow = q<HTMLButtonElement>('[data-psp-tabbar-scroll="start"]') as HTMLButtonElement;
        const endArrow = q<HTMLButtonElement>('[data-psp-tabbar-scroll="end"]') as HTMLButtonElement;

        // 默认关闭新版页签栏：即使存在溢出也不加修饰类、不显示箭头
        stubScrollBox(bar, qa("[data-psp-tab]")[1], {view: 300, content: 900, start: 520, size: 130});
        bar.dispatchEvent(new Event("scroll"));
        expect(panel.classList.contains(MOBILE_NEW_TAB_BAR_CLASS)).toBe(false);
        expect(bar.classList.contains(TAB_BAR_MORE_END_CLASS)).toBe(true);
        expect(endArrow.classList.contains(TAB_BAR_ARROW_VISIBLE_CLASS)).toBe(false);
        expect(endArrow.getAttribute("aria-hidden")).toBe("true");
        expect(endArrow.tabIndex).toBe(-1);

        // 面板开着时打开开关：立刻加上修饰类并亮出右箭头
        setMobileNewTabBarEnabled(true);
        expect(panel.classList.contains(MOBILE_NEW_TAB_BAR_CLASS)).toBe(true);
        expect(startArrow.classList.contains(TAB_BAR_ARROW_VISIBLE_CLASS)).toBe(false);
        expect(endArrow.classList.contains(TAB_BAR_ARROW_VISIBLE_CLASS)).toBe(true);
        expect(endArrow.getAttribute("aria-hidden")).toBe("false");
        expect(endArrow.tabIndex).toBe(0);

        // 滑到中间：左右箭头同时显示
        bar.scrollLeft = 300;
        bar.dispatchEvent(new Event("scroll"));
        expect(startArrow.classList.contains(TAB_BAR_ARROW_VISIBLE_CLASS)).toBe(true);
        expect(endArrow.classList.contains(TAB_BAR_ARROW_VISIBLE_CLASS)).toBe(true);

        // 滑到最右端：只显示左箭头，右箭头淡出隐藏
        bar.scrollLeft = 600;
        bar.dispatchEvent(new Event("scroll"));
        expect(startArrow.classList.contains(TAB_BAR_ARROW_VISIBLE_CLASS)).toBe(true);
        expect(endArrow.classList.contains(TAB_BAR_ARROW_VISIBLE_CLASS)).toBe(false);
        expect(endArrow.getAttribute("aria-hidden")).toBe("true");
        expect(endArrow.tabIndex).toBe(-1);

        // 再次关闭开关：立刻退回原版样式并收起箭头
        setMobileNewTabBarEnabled(false);
        expect(panel.classList.contains(MOBILE_NEW_TAB_BAR_CLASS)).toBe(false);
        expect(startArrow.classList.contains(TAB_BAR_ARROW_VISIBLE_CLASS)).toBe(false);
        expect(startArrow.getAttribute("aria-hidden")).toBe("true");
        expect(startArrow.tabIndex).toBe(-1);
    });

    it("clicking mobile tab bar arrows scrolls by 70% of the visible width and respects reduced motion", async () => {
        mockState.frontend = "mobile";
        setMobileNewTabBarEnabled(true);
        const {qa, q} = await open(twoTabs());
        const bar = q<HTMLElement>(`.${TAB_BAR_SCROLL_CLASS}`) as HTMLElement;
        const startArrow = q<HTMLButtonElement>('[data-psp-tabbar-scroll="start"]') as HTMLButtonElement;
        const endArrow = q<HTMLButtonElement>('[data-psp-tabbar-scroll="end"]') as HTMLButtonElement;
        stubScrollBox(bar, qa("[data-psp-tab]")[1], {view: 300, content: 900, start: 520, size: 130});

        const scrollBy = vi.fn();
        bar.scrollBy = scrollBy;

        const originalMatchMedia = window.matchMedia;
        try {
            window.matchMedia = vi.fn().mockReturnValue({matches: false}) as unknown as typeof window.matchMedia;
            endArrow.click();
            expect(scrollBy).toHaveBeenLastCalledWith({left: 210, behavior: "smooth"});

            startArrow.click();
            expect(scrollBy).toHaveBeenLastCalledWith({left: -210, behavior: "smooth"});

            window.matchMedia = vi.fn().mockReturnValue({matches: true}) as unknown as typeof window.matchMedia;
            endArrow.click();
            expect(scrollBy).toHaveBeenLastCalledWith({left: 210, behavior: "auto"});
        } finally {
            window.matchMedia = originalMatchMedia;
        }
    });

    it("the desktop tab list scrolls the selected tab into view as well", async () => {
        const {qa, q} = await open(twoTabs());
        const list = q<HTMLElement>(`.${PANEL_CLASS}__tabs`) as HTMLElement;
        stubScrollBox(list, qa("[data-psp-tab]")[1], {
            view: 100,
            content: 260,
            start: 150,
            size: 48,
            vertical: true,
        });

        qa("[data-psp-tab]")[1].click();

        expect(list.scrollTop).toBe(98);
    });
});

describe("write on change", () => {
    it("no save or cancel button in the footer and the action region stays collapsed", async () => {
        const {q, qa} = await open();
        expect(qa("[data-ss-save]")).toHaveLength(0);
        expect(qa("[data-ss-cancel]")).toHaveLength(0);
        expect(q(".b3-dialog__action")?.classList.contains("fn__none")).toBe(true);
        expect(q(".b3-dialog__action")?.children).toHaveLength(0);
    });

    it("a switch change is persisted at once without pressing anything", async () => {
        const {q, host} = await open();
        const toggle = q<HTMLInputElement>('[data-psp-switch="alpha::enabled"]')!;
        toggle.checked = true;
        fire(toggle, "change");

        await vi.waitFor(() => expect(host.files.get("feature-alpha")).toMatchObject({enabled: true}));
        expect(mockState.settings[0].closed).toBe(false);
    });

    it("a select change is persisted at once", async () => {
        const {q, host} = await open();
        const select = q<HTMLSelectElement>('[data-psp-select="alpha::mode"]')!;
        select.value = "manual";
        fire(select, "change");

        await vi.waitFor(() => expect(host.files.get("feature-alpha")).toMatchObject({mode: "manual"}));
    });

    it("a number is persisted on blur (change) and clamped to min / max", async () => {
        const {q, host} = await open();
        const number = q<HTMLInputElement>('[data-psp-number="alpha::size"]')!;
        number.value = "40";
        fire(number, "change");

        await vi.waitFor(() => expect(host.files.get("feature-alpha")).toMatchObject({size: 24}));
        expect(number.value).toBe("24");
    });

    it("an emptied number counts as 0 and is clamped to min before saving", async () => {
        // type=number 的输入框拿不到真正的非数字值（非法输入会被浏览器清成空串），
        // 所以这里覆盖的是「清空」这条真实路径：空串 -> 0 -> 夹到 min
        const {q, host} = await open();
        const number = q<HTMLInputElement>('[data-psp-number="alpha::size"]')!;
        number.value = "";
        fire(number, "change");

        await vi.waitFor(() => expect(host.files.get("feature-alpha")).toMatchObject({size: 8}));
        expect(number.value).toBe("8");
    });

    it("text input coalesces writes within the quiet period, so several keystrokes save once", async () => {
        const {q, host} = await open();
        const input = q<HTMLInputElement>('[data-psp-text="alpha::label"]')!;
        for (const value of ["e", "ed", "edited"]) {
            input.value = value;
            fire(input, "input");
        }
        // 静默期没到之前不写
        expect(host.saveData).not.toHaveBeenCalled();

        await vi.waitFor(() => expect(host.files.get("feature-alpha")).toMatchObject({label: "edited"}));
        expect(host.saveData).toHaveBeenCalledTimes(1);
    });

    it("a textarea shares the text quiet period: typing coalesces and blur writes at once", async () => {
        const {q, host} = await open([featureOf("area", {
            settings: [
                {kind: "switch", key: "enabled", title: "alpha.enabled", default: false},
                {kind: "textarea", key: "authors", title: "area.authors", default: ""},
            ],
        })]);
        const area = q<HTMLTextAreaElement>('[data-psp-textarea="area::authors"]')!;
        area.value = "acme\nfoo";
        fire(area, "input");
        expect(host.saveData).not.toHaveBeenCalled();

        fire(area, "change");
        await vi.waitFor(() => expect(host.files.get("feature-area")).toMatchObject({authors: "acme\nfoo"}));
    });

    it("continuous typing restarts the timer from the last input", async () => {
        vi.useFakeTimers();
        try {
            const {q, host} = await open();
            const input = q<HTMLInputElement>('[data-psp-text="alpha::label"]')!;

            input.value = "a";
            fire(input, "input");
            await vi.advanceTimersByTimeAsync(300);
            input.value = "ab";
            fire(input, "input");
            await vi.advanceTimersByTimeAsync(300);
            // 距第一次输入 600ms，但距最后一次只有 300ms：静默期要从最后一次算起
            expect(host.saveData).not.toHaveBeenCalled();

            await vi.advanceTimersByTimeAsync(150);
            expect(host.saveData).toHaveBeenCalledTimes(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it("one feature's immediate write does not swallow another feature's pending write", async () => {
        const {q, host} = await open([featureOf("alpha"), featureOf("beta")]);
        const text = q<HTMLInputElement>('[data-psp-text="alpha::label"]')!;
        text.value = "pending";
        fire(text, "input");
        expect(host.saveData).not.toHaveBeenCalled();

        // 开关是一次立即提交：它清掉的计时器是共用那一个，必须给还在静默期的 alpha 重新排上
        const toggle = q<HTMLInputElement>('[data-psp-switch="beta::enabled"]')!;
        toggle.checked = true;
        fire(toggle, "change");

        await vi.waitFor(() => expect(host.files.get("feature-alpha")).toMatchObject({label: "pending"}));
    });

    it("blurring before the quiet period saves at once and only once", async () => {
        const {q, host} = await open();
        const input = q<HTMLInputElement>('[data-psp-text="alpha::label"]')!;
        input.value = "now";
        fire(input, "input");
        fire(input, "change");

        await vi.waitFor(() => expect(host.saveData).toHaveBeenCalledTimes(1));
        expect(host.files.get("feature-alpha")).toMatchObject({label: "now"});
    });

    it("typing during a write does not let the next quiet write carry a stale value", async () => {
        const {q, host} = await open();
        let releaseFirstWrite: (() => void) | undefined;
        const firstWrite = new Promise<void>((resolve) => {
            releaseFirstWrite = resolve;
        });
        host.saveData.mockImplementationOnce(async (name: string, value: unknown): Promise<unknown> => {
            await firstWrite;
            host.files.set(name, JSON.parse(JSON.stringify(value)));
            return {code: 0};
        });
        const input = q<HTMLInputElement>('[data-psp-text="alpha::label"]')!;
        input.value = "first pass";
        fire(input, "input");
        fire(input, "change");
        await vi.waitFor(() => expect(host.saveData).toHaveBeenCalledTimes(1));
        input.value = "second pass";
        fire(input, "input");
        releaseFirstWrite?.();
        await vi.waitFor(() => expect(host.saveData).toHaveBeenCalledTimes(2));
        expect(host.saveData.mock.calls[1]?.[1]).toMatchObject({label: "second pass"});
        expect(host.files.get("feature-alpha")).toMatchObject({label: "second pass"});
        expect(input.value).toBe("second pass");
    });

    it("typing during a write is neither overwritten by the echo nor truncated", async () => {
        const {q, host} = await open();
        let release: () => void = () => undefined;
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        host.saveData.mockImplementationOnce(async (name: string, value: unknown): Promise<unknown> => {
            await gate;
            host.files.set(name, JSON.parse(JSON.stringify(value)));
            return {code: 0};
        });
        const input = q<HTMLInputElement>('[data-psp-text="alpha::label"]')!;
        // 第一次输入后失焦：立即写盘，写盘卡在 gate 上
        input.value = "first pass";
        fire(input, "input");
        fire(input, "change");
        await vi.waitFor(() => expect(host.saveData).toHaveBeenCalledTimes(1));

        // 写盘还没回来就继续输入：新内容进下一批，还没进 store
        input.value = "first pass + new text";
        fire(input, "input");
        release();
        // 第一批写盘完成时的回显不能把用户正在输入的内容改回去
        await vi.waitFor(() => expect(host.files.get("feature-alpha")).toMatchObject({label: "first pass"}));
        expect(input.value).toBe("first pass + new text");

        // 再接着敲一个字：落盘的必须是完整内容，不能按被截断的值写
        input.value = `${input.value} again`;
        fire(input, "input");
        await vi.waitFor(() =>
            expect(host.files.get("feature-alpha")).toMatchObject({label: "first pass + new text again"})
        );
    });

    it("closing the panel flushes the edit that has not landed yet", async () => {
        const {q, host, panel} = await open();
        const input = q<HTMLInputElement>('[data-psp-text="alpha::label"]')!;
        input.value = "typed before closing";
        fire(input, "input");
        expect(host.saveData).not.toHaveBeenCalled();

        panel.close();

        await vi.waitFor(() => expect(host.files.get("feature-alpha")).toMatchObject({label: "typed before closing"}));
    });

    it("re-selecting the same option writes nothing", async () => {
        const {q, host} = await open(
            [featureOf("alpha")],
            {alpha: {enabled: false, size: 12, label: "hi", mode: "auto"}},
        );
        const select = q<HTMLSelectElement>('[data-psp-select="alpha::mode"]')!;
        select.value = "auto";
        fire(select, "change");
        await Promise.resolve();

        expect(host.saveData).not.toHaveBeenCalled();
    });

    it("a failed write rolls the control back to the stored value and shows the problem", async () => {
        const {q, host} = await open();
        host.rejectWrites = true;
        const toggle = q<HTMLInputElement>('[data-psp-switch="alpha::enabled"]')!;
        toggle.checked = true;
        fire(toggle, "change");

        const reported = (): boolean => mockState.messages.some((message) => message.text.includes("code 1: readonly"));
        await vi.waitFor(() => expect(reported()).toBe(true));
        expect(toggle.checked).toBe(false);
        expect(host.files.get("feature-alpha")).toBeUndefined();
        expect(mockState.settings[0].closed).toBe(false);
    });

    it("reopening shows the value read from disk", async () => {
        const {panel} = await open([featureOf("alpha")], {alpha: {enabled: true, label: "stored"}});
        panel.close();
        panel.show();
        const root = mockState.settings[mockState.settings.length - 1].dialog!.element;
        expect(root.querySelector<HTMLInputElement>('[data-psp-text="alpha::label"]')?.value).toBe("stored");
    });
});

describe("action rows", () => {
    it("a click runs at once and receives the feature id, plugin name and a config snapshot", async () => {
        const onClick = vi.fn();
        const {q} = await open([featureOf("alpha", {settings: alphaSettings(onClick)})]);
        (q('[data-psp-button="alpha::run"]') as HTMLElement).click();

        await vi.waitFor(() => expect(onClick).toHaveBeenCalledTimes(1));
        const context = onClick.mock.calls[0][0] as FeatureActionContext;
        expect(context.featureId).toBe("alpha");
        expect(context.pluginName).toBe("some-settings-siyuan");
        expect(context.i18n("alpha.run")).toBe("Run");
        expect(context.i18n("missing.key")).toBe("missing.key");
        const snapshot = context.configOf("alpha");
        expect(snapshot).toMatchObject({enabled: false, label: "hi"});
        // 快照是副本，改了不落盘
        snapshot.label = "local change";
        expect(context.configOf("alpha").label).toBe("hi");
    });

    it("an action rendered in two tabs runs only once", async () => {
        let finish: () => void = () => undefined;
        const onClick = vi.fn(() =>
            new Promise<void>((done) => {
                finish = done;
            })
        );
        const {qa} = await open([featureOf("alpha", {
            category: ["editor", "appearance"],
            settings: alphaSettings(onClick),
        })]);
        const buttons = qa('[data-psp-button="alpha::run"]') as HTMLButtonElement[];
        expect(buttons).toHaveLength(2);

        buttons[0].click();
        await vi.waitFor(() => expect(onClick).toHaveBeenCalledTimes(1));
        // 两份一起禁：切到另一个页签再点也进不来
        expect(buttons.every((button) => button.disabled)).toBe(true);
        buttons[1].click();
        await Promise.resolve();
        expect(onClick).toHaveBeenCalledTimes(1);

        // 结束后两份一起放开（面板里后面的用例还要用这个功能）
        finish();
        await vi.waitFor(() => expect(buttons.every((button) => !button.disabled)).toBe(true));
    });

    it("updateConfig writes at once and syncs the switch in the panel", async () => {
        let context: FeatureActionContext | undefined;
        const {q, host} = await open([featureOf("alpha", {
            settings: alphaSettings((actionContext) => {
                context = actionContext;
            }),
        })]);
        (q('[data-psp-button="alpha::run"]') as HTMLElement).click();
        await vi.waitFor(() => expect(context).toBeDefined());

        await context!.updateConfig("alpha", {enabled: true});

        expect(host.files.get("feature-alpha")).toMatchObject({enabled: true});
        expect(q<HTMLInputElement>('[data-psp-switch="alpha::enabled"]')?.checked).toBe(true);
    });

    it("clear, export and import all forward to the config store", async () => {
        let context: FeatureActionContext | undefined;
        const {q, host} = await open([featureOf("alpha", {
            settings: alphaSettings((actionContext) => {
                context = actionContext;
            }),
        })], {alpha: {enabled: true, label: "x"}});
        (q('[data-psp-button="alpha::run"]') as HTMLElement).click();
        await vi.waitFor(() => expect(context).toBeDefined());

        mockState.fetchSyncPost.mockResolvedValue({code: 0, data: [{name: "feature-alpha", isDir: false}]});
        await expect(context!.exportConfigs()).resolves.toEqual({alpha: {enabled: true, label: "x"}});
        await expect(context!.clearAllConfigs()).resolves.toBeUndefined();
        expect(host.files.size).toBe(0);
        await expect(context!.importConfigs({alpha: {enabled: true, label: "restored"}})).resolves.toEqual({
            applied: ["alpha"],
            skipped: [],
        });
        expect(host.files.get("feature-alpha")).toMatchObject({label: "restored"});
    });

    it("clearing drops input still pending in the quiet period", async () => {
        let context: FeatureActionContext | undefined;
        const {q, host} = await open([featureOf("alpha", {
            settings: alphaSettings((actionContext) => {
                context = actionContext;
            }),
        })], {alpha: {enabled: true, label: "x"}});
        (q('[data-psp-button="alpha::run"]') as HTMLElement).click();
        await vi.waitFor(() => expect(context).toBeDefined());

        // 静默期里的一次输入：还没落盘
        const input = q<HTMLInputElement>('[data-psp-text="alpha::label"]')!;
        input.value = "not saved yet";
        fire(input, "input");
        expect(host.saveData).not.toHaveBeenCalled();

        mockState.fetchSyncPost.mockResolvedValue({code: 0, data: [{name: "feature-alpha", isDir: false}]});
        await expect(context!.clearAllConfigs()).resolves.toBeUndefined();
        expect(host.files.size).toBe(0);

        // 静默期到点后也不能把刚清掉的文件写回来
        await new Promise((resolve) => setTimeout(resolve, 500));
        expect(host.saveData).not.toHaveBeenCalled();
        expect(host.files.size).toBe(0);
    });

    it("after a successful clear controls resync to defaults and remain usable", async () => {
        let context: FeatureActionContext | undefined;
        const {q, host} = await open([featureOf("alpha", {
            settings: alphaSettings((actionContext) => {
                context = actionContext;
            }),
        })], {alpha: {enabled: true, label: "x"}});
        (q('[data-psp-button="alpha::run"]') as HTMLElement).click();
        await vi.waitFor(() => expect(context).toBeDefined());
        mockState.fetchSyncPost.mockResolvedValue({code: 0, data: [{name: "feature-alpha", isDir: false}]});
        await expect(context!.clearAllConfigs()).resolves.toBeUndefined();
        expect(host.files.size).toBe(0);

        const input = q<HTMLInputElement>('[data-psp-text="alpha::label"]')!;
        expect(input.value).toBe("hi");
    });

    it("a failed clear leaves the panel usable", async () => {
        let context: FeatureActionContext | undefined;
        const {q, host} = await open([featureOf("alpha", {
            settings: alphaSettings((actionContext) => {
                context = actionContext;
            }),
        })], {alpha: {enabled: true, label: "x"}});
        (q('[data-psp-button="alpha::run"]') as HTMLElement).click();
        await vi.waitFor(() => expect(context).toBeDefined());
        mockState.fetchSyncPost.mockResolvedValue({code: 0, data: [{name: "feature-alpha", isDir: false}]});
        host.removeData.mockResolvedValue({code: 500, msg: "io error"});
        await expect(context!.clearAllConfigs()).rejects.toBeDefined();

        // 没有重载，封锁必须解除：用户还得能改设置
        const input = q<HTMLInputElement>('[data-psp-text="alpha::label"]')!;
        input.value = "editable after failure";
        fire(input, "input");
        fire(input, "change");
        await vi.waitFor(() =>
            expect(host.files.get("feature-alpha")).toMatchObject({label: "editable after failure"})
        );
    });

    it("import flushes pending input first so old input cannot overwrite the imported values", async () => {
        let context: FeatureActionContext | undefined;
        const {q, host} = await open([featureOf("alpha", {
            settings: alphaSettings((actionContext) => {
                context = actionContext;
            }),
        })], {alpha: {enabled: true, label: "x"}});
        (q('[data-psp-button="alpha::run"]') as HTMLElement).click();
        await vi.waitFor(() => expect(context).toBeDefined());

        // 静默期里的一次输入：还没落盘
        const input = q<HTMLInputElement>('[data-psp-text="alpha::label"]')!;
        input.value = "not saved yet";
        fire(input, "input");
        expect(host.saveData).not.toHaveBeenCalled();

        await expect(context!.importConfigs({alpha: {label: "imported value"}})).resolves.toMatchObject({
            applied: ["alpha"],
        });
        // 静默期到点后也不能用旧输入覆盖导入结果
        await new Promise((resolve) => setTimeout(resolve, 500));
        expect(host.files.get("feature-alpha")).toMatchObject({label: "imported value"});
    });

    it("after a successful import controls resync to imported values", async () => {
        let context: FeatureActionContext | undefined;
        const {q, host} = await open([featureOf("alpha", {
            settings: alphaSettings((actionContext) => {
                context = actionContext;
            }),
        })], {alpha: {enabled: true, label: "x"}});
        (q('[data-psp-button="alpha::run"]') as HTMLElement).click();
        await vi.waitFor(() => expect(context).toBeDefined());
        await expect(context!.importConfigs({alpha: {label: "imported value"}})).resolves.toBeDefined();

        const input = q<HTMLInputElement>('[data-psp-text="alpha::label"]')!;
        expect(input.value).toBe("imported value");
        expect(host.files.get("feature-alpha")).toMatchObject({label: "imported value"});
    });

    it("a failed import leaves the panel usable", async () => {
        let context: FeatureActionContext | undefined;
        const {q, host} = await open([featureOf("alpha", {
            settings: alphaSettings((actionContext) => {
                context = actionContext;
            }),
        })], {alpha: {enabled: true, label: "x"}});
        (q('[data-psp-button="alpha::run"]') as HTMLElement).click();
        await vi.waitFor(() => expect(context).toBeDefined());
        await expect(context!.importConfigs({alpha: {enabled: "yes"}})).rejects.toBeDefined();

        // 没有重载，封锁必须解除：用户还得能改设置
        const input = q<HTMLInputElement>('[data-psp-text="alpha::label"]')!;
        input.value = "editable after failure";
        fire(input, "input");
        fire(input, "change");
        await vi.waitFor(() =>
            expect(host.files.get("feature-alpha")).toMatchObject({label: "editable after failure"})
        );
    });

    it("cleanup registered by an action row runs on plugin unload and not on panel close", async () => {
        let context: FeatureActionContext | undefined;
        const onUnload = vi.fn();
        const {q, panel} = await open([featureOf("alpha", {
            settings: alphaSettings((actionContext) => {
                context = actionContext;
                actionContext.onUnload(onUnload);
            }),
        })]);
        (q('[data-psp-button="alpha::run"]') as HTMLElement).click();
        await vi.waitFor(() => expect(context).toBeDefined());
        expect(onUnload).not.toHaveBeenCalled();

        panel.close();
        expect(onUnload).not.toHaveBeenCalled();

        panel.dispose();
        expect(onUnload).toHaveBeenCalledTimes(1);
    });

    it("the function returned by onUnload cancels that single cleanup", async () => {
        let context: FeatureActionContext | undefined;
        const onUnload = vi.fn();
        const {q, panel} = await open([featureOf("alpha", {
            settings: alphaSettings((actionContext) => {
                context = actionContext;
            }),
        })]);
        (q('[data-psp-button="alpha::run"]') as HTMLElement).click();
        await vi.waitFor(() => expect(context).toBeDefined());

        const off = context!.onUnload(onUnload);
        off();
        panel.dispose();
        expect(onUnload).not.toHaveBeenCalled();
    });

    it("the button stays disabled while running so repeated clicks run once", async () => {
        let done: () => void = () => undefined;
        const onClick = vi.fn(() =>
            new Promise<void>((resolve) => {
                done = resolve;
            })
        );
        const {q} = await open([featureOf("alpha", {settings: alphaSettings(onClick)})]);
        const button = q<HTMLButtonElement>('[data-psp-button="alpha::run"]')!;

        button.click();
        button.click();
        expect(onClick).toHaveBeenCalledTimes(1);
        expect(button.disabled).toBe(true);

        done();
        await vi.waitFor(() => expect(button.disabled).toBe(false));
    });

    it("a throwing action row is isolated and reported, and the button becomes usable again", async () => {
        const onClick = vi.fn(() => {
            throw new Error("action failed");
        });
        const {q} = await open([featureOf("alpha", {settings: alphaSettings(onClick)})]);
        const button = q<HTMLButtonElement>('[data-psp-button="alpha::run"]')!;

        button.click();

        await vi.waitFor(() => expect(mockState.messages.some((m) => m.text.includes("action failed"))).toBe(true));
        expect(button.disabled).toBe(false);
    });

    it("an action row without a matching onClick only warns and never throws", async () => {
        const definitions = [featureOf("alpha", {
            settings: [{
                kind: "button",
                key: "run",
                title: "alpha.run",
                label: "alpha.runLabel",
                onClick: () => undefined,
            }],
        })];
        const {q} = await open(definitions);
        const button = q<HTMLButtonElement>('[data-psp-button="alpha::run"]')!;
        // 模拟「面板渲染完之后声明没了」：动作行找不到对应 onClick 时只能告警
        button.dataset.pspButton = "missing::run";
        expect(() => button.click()).not.toThrow();
        await vi.waitFor(() => expect(vi.mocked(console.warn)).toHaveBeenCalled());
    });
});

describe("buttons at the bottom of a note block", () => {
    const withActions = (onClick = vi.fn()): FeatureDefinition[] => [
        featureOf("alpha", {
            settings: [
                {
                    kind: "note",
                    key: "about",
                    text: "alpha.about",
                    values: {version: "1.0.1", repo: "https://github.com/wmy2981/some-settings-siyuan"},
                    actions: [
                        {key: "star", label: "alpha.runLabel", appearance: "block", icon: "iconGithub", onClick},
                    ],
                },
            ],
        }),
    ];

    it("a click runs onClick with a context keyed by feature id + key", async () => {
        const onClick = vi.fn();
        const opened = await open(withActions(onClick));
        const button = opened.q<HTMLButtonElement>(".some-settings-panel__note-actions button")!;
        expect(button.dataset.pspButton).toBe("alpha::star");
        button.click();
        await Promise.resolve();
        expect(onClick).toHaveBeenCalledWith(expect.objectContaining({featureId: "alpha"}));
    });

    it("an inline SVG icon (iconSvg) lands in the button untouched", async () => {
        const iconSvg = '<svg viewBox="0 0 32 32"><path fill="#f15bb5" d="M0 0h1v1H0z"/></svg>';
        const opened = await open([
            featureOf("alpha", {
                settings: [
                    {
                        kind: "note",
                        key: "about",
                        text: "alpha.about",
                        actions: [
                            {key: "donate", label: "alpha.runLabel", appearance: "block", iconSvg, onClick: vi.fn()},
                        ],
                    },
                ],
            }),
        ]);
        const button = opened.q<HTMLButtonElement>(".some-settings-panel__note-actions button")!;
        // 不加工：原样内联，交给内核的 .b3-button svg 规则缩到 16px
        expect(button.querySelector("svg path")?.getAttribute("fill")).toBe("#f15bb5");
        expect(button.querySelector("use")).toBeNull();
    });

    it("the button is disabled in read-only mode", async () => {
        window.siyuan.config.readonly = true;
        const onClick = vi.fn();
        const opened = await open(withActions(onClick));
        const button = opened.q<HTMLButtonElement>(".some-settings-panel__note-actions button")!;
        expect(button.disabled).toBe(true);
    });
});

describe("note block external links", () => {
    it("plugins get a chance to intercept and window.open is used only when none does", async () => {
        const {q} = await open();
        const anchor = q<HTMLAnchorElement>('[data-psp-row="alpha::about"] a')!;
        const event = new MouseEvent("click", {bubbles: true, cancelable: true});
        anchor.dispatchEvent(event);

        expect(event.defaultPrevented).toBe(true);
        expect(window.open).toHaveBeenCalledWith(anchor.href, "_blank");
    });

    it("a plugin object without an event bus is skipped and the link still opens", async () => {
        window.siyuan.ws.app.plugins = [{} as never];
        const {q} = await open();
        const anchor = q<HTMLAnchorElement>('[data-psp-row="alpha::about"] a')!;
        anchor.dispatchEvent(new MouseEvent("click", {bubbles: true, cancelable: true}));
        expect(window.open).toHaveBeenCalledWith(anchor.href, "_blank");
    });

    it("no link opens when any plugin's emit returns false", async () => {
        const emit = vi.fn(() => false);
        window.siyuan.ws.app.plugins = [{eventBus: {emit}} as never];
        const {q} = await open();
        const anchor = q<HTMLAnchorElement>('[data-psp-row="alpha::about"] a')!;
        anchor.dispatchEvent(new MouseEvent("click", {bubbles: true, cancelable: true}));

        expect(emit).toHaveBeenCalledWith("open-link", expect.objectContaining({href: anchor.href}));
        expect(window.open).not.toHaveBeenCalled();
    });
});

describe("failure paths", () => {
    it("a control whose feature is gone only warns and the change is dropped", async () => {
        const {q} = await open();
        const input = q<HTMLInputElement>('[data-psp-text="alpha::label"]')!;
        input.dataset.pspText = "missing::label";
        input.value = "discarded";
        expect(() => fire(input, "change")).not.toThrow();
        expect(vi.mocked(console.warn)).toHaveBeenCalledWith(expect.stringContaining("has no matching item"));
    });

    it("a write that throws without a problem list is still reported", async () => {
        const {q, store} = await open();
        store.patch = vi.fn(async () => {
            throw new Error("unexpected failure");
        });
        const toggle = q<HTMLInputElement>('[data-psp-switch="alpha::enabled"]')!;
        toggle.checked = true;
        fire(toggle, "change");

        await vi.waitFor(() =>
            expect(mockState.messages.some((m) => m.text.includes("unexpected failure"))).toBe(true)
        );
        expect(mockState.settings[0].closed).toBe(false);
    });

    it("an unknown control kind is skipped and the rest of the panel works", async () => {
        const definitions = [featureOf("alpha", {
            settings: [
                {kind: "switch", key: "enabled", title: "alpha.enabled", default: false},
                {kind: "mystery", key: "future", title: "alpha.future"} as unknown as SettingField,
                {kind: "text", key: "label", title: "alpha.label", default: "hi"},
            ],
        })];
        const {q} = await open(definitions);
        expect(q('[data-psp-row="alpha::future"]')).toBeNull();
        expect(q('[data-psp-text="alpha::label"]')).not.toBeNull();
    });
});

describe("layout and width", () => {
    it("desktop computes the width from the viewport and records the measured facts", async () => {
        const {root} = await open();
        const container = root.querySelector<HTMLElement>(".b3-dialog__container")!;
        expect(container.style.width).toBe("900px");
        expect(container.dataset.pspViewport).toBe("1200");
        expect(container.dataset.pspWidth).toBe("900");
        expect(container.dataset.pspNarrow).toBe("false");
    });

    it("a narrow screen keeps a margin and the cap still applies", async () => {
        setViewport(700);
        const {root} = await open();
        const container = root.querySelector<HTMLElement>(".b3-dialog__container")!;
        expect(container.style.width).toBe("676px");
        expect(container.dataset.pspNarrow).toBe("true");
    });

    it("a very narrow viewport stays above the minimum usable width", async () => {
        setViewport(300);
        const {root} = await open();
        expect(root.querySelector<HTMLElement>(".b3-dialog__container")?.style.width).toBe("280px");
    });

    it("the content region does not scroll and has no padding, each pane scrolls itself", async () => {
        const {root} = await open();
        const content = root.querySelector<HTMLElement>(".b3-dialog__content")!;
        expect(content.style.padding).toBe("0px");
        expect(content.style.overflow).toBe("hidden");
    });

    it("no width is written in a standalone settings window, the host fills it", async () => {
        mockState.settingAsWindow = true;
        const {root} = await open();
        const container = root.querySelector<HTMLElement>(".b3-dialog__container")!;
        expect(container.style.width).toBe("");
        expect(container.dataset.pspWidth).toBeUndefined();
    });

    it("no width is written on mobile, the host's bottom drawer owns it", async () => {
        mockState.frontend = "mobile";
        setViewport(420);
        const {root} = await open();
        const container = root.querySelector<HTMLElement>(".b3-dialog__container")!;
        expect(container.style.width).toBe("");
        expect(root.querySelector<HTMLElement>(".b3-dialog__content")?.style.overflow).toBe("auto");
    });

    it("falls back to window.innerWidth when documentElement reports no width", async () => {
        setViewport(0);
        window.innerWidth = 800;
        const {root} = await open();
        expect(root.querySelector<HTMLElement>(".b3-dialog__container")?.style.width).toBe("752px");
    });

    it("the width is recomputed after the viewport changes", async () => {
        vi.useFakeTimers();
        try {
            const {root} = await open();
            const container = root.querySelector<HTMLElement>(".b3-dialog__container")!;
            expect(container.style.width).toBe("900px");

            setViewport(500);
            vi.advanceTimersByTime(300);
            expect(container.style.width).toBe("476px");
            expect(container.dataset.pspNarrow).toBe("true");
        } finally {
            vi.useRealTimers();
        }
    });

    it("viewport listening stops once the host removes the dialog from the page", async () => {
        vi.useFakeTimers();
        try {
            const {root} = await open();
            const container = root.querySelector<HTMLElement>(".b3-dialog__container")!;
            root.remove();
            setViewport(500);
            vi.advanceTimersByTime(300);

            expect(container.style.width).toBe("900px");
            expect(vi.getTimerCount()).toBe(0);
        } finally {
            vi.useRealTimers();
        }
    });

    it("viewport listening stops after closing", async () => {
        vi.useFakeTimers();
        try {
            const {root, panel} = await open();
            const container = root.querySelector<HTMLElement>(".b3-dialog__container")!;
            panel.close();
            setViewport(500);
            vi.advanceTimersByTime(1000);
            expect(container.style.width).toBe("900px");
        } finally {
            vi.useRealTimers();
        }
    });
});

describe("close and dispose", () => {
    it("isOpen is false after close and the panel can open again", async () => {
        const {panel} = await open();
        panel.close();
        expect(panel.isOpen).toBe(false);
        panel.show();
        expect(panel.isOpen).toBe(true);
        expect(mockState.settings).toHaveLength(2);
    });

    it("dispose tears the panel down and is safe to repeat", async () => {
        const {panel} = await open();
        panel.dispose();
        expect(panel.isOpen).toBe(false);
        expect(() => panel.dispose()).not.toThrow();
    });

    it("an exception in a cleanup callback does not bubble out of dispose", async () => {
        let context: FeatureActionContext | undefined;
        const {q, panel} = await open([featureOf("alpha", {
            settings: alphaSettings((actionContext) => {
                context = actionContext;
                actionContext.onUnload(() => {
                    throw new Error("cleanup failed");
                });
            }),
        })]);
        (q('[data-psp-button="alpha::run"]') as HTMLElement).click();
        await vi.waitFor(() => expect(context).toBeDefined());

        expect(() => panel.dispose()).not.toThrow();
        expect(vi.mocked(console.error)).toHaveBeenCalled();
    });
});

/**
 * 全局搜索（issue #119）。
 *
 * 搜索是面板的过滤机制，开关由 `settings-search` 功能承载（默认开启）。这里按三块验证：
 * - 索引与匹配：能搜到什么、关键词怎么算命中；
 * - 显隐与恢复：命中后隐藏分类导航、聚合结果，清空后原样退回；
 * - 期间的状态：控件照常可用、待写文本不丢、高亮与快捷键。
 */
describe("search", () => {
    const HIT = `mark.${PANEL_CLASS}__hit`;
    const SEARCH = `.${PANEL_CLASS}--search`;

    const searchBox = (root: HTMLElement): HTMLInputElement => {
        const input = root.querySelector<HTMLInputElement>("[data-psp-search]");
        if (!input) {
            throw new Error("the panel has no search box");
        }
        return input;
    };

    /** 像用户打字那样改搜索框的值并触发 input。 */
    const typeQuery = (input: HTMLInputElement, value: string): void => {
        input.value = value;
        fire(input, "input");
    };

    const hidden = (element: Element | null | undefined): boolean => Boolean(element?.classList.contains("fn__none"));

    /** 在 document 上按一次键；面板的快捷键挂在捕获阶段。 */
    const press = (init: KeyboardEventInit & {isComposing?: boolean;}): KeyboardEvent => {
        const event = new KeyboardEvent("keydown", {bubbles: true, cancelable: true, ...init});
        if (init.isComposing) {
            Object.defineProperty(event, "isComposing", {value: true});
        }
        document.dispatchEvent(event);
        return event;
    };

    /** 同一页里放两个功能：命中一个，另一个应当整体收起。 */
    const twoInEditor = (): FeatureDefinition[] => [
        featureOf("alpha", {category: ["editor"]}),
        featureOf("secondary", {category: ["editor"]}),
    ];

    describe("position and initial state", () => {
        it("on desktop the search box sits at the top of the content region above the rows, not in the side bar", async () => {
            const {q} = await open(twoInEditor());
            const views = q(`.${PANEL_CLASS}__views`);
            const box = views?.querySelector(`.${PANEL_CLASS}__search`);
            expect(box).not.toBeNull();
            // 内容区的第一块是搜索框，第二块才是页签容器
            expect(views?.children[0]).toBe(box);
            expect(views?.children[1]?.className).toContain(`${PANEL_CLASS}__panes`);
            // 左侧栏只剩分类列表
            expect(q(`.${PANEL_CLASS}__side`)?.querySelector("[data-psp-search]")).toBeNull();
            expect(box?.querySelector("[data-psp-search]")).not.toBeNull();
        });

        it("on mobile the search box sits below the panel title and above the tab bar", async () => {
            mockState.frontend = "mobile";
            const {panelElement} = await open(twoInEditor());
            expect(panelElement.children[0]?.className).toContain(`${PANEL_CLASS}__search`);
            expect(panelElement.children[1]?.className).toContain("layout-tab-bar");
        });

        it("opening the panel does not focus the search box, so mobile shows no keyboard", async () => {
            mockState.frontend = "mobile";
            const {root} = await open(twoInEditor());
            expect(document.activeElement).not.toBe(searchBox(root));
        });

        it("the search placeholder comes from i18n", async () => {
            const {root} = await open(twoInEditor());
            expect(searchBox(root).getAttribute("placeholder")).toBe("Search...");
        });

        it("the clear button stays hidden until something is typed", async () => {
            const {root, q} = await open(twoInEditor());
            const clear = q("[data-psp-search-clear]") as HTMLButtonElement;
            expect(hidden(clear)).toBe(true);

            typeQuery(searchBox(root), "Alpha");
            expect(hidden(clear)).toBe(false);

            typeQuery(searchBox(root), "");
            expect(hidden(clear)).toBe(true);
        });

        it("clicking clear returns to the category view and keeps the focus in the search box", async () => {
            const {root, q, panel} = await open(twoInEditor());
            const input = searchBox(root);
            typeQuery(input, "Alpha feature");
            expect(q(`.${PANEL_CLASS}`)?.classList.contains(`${PANEL_CLASS}--search`)).toBe(true);

            (q("[data-psp-search-clear]") as HTMLButtonElement).click();

            expect(input.value).toBe("");
            expect(q(`.${PANEL_CLASS}`)?.classList.contains(`${PANEL_CLASS}--search`)).toBe(false);
            expect(hidden(q('[data-psp-item="secondary"]'))).toBe(false);
            expect(document.activeElement).toBe(input);
            expect(panel.isOpen).toBe(true);
        });

        it("the clear button hides again after Esc clears the query", async () => {
            const {root, q} = await open(twoInEditor());
            const input = searchBox(root);
            const clear = q("[data-psp-search-clear]") as HTMLButtonElement;
            typeQuery(input, "Alpha");
            expect(hidden(clear)).toBe(false);

            press({key: "Escape"});
            expect(input.value).toBe("");
            expect(hidden(clear)).toBe(true);
        });
    });

    describe("the feature switch", () => {
        /** 「设置面板搜索」本身也是一个功能：默认开启，面板靠它的配置变化显隐搜索框。 */
        const searchFeature = (): FeatureDefinition =>
            featureOf(SEARCH_FEATURE_ID, {
                category: ["plugin"],
                settings: [{kind: "switch", key: "enabled", title: "alpha.enabled", default: true}],
            });

        it("hides the search box and leaves every search shortcut to the host when it is off", async () => {
            setSearchEnabled(false);
            const {root, q} = await open(twoInEditor());

            expect(hidden(q(`.${PANEL_CLASS}__search`))).toBe(true);
            expect(press({key: "f", ctrlKey: true}).defaultPrevented).toBe(false);
            expect(press({key: "/"}).defaultPrevented).toBe(false);
            expect(document.activeElement).not.toBe(searchBox(root));
        });

        it("turning it off while the panel is open hides the box and returns an active search to the category view", async () => {
            const {q, panelElement, store} = await open([...twoInEditor(), searchFeature()]);
            const input = q<HTMLInputElement>("[data-psp-search]") as HTMLInputElement;
            typeQuery(input, "Alpha");
            expect(panelElement.classList.contains(`${PANEL_CLASS}--search`)).toBe(true);

            setSearchEnabled(false);
            await store.patch(SEARCH_FEATURE_ID, {enabled: false});

            expect(hidden(q(`.${PANEL_CLASS}__search`))).toBe(true);
            expect(input.value).toBe("");
            expect(panelElement.classList.contains(`${PANEL_CLASS}--search`)).toBe(false);
            expect(hidden(q('[data-psp-item="secondary"]'))).toBe(false);

            setSearchEnabled(true);
            await store.patch(SEARCH_FEATURE_ID, {enabled: true});
            expect(hidden(q(`.${PANEL_CLASS}__search`))).toBe(false);
        });
    });

    describe("index and matching", () => {
        it("internal ids and field keys are always searchable and ignore case", async () => {
            const {root, q} = await open(twoInEditor());
            const input = searchBox(root);

            typeQuery(input, "ALPHA");
            expect(hidden(q('[data-psp-item="alpha"]'))).toBe(false);
            expect(hidden(q('[data-psp-item="secondary"]'))).toBe(true);

            typeQuery(input, "SIZE");
            expect(hidden(q('[data-psp-item="alpha"]'))).toBe(false);
        });

        it("every keyword must land on one field: a hit cannot be assembled across fields", async () => {
            const {root, q} = await open(twoInEditor());
            const input = searchBox(root);
            const empty = q(`.${PANEL_CLASS}__search-empty`);

            // 「功能」只在功能名里，「说明」只在功能说明里：一个字段都凑不齐
            typeQuery(input, "feature description");
            expect(hidden(empty)).toBe(false);
            // 同一个字段里都有 → 命中（说明是「甲的说明」）
            typeQuery(input, "alpha description");
            expect(hidden(empty)).toBe(true);
            expect(hidden(q('[data-psp-item="alpha"]'))).toBe(false);
        });

        it("a textarea placeholder is part of the search index", async () => {
            const {root, q} = await open([featureOf("area", {
                settings: [
                    {kind: "switch", key: "enabled", title: "alpha.enabled", default: false},
                    {
                        kind: "textarea",
                        key: "authors",
                        title: "area.authors",
                        placeholder: "area.authors.ph",
                        default: "",
                    },
                ],
            })]);
            typeQuery(searchBox(root), "Authors placeholder");
            expect(hidden(q('[data-psp-item="area"]'))).toBe(false);
        });

        it("the language versions of static text share one match domain, so a hit in another language is not highlighted", async () => {
            const {root, q, qa} = await open([featureOf("alpha", {
                settings: [
                    {kind: "switch", key: "enabled", title: "alpha.enabled", default: false},
                    {kind: "switch", key: "extra", title: "common.enabled", default: false},
                ],
            })]);
            const input = searchBox(root);

            // 界面上显示的是中文「启用」，搜英文 enable 也要命中
            typeQuery(input, "enable");
            expect(hidden(q('[data-psp-item="alpha"]'))).toBe(false);
            // 命中的是另一份语言版本：不显示额外来源，也不强行把英文文案拉出来
            expect(qa(HIT)).toHaveLength(0);
            expect(q('[data-psp-item="alpha"]')?.textContent).not.toContain("Enable");
        });

        it("a category name hit shows every feature of that category", async () => {
            const {root, q} = await open([
                featureOf("alpha", {category: ["editor"]}),
                featureOf("secondary", {category: ["appearance"]}),
            ]);
            const input = searchBox(root);

            typeQuery(input, "Editor");
            expect(hidden(q('[data-psp-item="alpha"]'))).toBe(false);
            expect(hidden(q('[data-psp-item="secondary"]'))).toBe(true);
            expect(hidden(q('[data-psp-tab-panel="appearance"]'))).toBe(true);
            expect(hidden(q('[data-psp-search-group="editor"]'))).toBe(false);
            // 分类名命中也要能聚合成结果视图：导航收起、面板挂上搜索类
            expect(q(`.${PANEL_CLASS}`)?.classList.contains(SEARCH.replace(".", ""))).toBe(true);
        });

        it("a feature in several categories shows up under every matching group", async () => {
            const {root, qa} = await open([featureOf("alpha", {category: ["editor", "appearance"]})]);
            typeQuery(searchBox(root), "Alpha feature");
            expect(qa('[data-psp-tab-panel="editor"]')[0].classList.contains("fn__none")).toBe(false);
            expect(qa('[data-psp-tab-panel="appearance"]')[0].classList.contains("fn__none")).toBe(false);
            const editorRows = qa('[data-psp-tab-panel="editor"] [data-psp-item="alpha"]');
            const appearanceRows = qa('[data-psp-tab-panel="appearance"] [data-psp-item="alpha"]');
            // 两个页签各一份，都露出来；行数不写死，跟着 fixture 走
            expect(editorRows.length).toBeGreaterThan(0);
            expect(appearanceRows).toHaveLength(editorRows.length);
            expect([...editorRows, ...appearanceRows].every((row) => !row.classList.contains("fn__none"))).toBe(true);
            // 分类名命中只翻出一组：搜「Editor」时外观组仍然收起
            typeQuery(searchBox(root), "Editor");
            expect(qa('[data-psp-tab-panel="appearance"]')[0].classList.contains("fn__none")).toBe(true);
        });

        it("a feature hit shows all its visible settings, including fields that did not match", async () => {
            const {root, q, qa} = await open(twoInEditor());
            const input = searchBox(root);

            typeQuery(input, "Alpha description");
            const rows = qa('[data-psp-item="alpha"]');
            // 开关行 + 数字 + 文本 + 下拉 + 说明块 + 动作行
            expect(rows).toHaveLength(6);
            expect(rows.every((row) => !hidden(row))).toBe(true);
            expect(q('[data-psp-item="secondary"]')?.classList.contains("fn__none")).toBe(true);
        });

        it("categories and features keep the declared order instead of a relevance order", async () => {
            // 声明顺序是「外观」在前，但结果分组按 FEATURE_CATEGORIES 的顺序（编辑器在前）
            const {root, qa} = await open([
                featureOf("secondary", {category: ["appearance"]}),
                featureOf("alpha", {category: ["editor"]}),
            ]);
            typeQuery(searchBox(root), "feature");
            const groups = qa("[data-psp-search-group]")
                .filter((group) => !hidden(group))
                .map((group) => group.dataset.pspSearchGroup);
            expect(groups).toEqual(["editor", "appearance"]);
        });

        it("with no results only the empty state shows, with no empty categories and no clear button", async () => {
            const {root, q, qa} = await open(twoInEditor());
            typeQuery(searchBox(root), "no such setting");

            expect(qa("[data-psp-tab-panel]").every((pane) => hidden(pane))).toBe(true);
            const empty = q(`.${PANEL_CLASS}__search-empty`);
            expect(hidden(empty)).toBe(false);
            expect(empty?.textContent).toBe("No results");
            expect(qa(HIT)).toHaveLength(0);
        });
    });

    describe("visibility and restore", () => {
        it("a query collapses the category navigation but keeps the search box", async () => {
            const {root, q} = await open(twoInEditor());
            const input = searchBox(root);
            typeQuery(input, "Alpha");

            // 桌面端整根左侧栏（分类列表）收起，搜索框在内容区里，照旧可用。
            // 收起交给 `--search` 那段 CSS 的宽度过渡：这里刻意不加 fn__none，
            // display:none 会让收起 / 展开变成硬跳
            expect(q(`.${PANEL_CLASS}`)?.classList.contains(`${PANEL_CLASS}--search`)).toBe(true);
            expect(hidden(q(`.${PANEL_CLASS}__side`))).toBe(false);
            expect(hidden(input.closest(`.${PANEL_CLASS}__search`))).toBe(false);
            expect(hidden(q(`.${PANEL_CLASS}__views`))).toBe(false);
        });

        it("on mobile the top tab bar collapses through a transition rather than display:none", async () => {
            mockState.frontend = "mobile";
            const {root, q, panelElement} = await open(twoInEditor());
            typeQuery(searchBox(root), "Alpha");
            expect(panelElement.classList.contains(`${PANEL_CLASS}--search`)).toBe(true);
            // 收起交给 `--search` 那段 height 过渡：塞 fn__none 就没有过渡，一开一收是硬跳
            expect(hidden(q(".layout-tab-bar"))).toBe(false);
        });

        it("on mobile the measured tab bar height goes to CSS before collapsing and is handed back to the content afterwards", async () => {
            mockState.frontend = "mobile";
            const {root, q} = await open(twoInEditor());
            const bar = q<HTMLElement>(".layout-tab-bar") as HTMLElement;
            // jsdom 量不出高度，这里给一个「内容撑出来的高度」
            const measured = vi.spyOn(bar, "offsetHeight", "get").mockReturnValue(42);
            const input = searchBox(root);

            typeQuery(input, "Alpha");
            expect(bar.style.getPropertyValue("--psp-tabbar-height")).toBe("42px");

            typeQuery(input, "");
            // 展开要从 0 长回 42px，起点这时候还不能删
            expect(bar.style.getPropertyValue("--psp-tabbar-height")).toBe("42px");
            // 过渡结束（200ms）之后删掉，高度回到 auto：方向变了、页签折行了也不会被死数卡住
            await vi.waitFor(() => expect(bar.style.getPropertyValue("--psp-tabbar-height")).toBe(""), {
                timeout: 1000,
            });
            measured.mockRestore();
        });

        it("searching during the transition does not take the mid-animation height as the start", async () => {
            mockState.frontend = "mobile";
            const {root, q} = await open(twoInEditor());
            const bar = q<HTMLElement>(".layout-tab-bar") as HTMLElement;
            const measured = vi.spyOn(bar, "offsetHeight", "get").mockReturnValue(42);
            const input = searchBox(root);

            typeQuery(input, "Alpha");
            // 展开途中高度还在动画里（量到 0），这时候再搜一次不能拿 0 覆盖掉起点
            typeQuery(input, "");
            measured.mockReturnValue(0);
            typeQuery(input, "Alpha");

            expect(bar.style.getPropertyValue("--psp-tabbar-height")).toBe("42px");
            measured.mockRestore();
        });

        it("clearing restores categories, tabs, rows and the last-row mark", async () => {
            const {root, q, qa} = await open(twoInEditor());
            const input = searchBox(root);

            typeQuery(input, "Alpha description");
            typeQuery(input, "");

            expect(q(`.${PANEL_CLASS}`)?.classList.contains(`${PANEL_CLASS}--search`)).toBe(false);
            expect(hidden(q(`.${PANEL_CLASS}__side`))).toBe(false);
            expect(qa(".config-item").every((row) => !hidden(row))).toBe(true);
            expect(hidden(q('[data-psp-search-group="editor"]'))).toBe(true);
            expect(hidden(q(`.${PANEL_CLASS}__search-empty`))).toBe(true);
            // 最后一行标记回到整页最后一行（第二个功能的动作行）
            const last = qa(".config-item--last-visible");
            expect(last).toHaveLength(1);
            expect(last[0].dataset.pspItem).toBe("secondary");
        });

        it("switching queries repeatedly still leaves one last-row mark per pane", async () => {
            const {root, qa} = await open(twoInEditor());
            const input = searchBox(root);

            for (const query of ["Alpha feature", "Secondary feature", "Alpha feature"]) {
                typeQuery(input, query);
                const marked = qa(".config-item--last-visible");
                expect(marked).toHaveLength(1);
                const visible = qa(".config-item").filter((row) => !hidden(row));
                expect(marked[0]).toBe(visible[visible.length - 1]);
            }
        });

        it("clearing the search leaves no adjacent text nodes", async () => {
            const {root, qa} = await open(twoInEditor());
            const input = searchBox(root);
            // 只命中标题的第一个字：高亮会把「甲功能」切成 mark + 文本两段，
            // 收尾时如果不合并相邻文本节点，这里就会留下两个并排的 Text
            typeQuery(input, "Alpha");
            typeQuery(input, "");

            const hasAdjacentText = (element: Element): boolean => {
                let previousWasText = false;
                for (const node of [...element.childNodes]) {
                    const isText = node.nodeType === 3;
                    if (isText && previousWasText) {
                        return true;
                    }
                    previousWasText = isText;
                }
                return false;
            };
            expect(qa(".config-item__main").some(hasAdjacentText)).toBe(false);
        });

        it("after filtering the closing mark still lands on the last child row of each visible feature", async () => {
            const {root, qa} = await open(twoInEditor());
            const input = searchBox(root);

            typeQuery(input, "Alpha feature");
            const duringSearch = qa(`.${PANEL_CLASS}__child--last`);
            expect(duringSearch).toHaveLength(1);
            expect(duringSearch[0].dataset.pspRow).toBe("alpha::run");

            typeQuery(input, "");
            expect(qa(`.${PANEL_CLASS}__child--last`).map((row) => row.dataset.pspRow))
                .toEqual(["alpha::run", "secondary::run"]);
        });

        it("clearing returns to the scroll position from before the search", async () => {
            const {root, q} = await open(twoInEditor());
            const input = searchBox(root);
            const pane = q('[data-psp-tab-panel="editor"]') as HTMLElement;
            const content = q(".b3-dialog__content") as HTMLElement;
            pane.scrollTop = 40;
            content.scrollTop = 7;

            typeQuery(input, "Alpha");
            // 搜索期间视图换成了结果列，滚动位置另算
            typeQuery(input, "");

            expect(pane.scrollTop).toBe(40);
            expect(content.scrollTop).toBe(7);
        });

        it("whitespace alone counts as no search and the view stays put", async () => {
            const {root, q} = await open(twoInEditor());
            typeQuery(searchBox(root), "   ");
            expect(q(`.${PANEL_CLASS}`)?.classList.contains(`${PANEL_CLASS}--search`)).toBe(false);
            expect(hidden(q(`.${PANEL_CLASS}__tabs`))).toBe(false);
        });

        it("a late tab restore during a search does not tear down the result view", async () => {
            const host = new FakeHost();
            const release = gatePanelState(host);
            const {root, q} = await open(
                [
                    featureOf("alpha", {category: ["editor"]}),
                    featureOf("secondary", {category: ["appearance"]}),
                ],
                {"panel-state": {tab: "appearance"}},
                host,
            );
            typeQuery(searchBox(root), "Alpha feature");

            release();
            await vi.waitFor(() =>
                expect(q('[data-psp-tab="appearance"]')?.classList.contains("b3-list-item--focus")).toBe(true)
            );

            // 页签换到了「外观」，但结果视图还在：命中视图不被拆掉
            expect(q(`.${PANEL_CLASS}`)?.classList.contains(`${PANEL_CLASS}--search`)).toBe(true);
            expect(hidden(q('[data-psp-item="alpha"]'))).toBe(false);
            expect(hidden(q('[data-psp-item="secondary"]'))).toBe(true);
            expect(hidden(q('[data-psp-tab-panel="appearance"]'))).toBe(true);
        });

        it("the query lives only in this panel session, so reopening starts empty", async () => {
            const {root, panel} = await open(twoInEditor());
            typeQuery(searchBox(root), "Alpha");
            panel.close();
            panel.show();

            const reopened = mockState.settings[mockState.settings.length - 1].dialog?.element as HTMLElement;
            expect(searchBox(reopened).value).toBe("");
            expect(reopened.querySelector(`.${PANEL_CLASS}`)?.classList.contains(`${PANEL_CLASS}--search`)).toBe(false);
        });
    });

    describe("state during a search", () => {
        it("controls in the results stay usable and changes are persisted at once", async () => {
            const {root, q, host} = await open(twoInEditor());
            typeQuery(searchBox(root), "Alpha");

            const toggle = q<HTMLInputElement>('[data-psp-switch="alpha::enabled"]') as HTMLInputElement;
            toggle.checked = true;
            fire(toggle, "change");

            await vi.waitFor(() => expect(host.files.get("feature-alpha")).toMatchObject({enabled: true}));
        });

        it("text input in the results still saves through the quiet period and searching on keeps the pending text", async () => {
            const {root, q, host} = await open(twoInEditor());
            const search = searchBox(root);
            typeQuery(search, "Alpha");

            const text = q<HTMLInputElement>('[data-psp-text="alpha::label"]') as HTMLInputElement;
            text.value = "edited while searching";
            fire(text, "input");
            // 继续在搜索框里打字：结果重算，但控件还是同一份 DOM，没有重建
            typeQuery(search, "Alpha feat");
            expect(q('[data-psp-text="alpha::label"]')).toBe(text);

            await vi.waitFor(() =>
                expect(host.files.get("feature-alpha")).toMatchObject({label: "edited while searching"})
            );
        });

        it("searching itself writes no config", async () => {
            const {root, host} = await open(twoInEditor());
            const input = searchBox(root);
            typeQuery(input, "Alpha");
            typeQuery(input, "feature");
            typeQuery(input, "");
            expect(host.saveData).not.toHaveBeenCalled();
        });

        it("changing a setting neither clears the query nor refilters", async () => {
            const {root, q} = await open(twoInEditor());
            const input = searchBox(root);
            typeQuery(input, "Alpha feature");
            const secondaryRow = q('[data-psp-item="secondary"]') as HTMLElement;

            const toggle = q<HTMLInputElement>('[data-psp-switch="secondary::enabled"]') as HTMLInputElement;
            toggle.checked = true;
            fire(toggle, "change");

            expect(q(`.${PANEL_CLASS}`)?.classList.contains(`${PANEL_CLASS}--search`)).toBe(true);
            expect(hidden(secondaryRow)).toBe(true);
            expect(input.value).toBe("Alpha feature");
        });

        it("updated dynamic text refreshes the index without changing current results, and only a new query after clearing uses it", async () => {
            let options = [{value: "a", label: "alpha.auto"}];
            const {root, q, qa} = await open([featureOf("alpha", {
                settings: [
                    {kind: "switch", key: "enabled", title: "alpha.enabled", default: false},
                    {
                        kind: "select",
                        key: "mode",
                        title: "alpha.mode",
                        default: "a",
                        optionsProvider: () => options,
                    },
                ],
            })]);
            const input = searchBox(root);

            typeQuery(input, "Manual");
            const empty = q(`.${PANEL_CLASS}__search-empty`);
            expect(hidden(empty)).toBe(false);

            // 候选集变了，但查询文本没变：当前命中集合不许被打断
            options = [{value: "a", label: "alpha.auto"}, {value: "b", label: "alpha.manual"}];
            typeQuery(input, "Manual");
            expect(hidden(empty)).toBe(false);

            // 清空后重新输入：按最新索引重新算
            typeQuery(input, "");
            typeQuery(input, "Manual");
            expect(hidden(empty)).toBe(true);
            expect(qa('[data-psp-item="alpha"]').every((row) => !hidden(row))).toBe(true);
        });
    });

    describe("highlighting", () => {
        it("each keyword in the same text is highlighted separately", async () => {
            const {root, qa} = await open(twoInEditor());
            typeQuery(searchBox(root), "alpha description");
            expect(qa(HIT).map((mark) => mark.textContent)).toEqual(["Alpha", "Alpha", "description"]);
        });

        it("highlighting only wraps text and never parses HTML, so tags in the query stay literal", async () => {
            const {root, q} = await open(twoInEditor());
            typeQuery(searchBox(root), '<img src=x onerror="alert(1)">');
            expect(q('[data-psp-item="alpha"] img')).toBeNull();
            expect(q('[data-psp-item="alpha"] .config-item__main')?.textContent).toContain("Alpha feature");
        });

        it("clearing the search removes the highlights and restores the text", async () => {
            const {root, q, qa} = await open(twoInEditor());
            const input = searchBox(root);
            typeQuery(input, "Alpha");
            expect(qa(HIT).length).toBeGreaterThan(0);

            typeQuery(input, "");
            expect(qa(HIT)).toHaveLength(0);
            expect(q('[data-psp-item="alpha"] .config-item__main')?.textContent).toBe(
                "Alpha featureAlpha description",
            );
        });

        it("group titles and inline descriptions without a matched word carry no mark", async () => {
            const {root, qa} = await open(twoInEditor());
            // 命中另一个功能的说明，alpha 整块收起，不该留下任何标记
            typeQuery(searchBox(root), "Alpha description");
            expect(qa(HIT).every((mark) => !mark.closest('[data-psp-item="secondary"]'))).toBe(true);
        });
    });

    describe("shortcuts", () => {
        it("`/` focuses the search box and selects the existing query", async () => {
            const {root} = await open(twoInEditor());
            const input = searchBox(root);
            typeQuery(input, "Alpha");
            input.blur();

            const event = press({key: "/"});
            expect(event.defaultPrevented).toBe(true);
            expect(document.activeElement).toBe(input);
            expect(input.selectionStart).toBe(0);
            expect(input.selectionEnd).toBe(5);
        });

        it("`/` is not hijacked inside an editing control", async () => {
            const {root, q} = await open(twoInEditor());
            const text = q<HTMLInputElement>('[data-psp-text="alpha::label"]') as HTMLInputElement;
            text.focus();

            const event = press({key: "/"});
            expect(event.defaultPrevented).toBe(false);
            expect(document.activeElement).toBe(text);
            expect(searchBox(root).value).toBe("");
        });

        it("Ctrl/Cmd + F focuses the search box in the panel and blocks the host search", async () => {
            const {root} = await open(twoInEditor());
            const input = searchBox(root);
            const event = press({key: "f", ctrlKey: true});
            expect(event.defaultPrevented).toBe(true);
            expect(document.activeElement).toBe(input);
        });

        it("Esc with a query only clears the search, keeping the focus and the panel open", async () => {
            const {root, q, panel} = await open(twoInEditor());
            const input = searchBox(root);
            typeQuery(input, "Alpha");

            const event = press({key: "Escape"});
            expect(event.defaultPrevented).toBe(true);
            expect(input.value).toBe("");
            expect(document.activeElement).toBe(input);
            expect(panel.isOpen).toBe(true);
            expect(q(`.${PANEL_CLASS}`)?.classList.contains(`${PANEL_CLASS}--search`)).toBe(false);
        });

        it("Esc without a query is not intercepted and goes to the host", async () => {
            const {root} = await open(twoInEditor());
            searchBox(root).blur();
            const event = press({key: "Escape"});
            expect(event.defaultPrevented).toBe(false);
        });

        it("keys pressed during an IME composition are not treated as shortcuts", async () => {
            const {root} = await open(twoInEditor());
            const input = searchBox(root);
            input.blur();
            const event = press({key: "/", isComposing: true});
            expect(event.defaultPrevented).toBe(false);
            expect(document.activeElement).not.toBe(input);
        });

        it("no filtering runs during an IME composition and the final text filters once it ends", async () => {
            const {root, q} = await open(twoInEditor());
            const input = searchBox(root);

            const composing = new Event("input", {bubbles: true});
            Object.defineProperty(composing, "isComposing", {value: true});
            input.value = "Alpha feature";
            input.dispatchEvent(composing);
            expect(q(`.${PANEL_CLASS}`)?.classList.contains(`${PANEL_CLASS}--search`)).toBe(false);

            fire(input, "compositionend");
            expect(q(`.${PANEL_CLASS}`)?.classList.contains(`${PANEL_CLASS}--search`)).toBe(true);
            expect(hidden(q('[data-psp-item="secondary"]'))).toBe(true);
        });
    });

    describe("other panel state is unaffected", () => {
        it("searching does not change persisted state, closing still writes the current tab", async () => {
            const {root, host, panel, q} = await open([
                featureOf("alpha", {category: ["editor"]}),
                featureOf("secondary", {category: ["appearance"]}),
            ]);
            typeQuery(searchBox(root), "feature");
            panel.close();

            await vi.waitFor(() => expect(host.files.get("feature-panel-state")).toEqual({tab: "editor"}));
            expect(q(`.${PANEL_CLASS}`)).not.toBeNull();
        });
    });
});

describe("unavailable settings", () => {
    /** 控制开关的那个功能：面板靠它的配置变化重画不可用条目。 */
    const toggleOf = (): FeatureDefinition => ({
        id: "show-unavailable-settings",
        category: ["plugin"],
        name: "toggle.name",
        enabled: true,
        settings: [{kind: "switch", key: "enabled", title: "common.enabled", default: false}],
    });

    /** 一个不可用的功能：默认是开发者禁用，可以换成别的原因。 */
    const betaOf = (extra: Partial<FeatureDefinition> = {}): FeatureDefinition => ({
        id: "beta",
        category: ["editor"],
        name: "beta.name",
        description: "beta.desc",
        enabled: true,
        settings: [
            {kind: "switch", key: "enabled", title: "common.enabled", default: false},
            {kind: "number", key: "size", title: "alpha.size", default: 12, min: 8, max: 24},
        ],
        ...extra,
    });

    const hiddenOf = (element: Element | null | undefined): boolean => Boolean(element?.classList.contains("fn__none"));

    /** 某个功能在磁盘上的配置被读了几次。 */
    const readsOf = (host: FakeHost, id: string): number =>
        host.loadData.mock.calls.filter((call) => call[0] === `feature-${id}`).length;

    /** 某个页签里属于某个功能的行（不可用条目在分类页与汇总页各有一份，按页签分开看）。 */
    const rowsIn = (
        pane: Element | null,
        featureId: string,
    ): HTMLElement[] => [...(pane?.querySelectorAll<HTMLElement>(`[data-psp-item="${featureId}"]`) ?? [])];

    it("unavailable items stay hidden until the switch grays them in at the bottom of the tab with a reason", async () => {
        const {q, store, panelElement} = await open(
            [featureOf("alpha"), toggleOf()],
            {},
            undefined,
            [featureOf("alpha"), toggleOf(), betaOf({enabled: false})],
        );
        const pane = q('[data-psp-tab-panel="editor"]');
        const betaRows = rowsIn(pane, "beta");
        expect(betaRows.length).toBeGreaterThan(0);
        expect(betaRows.every(hiddenOf)).toBe(true);
        expect(panelElement.classList.contains(`${PANEL_CLASS}--show-unavailable`)).toBe(false);

        // 打开开关：功能被装载器挂载、标记翻转；面板收到配置变化后把条目露出来
        setShowUnavailable(true);
        await store.patch("show-unavailable-settings", {enabled: true});

        expect(panelElement.classList.contains(`${PANEL_CLASS}--show-unavailable`)).toBe(true);
        expect(betaRows.every((row) => !hiddenOf(row))).toBe(true);
        // 整块灰显，控件不可操作
        expect(betaRows.every((row) => row.classList.contains(`${PANEL_CLASS}__unavailable`))).toBe(true);
        expect(pane?.querySelector<HTMLInputElement>('[data-psp-number="beta::size"]')?.disabled).toBe(true);
        expect(pane?.querySelector<HTMLInputElement>('[data-psp-switch="beta::enabled"]')?.disabled).toBe(true);
        // 原因行排在这个功能的最后一行
        expect(betaRows[betaRows.length - 1].textContent).toContain("Disabled by the developer");
        // 排在可用功能之后（同一页里）
        const alphaRows = rowsIn(pane, "alpha");
        expect(
            alphaRows[alphaRows.length - 1].compareDocumentPosition(betaRows[0]) &
                Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
    });

    it("every reason is spelled out: developer, user patch, platform, no platform, both versions", async () => {
        setShowUnavailable(true);
        const {q} = await open(
            [featureOf("alpha"), toggleOf()],
            {},
            undefined,
            [
                featureOf("alpha"),
                toggleOf(),
                betaOf({id: "off-demo", enabled: false}),
                // 用户级补丁关掉的功能：原因要写成「用户禁用」，不能混成开发者禁用
                betaOf({id: "patch-off", enabled: false, fromPatch: {enabled: false}}),
                betaOf({id: "mobile-demo", frontends: ["mobile"]}),
                // 补丁把适用端设成空数组：两端都不适用，没有端名可填
                betaOf({id: "nowhere-demo", frontends: []}),
                betaOf({id: "new-demo", minAppVersion: "9.0.0"}),
                betaOf({id: "old-demo", maxAppVersion: "3.0.0"}),
            ],
        );
        const pane = q('[data-psp-tab-panel="editor"]');
        const reasonOf = (id: string): string => rowsIn(pane, id).pop()?.textContent ?? "";
        expect(reasonOf("off-demo")).toContain("Disabled by the developer");
        expect(reasonOf("patch-off")).toContain("Disabled by your patch");
        expect(reasonOf("patch-off")).not.toContain("Disabled by the developer");
        expect(reasonOf("mobile-demo")).toContain("Only available on Mobile");
        expect(reasonOf("nowhere-demo")).toContain("Not available on any frontend");
        expect(reasonOf("new-demo")).toContain("Requires SiYuan 9.0.0 or later");
        expect(reasonOf("old-demo")).toContain("Only supported up to SiYuan 3.0.0");
    });

    it("an electron-desktop feature names that platform in a browser desktop", async () => {
        // 浏览器里打开的桌面端只是 desktop，不是 electron-desktop
        mockState.frontend = "browser-desktop";
        setShowUnavailable(true);
        const {q} = await open(
            [featureOf("alpha"), toggleOf()],
            {},
            undefined,
            [
                featureOf("alpha"),
                toggleOf(),
                betaOf({id: "electron-demo", frontends: ["electron-desktop"]}),
            ],
        );
        const pane = q('[data-psp-tab-panel="editor"]');
        expect(rowsIn(pane, "electron-demo").pop()?.textContent ?? "").toContain(
            "Only available on Electron desktop",
        );
    });

    it("several matching reasons are listed one by one instead of just the first", async () => {
        // 只在移动端存在、又已经超出最高版本：桌面端这两条同时成立
        window.siyuan.config.system.kernelVersion = "3.9.0";
        setShowUnavailable(true);
        const {q} = await open(
            [featureOf("alpha"), toggleOf()],
            {},
            undefined,
            [
                featureOf("alpha"),
                toggleOf(),
                betaOf({id: "multi", frontends: ["mobile"], maxAppVersion: "3.8.10-alpha.1"}),
            ],
        );
        const pane = q('[data-psp-tab-panel="editor"]');
        const reasonRow = rowsIn(pane, "multi").pop();
        const lines = [...(reasonRow?.querySelectorAll(`.${PANEL_CLASS}__unavailable-reason-text`) ?? [])]
            .map((line) => line.textContent);
        expect(lines).toEqual(["Only available on Mobile", "Only supported up to SiYuan 3.8.10-alpha.1"]);
    });

    it("a category without available features shows a hint that the switch replaces with grayed rows", async () => {
        const {q, store} = await open(
            [featureOf("alpha"), toggleOf()],
            {},
            undefined,
            [
                featureOf("alpha"),
                toggleOf(),
                betaOf({id: "beta", category: ["appearance"], enabled: false}),
            ],
        );
        // 「外观」分类只有不可用的功能：页签仍然出现
        expect(q('[data-psp-tab="appearance"]')).not.toBeNull();
        const pane = q('[data-psp-tab-panel="appearance"]');
        const empty = pane?.querySelector(`.${PANEL_CLASS}__category-empty`);
        expect(empty?.textContent).toBe("No available feature in this category.");
        expect(hiddenOf(empty)).toBe(false);
        expect(rowsIn(pane, "beta").every(hiddenOf)).toBe(true);

        setShowUnavailable(true);
        await store.patch("show-unavailable-settings", {enabled: true});

        expect(hiddenOf(empty)).toBe(true);
        expect(rowsIn(pane, "beta").every((row) => !hiddenOf(row))).toBe(true);
    });

    it("items are gathered at the very bottom of the results and cannot be found while the switch is off", async () => {
        const {q, root, store} = await open(
            [featureOf("alpha", {category: ["editor"]}), toggleOf()],
            {},
            undefined,
            [
                featureOf("alpha", {category: ["editor"]}),
                toggleOf(),
                betaOf({category: ["appearance"], enabled: false}),
            ],
        );
        const input = root.querySelector<HTMLInputElement>("[data-psp-search]") as HTMLInputElement;
        input.value = "Unavailable feature";
        input.dispatchEvent(new Event("input", {bubbles: true}));

        const dedicated = q('[data-psp-tab-panel="__unavailable"]');
        expect(dedicated).not.toBeNull();
        expect(hiddenOf(dedicated)).toBe(true);
        expect(hiddenOf(q(`.${PANEL_CLASS}__search-empty`))).toBe(false);

        setShowUnavailable(true);
        await store.patch("show-unavailable-settings", {enabled: true});

        expect(hiddenOf(dedicated)).toBe(false);
        const group = dedicated?.querySelector('[data-psp-search-group="__unavailable"]');
        expect(group?.textContent).toBe("Unavailable");
        expect(hiddenOf(group)).toBe(false);
        // 汇总页排在所有分类页之后：结果最底部
        const panes = [...root.querySelectorAll<HTMLElement>("[data-psp-tab-panel]")];
        expect(panes[panes.length - 1]).toBe(dedicated);
        // 分类页里那一份在搜索期间收起
        expect(hiddenOf(q('[data-psp-tab-panel="appearance"]'))).toBe(true);

        // 搜「不可用」这三个字（分组名本身）同样能把这一组翻出来
        input.value = "Unavailable";
        input.dispatchEvent(new Event("input", {bubbles: true}));
        expect(rowsIn(dedicated, "beta").every((row) => !hiddenOf(row))).toBe(true);

        // 分类名命中时，该分类里不可用的功能也跟着进「不可用」分组
        input.value = "Appearance";
        input.dispatchEvent(new Event("input", {bubbles: true}));
        expect(rowsIn(dedicated, "beta").every((row) => !hiddenOf(row))).toBe(true);

        // 开关关掉后立刻收起，结果回到「无结果」
        setShowUnavailable(false);
        await store.patch("show-unavailable-settings", {enabled: false});
        expect(hiddenOf(dedicated)).toBe(true);
    });

    it("a retired feature in several categories is found by any of their names", async () => {
        const {q, root, store} = await open(
            [featureOf("alpha", {category: ["editor"]}), toggleOf()],
            {},
            undefined,
            [
                featureOf("alpha", {category: ["editor"]}),
                toggleOf(),
                betaOf({category: ["appearance", "editor"], enabled: false}),
            ],
        );
        setShowUnavailable(true);
        await store.patch("show-unavailable-settings", {enabled: true});
        const dedicated = q('[data-psp-tab-panel="__unavailable"]');
        const input = root.querySelector<HTMLInputElement>("[data-psp-search]") as HTMLInputElement;
        input.value = "Editor";
        input.dispatchEvent(new Event("input", {bubbles: true}));
        expect(rowsIn(dedicated, "beta").every((row) => !hiddenOf(row))).toBe(true);
    });

    it("retired features from the real registry render too, without throwing and with a reason", async () => {
        // 3.9.0 已超过几个「上游实现了就退场」功能的最高版本，它们会以不可用的形式出现
        window.siyuan.config.system.kernelVersion = "3.9.0";
        setShowUnavailable(true);
        const {q, qa} = await open(activeFeatures(), {}, undefined, FEATURES);

        const retired = q('[data-psp-tab-panel="doc-tree"] [data-psp-item="doc-tree-title-markdown"]');
        expect(retired).not.toBeNull();
        expect(retired?.classList.contains(`${PANEL_CLASS}__unavailable`)).toBe(true);
        expect(qa('[data-psp-tab-panel="doc-tree"] [data-psp-item="doc-tree-title-markdown"]').pop()?.textContent)
            .toContain("Only supported up to SiYuan 3.8.10-alpha.1");
        // 只在移动端存在的功能在桌面端也画得出来，原因是平台
        expect(qa('[data-psp-tab-panel="appearance"] [data-psp-item="mobile-dock-blur"]').pop()?.textContent)
            .toContain("Only available on Mobile");
    });

    it("clearing the search returns unavailable items to their category panes and they still follow the switch", async () => {
        setShowUnavailable(true);
        const {q, root} = await open(
            [featureOf("alpha", {category: ["editor"]}), toggleOf()],
            {},
            undefined,
            [
                featureOf("alpha", {category: ["editor"]}),
                toggleOf(),
                betaOf({category: ["editor"], enabled: false}),
            ],
        );
        const pane = q('[data-psp-tab-panel="editor"]');
        expect(rowsIn(pane, "beta").every((row) => !hiddenOf(row))).toBe(true);

        const input = root.querySelector<HTMLInputElement>("[data-psp-search]") as HTMLInputElement;
        input.value = "alpha";
        input.dispatchEvent(new Event("input", {bubbles: true}));
        expect(rowsIn(pane, "beta").every(hiddenOf)).toBe(true);

        input.value = "";
        input.dispatchEvent(new Event("input", {bubbles: true}));
        expect(rowsIn(pane, "beta").every((row) => !hiddenOf(row))).toBe(true);
    });

    it("grayed rows show the stored configuration instead of the declared defaults", async () => {
        setShowUnavailable(true);
        const {q, store, host} = await open(
            [featureOf("alpha"), toggleOf()],
            {beta: {enabled: true, size: 20}},
            undefined,
            [featureOf("alpha"), toggleOf(), betaOf({enabled: false})],
        );
        const pane = q('[data-psp-tab-panel="editor"]');
        const size = pane?.querySelector<HTMLInputElement>('[data-psp-number="beta::size"]');
        const toggle = pane?.querySelector<HTMLInputElement>('[data-psp-switch="beta::enabled"]');
        // 面板先按声明默认值画出来，配置文件读回来之后再换成存过的值
        await vi.waitFor(() => expect(size?.value).toBe("20"));
        expect(toggle?.checked).toBe(true);
        // 搜索结果里那一份同样是存过的值
        const dedicated = q('[data-psp-tab-panel="__unavailable"]');
        expect(dedicated?.querySelector<HTMLInputElement>('[data-psp-number="beta::size"]')?.value).toBe("20");
        // 只是显示：控件依然不可操作，配置也没有因此被装载进 store
        expect(size?.disabled).toBe(true);
        expect(toggle?.disabled).toBe(true);
        expect(store.get("beta")).toEqual({});
        expect(host.files.get("feature-beta")).toEqual({enabled: true, size: 20});
    });

    it("the unavailable configuration is read only once the switch is on, and only once per panel", async () => {
        const {q, store, host} = await open(
            [featureOf("alpha"), toggleOf()],
            {beta: {enabled: true, size: 20}},
            undefined,
            [featureOf("alpha"), toggleOf(), betaOf({enabled: false})],
        );
        const size = (): HTMLInputElement | null => q<HTMLInputElement>('[data-psp-number="beta::size"]');
        // 开关关着时那些行根本不显示，配置文件也就不读
        expect(readsOf(host, "beta")).toBe(0);
        expect(size()?.value).toBe("12");

        setShowUnavailable(true);
        await store.patch("show-unavailable-settings", {enabled: true});
        await vi.waitFor(() => expect(size()?.value).toBe("20"));
        expect(readsOf(host, "beta")).toBe(1);

        // 关了再开不重复读盘：这一次打开的面板里那份值还在
        setShowUnavailable(false);
        await store.patch("show-unavailable-settings", {enabled: false});
        expect(size()?.value).toBe("20");
        setShowUnavailable(true);
        await store.patch("show-unavailable-settings", {enabled: true});
        expect(size()?.value).toBe("20");
        expect(readsOf(host, "beta")).toBe(1);
    });

    it("a feature without a stored file keeps the declared defaults", async () => {
        setShowUnavailable(true);
        const {q} = await open(
            [featureOf("alpha"), toggleOf()],
            {},
            undefined,
            [featureOf("alpha"), toggleOf(), betaOf({enabled: false})],
        );
        const pane = q('[data-psp-tab-panel="editor"]');
        await vi.waitFor(() =>
            expect(pane?.querySelector<HTMLInputElement>('[data-psp-number="beta::size"]')?.value).toBe("12")
        );
        expect(pane?.querySelector<HTMLInputElement>('[data-psp-switch="beta::enabled"]')?.checked).toBe(false);
    });
});

describe("external control & notices", () => {
    afterEach(() => {
        resetEffectiveFeatures();
    });

    const openWithExternal = async (
        definitions: FeatureDefinition[] = [featureOf("alpha")],
        stored: Record<string, unknown> = {},
        existingHost?: FakeHost,
    ) => {
        const host = existingHost ?? new FakeHost();
        Object.entries(stored).forEach(([id, value]) => host.files.set(`feature-${id}`, value));
        setEffectiveFeatures(definitions);
        const plugin = host.asPlugin();
        const store = new ConfigStore(plugin);
        for (const definition of definitions) {
            await store.register(definition);
        }
        const externalControl = new ExternalControlManager(plugin, store, Promise.resolve());
        await externalControl.loadNotices();
        const api = externalControl.createPublicApi();
        const showPanel = () => {
            const panel = new SettingsPanel({plugin, store, features: definitions, externalControl});
            panel.show();
            const root = mockState.settings[mockState.settings.length - 1]?.dialog?.element as HTMLElement;
            return {
                panel,
                root,
                q: <T extends HTMLElement>(selector: string) => root.querySelector(selector) as T | null,
                qa: (selector: string) => [...root.querySelectorAll<HTMLElement>(selector)],
            };
        };
        return {host, plugin, store, externalControl, api, showPanel};
    };

    it("locks controls while keeping text clear and renders yellow notice as the last child row on takeover", async () => {
        const buttonClick = vi.fn();
        const feature = featureOf("alpha", {settings: alphaSettings(buttonClick)});
        const {api, showPanel} = await openWithExternal([feature], {alpha: {enabled: true, size: 16}});

        const result = await api.disableFeature(
            {name: "theme-helper", displayName: "Theme Helper"},
            "alpha",
            {takeover: true, reason: {"zh-CN": "样式冲突", en: "Style conflict"}},
        );
        expect(result.ok).toBe(true);

        const {q, qa} = showPanel();
        const rows = qa('[data-psp-item="alpha"]');
        expect(rows.length).toBeGreaterThan(2);
        // 标题与行不带不可用的半透明类，只带接管类
        expect(rows.every((row) => row.classList.contains(`${PANEL_CLASS}__taken-over`))).toBe(true);
        expect(rows.some((row) => row.classList.contains(`${PANEL_CLASS}__unavailable`))).toBe(false);

        // 所有控件都变灰禁用
        const toggle = q<HTMLInputElement>('[data-psp-switch="alpha::enabled"]') as HTMLInputElement;
        const size = q<HTMLInputElement>('[data-psp-number="alpha::size"]') as HTMLInputElement;
        const label = q<HTMLInputElement>('[data-psp-text="alpha::label"]') as HTMLInputElement;
        const mode = q<HTMLSelectElement>('[data-psp-select="alpha::mode"]') as HTMLSelectElement;
        const button = q<HTMLButtonElement>('[data-psp-button="alpha::run"]') as HTMLButtonElement;
        expect(toggle.checked).toBe(false);
        expect(toggle.disabled).toBe(true);
        expect(size.disabled).toBe(true);
        expect(label.disabled).toBe(true);
        expect(mode.disabled).toBe(true);
        expect(button.disabled).toBe(true);

        // 最后一行是黄色提示子行并带 └ 标记
        const noticeRow = rows[rows.length - 1];
        expect(noticeRow.hasAttribute("data-ss-external-notice")).toBe(true);
        expect(noticeRow.classList.contains(`${PANEL_CLASS}__child`)).toBe(true);
        expect(noticeRow.classList.contains(`${PANEL_CLASS}__child--last`)).toBe(true);
        expect(noticeRow.textContent).toContain('Managed by plugin "Theme Helper" (disabled): Style conflict');

        // 即使强行触发控件事件也不生效
        toggle.checked = true;
        fire(toggle, "change");
        expect(toggle.checked).toBe(false);
        button.disabled = false;
        button.click();
        expect(buttonClick).not.toHaveBeenCalled();
    });

    it("shows yellow notice for non-takeover change and dismisses it once the user edits any setting", async () => {
        const {host, api, showPanel} = await openWithExternal([featureOf("alpha")], {
            alpha: {enabled: false, size: 12},
        });

        await api.enableFeature("helper-plugin", "alpha", {reason: "Recommended"});
        expect(host.files.has(EXTERNAL_NOTICES_STORAGE)).toBe(true);

        const {q, qa} = showPanel();
        const toggle = q<HTMLInputElement>('[data-psp-switch="alpha::enabled"]') as HTMLInputElement;
        const size = q<HTMLInputElement>('[data-psp-number="alpha::size"]') as HTMLInputElement;
        // 非接管不锁定控件
        expect(toggle.checked).toBe(true);
        expect(toggle.disabled).toBe(false);
        expect(size.disabled).toBe(false);
        expect(qa("[data-ss-external-notice]")).toHaveLength(1);
        expect(q("[data-ss-external-notice]")?.textContent).toContain('Enabled by plugin "helper-plugin"');

        // 用户修改该功能的参数后自动取消黄字并清除持久化记录
        size.value = "18";
        fire(size, "change");
        await vi.waitFor(() => expect(qa("[data-ss-external-notice]")).toHaveLength(0));
        expect(host.files.has(EXTERNAL_NOTICES_STORAGE)).toBe(false);
        // 前一个真实子行重新拿到 └ 标记
        const alphaRows = qa('[data-psp-item="alpha"]');
        expect(alphaRows[alphaRows.length - 1].classList.contains(`${PANEL_CLASS}__child--last`)).toBe(true);
    });

    it("live-syncs takeover, release, multi-category tabs, and select-switch labels while the panel is open", async () => {
        const multiCategory = featureOf("alpha", {category: ["editor", "appearance"]});
        const selectSwitch: FeatureDefinition = {
            id: "switch-mode",
            category: ["editor"],
            name: "switch-mode.name",
            enabled: true,
            isEnabled: (config) => config.scope !== "off",
            settings: [
                {
                    kind: "select",
                    key: "scope",
                    title: "switch-mode.scope",
                    default: "off",
                    options: [
                        {value: "off", label: "switch-mode.off"},
                        {value: "on", label: "switch-mode.on"},
                    ],
                },
            ],
        };
        const {api, showPanel} = await openWithExternal([multiCategory, selectSwitch]);
        const {root, q, qa} = showPanel();

        // 打开面板期间调用接管：两个页签同时锁定并插入黄色提示行
        const res = await api.enableFeature("live-plugin", "alpha", {takeover: true});
        expect(res.ok).toBe(true);
        expect(qa('[data-psp-switch="alpha::enabled"]').every((el) => (el as HTMLInputElement).checked)).toBe(true);
        expect(qa('[data-psp-switch="alpha::enabled"]').every((el) => (el as HTMLInputElement).disabled)).toBe(true);
        expect(qa('[data-psp-item="alpha"][data-ss-external-notice]')).toHaveLength(2);

        // 下拉开关设为具体档位时显示该选项的翻译标签
        await api.enableFeature("live-plugin", "switch-mode", {value: "on", takeover: true});
        const selectNotice = q('[data-psp-item="switch-mode"][data-ss-external-notice]');
        expect(selectNotice?.textContent).toContain('Managed by plugin "live-plugin" (On)');
        expect(q<HTMLSelectElement>('[data-psp-select="switch-mode::scope"]')?.value).toBe("on");
        expect(q<HTMLSelectElement>('[data-psp-select="switch-mode::scope"]')?.disabled).toBe(true);

        // 拿下拉当开关的主行补了提示行之后才可折叠：折叠按钮与整行点击的悬停底色一起补上
        const selectMainRow = q('[data-psp-select="switch-mode::scope"]')!.closest(".config-item") as HTMLElement;
        expect(selectMainRow.classList.contains(COLLAPSIBLE_SUB_CLASS)).toBe(true);
        expect(selectMainRow.querySelector("[data-psp-collapse-toggle]")).not.toBeNull();
        expect(selectMainRow.classList.contains(INTERACTIVE_ROW_CLASS)).toBe(true);
        expect(selectMainRow.tagName).toBe("DIV");

        // 释放接管：控件恢复可编辑、保留改后的值、提示行移除
        api.releaseAll("live-plugin");
        expect(qa('[data-psp-switch="alpha::enabled"]').every((el) => (el as HTMLInputElement).checked)).toBe(true);
        expect(qa('[data-psp-switch="alpha::enabled"]').every((el) => !(el as HTMLInputElement).disabled)).toBe(true);
        expect(qa("[data-ss-external-notice]")).toHaveLength(0);
        // 页签里最后一行标记保持正确
        const editorPane = root.querySelector<HTMLElement>('[data-psp-tab-panel="editor"]') as HTMLElement;
        expect(editorPane.querySelectorAll(".config-item--last-visible")).toHaveLength(1);

        // 提示行撤掉后下拉开关主行回到不可折叠：折叠按钮与悬停底色一并收走，整行点了没反应就不该亮
        const restoredRow = q('[data-psp-select="switch-mode::scope"]')!.closest(".config-item") as HTMLElement;
        expect(restoredRow.classList.contains(COLLAPSIBLE_SUB_CLASS)).toBe(false);
        expect(restoredRow.classList.contains(INTERACTIVE_ROW_CLASS)).toBe(false);
        expect(restoredRow.querySelector("[data-psp-collapse-toggle]")).toBeNull();
        // 开关主行的底色来自开关本身，提示行撤掉后仍然保留
        const switchRow = q('[data-psp-switch="alpha::enabled"]')!.closest(".config-item") as HTMLElement;
        expect(switchRow.classList.contains(INTERACTIVE_ROW_CLASS)).toBe(true);
    });

    it("renders special replacement tokens and HTML safely and stays consistent through search and clearAll", async () => {
        const {host, api, showPanel} = await openWithExternal([featureOf("alpha")], {alpha: {enabled: false}});
        await api.enableFeature(
            {name: "tricky-plugin", displayName: "A $& {value} <b>bold</b>"},
            "alpha",
            {takeover: true, reason: "Keep $' {reason} <img src=x>"},
        );

        const {root, q, qa} = showPanel();
        const noticeRow = q('[data-psp-item="alpha"][data-ss-external-notice]') as HTMLElement;
        expect(noticeRow.textContent?.trim()).toBe(
            'Managed by plugin "A $& {value} <b>bold</b>" (enabled): Keep $\' {reason} <img src=x>',
        );
        expect(noticeRow.querySelector("b, img")).toBeNull();

        // 搜索激活期间：按外部插件名可搜出该功能，释放接管并退出搜索后视图完整恢复
        const search = root.querySelector<HTMLInputElement>("[data-psp-search]") as HTMLInputElement;
        search.value = "tricky";
        search.dispatchEvent(new Event("input", {bubbles: true}));
        // 换用 displayName 中的字面段搜索
        search.value = "bold";
        search.dispatchEvent(new Event("input", {bubbles: true}));
        expect(noticeRow.classList.contains("fn__none")).toBe(false);
        expect(noticeRow.querySelector("mark")?.textContent).toBe("bold");

        api.releaseAll("tricky-plugin");
        expect(qa("[data-ss-external-notice]")).toHaveLength(0);

        search.value = "";
        search.dispatchEvent(new Event("input", {bubbles: true}));
        expect(q<HTMLInputElement>('[data-psp-switch="alpha::enabled"]')?.disabled).toBe(false);

        // 非接管提示在 clearAllNotices / 写盘后一并清除
        await api.disableFeature("tricky-plugin", "alpha");
        expect(host.files.has(EXTERNAL_NOTICES_STORAGE)).toBe(true);
    });
});

/**
 * 扁平化布局（「插件自身」页签的 `settings-panel-layout`）。
 *
 * 布局由 `core/panel-mode.ts` 的标记决定：多页签（默认）或扁平化 —— 不分页签，
 * 全部功能按分类顺序平铺成一列，分类名当分组小标题，与搜索结果的排布同构。
 * 这里验证三块：
 * - 渲染：没有页签导航、每一页都留在文档流里、分组标题常显；
 * - 与搜索的配合：过滤照旧，清空后分组标题不能被收回去；
 * - 当场切换：面板开着时改布局立即重排，待落盘的输入不丢、切回多页签回到原来那一页。
 */
describe("flat layout", () => {
    const FLAT = `${PANEL_CLASS}--flat`;
    const TABS = `${PANEL_CLASS}--tabs`;
    const GROUP = `.${PANEL_CLASS}__group`;

    const hidden = (element: Element | null | undefined): boolean => Boolean(element?.classList.contains("fn__none"));

    const twoCategories = (): FeatureDefinition[] => [
        featureOf("alpha", {category: ["editor"]}),
        featureOf("secondary", {category: ["appearance"]}),
    ];

    const searchBoxOf = (root: HTMLElement): HTMLInputElement => {
        const input = root.querySelector<HTMLInputElement>("[data-psp-search]");
        if (!input) {
            throw new Error("the panel has no search box");
        }
        return input;
    };

    const typeQuery = (input: HTMLInputElement, value: string): void => {
        input.value = value;
        fire(input, "input");
    };

    it("renders no tab navigation and keeps every category in one column", async () => {
        setPanelLayoutMode("flat");
        const {q, qa, panelElement} = await open(twoCategories());

        expect(panelElement.classList.contains(FLAT)).toBe(true);
        expect(panelElement.classList.contains(TABS)).toBe(false);
        // 两端的页签导航都不渲染
        expect(qa("[data-psp-tab]")).toHaveLength(0);
        expect(q(`.${PANEL_CLASS}__side`)).toBeNull();
        expect(q(".layout-tab-bar")).toBeNull();

        // 每一页都留在文档流里（不再是「只有当前页可见」）
        const panes = qa("[data-psp-tab-panel]");
        expect(panes.map((pane) => pane.dataset.pspTabPanel)).toEqual(["editor", "appearance"]);
        expect(panes.every((pane) => !pane.classList.contains("fn__none"))).toBe(true);

        // 分类名就是分组小标题，平时也显示
        panes.forEach((pane) => {
            expect(hidden(pane.querySelector(GROUP))).toBe(false);
        });
        expect(q(`[data-psp-tab-panel="editor"] ${GROUP}`)?.textContent).toBe("Editor");
        // 搜索框仍在（桌面端在内容区顶部）
        expect(q(`.${PANEL_CLASS}__views > .${PANEL_CLASS}__search`)).not.toBeNull();
    });

    it("on mobile the search box stays on top and there is no tab bar", async () => {
        mockState.frontend = "mobile";
        setPanelLayoutMode("flat");
        const {panelElement, qa} = await open(twoCategories());

        expect(panelElement.children[0]?.className).toContain(`${PANEL_CLASS}__search`);
        expect(panelElement.querySelector(".layout-tab-bar")).toBeNull();
        expect(qa("[data-psp-tab-panel]").every((pane) => !pane.classList.contains("fn__none"))).toBe(true);
    });

    it("searching still filters the flat list and clearing keeps every group heading", async () => {
        setPanelLayoutMode("flat");
        const {root, q, qa} = await open(twoCategories());
        const input = searchBoxOf(root);

        typeQuery(input, "Alpha feature");
        expect(hidden(q('[data-psp-item="secondary"]'))).toBe(true);
        expect(hidden(q('[data-psp-tab-panel="appearance"]'))).toBe(true);
        expect(hidden(q(`[data-psp-tab-panel="editor"] ${GROUP}`))).toBe(false);
        expect(hidden(q('[data-psp-item="alpha"]'))).toBe(false);

        typeQuery(input, "");
        // 清空后：分类标题回到常显状态，每一页都重新露出来
        expect(qa("[data-psp-tab-panel]").every((pane) => !pane.classList.contains("fn__none"))).toBe(true);
        qa("[data-psp-tab-panel]").forEach((pane) => {
            expect(hidden(pane.querySelector(GROUP))).toBe(false);
        });
        expect(hidden(q('[data-psp-item="secondary"]'))).toBe(false);
        // 扁平化本身没有被搜索退出改掉
        expect(q(`.${PANEL_CLASS}`)?.classList.contains(FLAT)).toBe(true);
    });

    it("switching the layout while the panel is open rebuilds it in place", async () => {
        const {panel, store, q, qa} = await open(twoCategories());
        expect(qa("[data-psp-tab]")).toHaveLength(2);

        setPanelLayoutMode("flat");
        await vi.waitFor(() => expect(qa("[data-psp-tab]")).toHaveLength(0));
        expect(panel.isOpen).toBe(true);
        expect(qa("[data-psp-tab-panel]").every((pane) => !pane.classList.contains("fn__none"))).toBe(true);

        // 重排之后控件事件仍然绑着：改开关照常落盘
        const toggle = q<HTMLInputElement>('[data-psp-switch="alpha::enabled"]') as HTMLInputElement;
        toggle.checked = true;
        fire(toggle, "change");
        await vi.waitFor(() => expect(store.get("alpha").enabled).toBe(true));
    });

    it("goes back to the tab the user was on when the tabbed layout returns", async () => {
        const {q} = await open(twoCategories());
        (q('[data-psp-tab="appearance"]') as HTMLElement).click();
        expect(hidden(q('[data-psp-tab-panel="appearance"]'))).toBe(false);

        setPanelLayoutMode("flat");
        await vi.waitFor(() => expect(q("[data-psp-tab]")).toBeNull());

        setPanelLayoutMode("tabs");
        await vi.waitFor(() => expect(q('[data-psp-tab="appearance"]')).not.toBeNull());
        expect(q('[data-psp-tab="appearance"]')?.classList.contains("b3-list-item--focus")).toBe(true);
        expect(hidden(q('[data-psp-tab-panel="appearance"]'))).toBe(false);
        expect(hidden(q('[data-psp-tab-panel="editor"]'))).toBe(true);
    });

    it("flushes a pending text edit before rebuilding the panel", async () => {
        const {store, q} = await open([featureOf("alpha")]);
        const input = q<HTMLInputElement>('[data-psp-text="alpha::label"]') as HTMLInputElement;
        input.value = "typed right before the switch";
        fire(input, "input");

        setPanelLayoutMode("flat");
        await vi.waitFor(() => expect(store.get("alpha").label).toBe("typed right before the switch"));
    });

    it("does not activate a stored tab in the flat layout, so no category gets hidden", async () => {
        setPanelLayoutMode("flat");
        const {qa} = await open(twoCategories(), {"panel-state": {tab: "appearance"}});

        // 读盘是异步的：给它一次机会去激活那个页签
        await vi.waitFor(() => expect(mockState.settings.length).toBeGreaterThan(0));
        await Promise.resolve();
        expect(qa("[data-psp-tab-panel]").every((pane) => !pane.classList.contains("fn__none"))).toBe(true);
    });
});

describe("mobile content swipe tab switching", () => {
    const threeTabs = (): FeatureDefinition[] => [
        featureOf("alpha", {category: ["editor"]}),
        featureOf("secondary", {category: ["appearance"]}),
        featureOf("toggle", {category: ["settings"]}),
    ];

    const fireTouch = (
        target: EventTarget,
        type: "touchstart" | "touchmove" | "touchend" | "touchcancel",
        points: {clientX: number; clientY: number;}[],
    ): Event => {
        const event = new Event(type, {bubbles: true, cancelable: true}) as Event & {
            touches: {clientX: number; clientY: number;}[];
            changedTouches: {clientX: number; clientY: number;}[];
        };
        const list = type === "touchend" || type === "touchcancel" ? [] : points;
        Object.defineProperty(event, "touches", {value: list, configurable: true});
        Object.defineProperty(event, "changedTouches", {value: points, configurable: true});
        target.dispatchEvent(event);
        return event;
    };

    const fireTransformEnd = (element: HTMLElement): void => {
        const event = new Event("transitionend", {bubbles: true});
        Object.defineProperty(event, "propertyName", {value: "transform", configurable: true});
        element.dispatchEvent(event);
    };

    const stubSwipeLayout = (
        q: <T extends HTMLElement>(selector: string) => T | null,
        qa: (selector: string) => HTMLElement[],
        width = 360,
    ): {
        views: HTMLElement;
        panes: HTMLElement;
        bar: HTMLElement;
        tabBarWrap: HTMLElement;
        content: HTMLElement;
    } => {
        const views = q<HTMLElement>(`.${PANEL_CLASS}__views`) as HTMLElement;
        const panes = q<HTMLElement>(`.${PANEL_CLASS}__panes`) as HTMLElement;
        const bar = q<HTMLElement>(`.${TAB_BAR_SCROLL_CLASS}`) as HTMLElement;
        const tabBarWrap = q<HTMLElement>(`.${PANEL_CLASS}--mobile > .layout-tab-bar`) as HTMLElement;
        const content = q<HTMLElement>(".b3-dialog__content") as HTMLElement;
        Object.defineProperty(panes, "clientWidth", {value: width, configurable: true});
        Object.defineProperty(views, "clientWidth", {value: width, configurable: true});
        Object.defineProperty(content, "clientWidth", {value: width, configurable: true});
        Object.defineProperty(bar, "clientWidth", {value: 240, configurable: true});
        Object.defineProperty(bar, "scrollWidth", {value: 390, configurable: true});
        bar.getBoundingClientRect = () => rectOf(0, 0, 240, 40);
        tabBarWrap.getBoundingClientRect = () => rectOf(0, 48, width, 40);
        qa("[data-psp-tab]").forEach((item, index) => {
            const left = index * 130;
            Object.defineProperty(item, "offsetLeft", {value: left, configurable: true});
            Object.defineProperty(item, "offsetWidth", {value: 120, configurable: true});
            item.getBoundingClientRect = () => rectOf(left - bar.scrollLeft, 0, 120, 40);
        });
        return {views, panes, bar, tabBarWrap, content};
    };

    it("stays disabled until the new tab interaction switch is enabled", async () => {
        mockState.frontend = "mobile";
        const {q, qa} = await open(threeTabs());
        const {views, panes} = stubSwipeLayout(q, qa, 360);

        // 默认关闭新版页签交互：左右滑动不切页
        fireTouch(views, "touchstart", [{clientX: 280, clientY: 120}]);
        fireTouch(views, "touchmove", [{clientX: 140, clientY: 120}]);
        fireTouch(views, "touchend", [{clientX: 140, clientY: 120}]);
        expect(panes.classList.contains(PANES_SWIPING_CLASS)).toBe(false);
        expect(qa("[data-psp-tab]")[0].getAttribute("aria-selected")).toBe("true");

        // 开启开关后立即生效，无需重开面板
        setMobileNewTabBarEnabled(true);
        const firstPane = q<HTMLElement>('[data-psp-tab-panel="editor"]') as HTMLElement;
        fireTouch(views, "touchstart", [{clientX: 280, clientY: 120}]);
        fireTouch(views, "touchmove", [{clientX: 140, clientY: 120}]);
        expect(panes.classList.contains(PANES_SWIPING_CLASS)).toBe(true);
        fireTouch(views, "touchend", [{clientX: 140, clientY: 120}]);
        fireTransformEnd(firstPane);
        expect(qa("[data-psp-tab]")[1].getAttribute("aria-selected")).toBe("true");
    });

    it("swiping left switches to the next tab with dual-pane staging and smooth tab bar reveal", async () => {
        mockState.frontend = "mobile";
        setMobileNewTabBarEnabled(true);
        const {q, qa} = await open(threeTabs());
        const {views, panes, bar} = stubSwipeLayout(q, qa, 360);
        const scrollTo = vi.fn();
        bar.scrollTo = scrollTo;

        const firstPane = q<HTMLElement>('[data-psp-tab-panel="editor"]') as HTMLElement;
        const secondPane = q<HTMLElement>('[data-psp-tab-panel="appearance"]') as HTMLElement;

        fireTouch(views, "touchstart", [{clientX: 280, clientY: 120}]);
        fireTouch(views, "touchmove", [{clientX: 160, clientY: 124}]);

        // 拖动期间：双页舞台激活，当前页与下一页同屏跟手平移
        expect(panes.classList.contains(PANES_SWIPING_CLASS)).toBe(true);
        expect(firstPane.classList.contains(VIEW_SWIPE_ACTIVE_CLASS)).toBe(true);
        expect(secondPane.classList.contains("fn__none")).toBe(false);
        expect(secondPane.classList.contains(VIEW_SWIPE_ADJACENT_CLASS)).toBe(true);
        expect(firstPane.style.transform).toBe("translate3d(-120px, 0px, 0px)");
        expect(secondPane.style.transform).toBe("translate3d(240px, 0px, 0px)");

        // 松手超过 25% 阈值：进入结算动画，页签栏立即高亮下一页并平滑居中滚动
        fireTouch(views, "touchend", [{clientX: 160, clientY: 124}]);
        expect(qa("[data-psp-tab]")[1].getAttribute("aria-selected")).toBe("true");
        expect(qa("[data-psp-tab]")[1].classList.contains("item--focus")).toBe(true);
        expect(firstPane.classList.contains(VIEW_SWIPE_SETTLING_CLASS)).toBe(true);
        expect(secondPane.classList.contains(VIEW_SWIPE_SETTLING_CLASS)).toBe(true);
        expect(scrollTo).toHaveBeenCalledWith({left: 70, behavior: "smooth"});

        // 动画结束：清理双页舞台，隐藏旧页签、保留新页签在正常文档流
        fireTransformEnd(firstPane);
        expect(panes.classList.contains(PANES_SWIPING_CLASS)).toBe(false);
        expect(firstPane.classList.contains("fn__none")).toBe(true);
        expect(secondPane.classList.contains("fn__none")).toBe(false);
        expect(secondPane.classList.contains(VIEW_SWIPE_ADJACENT_CLASS)).toBe(false);
        expect(firstPane.style.transform).toBe("");
        expect(secondPane.style.transform).toBe("");
    });

    it("supports swiping in empty space below short content while ignoring search box and tab bar", async () => {
        mockState.frontend = "mobile";
        setMobileNewTabBarEnabled(true);
        const {q, qa} = await open(threeTabs());
        const {panes, content, bar} = stubSwipeLayout(q, qa, 360);
        const firstPane = q<HTMLElement>('[data-psp-tab-panel="editor"]') as HTMLElement;

        // 顶部搜索框与页签栏不触发内容区切页
        const searchBox = q<HTMLElement>(`.${PANEL_CLASS}__search`) as HTMLElement;
        fireTouch(searchBox, "touchstart", [{clientX: 280, clientY: 20}]);
        fireTouch(searchBox, "touchmove", [{clientX: 120, clientY: 20}]);
        fireTouch(searchBox, "touchend", [{clientX: 120, clientY: 20}]);
        expect(panes.classList.contains(PANES_SWIPING_CLASS)).toBe(false);

        fireTouch(bar, "touchstart", [{clientX: 280, clientY: 60}]);
        fireTouch(bar, "touchmove", [{clientX: 120, clientY: 60}]);
        fireTouch(bar, "touchend", [{clientX: 120, clientY: 60}]);
        expect(panes.classList.contains(PANES_SWIPING_CLASS)).toBe(false);

        // 内容下方的 .b3-dialog__content 空白区同样支持左右滑动切页
        fireTouch(content, "touchstart", [{clientX: 280, clientY: 420}]);
        fireTouch(content, "touchmove", [{clientX: 140, clientY: 420}]);
        expect(panes.classList.contains(PANES_SWIPING_CLASS)).toBe(true);
        fireTouch(content, "touchend", [{clientX: 140, clientY: 420}]);
        fireTransformEnd(firstPane);
        expect(qa("[data-psp-tab]")[1].getAttribute("aria-selected")).toBe("true");
    });

    it("expands panes minHeight while previewing a taller adjacent tab so it is not clipped", async () => {
        mockState.frontend = "mobile";
        setMobileNewTabBarEnabled(true);
        const {q, qa} = await open(threeTabs());
        const {views, panes} = stubSwipeLayout(q, qa, 360);
        const firstPane = q<HTMLElement>('[data-psp-tab-panel="editor"]') as HTMLElement;
        const secondPane = q<HTMLElement>('[data-psp-tab-panel="appearance"]') as HTMLElement;
        Object.defineProperty(firstPane, "offsetHeight", {value: 120, configurable: true});
        Object.defineProperty(secondPane, "offsetHeight", {value: 760, configurable: true});

        fireTouch(views, "touchstart", [{clientX: 280, clientY: 120}]);
        fireTouch(views, "touchmove", [{clientX: 160, clientY: 120}]);
        expect(panes.style.minHeight).toBe("760px");

        fireTouch(views, "touchend", [{clientX: 160, clientY: 120}]);
        fireTransformEnd(firstPane);
        expect(panes.style.minHeight).toBe("");
    });

    it("swiping right switches back to the previous tab", async () => {
        mockState.frontend = "mobile";
        setMobileNewTabBarEnabled(true);
        const {q, qa} = await open(threeTabs());
        const {views} = stubSwipeLayout(q, qa, 360);
        qa("[data-psp-tab]")[1].click();

        const firstPane = q<HTMLElement>('[data-psp-tab-panel="editor"]') as HTMLElement;
        const secondPane = q<HTMLElement>('[data-psp-tab-panel="appearance"]') as HTMLElement;

        fireTouch(views, "touchstart", [{clientX: 80, clientY: 100}]);
        fireTouch(views, "touchmove", [{clientX: 210, clientY: 102}]);
        expect(firstPane.classList.contains("fn__none")).toBe(false);
        expect(secondPane.style.transform).toBe("translate3d(130px, 0px, 0px)");
        expect(firstPane.style.transform).toBe("translate3d(-230px, 0px, 0px)");

        fireTouch(views, "touchend", [{clientX: 210, clientY: 102}]);
        fireTransformEnd(secondPane);

        expect(qa("[data-psp-tab]")[0].getAttribute("aria-selected")).toBe("true");
        expect(firstPane.classList.contains("fn__none")).toBe(false);
        expect(secondPane.classList.contains("fn__none")).toBe(true);
    });

    it("supports fast flick gestures even below the distance threshold", async () => {
        mockState.frontend = "mobile";
        setMobileNewTabBarEnabled(true);
        const {q, qa} = await open(threeTabs());
        const {views} = stubSwipeLayout(q, qa, 360);
        const firstPane = q<HTMLElement>('[data-psp-tab-panel="editor"]') as HTMLElement;

        const nowSpy = vi.spyOn(Date, "now");
        try {
            nowSpy.mockReturnValue(1000);
            fireTouch(views, "touchstart", [{clientX: 240, clientY: 100}]);
            nowSpy.mockReturnValue(1040);
            fireTouch(views, "touchmove", [{clientX: 200, clientY: 102}]);
            fireTouch(views, "touchend", [{clientX: 200, clientY: 102}]);
        } finally {
            nowSpy.mockRestore();
        }
        fireTransformEnd(firstPane);

        expect(qa("[data-psp-tab]")[1].getAttribute("aria-selected")).toBe("true");
    });

    it("snaps back to the current tab when neither distance nor velocity passes the threshold", async () => {
        mockState.frontend = "mobile";
        setMobileNewTabBarEnabled(true);
        const {q, qa} = await open(threeTabs());
        const {views, panes} = stubSwipeLayout(q, qa, 360);
        const firstPane = q<HTMLElement>('[data-psp-tab-panel="editor"]') as HTMLElement;
        const secondPane = q<HTMLElement>('[data-psp-tab-panel="appearance"]') as HTMLElement;

        const nowSpy = vi.spyOn(Date, "now");
        try {
            nowSpy.mockReturnValue(1000);
            fireTouch(views, "touchstart", [{clientX: 240, clientY: 100}]);
            nowSpy.mockReturnValue(1400);
            fireTouch(views, "touchmove", [{clientX: 216, clientY: 102}]);
            fireTouch(views, "touchend", [{clientX: 216, clientY: 102}]);
        } finally {
            nowSpy.mockRestore();
        }

        expect(firstPane.style.transform).toBe("translate3d(0px, 0px, 0px)");

        fireTransformEnd(firstPane);
        expect(panes.classList.contains(PANES_SWIPING_CLASS)).toBe(false);
        expect(qa("[data-psp-tab]")[0].getAttribute("aria-selected")).toBe("true");
        expect(firstPane.classList.contains("fn__none")).toBe(false);
        expect(secondPane.classList.contains("fn__none")).toBe(true);
    });

    it("applies rubber-band damping at the first and last tab boundaries", async () => {
        mockState.frontend = "mobile";
        setMobileNewTabBarEnabled(true);
        const {q, qa} = await open(threeTabs());
        const {views, panes} = stubSwipeLayout(q, qa, 360);
        const firstPane = q<HTMLElement>('[data-psp-tab-panel="editor"]') as HTMLElement;
        const secondPane = q<HTMLElement>('[data-psp-tab-panel="appearance"]') as HTMLElement;

        fireTouch(views, "touchstart", [{clientX: 40, clientY: 100}]);
        fireTouch(views, "touchmove", [{clientX: 300, clientY: 102}]);
        expect(panes.classList.contains(PANES_SWIPING_CLASS)).toBe(true);
        expect(firstPane.style.transform).toBe("translate3d(48px, 0px, 0px)");
        expect(secondPane.classList.contains("fn__none")).toBe(true);

        fireTouch(views, "touchend", [{clientX: 300, clientY: 102}]);
        fireTransformEnd(firstPane);
        expect(qa("[data-psp-tab]")[0].getAttribute("aria-selected")).toBe("true");
        expect(panes.classList.contains(PANES_SWIPING_CLASS)).toBe(false);
    });

    it("leaves vertical scrolling untouched, allows swiping on unfocused inputs and selects, and preserves focused text editing", async () => {
        mockState.frontend = "mobile";
        setMobileNewTabBarEnabled(true);
        const {q, qa} = await open(threeTabs());
        const {views, panes} = stubSwipeLayout(q, qa, 360);
        const firstPane = q<HTMLElement>('[data-psp-tab-panel="editor"]') as HTMLElement;
        const secondPane = q<HTMLElement>('[data-psp-tab-panel="appearance"]') as HTMLElement;

        // 纵向滑动交还原生滚动
        fireTouch(views, "touchstart", [{clientX: 180, clientY: 200}]);
        fireTouch(views, "touchmove", [{clientX: 165, clientY: 120}]);
        fireTouch(views, "touchend", [{clientX: 165, clientY: 120}]);
        expect(panes.classList.contains(PANES_SWIPING_CLASS)).toBe(false);
        expect(qa("[data-psp-tab]")[0].getAttribute("aria-selected")).toBe("true");

        // 正在聚焦编辑的文本框不劫持水平手势（保留光标 / 选区拖动）
        const textInput = q<HTMLInputElement>('[data-psp-text="alpha::label"]') as HTMLInputElement;
        textInput.focus();
        fireTouch(textInput, "touchstart", [{clientX: 280, clientY: 120}]);
        fireTouch(textInput, "touchmove", [{clientX: 100, clientY: 120}]);
        fireTouch(textInput, "touchend", [{clientX: 100, clientY: 120}]);
        expect(panes.classList.contains(PANES_SWIPING_CLASS)).toBe(false);
        expect(qa("[data-psp-tab]")[0].getAttribute("aria-selected")).toBe("true");

        // 未聚焦的文本框支持左右滑动切页
        textInput.blur();
        fireTouch(textInput, "touchstart", [{clientX: 280, clientY: 120}]);
        fireTouch(textInput, "touchmove", [{clientX: 140, clientY: 120}]);
        expect(panes.classList.contains(PANES_SWIPING_CLASS)).toBe(true);
        fireTouch(textInput, "touchend", [{clientX: 140, clientY: 120}]);
        fireTransformEnd(firstPane);
        expect(qa("[data-psp-tab]")[1].getAttribute("aria-selected")).toBe("true");

        // select 下拉框同样支持左右滑动切页
        const select = q<HTMLSelectElement>('[data-psp-select="secondary::mode"]') as HTMLSelectElement;
        fireTouch(select, "touchstart", [{clientX: 80, clientY: 120}]);
        fireTouch(select, "touchmove", [{clientX: 220, clientY: 120}]);
        expect(panes.classList.contains(PANES_SWIPING_CLASS)).toBe(true);
        fireTouch(select, "touchend", [{clientX: 220, clientY: 120}]);
        fireTransformEnd(secondPane);
        expect(qa("[data-psp-tab]")[0].getAttribute("aria-selected")).toBe("true");
    });

    it("suppresses accidental synthetic clicks right after a horizontal swipe", async () => {
        mockState.frontend = "mobile";
        setMobileNewTabBarEnabled(true);
        const {q, qa} = await open(threeTabs());
        const {views} = stubSwipeLayout(q, qa, 360);
        const firstPane = q<HTMLElement>('[data-psp-tab-panel="editor"]') as HTMLElement;
        const clickSpy = vi.fn();
        firstPane.addEventListener("click", clickSpy);

        fireTouch(views, "touchstart", [{clientX: 280, clientY: 120}]);
        fireTouch(views, "touchmove", [{clientX: 240, clientY: 121}]);
        fireTouch(views, "touchend", [{clientX: 240, clientY: 121}]);
        fireTransformEnd(firstPane);

        firstPane.dispatchEvent(new MouseEvent("click", {bubbles: true, cancelable: true}));
        expect(clickSpy).not.toHaveBeenCalled();
    });

    it("stays inactive on desktop, flat layout, and active search", async () => {
        setMobileNewTabBarEnabled(true);
        const desktop = await open(threeTabs());
        const desktopViews = desktop.q<HTMLElement>(`.${PANEL_CLASS}__views`) as HTMLElement;
        fireTouch(desktopViews, "touchstart", [{clientX: 280, clientY: 120}]);
        fireTouch(desktopViews, "touchmove", [{clientX: 100, clientY: 120}]);
        fireTouch(desktopViews, "touchend", [{clientX: 100, clientY: 120}]);
        expect(desktop.qa("[data-psp-tab]")[0].getAttribute("aria-selected")).toBe("true");
        desktop.panel.close();

        mockState.frontend = "mobile";
        const mobile = await open(threeTabs());
        const {views, panes} = stubSwipeLayout(mobile.q, mobile.qa, 360);
        const search = mobile.q<HTMLInputElement>("[data-psp-search]") as HTMLInputElement;
        search.value = "Alpha";
        fire(search, "input");

        fireTouch(views, "touchstart", [{clientX: 280, clientY: 120}]);
        fireTouch(views, "touchmove", [{clientX: 100, clientY: 120}]);
        fireTouch(views, "touchend", [{clientX: 100, clientY: 120}]);
        expect(panes.classList.contains(PANES_SWIPING_CLASS)).toBe(false);
        expect(mobile.qa("[data-psp-tab]")[0].getAttribute("aria-selected")).toBe("true");
    });

    it("switches immediately without drag staging when prefers-reduced-motion is enabled", async () => {
        mockState.frontend = "mobile";
        setMobileNewTabBarEnabled(true);
        const {q, qa} = await open(threeTabs());
        const {views, panes} = stubSwipeLayout(q, qa, 360);

        const originalMatchMedia = window.matchMedia;
        try {
            window.matchMedia = vi.fn().mockReturnValue({matches: true}) as unknown as typeof window.matchMedia;
            fireTouch(views, "touchstart", [{clientX: 280, clientY: 120}]);
            fireTouch(views, "touchmove", [{clientX: 140, clientY: 120}]);
            expect(panes.classList.contains(PANES_SWIPING_CLASS)).toBe(false);
            fireTouch(views, "touchend", [{clientX: 140, clientY: 120}]);
        } finally {
            window.matchMedia = originalMatchMedia;
        }

        expect(qa("[data-psp-tab]")[1].getAttribute("aria-selected")).toBe("true");
        expect(q<HTMLElement>('[data-psp-tab-panel="appearance"]')?.classList.contains("fn__none")).toBe(false);
        expect(q<HTMLElement>('[data-psp-tab-panel="editor"]')?.classList.contains("fn__none")).toBe(true);
    });

    it("aligns the adjacent pane below the sticky tab bar and resets scroll to search height without jumping search", async () => {
        mockState.frontend = "mobile";
        setMobileNewTabBarEnabled(true);
        const {q, qa} = await open(threeTabs());
        const {views, panes, tabBarWrap, content} = stubSwipeLayout(q, qa, 360);
        // searchHeight = 48, tabBarHeight = 40 -> panesTop = 88, stickyThreshold = 48
        content.getBoundingClientRect = () => rectOf(0, 0, 360, 500);
        tabBarWrap.getBoundingClientRect = () => rectOf(0, 0, 360, 40);
        panes.getBoundingClientRect = () => rectOf(0, -160, 360, 900);
        content.scrollTop = 248; // panesTop = -160 + 248 = 88, stickyThreshold = 48, stickyOffset = 200

        const firstPane = q<HTMLElement>('[data-psp-tab-panel="editor"]') as HTMLElement;
        const secondPane = q<HTMLElement>('[data-psp-tab-panel="appearance"]') as HTMLElement;

        fireTouch(views, "touchstart", [{clientX: 280, clientY: 200}]);
        fireTouch(views, "touchmove", [{clientX: 140, clientY: 200}]);
        expect(secondPane.style.top).toBe("200px");

        fireTouch(views, "touchend", [{clientX: 140, clientY: 200}]);
        fireTransformEnd(firstPane);
        // 复位到搜索框高度 48（而非 88），新页第一行紧贴吸顶页签栏下沿且搜索框不跳动
        expect(content.scrollTop).toBe(48);
    });
});
