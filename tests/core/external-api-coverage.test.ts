/**
 * 外部插件控制 API 补充覆盖测试：
 * - 单开启档位下拉开关自动映射、损坏 external-notices 容错、只读与读回异常边界；
 * - ConfigStore 导出 / 导入 / 清空静默跳过 external-notices 且不打 WARN；
 * - 设置面板 clearAllConfigs / importConfigs / updateConfig 清除黄字、接管丢弃在途防抖输入、
 *   多插件共享接管多行渲染与打开面板时自动清理已卸载宿主插件；
 * - SomeSettingsPlugin 热重载（二次 onload）与 onload 未结束即 onunload 的生命周期竞态。
 */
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
    EXTERNAL_API_READY_EVENT,
    EXTERNAL_API_UNLOAD_EVENT,
    EXTERNAL_API_VERSION,
    EXTERNAL_NOTICES_STORAGE,
    ExternalControlManager,
    type ExternalApiReadyDetail,
    type ExternalApiUnloadDetail,
} from "../../src/core/external-api";
import {setDetailedLogging} from "../../src/core/log";
import {
    resetEffectiveFeatures,
    setEffectiveFeatures,
} from "../../src/core/registry";
import {SettingsPanel} from "../../src/core/setting-dialog";
import {
    defineFeature,
    type FeatureActionContext,
    type FeatureDefinition,
    type SettingField,
} from "../../src/core/types";
import SomeSettingsPlugin from "../../src/index";
import {mockState} from "../mocks/siyuan";

const PANEL_CLASS = "some-settings-panel";

class FakeHost {
    readonly name = "some-settings-siyuan";
    readonly displayName = "Some Settings";
    readonly app: {plugins: Plugin[];} = {plugins: []};
    readonly files = new Map<string, unknown>();
    i18n: Record<string, string> = {
        "category.editor": "Editor",
        "panel.external.takeoverEnabled": 'Managed by plugin "{plugin}" (enabled)',
        "panel.external.takeoverDisabled": 'Managed by plugin "{plugin}" (disabled)',
        "panel.external.takeoverValue": 'Managed by plugin "{plugin}" ({value})',
        "panel.external.changedEnabled": 'Enabled by plugin "{plugin}". Edit this setting to dismiss this notice',
        "panel.external.changedDisabled": 'Disabled by plugin "{plugin}". Edit this setting to dismiss this notice',
        "panel.external.changedValue":
            'Set to "{value}" by plugin "{plugin}". Edit this setting to dismiss this notice',
        "panel.external.withReason": "{message}: {reason}",
        "alpha.name": "Alpha",
        "alpha.enabled": "Enable Alpha",
        "alpha.label": "Label",
        "alpha.run": "Run",
        "alpha.runLabel": "Run now",
    };

    loadData = vi.fn(async (name: string): Promise<unknown> =>
        this.files.has(name) ? JSON.parse(JSON.stringify(this.files.get(name))) : ""
    );

    saveData = vi.fn(async (name: string, value: unknown): Promise<unknown> => {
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

const alphaFeature = (onClick: (context: FeatureActionContext) => void = () => undefined): FeatureDefinition => ({
    id: "alpha",
    category: ["editor"],
    name: "alpha.name",
    enabled: true,
    settings: [
        {kind: "switch", key: "enabled", title: "alpha.enabled", default: false},
        {kind: "text", key: "label", title: "alpha.label", default: "initial"},
        {kind: "button", key: "run", title: "alpha.run", label: "alpha.runLabel", onClick},
    ] as SettingField[],
});

const singleSelectFeature: FeatureDefinition = {
    id: "single-select",
    category: ["editor"],
    name: "single-select.name",
    enabled: true,
    isEnabled: (config) => config.mode !== "off",
    settings: [
        {
            kind: "select",
            key: "mode",
            title: "single-select.mode",
            default: "off",
            options: [
                {value: "off", label: "off"},
                {value: "on", label: "on"},
            ],
        },
    ],
};

const serveDirListing = (host: FakeHost): void => {
    mockState.fetchSyncPost.mockImplementation(async (url: unknown) => {
        if (url === "/api/file/readDir") {
            return {
                code: 0,
                data: [...host.files.keys()].map((name) => ({name, isDir: false})),
            };
        }
        return {code: 0, data: null};
    });
};

const fire = (element: HTMLElement, type: string): void => {
    element.dispatchEvent(new Event(type, {bubbles: true}));
};

beforeEach(() => {
    setDetailedLogging(true);
});

afterEach(() => {
    resetEffectiveFeatures();
    setDetailedLogging(false);
});

describe("external api edge cases", () => {
    it("maps enabled: true automatically for a single-option select switch", async () => {
        const host = new FakeHost();
        setEffectiveFeatures([singleSelectFeature]);
        const plugin = host.asPlugin();
        host.app.plugins.push(plugin);
        const store = new ConfigStore(plugin);
        await store.register(singleSelectFeature);
        const manager = new ExternalControlManager(plugin, store, Promise.resolve());
        await manager.loadNotices();
        const api = manager.createPublicApi();

        const enabled = await api.enableFeature("plugin-a", "single-select");
        expect(enabled).toMatchObject({ok: true, key: "mode", value: "on", changed: true});
        expect(store.get("single-select").mode).toBe("on");

        const disabled = await api.disableFeature("plugin-a", "single-select");
        expect(disabled).toMatchObject({ok: true, key: "mode", value: "off", changed: true});
        expect(store.get("single-select").mode).toBe("off");
    });

    it("tolerates malformed persisted external-notices data and skips invalid entries safely", async () => {
        const host = new FakeHost();
        const feature = alphaFeature();
        setEffectiveFeatures([feature]);
        const plugin = host.asPlugin();
        const store = new ConfigStore(plugin);
        await store.register(feature);
        const manager = new ExternalControlManager(plugin, store, Promise.resolve());

        // 非对象根节点
        host.files.set(EXTERNAL_NOTICES_STORAGE, ["corrupted"]);
        await manager.loadNotices();
        expect(manager.viewOf("alpha").notice).toBeUndefined();

        // 混合合法与畸形条目
        host.files.set(EXTERNAL_NOTICES_STORAGE, {
            "bad-non-object": "oops",
            "bad-missing-caller": {caller: "  ", key: "enabled", value: true},
            "bad-value-type": {caller: "p", key: "enabled", value: 123},
            alpha: {
                caller: " plugin-a ",
                displayName: "  Plugin A  ",
                key: " enabled ",
                value: true,
                reason: {"zh-CN": " 原因 ", empty: "   "},
                updatedAt: Number.NaN,
            },
        });
        await manager.loadNotices();
        expect(manager.viewOf("bad-non-object").notice).toBeUndefined();
        expect(manager.viewOf("bad-missing-caller").notice).toBeUndefined();
        expect(manager.viewOf("bad-value-type").notice).toBeUndefined();
        expect(manager.viewOf("alpha").notice).toEqual({
            caller: "plugin-a",
            displayName: "Plugin A",
            key: "enabled",
            value: true,
            reason: {"zh-CN": "原因"},
            updatedAt: 0,
        });
    });

    it("handles invalid callers in release helpers and tolerates notice readback mismatch", async () => {
        const host = new FakeHost();
        const feature = alphaFeature();
        setEffectiveFeatures([feature]);
        const plugin = host.asPlugin();
        const store = new ConfigStore(plugin);
        await store.register(feature);
        const manager = new ExternalControlManager(plugin, store, Promise.resolve());
        await manager.loadNotices();
        const api = manager.createPublicApi();

        expect(api.release("   ", "alpha")).toEqual({released: 0, featureIds: []});
        expect(api.release("plugin-a", "   ")).toEqual({released: 0, featureIds: []});
        expect(api.releaseAll("   ")).toEqual({released: 0, featureIds: []});
        expect(api.releaseAll("never-held")).toEqual({released: 0, featureIds: []});

        await api.enableFeature("plugin-a", "alpha", {takeover: true});
        const originalSave = host.saveData.getMockImplementation()!;
        host.saveData.mockImplementation(async (name: string, value: unknown) => {
            if (name === EXTERNAL_NOTICES_STORAGE) {
                host.files.set(name, {corrupted: true});
                return {code: 0};
            }
            return originalSave(name, value);
        });
        const res = await api.disableFeature("plugin-a", "alpha", {takeover: false});
        expect(res.ok).toBe(true);
        expect(manager.viewOf("alpha").notice).toMatchObject({caller: "plugin-a", value: false});
    });
});

describe("config store internal external-notices handling", () => {
    it("export, import and clear silently skip external-notices without logging warnings", async () => {
        const host = new FakeHost();
        const notices = {alpha: {caller: "other-plugin", key: "enabled", value: true, updatedAt: 1}};
        host.files.set("feature-alpha", {enabled: true});
        host.files.set(EXTERNAL_NOTICES_STORAGE, notices);
        serveDirListing(host);
        const store = new ConfigStore(host.asPlugin());
        vi.mocked(console.warn).mockClear();

        await expect(store.exportAll()).resolves.toEqual({alpha: {enabled: true}});
        await expect(store.importMany({alpha: {enabled: false}})).resolves.toMatchObject({applied: ["alpha"]});
        expect(host.files.get(EXTERNAL_NOTICES_STORAGE)).toEqual(notices);

        await store.clearAll();
        expect(host.files.has("feature-alpha")).toBe(false);
        expect(host.files.get(EXTERNAL_NOTICES_STORAGE)).toEqual(notices);
        expect(vi.mocked(console.warn)).not.toHaveBeenCalled();
    });
});

describe("settings panel external control integration", () => {
    const openPanel = async (
        feature: FeatureDefinition,
        stored: Record<string, unknown> = {},
        host = new FakeHost(),
    ) => {
        Object.entries(stored).forEach(([id, value]) => host.files.set(`feature-${id}`, value));
        setEffectiveFeatures([feature]);
        const plugin = host.asPlugin();
        const store = new ConfigStore(plugin);
        await store.register(feature);
        const externalControl = new ExternalControlManager(plugin, store, Promise.resolve());
        await externalControl.loadNotices();
        const api = externalControl.createPublicApi();
        const showPanel = () => {
            const panel = new SettingsPanel({plugin, store, features: [feature], externalControl});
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

    it("clears persisted non-takeover notices via panel clearAllConfigs, importConfigs, and updateConfig", async () => {
        let context: FeatureActionContext | undefined;
        const feature = alphaFeature((actionContext) => {
            context = actionContext;
        });
        const {host, api, showPanel} = await openPanel(feature, {alpha: {enabled: false, label: "x"}});

        // 1) clearAllConfigs 清除非接管黄字与 external-notices 文件
        await api.enableFeature("helper-plugin", "alpha", {reason: "Notice 1"});
        expect(host.files.has(EXTERNAL_NOTICES_STORAGE)).toBe(true);
        let view = showPanel();
        expect(view.qa("[data-ss-external-notice]")).toHaveLength(1);
        (view.q('[data-psp-button="alpha::run"]') as HTMLElement).click();
        await vi.waitFor(() => expect(context).toBeDefined());
        serveDirListing(host);
        await expect(context!.clearAllConfigs()).resolves.toBeUndefined();
        expect(host.files.has(EXTERNAL_NOTICES_STORAGE)).toBe(false);
        expect(view.qa("[data-ss-external-notice]")).toHaveLength(0);

        // 2) importConfigs 清除非接管黄字与 external-notices 文件
        context = undefined;
        await api.enableFeature("helper-plugin", "alpha", {reason: "Notice 2"});
        expect(host.files.has(EXTERNAL_NOTICES_STORAGE)).toBe(true);
        view = showPanel();
        expect(view.qa("[data-ss-external-notice]")).toHaveLength(1);
        (view.q('[data-psp-button="alpha::run"]') as HTMLElement).click();
        await vi.waitFor(() => expect(context).toBeDefined());
        await expect(context!.importConfigs({alpha: {enabled: false, label: "imported"}})).resolves.toMatchObject({
            applied: ["alpha"],
        });
        expect(host.files.has(EXTERNAL_NOTICES_STORAGE)).toBe(false);
        expect(view.qa("[data-ss-external-notice]")).toHaveLength(0);

        // 3) updateConfig 在非接管时清除黄字，在接管时被拦截
        context = undefined;
        await api.enableFeature("helper-plugin", "alpha", {reason: "Notice 3"});
        view = showPanel();
        (view.q('[data-psp-button="alpha::run"]') as HTMLElement).click();
        await vi.waitFor(() => expect(context).toBeDefined());
        await context!.updateConfig("alpha", {label: "updated"});
        expect(host.files.has(EXTERNAL_NOTICES_STORAGE)).toBe(false);
        expect(view.qa("[data-ss-external-notice]")).toHaveLength(0);

        await api.disableFeature("helper-plugin", "alpha", {takeover: true});
        await context!.updateConfig("alpha", {label: "blocked"});
        expect(context!.configOf("alpha").label).toBe("updated");
    });

    it("drops in-flight debounced text input when a feature is taken over while the panel is open", async () => {
        const {host, api, showPanel} = await openPanel(alphaFeature(), {
            alpha: {enabled: false, label: "initial"},
        });
        const {q} = showPanel();
        const input = q<HTMLInputElement>('[data-psp-text="alpha::label"]') as HTMLInputElement;
        input.value = "unsaved draft";
        fire(input, "input");

        const res = await api.enableFeature("live-plugin", "alpha", {takeover: true});
        expect(res.ok).toBe(true);
        expect(input.disabled).toBe(true);
        expect(input.value).toBe("initial");

        await new Promise((resolve) => setTimeout(resolve, 450));
        expect(host.files.get("feature-alpha")).toMatchObject({enabled: true, label: "initial"});
    });

    it("renders one line per holder on shared takeover and prunes unloaded host plugins on panel open", async () => {
        const host = new FakeHost();
        const pluginA = {name: "host-plugin-a", displayName: "Host Plugin A"} as unknown as Plugin;
        host.app.plugins.push(pluginA);
        const {api, showPanel} = await openPanel(alphaFeature(), {alpha: {enabled: true}}, host);

        await api.disableFeature(pluginA, "alpha", {takeover: true, reason: "Reason A"});
        await api.disableFeature(
            {name: "synthetic-plugin-b", displayName: "Synthetic B"},
            "alpha",
            {takeover: true, reason: "Reason B"},
        );

        const firstView = showPanel();
        const firstLines = firstView.qa(`.${PANEL_CLASS}__external-notice-text`).map((el) => el.textContent?.trim());
        expect(firstLines).toEqual([
            'Managed by plugin "Host Plugin A" (disabled): Reason A',
            'Managed by plugin "Synthetic B" (disabled): Reason B',
        ]);

        // 模拟宿主卸载 pluginA（未调用 releaseAll），重新打开面板时应自动清理其接管行
        host.app.plugins.splice(host.app.plugins.indexOf(pluginA), 1);
        const secondView = showPanel();
        const secondLines = secondView.qa(`.${PANEL_CLASS}__external-notice-text`).map((el) => el.textContent?.trim());
        expect(secondLines).toEqual(['Managed by plugin "Synthetic B" (disabled): Reason B']);

        api.releaseAll("synthetic-plugin-b");
        expect(secondView.qa("[data-ss-external-notice]")).toHaveLength(0);
        expect((secondView.q('[data-psp-switch="alpha::enabled"]') as HTMLInputElement).disabled).toBe(false);
    });

    it("locks and syncs 0.3.0 segmented, slider and stepper controls on external takeover", async () => {
        const modernFeature = defineFeature({
            id: "modern-controls",
            category: "appearance",
            enabled: true,
            name: "Modern Controls",
            isEnabled: (config) => config.mode === "flat",
            settings: [
                {
                    kind: "segmented",
                    key: "mode",
                    title: "Mode",
                    default: "tabs",
                    layout: "row",
                    options: [
                        {value: "tabs", label: "Tabs"},
                        {value: "flat", label: "Flat"},
                    ],
                },
                {
                    kind: "slider",
                    key: "radius",
                    title: "Radius",
                    default: 10,
                    min: 1,
                    max: 40,
                    step: 1,
                    unit: "px",
                    showValue: true,
                },
                {
                    kind: "stepper",
                    key: "width",
                    title: "Width",
                    default: 1,
                    min: 1,
                    max: 10,
                    step: 1,
                    unit: "px",
                },
                {
                    kind: "chips",
                    key: "tags",
                    title: "Tags",
                    default: ["a"],
                    options: [
                        {value: "a", label: "A"},
                        {value: "b", label: "B"},
                    ],
                },
            ],
            mount: () => undefined,
        });

        const {api, store, showPanel} = await openPanel(modernFeature);
        const {q} = showPanel();

        const res = await api.enableFeature("plugin-a", "modern-controls", {value: "flat", takeover: true});
        expect(res.ok).toBe(true);
        expect(store.get("modern-controls").mode).toBe("flat");

        const segmented = q('[data-psp-segmented="modern-controls::mode"]')!;
        const sliderWrap = q('[data-psp-slider-wrap="modern-controls::radius"]')!;
        const slider = q<HTMLInputElement>('[data-psp-slider="modern-controls::radius"]')!;
        const sliderOutput = sliderWrap.querySelector<HTMLElement>("[data-psp-slider-value]")!;
        const sliderTooltip = slider.closest<HTMLElement>(".b3-tooltips")!;
        const stepperWrap = q('[data-psp-stepper-wrap="modern-controls::width"]')!;
        const decBtn = stepperWrap.querySelector<HTMLButtonElement>('[data-psp-stepper-step="-1"]')!;
        const incBtn = stepperWrap.querySelector<HTMLButtonElement>('[data-psp-stepper-step="1"]')!;
        const chipA = q<HTMLButtonElement>('[data-psp-chips="modern-controls::tags"] [data-psp-chip-option="a"]')!;
        const flatBtn = segmented.querySelector<HTMLButtonElement>('[data-psp-segmented-option="flat"]')!;
        const tabsBtn = segmented.querySelector<HTMLButtonElement>('[data-psp-segmented-option="tabs"]')!;

        expect(flatBtn.getAttribute("aria-checked")).toBe("true");
        expect(tabsBtn.getAttribute("aria-checked")).toBe("false");
        expect(segmented.getAttribute("aria-disabled")).toBe("true");
        expect(sliderWrap.getAttribute("aria-disabled")).toBe("true");
        expect(stepperWrap.getAttribute("aria-disabled")).toBe("true");
        expect(slider.disabled).toBe(true);
        expect(sliderOutput.textContent).toBe("10px");
        expect(sliderTooltip.getAttribute("aria-label")).toBe("10px");
        expect(chipA.getAttribute("aria-checked")).toBe("true");
        expect(chipA.classList.contains("b3-chip--primary")).toBe(true);

        // 接管期间强行点击分段选项不会改写配置
        tabsBtn.disabled = false;
        tabsBtn.click();
        expect(store.get("modern-controls").mode).toBe("flat");
        expect(flatBtn.getAttribute("aria-checked")).toBe("true");

        api.release("plugin-a", "modern-controls");
        expect(segmented.hasAttribute("aria-disabled")).toBe(false);
        expect(sliderWrap.hasAttribute("aria-disabled")).toBe(false);
        expect(stepperWrap.hasAttribute("aria-disabled")).toBe(false);
        expect(slider.disabled).toBe(false);
        // 解除接管后，处于下界 min=1 的步进器减少按钮仍保持禁用，增加按钮恢复可用
        expect(decBtn.disabled).toBe(true);
        expect(incBtn.disabled).toBe(false);
    });

    it("locks and syncs 0.4.0 tags, icon, entity, radio and range controls on external takeover", async () => {
        const v04Feature = defineFeature({
            id: "v04-controls",
            category: "editor",
            enabled: true,
            name: "V04 Controls",
            settings: [
                {kind: "switch", key: "enabled", title: "common.enabled", default: false},
                {kind: "tags", key: "keywords", title: "Keywords", default: ["alpha"]},
                {kind: "icon", key: "emoji", title: "Emoji", mode: "emoji", default: "📄"},
                {kind: "entity", key: "notebook", title: "Notebook", entityType: "notebook", default: ""},
                {
                    kind: "radio",
                    key: "strategy",
                    title: "Strategy",
                    default: "fast",
                    options: [
                        {value: "fast", label: "Fast"},
                        {value: "safe", label: "Safe"},
                    ],
                },
                {kind: "range", key: "bounds", title: "Bounds", default: [20, 80], min: 0, max: 100, step: 10},
            ],
            mount: () => undefined,
        });

        const {api, showPanel} = await openPanel(v04Feature);
        const {q} = showPanel();

        const res = await api.enableFeature("plugin-a", "v04-controls", {takeover: true});
        expect(res.ok).toBe(true);

        const tags = q('[data-psp-tags="v04-controls::keywords"]')!;
        const iconWrap = q('[data-psp-icon-wrap="v04-controls::emoji"]')!;
        const entity = q('[data-psp-entity="v04-controls::notebook"]')!;
        const radio = q('[data-psp-radio="v04-controls::strategy"]')!;
        const rangeWrap = q('[data-psp-range-wrap="v04-controls::bounds"]')!;
        const startThumb = rangeWrap.querySelector<HTMLButtonElement>('[data-psp-range-thumb="start"]')!;

        expect(tags.getAttribute("aria-disabled")).toBe("true");
        expect(iconWrap.getAttribute("aria-disabled")).toBe("true");
        expect(entity.getAttribute("aria-disabled")).toBe("true");
        expect(radio.getAttribute("aria-disabled")).toBe("true");
        expect(rangeWrap.getAttribute("aria-disabled")).toBe("true");
        expect(startThumb.tabIndex).toBe(-1);

        api.release("plugin-a", "v04-controls");
        expect(tags.hasAttribute("aria-disabled")).toBe(false);
        expect(iconWrap.hasAttribute("aria-disabled")).toBe(false);
        expect(entity.hasAttribute("aria-disabled")).toBe(false);
        expect(radio.hasAttribute("aria-disabled")).toBe(false);
        expect(rangeWrap.hasAttribute("aria-disabled")).toBe(false);
        expect(startThumb.tabIndex).toBe(0);
    });
});

describe("plugin external api hot-reload and early-unload races", () => {
    const createPlugin = (): SomeSettingsPlugin =>
        new SomeSettingsPlugin({
            app: {plugins: []} as unknown as Plugin["app"],
            name: "some-settings-siyuan",
            displayName: "Some Settings",
            i18n: {"plugin.unloaded": "Some Settings unloaded", "plugin.loaded": "Some Settings loaded"},
        });

    it("recreates manager on hot-reload and emits ready/unload for each lifecycle", async () => {
        setEffectiveFeatures([alphaFeature()]);
        const files = new Map<string, unknown>();
        const plugin = createPlugin();
        plugin.loadData = vi.fn(async (name: string) =>
            files.has(name) ? JSON.parse(JSON.stringify(files.get(name))) : ""
        );
        plugin.saveData = vi.fn(async (name: string, value: unknown) => {
            files.set(name, JSON.parse(JSON.stringify(value)));
            return {code: 0};
        });

        const readyEvents: ExternalApiReadyDetail[] = [];
        const unloadEvents: ExternalApiUnloadDetail[] = [];
        const onReady = (event: Event) => readyEvents.push((event as CustomEvent<ExternalApiReadyDetail>).detail);
        const onUnload = (event: Event) => unloadEvents.push((event as CustomEvent<ExternalApiUnloadDetail>).detail);
        window.addEventListener(EXTERNAL_API_READY_EVENT, onReady);
        window.addEventListener(EXTERNAL_API_UNLOAD_EVENT, onUnload);

        try {
            await plugin.onload();
            await plugin.onunload();
            expect(readyEvents).toHaveLength(1);
            expect(unloadEvents).toHaveLength(1);

            await plugin.onload();
            expect(readyEvents).toHaveLength(2);
            expect(readyEvents[1]).toMatchObject({
                pluginName: "some-settings-siyuan",
                version: EXTERNAL_API_VERSION,
                api: plugin.api,
            });
            const result = await plugin.api.enableFeature("external-plugin", "alpha", {takeover: true});
            expect(result.ok).toBe(true);
            expect(files.get("feature-alpha")).toMatchObject({enabled: true});

            await plugin.onunload();
            expect(unloadEvents).toHaveLength(2);
        } finally {
            window.removeEventListener(EXTERNAL_API_READY_EVENT, onReady);
            window.removeEventListener(EXTERNAL_API_UNLOAD_EVENT, onUnload);
        }
    });

    it("resolves pending api calls with disposed and skips ready if unloaded before onload finishes", async () => {
        setEffectiveFeatures([alphaFeature()]);
        let releaseRead: () => void = () => undefined;
        const gate = new Promise<void>((resolve) => {
            releaseRead = resolve;
        });

        const plugin = createPlugin();
        plugin.loadData = vi.fn(async () => {
            await gate;
            return "";
        });

        const readyEvents: ExternalApiReadyDetail[] = [];
        const unloadEvents: ExternalApiUnloadDetail[] = [];
        const onReady = (event: Event) => readyEvents.push((event as CustomEvent<ExternalApiReadyDetail>).detail);
        const onUnload = (event: Event) => unloadEvents.push((event as CustomEvent<ExternalApiUnloadDetail>).detail);
        window.addEventListener(EXTERNAL_API_READY_EVENT, onReady);
        window.addEventListener(EXTERNAL_API_UNLOAD_EVENT, onUnload);

        try {
            const loading = plugin.onload();
            const earlyCall = plugin.api.enableFeature("external-plugin", "alpha");

            await plugin.onunload();
            releaseRead();
            await loading;

            expect(readyEvents).toHaveLength(0);
            expect(unloadEvents).toHaveLength(1);
            expect(await earlyCall).toMatchObject({ok: false, code: "disposed"});
        } finally {
            window.removeEventListener(EXTERNAL_API_READY_EVENT, onReady);
            window.removeEventListener(EXTERNAL_API_UNLOAD_EVENT, onUnload);
        }
    });
});
