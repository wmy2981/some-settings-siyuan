/**
 * `features/settings-collapse`：「插件自身」页签中的设置项折叠管理功能测试。
 */
import type {Plugin} from "siyuan";
import {
    afterEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import {
    COLLAPSE_FEATURE_ID,
    COLLAPSE_STATE_STORAGE,
    CollapseStateStore,
    isCollapseEnabled,
    isDefaultCollapsed,
    setCollapseMode,
} from "../../src/core/collapse";
import {ConfigStore} from "../../src/core/config";
import {SettingsPanel} from "../../src/core/setting-dialog";
import {defineFeature} from "../../src/core/types";
import {COLLAPSED_CHILD_CLASS} from "../../src/core/ui";
import settingsCollapse from "../../src/features/settings-collapse";
import {
    collapseAllFeatures,
    expandAllFeatures,
} from "../../src/features/settings-collapse/actions";
import {createHost} from "../helpers/feature-host";
import {
    mockState,
    showMessage as mockShowMessage,
} from "../mocks/siyuan";

class FakePlugin {
    readonly name = "some-settings-siyuan";
    readonly displayName = "Some Settings";
    readonly files = new Map<string, unknown>();
    i18n: Record<string, string> = {
        "category.editor": "Editor",
        "category.plugin": "This plugin",
        "common.enabled": "Enable",
        "panel.empty": "Empty",
        "panel.categoryEmpty": "Category empty",
        "panel.unavailable.group": "Unavailable",
        "panel.search.placeholder": "Search...",
        "panel.search.clear": "Clear",
        "panel.search.empty": "No results",
        "panel.collapse.collapse": "Collapse",
        "panel.collapse.expand": "Expand",
        "panel.readonlyTip": "Read-only",
        "feature.settingsCollapse.title": "Setting item folding",
        "feature.settingsCollapse.description": "Manage folding",
        "feature.settingsCollapse.defaultState": "Default state",
        "feature.settingsCollapse.defaultStateTip": "Default state tip",
        "feature.settingsCollapse.defaultState.disabled": "Disabled",
        "feature.settingsCollapse.defaultState.expanded": "Expanded",
        "feature.settingsCollapse.defaultState.collapsed": "Collapsed",
        "feature.settingsCollapse.collapseAll": "Collapse all",
        "feature.settingsCollapse.collapseAllTip": "Collapse all tip",
        "feature.settingsCollapse.collapseAllAction": "Collapse all",
        "feature.settingsCollapse.expandAll": "Expand all",
        "feature.settingsCollapse.expandAllTip": "Expand all tip",
        "feature.settingsCollapse.expandAllAction": "Expand all",
        "feature.settingsCollapse.collapsedNotice": "Collapsed {count}",
        "feature.settingsCollapse.expandedNotice": "Expanded {count}",
        "demo.title": "Demo",
        "demo.size": "Size",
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

describe("settings-collapse feature", () => {
    afterEach(() => {
        mockState.settings.slice().forEach((setting) => setting.close());
        mockState.messages.length = 0;
        setCollapseMode("expanded");
    });

    it("has expected id, category, defaultOn=true, default=collapsed, and isEnabled predicate", () => {
        expect(settingsCollapse.id).toBe(COLLAPSE_FEATURE_ID);
        expect(settingsCollapse.category).toEqual(["plugin"]);
        expect(settingsCollapse.defaultOn).toBe(true);
        expect(settingsCollapse.settings[0]).toMatchObject({
            kind: "select",
            key: "defaultState",
            default: "collapsed",
        });
        expect(settingsCollapse.isEnabled?.({defaultState: "disabled"})).toBe(false);
        expect(settingsCollapse.isEnabled?.({defaultState: "expanded"})).toBe(true);
        expect(settingsCollapse.isEnabled?.({defaultState: "collapsed"})).toBe(true);
    });

    it("applies collapsed/expanded modes on mount & config change and disables collapse on destroy", async () => {
        const harness = createHost(settingsCollapse, {config: {defaultState: "collapsed"}});
        const instance = settingsCollapse.mount?.(harness.host);
        expect(isCollapseEnabled()).toBe(true);
        expect(isDefaultCollapsed()).toBe(true);

        await harness.host.setConfig({defaultState: "expanded"});
        expect(isCollapseEnabled()).toBe(true);
        expect(isDefaultCollapsed()).toBe(false);

        if (instance && typeof instance === "object" && "destroy" in instance) {
            instance.destroy?.();
        }
        expect(isCollapseEnabled()).toBe(false);
        expect(isDefaultCollapsed()).toBe(false);
    });

    it("collapseAllFeatures and expandAllFeatures call context and show toast notices", async () => {
        const setAllFeaturesCollapsed = vi.fn(async () => 5);
        const context = {
            i18n: (key: string) =>
                key === "feature.settingsCollapse.collapsedNotice" ?
                    "Collapsed {count}" :
                    "Expanded {count}",
            featureId: COLLAPSE_FEATURE_ID,
            pluginName: "some-settings-siyuan",
            onUnload: () => () => undefined,
            configOf: () => ({}),
            updateConfig: async () => undefined,
            clearAllConfigs: async () => undefined,
            exportConfigs: async () => ({}),
            importConfigs: async () => ({applied: [], skipped: []}),
            setAllFeaturesCollapsed,
            showMessage: (text: string, timeout?: number, type?: "info" | "error") => {
                mockShowMessage(text, timeout, type);
            },
        };

        await collapseAllFeatures(context);
        expect(setAllFeaturesCollapsed).toHaveBeenCalledWith(true);
        expect(mockState.messages[mockState.messages.length - 1]?.text).toBe("Collapsed 5");

        await expandAllFeatures(context);
        expect(setAllFeaturesCollapsed).toHaveBeenCalledWith(false);
        expect(mockState.messages[mockState.messages.length - 1]?.text).toBe("Expanded 5");
    });

    it("bulk buttons work when enabled and are disabled when collapse mode is disabled", async () => {
        const demoFeature = defineFeature({
            id: "demo-feature",
            category: "editor",
            enabled: true,
            name: "demo.title",
            settings: [
                {kind: "switch", key: "enabled", title: "common.enabled", default: false},
                {kind: "number", key: "size", title: "demo.size", default: 10},
            ],
        });
        const host = new FakePlugin();
        const plugin = host as unknown as Plugin;
        const store = new ConfigStore(plugin);
        const collapseStore = new CollapseStateStore(plugin);
        await store.register(demoFeature);
        await store.register(settingsCollapse);
        await collapseStore.load();

        const panel = new SettingsPanel({
            plugin,
            store,
            features: [demoFeature, settingsCollapse],
            allFeatures: [demoFeature, settingsCollapse],
            collapseStore,
        });
        panel.show();
        await flushMicrotasks();

        const root = mockState.settings[mockState.settings.length - 1]!.dialog!.element;
        const demoChild = root.querySelector<HTMLElement>(
            '[data-ss-feature="demo-feature"].some-settings-panel__child',
        )!;
        const collapseAllBtn = root.querySelector<HTMLButtonElement>(
            '[data-ss-button="settings-collapse::collapseAll"]',
        )!;
        const expandAllBtn = root.querySelector<HTMLButtonElement>(
            '[data-ss-button="settings-collapse::expandAll"]',
        )!;
        expect(demoChild.classList.contains(COLLAPSED_CHILD_CLASS)).toBe(false);

        collapseAllBtn.click();
        await flushMicrotasks();

        expect(demoChild.classList.contains(COLLAPSED_CHILD_CLASS)).toBe(true);
        const selfChild = root.querySelector<HTMLElement>(
            '[data-ss-feature="settings-collapse"].some-settings-panel__child',
        )!;
        expect(selfChild.classList.contains(COLLAPSED_CHILD_CLASS)).toBe(false);
        expect(host.files.get(COLLAPSE_STATE_STORAGE)).toEqual({
            "demo-feature": true,
        });

        // 禁用折叠后批量按钮同步禁用且所有子行展开
        setCollapseMode("disabled");
        expect(collapseAllBtn.disabled).toBe(true);
        expect(expandAllBtn.disabled).toBe(true);
        expect(demoChild.classList.contains(COLLAPSED_CHILD_CLASS)).toBe(false);

        // 重新启用后批量按钮恢复可用，点击全部展开生效
        setCollapseMode("expanded");
        expect(collapseAllBtn.disabled).toBe(false);
        expect(expandAllBtn.disabled).toBe(false);

        expandAllBtn.click();
        await flushMicrotasks();

        expect(demoChild.classList.contains(COLLAPSED_CHILD_CLASS)).toBe(false);
        expect(host.files.get(COLLAPSE_STATE_STORAGE)).toEqual({
            "demo-feature": false,
            "settings-collapse": false,
        });
    });
});
