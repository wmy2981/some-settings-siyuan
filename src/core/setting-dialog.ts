/**
 * 插件设置面板适配层。
 *
 * 底层 UI、布局、多页签/扁平化、搜索、折叠、独立设置窗口与改完即落盘均交由
 * `@wmy2981/plugin-settings-panel-siyuan` 实现；本模块只补足本插件独有的三块能力：
 * 1. 用户级补丁 `.patch.yml` 的「已被用户禁用」原因区分；
 * 2. 外部插件控制 API（`core/external-api.ts`）的接管锁定、黄色提示行、实时同步与搜索高亮；
 * 3. 本插件「插件自身」页签 6 项面板偏好功能的实时联动。
 */
import {
    colorToAlpha,
    colorToCss,
    colorToHexRgb,
    createPanelClasses,
    hasCollapsibleSettings,
    isReadonlyHost,
    normalizeComboboxValue,
    normalizeEntityValue,
    normalizeFileValue,
    normalizeIconValue,
    normalizeItem,
    normalizeKeyValueList,
    normalizeRangeValue,
    normalizeTagsValue,
    resolveRangeBounds,
    sameColorValue,
    SettingsPanel as BaseSettingsPanel,
    type CarouselSlide as PackageCarouselSlide,
    type CollapseStateStore,
    type MessageType,
    type NoteAction as PackageNoteAction,
    type PanelActionContext,
    type PanelCategory,
    type PanelClasses,
    type PanelLifecycleContext,
    type SettingField as PackageSettingField,
    type SettingsGroupItem,
    type SettingsStoreAdapter,
} from "@wmy2981/plugin-settings-panel-siyuan";
import {BUILTIN_LOCALES} from "@wmy2981/plugin-settings-panel-siyuan/locales";
import type {Plugin} from "siyuan";
import enLocale from "../i18n/en.json";
import zhLocale from "../i18n/zh-CN.json";
import zhTWLocale from "../i18n/zh-TW.json";
import {unavailableReasons} from "./availability";
import type {ConfigStore} from "./config";
import {reportError} from "./error";
import {
    resolveCallerDisplayName,
    resolveFeatureSwitch,
    resolveLocalizedReason,
    type ExternalControlManager,
    type LocalizedReason,
} from "./external-api";
import {categoryKey} from "./i18n-key";
import {createLogger} from "./log";
import {
    COLLAPSE_FEATURE_ID,
    getPanelOptions,
    subscribePanelOptions,
    type PanelOptionKey,
} from "./panel-options";
import {
    FEATURE_CATEGORIES,
    type FeatureActionContext,
    type FeatureCarouselSlide,
    type FeatureCategory,
    type FeatureDefinition,
    type SettingField,
} from "./types";

const log = createLogger("core.panel");

/** 面板根类名前缀（与既有样式、测试与预览图保持一致）。 */
export const PANEL_CLASS = "some-settings-panel";

/** 被外部插件接管的行附加类名。 */
export const TAKEN_OVER_CLASS = `${PANEL_CLASS}__taken-over`;

/** 外部插件接管 / 修改的黄色提示子行类名与属性。 */
export const EXTERNAL_NOTICE_CLASS = `${PANEL_CLASS}__external-notice`;
export const EXTERNAL_NOTICE_ATTR = "data-ss-external-notice";

const PANEL_CLASSES: PanelClasses = createPanelClasses(PANEL_CLASS);
const LAST_ROW_CLASS = "config-item--last-visible";
const UNAVAILABLE_ATTR = "data-psp-unavailable";
const UNAVAILABLE_PANE_ID = "__unavailable";

/** 跨语言联合搜索词典（主语言 + 英/简/繁）。 */
const SEARCH_LOCALES: readonly Record<string, string>[] = [enLocale, zhLocale, zhTWLocale];

/** 分类页签图标（思源内置 symbol 名）。 */
const CATEGORY_ICONS: Record<FeatureCategory, string> = {
    ai: "iconSparkles",
    editor: "iconEdit",
    "doc-tree": "iconFiles",
    appearance: "iconTheme",
    connection: "iconPlugZap",
    settings: "iconSettings",
    bazaar: "iconBazaar",
    plugin: "iconPlugin",
};

const PANEL_CATEGORIES: PanelCategory[] = FEATURE_CATEGORIES.map((category) => ({
    id: category,
    label: categoryKey(category),
    icon: CATEGORY_ICONS[category],
}));

/** 本插件独有的外部接管与黄色提示行样式，随面板样式表自动注入目标文档（含独立设置窗口）。 */
const EXTERNAL_CONTROL_CSS = `
.${PANEL_CLASS}.${PANEL_CLASSES.collapseDisabled} .config-item.${PANEL_CLASSES.subSwitch}.${TAKEN_OVER_CLASS} {
    cursor: default;
}
.${PANEL_CLASS} .config-items > label.${PANEL_CLASSES.interactiveRow}.${TAKEN_OVER_CLASS}:hover,
.${PANEL_CLASS} .config-items > label.${PANEL_CLASSES.interactiveRow}.${TAKEN_OVER_CLASS}:active {
    background-color: transparent;
}
.${PANEL_CLASS} .${PANEL_CLASS}__external-notice-body {
    flex: 1 1 auto;
    min-width: 0;
}
.${PANEL_CLASS} .${PANEL_CLASS}__external-notice-text {
    color: var(--b3-card-warning-color, #d99000);
    font-size: .85em;
    line-height: 1.6;
}
.${PANEL_CLASS} .${PANEL_CLASS}__external-notice-text + .${PANEL_CLASS}__external-notice-text {
    margin-top: 2px;
}
.${PANEL_CLASS} label.config-item.${TAKEN_OVER_CLASS} {
    cursor: default;
}
.${PANEL_CLASS} .config-item.${TAKEN_OVER_CLASS} .b3-switch:disabled,
.${PANEL_CLASS} .config-item.${TAKEN_OVER_CLASS} .b3-select:disabled,
.${PANEL_CLASS} .config-item.${TAKEN_OVER_CLASS} .b3-text-field:disabled,
.${PANEL_CLASS} .config-item.${TAKEN_OVER_CLASS} .b3-button:disabled,
.${PANEL_CLASS} .config-item.${TAKEN_OVER_CLASS} [data-psp-slider-wrap][aria-disabled="true"],
.${PANEL_CLASS} .config-item.${TAKEN_OVER_CLASS} [data-psp-segmented][aria-disabled="true"],
.${PANEL_CLASS} .config-item.${TAKEN_OVER_CLASS} [data-psp-stepper-wrap][aria-disabled="true"],
.${PANEL_CLASS} .config-item.${TAKEN_OVER_CLASS} [data-psp-chips][aria-disabled="true"],
.${PANEL_CLASS} .config-item.${TAKEN_OVER_CLASS} [data-psp-wheel][aria-disabled="true"],
.${PANEL_CLASS} .config-item.${TAKEN_OVER_CLASS} [data-psp-date-wrap][aria-disabled="true"],
.${PANEL_CLASS} .config-item.${TAKEN_OVER_CLASS} [data-psp-color-wrap][aria-disabled="true"],
.${PANEL_CLASS} .config-item.${TAKEN_OVER_CLASS} [data-psp-carousel][aria-disabled="true"],
.${PANEL_CLASS} .config-item.${TAKEN_OVER_CLASS} [data-psp-radio][aria-disabled="true"],
.${PANEL_CLASS} .config-item.${TAKEN_OVER_CLASS} [data-psp-range-wrap][aria-disabled="true"],
.${PANEL_CLASS} .config-item.${TAKEN_OVER_CLASS} [data-psp-tags][aria-disabled="true"],
.${PANEL_CLASS} .config-item.${TAKEN_OVER_CLASS} [data-psp-hotkey-wrap][aria-disabled="true"],
.${PANEL_CLASS} .config-item.${TAKEN_OVER_CLASS} [data-psp-combobox][aria-disabled="true"],
.${PANEL_CLASS} .config-item.${TAKEN_OVER_CLASS} [data-psp-kv-list][aria-disabled="true"],
.${PANEL_CLASS} .config-item.${TAKEN_OVER_CLASS} [data-psp-entity][aria-disabled="true"],
.${PANEL_CLASS} .config-item.${TAKEN_OVER_CLASS} [data-psp-icon-wrap][aria-disabled="true"],
.${PANEL_CLASS} .config-item.${TAKEN_OVER_CLASS} [data-psp-file][aria-disabled="true"],
.${PANEL_CLASS} .config-item.${TAKEN_OVER_CLASS} [data-psp-status][aria-disabled="true"] {
    opacity: .5;
    cursor: not-allowed;
}
.${PANEL_CLASS} .config-item.${TAKEN_OVER_CLASS} [aria-disabled="true"] .b3-text-field:disabled,
.${PANEL_CLASS} .config-item.${TAKEN_OVER_CLASS} [aria-disabled="true"] .b3-button:disabled,
.${PANEL_CLASS} .config-item.${TAKEN_OVER_CLASS} [aria-disabled="true"] .b3-switch:disabled {
    opacity: 1;
}
`;

export interface SettingsPanelOptions {
    plugin: Plugin;
    store: ConfigStore;
    /** 当前宿主上真正可用的功能（`activeFeatures()`）。 */
    features: FeatureDefinition[];
    /** 整份声明视图（应用用户补丁之后的），用于渲染不可用条目灰显。 */
    allFeatures?: FeatureDefinition[];
    /** 外部插件接管与修改提示管理器。 */
    externalControl?: ExternalControlManager;
}

const interpolate = (template: string, values: Record<string, string>): string =>
    template.replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole);

/** 刷新单个页签中某功能的最后一个可见子行标记（用于树形引导线 └ 收尾）。 */
const refreshFeatureChildMarks = (rows: readonly HTMLElement[]): void => {
    let last: HTMLElement | undefined;
    for (const row of rows) {
        if (!row.classList.contains(PANEL_CLASSES.child)) {
            continue;
        }
        row.classList.remove(PANEL_CLASSES.lastChild);
        if (!row.classList.contains("fn__none") && !row.classList.contains(PANEL_CLASSES.collapsedChild)) {
            last = row;
        }
    }
    last?.classList.add(PANEL_CLASSES.lastChild);
};

/** 刷新页签内整页最后一行标记（去掉最后一行底部分割线）。 */
const refreshPaneLastRow = (pane: HTMLElement): void => {
    const container = pane.querySelector<HTMLElement>(".config-items");
    if (!container) {
        return;
    }
    const prev = container.querySelector<HTMLElement>(`.${LAST_ROW_CLASS}`);
    const children = container.children;
    let next: HTMLElement | undefined;
    for (let i = children.length - 1; i >= 0; i -= 1) {
        const el = children[i] as HTMLElement;
        if (
            el.classList.contains("config-item") &&
            !el.classList.contains("fn__none") &&
            !el.classList.contains(PANEL_CLASSES.collapsedChild)
        ) {
            next = el;
            break;
        }
    }
    if (prev === next) {
        return;
    }
    prev?.classList.remove(LAST_ROW_CLASS);
    next?.classList.add(LAST_ROW_CLASS);
};

export class SettingsPanel {
    private readonly options: SettingsPanelOptions;
    private readonly inner: BaseSettingsPanel;
    private readonly storeAdapter: SettingsStoreAdapter;
    private panelOptionsUnsubscribe?: () => void;
    private externalUnsubscribe?: () => void;
    private currentPanelElement?: HTMLElement;
    private takenOverGuardCleanup?: () => void;

    constructor(options: SettingsPanelOptions) {
        this.options = options;
        this.storeAdapter = this.createStoreAdapter();
        const prefs = getPanelOptions();
        this.inner = new BaseSettingsPanel({
            plugin: options.plugin,
            store: this.storeAdapter,
            categories: PANEL_CATEGORIES,
            items: this.buildItems(),
            layout: prefs.layout,
            windowMode: prefs.windowMode,
            mobile: {
                newTabBar: prefs.mobileNewTabBar,
                swipeToSwitch: true,
                preventInputAutoFocus: true,
            },
            search: {
                enabled: prefs.searchEnabled,
                locales: SEARCH_LOCALES,
            },
            collapse: {
                mode: prefs.collapseMode,
                animate: true,
                autoExpandOnEnable: true,
                persist: true,
                storageName: "collapse-state",
                verifyWrite: true,
            },
            unavailable: {
                show: prefs.showUnavailable,
                loadStoredConfig: true,
            },
            rememberTab: {
                enabled: true,
                storageName: "feature-panel-state",
                verifyWrite: true,
            },
            i18n: {
                locales: BUILTIN_LOCALES,
            },
            style: {
                classPrefix: PANEL_CLASS,
                scopeId: options.plugin.name,
                injectCss: true,
                customCss: EXTERNAL_CONTROL_CSS,
            },
            disableTextSelection: true,
            logger: log,
            onError: (scope, error) => {
                reportError(scope, error, true, this.root?.ownerDocument);
            },
            onRender: (context) => {
                this.handlePanelRender(context);
            },
            onClose: () => {
                this.handlePanelClose();
            },
        });
        this.inner.registerCollapseActionItem(COLLAPSE_FEATURE_ID);
    }

    get isOpen(): boolean {
        return this.inner.isOpen;
    }

    get root(): HTMLElement | undefined {
        return this.inner.root;
    }

    get collapseStore(): CollapseStateStore {
        return this.inner.collapseStore;
    }

    get currentTab(): FeatureCategory | undefined {
        return this.inner.currentTab as FeatureCategory | undefined;
    }

    /** 打开设置面板。 */
    show(): void {
        if (this.inner.isOpen) {
            return;
        }
        this.options.externalControl?.pruneStaleTakeovers();
        this.syncAllPanelOptions();
        this.inner.setItems(this.buildItems());
        this.bindLiveSubscriptions();
        this.inner.show();
        if (!this.inner.isOpen) {
            this.unbindLiveSubscriptions();
        }
    }

    /** 在面板所属窗口中显示 toast（兼容独立设置窗口）。 */
    showMessage(text: string, timeout?: number, type?: MessageType): void {
        this.inner.showMessage(text, timeout, type);
    }

    /** 关闭设置面板；幂等。 */
    close(): void {
        this.inner.close();
    }

    /** 卸载插件时释放面板与全部订阅；幂等。 */
    dispose(): void {
        this.unbindLiveSubscriptions();
        this.detachTakenOverGuard();
        this.inner.dispose();
    }

    // ------------------------------------------------------------ 配置存储与上下文桥接

    private createStoreAdapter(): SettingsStoreAdapter {
        const {store, externalControl} = this.options;
        return {
            get: (itemId) => store.get(itemId),
            patch: async (itemId, patch) => {
                if (externalControl?.isTakenOver(itemId)) {
                    log.info(`patch on "${itemId}" blocked because it is taken over`);
                    return;
                }
                await store.patch(itemId, patch);
                await externalControl?.clearNotice(itemId);
            },
            subscribe: (itemId, listener) => store.subscribe(itemId, listener),
            readRaw: (itemId) => store.readRaw(itemId),
            clearAll: async () => {
                await store.clearAll();
                await externalControl?.clearAllNotices();
            },
            exportAll: () => store.exportAll(),
            importMany: async (input) => {
                const outcome = await store.importMany(input);
                await externalControl?.clearAllNotices();
                return outcome;
            },
        };
    }

    private toFeatureActionContext(ctx: PanelActionContext): FeatureActionContext {
        const {externalControl} = this.options;
        return {
            i18n: ctx.i18n,
            featureId: ctx.itemId,
            pluginName: ctx.pluginName,
            ownerDocument: ctx.ownerDocument,
            onUnload: (listener) => ctx.onUnload(listener),
            configOf: (id) => ctx.configOf(id),
            updateConfig: async (id, patch) => {
                if (externalControl?.isTakenOver(id)) {
                    log.info(`updateConfig on "${id}" blocked because it is taken over`);
                    return;
                }
                await ctx.updateConfig(id, patch);
            },
            clearAllConfigs: () => ctx.clearAllConfigs(),
            exportConfigs: () => ctx.exportConfigs(),
            importConfigs: (config) => ctx.importConfigs(config),
            setAllFeaturesCollapsed: (collapsed) => this.setAllFeaturesCollapsed(collapsed),
            showMessage: (text, timeout, type) => ctx.showMessage(text, timeout, type),
            openDialog: (opts) => ctx.openDialog(opts),
            openMobileSheetDialog: (opts) => ctx.openMobileSheetDialog(opts),
            openInputDialog: (opts) => ctx.openInputDialog(opts),
            confirm: (opts) => ctx.confirm(opts),
        };
    }

    private async setAllFeaturesCollapsed(collapsed: boolean): Promise<number> {
        const all = this.allDeclarations();
        const ids = all
            .filter((feature) =>
                (!collapsed || feature.id !== COLLAPSE_FEATURE_ID) &&
                (hasCollapsibleSettings(normalizeItem(this.toPanelItem(feature))) ||
                    unavailableReasons(feature).length > 0 ||
                    this.externalNoticeLinesOf(feature).length > 0)
            )
            .map((feature) => feature.id);
        const count = await this.inner.collapseStore.setAllCollapsed(ids, collapsed);
        if (this.inner.isSearchActive()) {
            this.inner.syncAllCollapseStates();
        }
        log.info("applied bulk collapse state to existing features", {collapsed, count});
        return count;
    }

    // ------------------------------------------------------------ 声明视图转换为依赖包条目

    private allDeclarations(): FeatureDefinition[] {
        return this.options.allFeatures ?? this.options.features;
    }

    private t(key: string, fallback?: string): string {
        const value = this.options.plugin.i18n?.[key];
        if (typeof value === "string" && value) {
            return value;
        }
        return fallback ?? key;
    }

    private buildItems(): SettingsGroupItem[] {
        return this.allDeclarations().map((feature) => this.toPanelItem(feature));
    }

    private toPanelItem(feature: FeatureDefinition): SettingsGroupItem {
        const isUserDisabled = !feature.enabled && feature.fromPatch?.enabled === false;
        const isUnavailable = unavailableReasons(feature).length > 0;
        const noticeLines = isUnavailable ? [] : this.externalNoticeLinesOf(feature);
        const mappedSettings: PackageSettingField[] = feature.settings.map((field) => this.mapField(feature.id, field));
        if (noticeLines.length > 0) {
            mappedSettings.push(this.createExternalNoticeField(feature));
        }
        return {
            kind: "group",
            id: feature.id,
            category: feature.category,
            title: feature.name,
            description: feature.description,
            enabled: isUserDisabled ? true : feature.enabled,
            frontends: feature.frontends,
            minAppVersion: feature.minAppVersion,
            maxAppVersion: feature.maxAppVersion,
            unavailableReason: isUserDisabled ? () => "panel.unavailable.userDisabled" : undefined,
            isEnabled: feature.isEnabled,
            settings: mappedSettings,
        };
    }

    private mapNoteActions(
        featureId: string,
        actions?: readonly NonNullable<Extract<SettingField, {kind: "note";}>["actions"]>[number][],
    ): PackageNoteAction[] | undefined {
        return actions?.map((action) => ({
            ...action,
            label: typeof action.label === "function" ?
                (ctx) => (action.label as (c: FeatureActionContext) => string)(this.toFeatureActionContext(ctx)) :
                action.label,
            onClick: (ctx) => {
                if (this.options.externalControl?.isTakenOver(featureId)) {
                    log.info(`action "${featureId}::${action.key}" blocked because ${featureId} is taken over`);
                    return;
                }
                return action.onClick(this.toFeatureActionContext(ctx));
            },
        }));
    }

    private mapField(featureId: string, field: SettingField): PackageSettingField {
        if (field.kind === "button") {
            return {
                ...field,
                label: typeof field.label === "function" ?
                    (ctx) => (field.label as (c: FeatureActionContext) => string)(this.toFeatureActionContext(ctx)) :
                    field.label,
                onClick: (ctx) => {
                    if (this.options.externalControl?.isTakenOver(featureId)) {
                        log.info(`action "${featureId}::${field.key}" blocked because ${featureId} is taken over`);
                        return;
                    }
                    return field.onClick(this.toFeatureActionContext(ctx));
                },
            };
        }
        if (field.kind === "note") {
            return {
                ...field,
                actions: this.mapNoteActions(featureId, field.actions),
            };
        }
        if (field.kind === "heading") {
            return {
                ...field,
                actions: this.mapNoteActions(featureId, field.actions),
            };
        }
        if (field.kind === "status") {
            return {
                ...field,
                value: typeof field.value === "function" ?
                    (ctx) =>
                        (field.value as (c: FeatureActionContext) =>
                            | string
                            | ReturnType<
                                & Extract<PackageSettingField, {kind: "status";}>["value"]
                                & ((...args: never[]) => unknown)
                            >)(this.toFeatureActionContext(ctx)) :
                    field.value,
                statusProvider: field.statusProvider ?
                    (ctx) => field.statusProvider!(this.toFeatureActionContext(ctx)) :
                    undefined,
                copyText: typeof field.copyText === "function" ?
                    (ctx) => (field.copyText as (c: FeatureActionContext) => string)(this.toFeatureActionContext(ctx)) :
                    field.copyText,
                actions: this.mapNoteActions(featureId, field.actions),
            };
        }
        if (field.kind === "file") {
            return {
                ...field,
                onSelect: field.onSelect ?
                    (files, ctx) => {
                        if (this.options.externalControl?.isTakenOver(featureId)) {
                            log.info(`file "${featureId}::${field.key}" blocked because ${featureId} is taken over`);
                            return;
                        }
                        return field.onSelect!(files, this.toFeatureActionContext(ctx));
                    } :
                    undefined,
            };
        }
        if (field.kind === "carousel") {
            const mapSlide = (slide: FeatureCarouselSlide): PackageCarouselSlide => ({
                ...slide,
                action: slide.action ?
                    {
                        ...slide.action,
                        label: typeof slide.action.label === "function" ?
                            (ctx) =>
                                (slide.action!.label as (c: FeatureActionContext) => string)(
                                    this.toFeatureActionContext(ctx),
                                ) :
                            slide.action.label,
                        onClick: (ctx) => {
                            if (this.options.externalControl?.isTakenOver(featureId)) {
                                log.info(
                                    `action "${featureId}::${field.key}" blocked because ${featureId} is taken over`,
                                );
                                return;
                            }
                            return slide.action!.onClick(this.toFeatureActionContext(ctx));
                        },
                    } :
                    undefined,
            });
            return {
                ...field,
                slides: field.slides?.map(mapSlide),
                slidesProvider: field.slidesProvider ? () => field.slidesProvider!().map(mapSlide) : undefined,
                onSlideChange: field.onSlideChange ?
                    (value, index, ctx) => {
                        if (this.options.externalControl?.isTakenOver(featureId)) {
                            log.info(
                                `carousel "${featureId}::${field.key}" slide change blocked because ${featureId} is taken over`,
                            );
                            return;
                        }
                        field.onSlideChange!(value, index, this.toFeatureActionContext(ctx));
                    } :
                    undefined,
            };
        }
        return field;
    }

    /** 用依赖包的 `custom` 字段渲染外部控制黄色提示行，天然纳入折叠、引导线与搜索高亮。 */
    private createExternalNoticeField(feature: FeatureDefinition): Extract<PackageSettingField, {kind: "custom";}> {
        return {
            kind: "custom",
            key: "__externalNotice",
            layout: "block",
            className: EXTERNAL_NOTICE_CLASS,
            searchText: () => this.externalNoticeLinesOf(feature).join("\n"),
            render: (ctx) => {
                ctx.row.setAttribute(EXTERNAL_NOTICE_ATTR, "1");
                const body = ctx.ownerDocument.createElement("div");
                body.className = `${PANEL_CLASS}__external-notice-body ${PANEL_CLASSES.noteBody}`;
                this.fillNoticeLines(body, this.externalNoticeLinesOf(feature));
                ctx.container.replaceChildren(body);
            },
        };
    }

    private fillNoticeLines(body: HTMLElement, lines: readonly string[]): void {
        const doc = body.ownerDocument;
        body.replaceChildren(
            ...lines.map((line) => {
                const item = doc.createElement("div");
                item.className = `${PANEL_CLASS}__external-notice-text`;
                item.textContent = line;
                return item;
            }),
        );
    }

    // ------------------------------------------------------------ 面板偏好联动

    private syncAllPanelOptions(): void {
        const prefs = getPanelOptions();
        this.inner.setShowUnavailable(prefs.showUnavailable);
        this.inner.setSearchEnabled(prefs.searchEnabled);
        this.inner.setCollapseMode(prefs.collapseMode);
        this.inner.setLayout(prefs.layout);
        this.inner.setMobileNewTabBar(prefs.mobileNewTabBar);
        this.inner.setWindowMode(prefs.windowMode);
    }

    private applyPanelOption(key: PanelOptionKey): void {
        const prefs = getPanelOptions();
        switch (key) {
            case "showUnavailable":
                this.inner.setShowUnavailable(prefs.showUnavailable);
                break;
            case "searchEnabled":
                this.inner.setSearchEnabled(prefs.searchEnabled);
                break;
            case "collapseMode":
                this.inner.setCollapseMode(prefs.collapseMode);
                break;
            case "layout":
                this.inner.setLayout(prefs.layout);
                break;
            case "mobileNewTabBar":
                this.inner.setMobileNewTabBar(prefs.mobileNewTabBar);
                break;
            case "windowMode":
                this.inner.setWindowMode(prefs.windowMode);
                break;
        }
    }

    private bindLiveSubscriptions(): void {
        this.unbindLiveSubscriptions();
        this.panelOptionsUnsubscribe = subscribePanelOptions((key) => {
            this.applyPanelOption(key);
        });
        this.externalUnsubscribe = this.options.externalControl?.subscribe((featureId) => {
            this.syncExternalState(featureId);
        });
    }

    private unbindLiveSubscriptions(): void {
        this.panelOptionsUnsubscribe?.();
        this.panelOptionsUnsubscribe = undefined;
        this.externalUnsubscribe?.();
        this.externalUnsubscribe = undefined;
    }

    // ------------------------------------------------------------ 外部控制 UI 同步与拦截

    private handlePanelRender(context: PanelLifecycleContext): void {
        this.attachTakenOverGuard(context.panel);
        this.applyAllTakenOverStates(context.panel);
    }

    private handlePanelClose(): void {
        this.unbindLiveSubscriptions();
        this.detachTakenOverGuard();
    }

    /** 捕获阶段拦截被外部插件接管功能的任何强行事件，同步回退控件状态。 */
    private attachTakenOverGuard(panel: HTMLElement): void {
        if (this.currentPanelElement === panel) {
            return;
        }
        this.detachTakenOverGuard();
        const externalControl = this.options.externalControl;
        if (!externalControl) {
            return;
        }
        const guardEvent = (event: Event): void => {
            const target = event.target as Element | null;
            if (!target || target.closest?.("[data-psp-collapse-toggle]")) {
                return;
            }
            const row = typeof target.closest === "function" ? target.closest<HTMLElement>(".config-item") : null;
            const featureId = row?.dataset.pspItem;
            if (!featureId || row.hasAttribute(UNAVAILABLE_ATTR) || !externalControl.isTakenOver(featureId)) {
                return;
            }
            const interactiveSelector =
                "input, select, textarea, button, label, [data-psp-segmented], [data-psp-slider-wrap], [data-psp-stepper-wrap], [data-psp-chips], [data-psp-wheel], [data-psp-date-wrap], [data-psp-color-wrap], [data-psp-carousel], [data-psp-radio], [data-psp-range-wrap], [data-psp-tags], [data-psp-hotkey-wrap], [data-psp-combobox], [data-psp-kv-list], [data-psp-entity], [data-psp-icon-wrap], [data-psp-file], [data-psp-input-group], [data-psp-status]";
            if (event.type === "wheel" && !target.closest?.("[data-psp-wheel]")) {
                return;
            }
            if (
                (event.type === "click" || event.type === "pointerdown" || event.type === "mousedown" ||
                    event.type === "keydown") &&
                !target.closest?.(interactiveSelector)
            ) {
                return;
            }
            event.preventDefault();
            event.stopImmediatePropagation();
            this.syncFeatureControlsDom(panel, featureId);
        };
        panel.addEventListener("change", guardEvent, true);
        panel.addEventListener("input", guardEvent, true);
        panel.addEventListener("click", guardEvent, true);
        panel.addEventListener("pointerdown", guardEvent, true);
        panel.addEventListener("mousedown", guardEvent, true);
        panel.addEventListener("keydown", guardEvent, true);
        panel.addEventListener("wheel", guardEvent, true);
        panel.addEventListener("paste", guardEvent, true);
        panel.addEventListener("drop", guardEvent, true);
        panel.addEventListener("dragover", guardEvent, true);
        this.currentPanelElement = panel;
        this.takenOverGuardCleanup = () => {
            panel.removeEventListener("change", guardEvent, true);
            panel.removeEventListener("input", guardEvent, true);
            panel.removeEventListener("click", guardEvent, true);
            panel.removeEventListener("pointerdown", guardEvent, true);
            panel.removeEventListener("mousedown", guardEvent, true);
            panel.removeEventListener("keydown", guardEvent, true);
            panel.removeEventListener("wheel", guardEvent, true);
            panel.removeEventListener("paste", guardEvent, true);
            panel.removeEventListener("drop", guardEvent, true);
            panel.removeEventListener("dragover", guardEvent, true);
        };
    }

    private detachTakenOverGuard(): void {
        this.takenOverGuardCleanup?.();
        this.takenOverGuardCleanup = undefined;
        this.currentPanelElement = undefined;
    }

    private applyAllTakenOverStates(panel: HTMLElement): void {
        const externalControl = this.options.externalControl;
        if (!externalControl) {
            return;
        }
        const readonly = isReadonlyHost();
        for (const feature of this.options.features) {
            if (!externalControl.isTakenOver(feature.id)) {
                continue;
            }
            this.applyTakenOverToRows(panel, feature.id, true, readonly);
        }
    }

    private applyTakenOverToRows(
        root: HTMLElement,
        featureId: string,
        takenOver: boolean,
        readonly: boolean,
    ): void {
        const disabled = readonly || takenOver;
        const compositeSelector =
            "[data-psp-segmented], [data-psp-slider-wrap], [data-psp-stepper-wrap], [data-psp-chips], [data-psp-wheel], [data-psp-date-wrap], [data-psp-color-wrap], [data-psp-carousel], [data-psp-radio], [data-psp-range-wrap], [data-psp-tags], [data-psp-hotkey-wrap], [data-psp-combobox], [data-psp-kv-list], [data-psp-entity], [data-psp-icon-wrap], [data-psp-file], [data-psp-status]";
        root.querySelectorAll<HTMLElement>(`.config-item[data-psp-item="${featureId}"]`).forEach((row) => {
            if (row.hasAttribute(UNAVAILABLE_ATTR)) {
                return;
            }
            row.classList.toggle(TAKEN_OVER_CLASS, takenOver);
            row.querySelectorAll<
                HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement
            >("input, select, textarea, button:not([data-psp-collapse-toggle])").forEach((control) => {
                control.disabled = disabled;
            });
            row.querySelectorAll<HTMLElement>(compositeSelector).forEach((wrap) => {
                if (disabled) {
                    wrap.setAttribute("aria-disabled", "true");
                } else {
                    wrap.removeAttribute("aria-disabled");
                }
            });
            row.querySelectorAll<HTMLElement>(
                "[data-psp-wheel], [data-psp-carousel], [data-psp-stepper-display], [data-psp-range-thumb], [data-psp-file-dropzone]",
            )
                .forEach((el) => {
                    el.tabIndex = disabled ? -1 : 0;
                });
        });
    }

    private syncFeatureControlsDom(root: HTMLElement, featureId: string): void {
        const config = this.options.store.get(featureId);
        const feature = this.allDeclarations().find((item) => item.id === featureId);
        const prefix = `${featureId}::`;
        root.querySelectorAll<HTMLInputElement>(`[data-psp-switch^="${prefix}"]`).forEach((input) => {
            const key = input.dataset.pspSwitch?.slice(prefix.length);
            if (key) {
                input.checked = config[key] === true;
            }
        });
        root.querySelectorAll<HTMLSelectElement>(`[data-psp-select^="${prefix}"]`).forEach((select) => {
            const key = select.dataset.pspSelect?.slice(prefix.length);
            if (key) {
                select.value = String(config[key] ?? "");
            }
        });
        root.querySelectorAll<HTMLElement>(`[data-psp-segmented^="${prefix}"]`).forEach((container) => {
            const key = container.dataset.pspSegmented?.slice(prefix.length);
            if (key) {
                this.inner.syncSegmentedValue(container, String(config[key] ?? ""), true);
            }
        });
        root.querySelectorAll<HTMLInputElement>(`[data-psp-slider^="${prefix}"]`).forEach((slider) => {
            const key = slider.dataset.pspSlider?.slice(prefix.length);
            if (!key) {
                return;
            }
            const raw = config[key];
            const num = typeof raw === "number" ? raw : Number(raw);
            if (!Number.isFinite(num)) {
                return;
            }
            slider.value = String(num);
            const label = this.inner.formatSliderValue(featureId, key, num);
            slider.setAttribute("aria-valuetext", label);
            const tooltip = slider.closest<HTMLElement>(".b3-tooltips");
            if (tooltip) {
                tooltip.setAttribute("aria-label", label);
            }
            const wrap = slider.closest<HTMLElement>("[data-psp-slider-wrap]");
            if (wrap && wrap.dataset.pspSliderAppearance !== "native") {
                const min = Number(slider.min);
                const max = Number(slider.max);
                const progress = Number.isFinite(min) && Number.isFinite(max) && max > min ?
                    Math.max(0, Math.min(1, (num - min) / (max - min))) :
                    0;
                wrap.style.setProperty("--psp-slider-progress", String(progress));
            }
            const output = wrap?.querySelector<HTMLElement>("[data-psp-slider-value]");
            if (output) {
                output.textContent = label;
            }
        });
        root.querySelectorAll<HTMLElement>(`[data-psp-stepper-wrap^="${prefix}"]`).forEach((wrap) => {
            const key = wrap.dataset.pspStepperWrap?.slice(prefix.length);
            if (!key) {
                return;
            }
            const raw = config[key];
            const num = typeof raw === "number" ? raw : Number(raw);
            if (!Number.isFinite(num)) {
                return;
            }
            const field = feature?.settings.find(
                (item): item is Extract<SettingField, {kind: "stepper";}> =>
                    item.kind === "stepper" && item.key === key,
            );
            const label = this.inner.formatStepperValue(featureId, key, num);
            const containerDisabled = wrap.getAttribute("aria-disabled") === "true";
            const input = wrap.querySelector<HTMLInputElement>("[data-psp-stepper]");
            if (input) {
                input.value = String(num);
                input.setAttribute("aria-valuetext", label);
            }
            const display = wrap.querySelector<HTMLElement>("[data-psp-stepper-display]");
            if (display) {
                display.textContent = label;
                display.setAttribute("aria-valuenow", String(num));
                display.setAttribute("aria-valuetext", label);
            }
            const decBtn = wrap.querySelector<HTMLButtonElement>('[data-psp-stepper-step="-1"]');
            if (decBtn) {
                decBtn.disabled = containerDisabled || (field?.min !== undefined && num <= field.min);
            }
            const incBtn = wrap.querySelector<HTMLButtonElement>('[data-psp-stepper-step="1"]');
            if (incBtn) {
                incBtn.disabled = containerDisabled || (field?.max !== undefined && num >= field.max);
            }
        });
        root.querySelectorAll<HTMLElement>(`[data-psp-chips^="${prefix}"]`).forEach((container) => {
            const key = container.dataset.pspChips?.slice(prefix.length);
            if (!key) {
                return;
            }
            const selected = new Set(Array.isArray(config[key]) ? config[key].map(String) : []);
            const groupDisabled = container.getAttribute("aria-disabled") === "true";
            const min = container.dataset.pspChipsMin ? Number(container.dataset.pspChipsMin) : 0;
            const maxRaw = container.dataset.pspChipsMax;
            const max = maxRaw !== undefined && maxRaw !== "" ? Number(maxRaw) : undefined;
            container.querySelectorAll<HTMLButtonElement>("[data-psp-chip-option]").forEach((btn) => {
                const active = selected.has(btn.dataset.pspChipOption ?? "");
                const limitLocked = (!active && max !== undefined && Number.isFinite(max) && selected.size >= max) ||
                    (active && Number.isFinite(min) && min > 0 && selected.size <= min);
                const btnDisabled = groupDisabled || limitLocked;
                btn.classList.toggle("b3-chip--primary", active);
                btn.classList.toggle(PANEL_CLASSES.chipActive, active);
                btn.setAttribute("aria-checked", active ? "true" : "false");
                btn.disabled = btnDisabled;
                if (btnDisabled) {
                    btn.setAttribute("aria-disabled", "true");
                } else {
                    btn.removeAttribute("aria-disabled");
                }
            });
        });
        root.querySelectorAll<HTMLElement>(`[data-psp-wheel^="${prefix}"]`).forEach((container) => {
            const key = container.dataset.pspWheel?.slice(prefix.length);
            if (key) {
                this.inner.syncWheelValue(container, String(config[key] ?? ""), true);
            }
        });
        root.querySelectorAll<HTMLElement>(`[data-psp-date-wrap^="${prefix}"]`).forEach((wrap) => {
            const key = wrap.dataset.pspDateWrap?.slice(prefix.length);
            if (!key) {
                return;
            }
            const value = String(config[key] ?? "");
            const isEmpty = value === "";
            wrap.dataset.pspDateValue = value;
            const textEl = wrap.querySelector<HTMLElement>("[data-psp-date-text]");
            if (textEl) {
                textEl.textContent = this.inner.formatDateValue(featureId, key, value);
                textEl.classList.toggle(PANEL_CLASSES.datePlaceholder, isEmpty);
            }
            const clearBtn = wrap.querySelector<HTMLButtonElement>("[data-psp-date-clear]");
            if (clearBtn) {
                clearBtn.classList.toggle("fn__none", isEmpty);
            }
        });
        root.querySelectorAll<HTMLElement>(`[data-psp-color-wrap^="${prefix}"]`).forEach((wrap) => {
            const key = wrap.dataset.pspColorWrap?.slice(prefix.length);
            if (!key) {
                return;
            }
            const value = String(config[key] ?? "");
            const isEmpty = value === "";
            const alphaEnabled = wrap.dataset.pspColorAlphaEnabled === "1";
            wrap.dataset.pspColorValue = value;
            const swatch = wrap.querySelector<HTMLElement>("[data-psp-color-swatch]");
            if (swatch) {
                swatch.classList.toggle(PANEL_CLASSES.colorSwatchEmpty, isEmpty);
                const cssColor = isEmpty ? "" : (colorToCss(value) || value);
                if (alphaEnabled) {
                    const fill = swatch.querySelector<HTMLElement>("[data-psp-color-swatch-fill]");
                    if (fill) {
                        if (isEmpty) {
                            fill.style.removeProperty("background-color");
                        } else {
                            fill.style.backgroundColor = cssColor;
                        }
                    }
                } else if (isEmpty) {
                    swatch.style.removeProperty("background-color");
                } else {
                    swatch.style.backgroundColor = value;
                }
            }
            const code = wrap.querySelector<HTMLElement>("[data-psp-color-code]");
            if (code) {
                code.textContent = isEmpty ? this.inner.colorPlaceholderOf(featureId, key) : value;
                code.classList.toggle(PANEL_CLASSES.datePlaceholder, isEmpty);
            }
            const clearBtn = wrap.querySelector<HTMLButtonElement>("[data-psp-color-clear]");
            if (clearBtn) {
                clearBtn.classList.toggle("fn__none", isEmpty);
            }
            const copyBtn = wrap.querySelector<HTMLButtonElement>("[data-psp-color-copy]");
            if (copyBtn) {
                copyBtn.classList.toggle("fn__none", isEmpty);
            }
            if (alphaEnabled) {
                const field = feature?.settings.find(
                    (item): item is Extract<SettingField, {kind: "color";}> =>
                        item.kind === "color" && item.key === key,
                );
                const fallback = field?.fallbackColor ?? "#3575f0";
                const alpha = isEmpty ? 1 : colorToAlpha(value, 1);
                const rgbHex = colorToHexRgb(isEmpty ? fallback : value, fallback);
                const alphaPct = Math.round(alpha * 100);
                const alphaWrap = wrap.querySelector<HTMLElement>("[data-psp-color-alpha-wrap]");
                if (alphaWrap) {
                    alphaWrap.style.setProperty("--psp-color-rgb", rgbHex);
                    alphaWrap.style.setProperty("--psp-color-alpha", String(alpha));
                }
                const alphaInput = wrap.querySelector<HTMLInputElement>("[data-psp-color-alpha]");
                if (alphaInput) {
                    alphaInput.value = String(alpha);
                    alphaInput.setAttribute("aria-valuetext", `${alphaPct}%`);
                }
                const alphaValueEl = wrap.querySelector<HTMLElement>("[data-psp-color-alpha-value]");
                if (alphaValueEl) {
                    alphaValueEl.textContent = `${alphaPct}%`;
                }
            }
            wrap.querySelectorAll<HTMLButtonElement>("[data-psp-color-preset]").forEach((btn) => {
                const presetVal = btn.dataset.pspColorPreset ?? "";
                const active = !isEmpty && (alphaEnabled ? sameColorValue(presetVal, value) : presetVal === value);
                btn.classList.toggle(PANEL_CLASSES.colorPresetActive, active);
                btn.setAttribute("aria-pressed", active ? "true" : "false");
            });
        });
        root.querySelectorAll<HTMLElement>(`[data-psp-radio^="${prefix}"]`).forEach((container) => {
            const key = container.dataset.pspRadio?.slice(prefix.length);
            if (!key) {
                return;
            }
            const value = String(config[key] ?? "");
            const groupDisabled = container.getAttribute("aria-disabled") === "true";
            const field = feature?.settings.find(
                (item): item is Extract<SettingField, {kind: "radio";}> => item.kind === "radio" && item.key === key,
            );
            const disabledOptions = new Set(
                (field?.options ?? []).filter((opt) => opt.disabled).map((opt) => opt.value),
            );
            container.querySelectorAll<HTMLButtonElement>("[data-psp-radio-option]").forEach((btn) => {
                const optVal = btn.dataset.pspRadioOption ?? "";
                const active = optVal === value;
                btn.classList.toggle(PANEL_CLASSES.radioOptionActive, active);
                btn.setAttribute("aria-checked", active ? "true" : "false");
                btn.disabled = groupDisabled || disabledOptions.has(optVal);
            });
        });
        root.querySelectorAll<HTMLElement>(`[data-psp-range-wrap^="${prefix}"]`).forEach((wrap) => {
            const key = wrap.dataset.pspRangeWrap?.slice(prefix.length);
            if (!key) {
                return;
            }
            const field = feature?.settings.find(
                (item): item is Extract<SettingField, {kind: "range";}> => item.kind === "range" && item.key === key,
            );
            const bounds = field ?
                resolveRangeBounds(field) :
                resolveRangeBounds({
                    min: Number(wrap.dataset.pspRangeMin),
                    max: Number(wrap.dataset.pspRangeMax),
                    step: Number(wrap.dataset.pspRangeStep),
                    minGap: Number(wrap.dataset.pspRangeMinGap),
                    maxGap: wrap.dataset.pspRangeMaxGap !== undefined ? Number(wrap.dataset.pspRangeMaxGap) : undefined,
                });
            const [start, end] = normalizeRangeValue(config[key], bounds).value;
            wrap.dataset.pspRangeStart = String(start);
            wrap.dataset.pspRangeEnd = String(end);
            const span = bounds.max - bounds.min;
            const startPct = span > 0 ? Math.max(0, Math.min(1, (start - bounds.min) / span)) : 0;
            const endPct = span > 0 ? Math.max(0, Math.min(1, (end - bounds.min) / span)) : 1;
            wrap.style.setProperty("--psp-range-start", String(startPct));
            wrap.style.setProperty("--psp-range-end", String(endPct));
            const startText = this.inner.formatRangeThumb(featureId, key, start, "start");
            const endText = this.inner.formatRangeThumb(featureId, key, end, "end");
            const summaryText = this.inner.formatRangeSummary(featureId, key, [start, end]);
            const startThumb = wrap.querySelector<HTMLButtonElement>('[data-psp-range-thumb="start"]');
            if (startThumb) {
                startThumb.setAttribute("aria-valuenow", String(start));
                startThumb.setAttribute("aria-valuetext", startText);
                const tip = startThumb.querySelector<HTMLElement>('[data-psp-range-tooltip="start"]');
                if (tip) {
                    tip.textContent = startText;
                }
            }
            const endThumb = wrap.querySelector<HTMLButtonElement>('[data-psp-range-thumb="end"]');
            if (endThumb) {
                endThumb.setAttribute("aria-valuenow", String(end));
                endThumb.setAttribute("aria-valuetext", endText);
                const tip = endThumb.querySelector<HTMLElement>('[data-psp-range-tooltip="end"]');
                if (tip) {
                    tip.textContent = endText;
                }
            }
            const output = wrap.querySelector<HTMLElement>("[data-psp-range-value]");
            if (output) {
                output.textContent = summaryText;
            }
            const startInput = wrap.querySelector<HTMLInputElement>('[data-psp-range-input="start"]');
            if (startInput) {
                startInput.value = String(start);
            }
            const endInput = wrap.querySelector<HTMLInputElement>('[data-psp-range-input="end"]');
            if (endInput) {
                endInput.value = String(end);
            }
        });
        root.querySelectorAll<HTMLElement>(`[data-psp-tags^="${prefix}"]`).forEach((container) => {
            const key = container.dataset.pspTags?.slice(prefix.length);
            if (!key) {
                return;
            }
            const field = feature?.settings.find(
                (item): item is Extract<SettingField, {kind: "tags";}> => item.kind === "tags" && item.key === key,
            );
            const rawTags = Array.isArray(config[key]) ?
                config[key].filter((entry): entry is string => typeof entry === "string") :
                [];
            const tags = field ? normalizeTagsValue(rawTags, field) : rawTags;
            const disabled = container.getAttribute("aria-disabled") === "true";
            const addBtn = container.querySelector<HTMLButtonElement>("[data-psp-tags-add]");
            if (addBtn) {
                const maxRaw = container.dataset.pspTagsMax;
                const maxItems = maxRaw !== undefined && maxRaw !== "" ? Number(maxRaw) : undefined;
                const atMax = maxItems !== undefined && Number.isFinite(maxItems) && tags.length >= maxItems;
                addBtn.disabled = disabled || atMax;
            }
        });
        root.querySelectorAll<HTMLElement>(`[data-psp-hotkey-wrap^="${prefix}"]`).forEach((wrap) => {
            const encoded = wrap.dataset.pspHotkeyWrap;
            const key = encoded?.slice(prefix.length);
            if (encoded && key) {
                this.inner.syncHotkeyValue(wrap, encoded, String(config[key] ?? ""));
            }
        });
        root.querySelectorAll<HTMLElement>(`[data-psp-combobox^="${prefix}"]`).forEach((container) => {
            const encoded = container.dataset.pspCombobox;
            const key = encoded?.slice(prefix.length);
            if (!encoded || !key) {
                return;
            }
            const field = feature?.settings.find(
                (item): item is Extract<SettingField, {kind: "combobox";}> =>
                    item.kind === "combobox" && item.key === key,
            );
            const val = field ?
                normalizeComboboxValue(config[key], field).value :
                (Array.isArray(config[key]) ? (config[key] as string[]) : String(config[key] ?? ""));
            this.inner.syncComboboxValue(container, encoded, val);
        });
        root.querySelectorAll<HTMLElement>(`[data-psp-kv-list^="${prefix}"]`).forEach((container) => {
            const key = container.dataset.pspKvList?.slice(prefix.length);
            if (!key) {
                return;
            }
            const field = feature?.settings.find(
                (item): item is Extract<SettingField, {kind: "kv-list";}> =>
                    item.kind === "kv-list" && item.key === key,
            );
            const rawVal = config[key];
            const entries = field ?
                normalizeKeyValueList(Array.isArray(rawVal) ? rawVal : field.default, field) :
                [];
            const disabled = container.getAttribute("aria-disabled") === "true";
            const addBtn = container.querySelector<HTMLButtonElement>("[data-psp-kv-add]");
            if (addBtn) {
                const maxItems = typeof field?.maxItems === "number" && Number.isFinite(field.maxItems) ?
                    Math.floor(field.maxItems) :
                    undefined;
                addBtn.disabled = disabled || (maxItems !== undefined && entries.length >= maxItems);
            }
            container.querySelectorAll<HTMLElement>("[data-psp-kv-row]").forEach((row, index) => {
                const entry = entries[index];
                if (!entry) {
                    return;
                }
                const toggle = row.querySelector<HTMLInputElement>("[data-psp-kv-toggle]");
                if (toggle) {
                    toggle.checked = entry.enabled !== false;
                    toggle.disabled = disabled;
                }
                const upBtn = row.querySelector<HTMLButtonElement>('[data-psp-kv-move="-1"]');
                if (upBtn) {
                    upBtn.disabled = disabled || index === 0;
                }
                const downBtn = row.querySelector<HTMLButtonElement>('[data-psp-kv-move="1"]');
                if (downBtn) {
                    downBtn.disabled = disabled || index === entries.length - 1;
                }
            });
        });
        root.querySelectorAll<HTMLElement>(`[data-psp-entity^="${prefix}"]`).forEach((container) => {
            const encoded = container.dataset.pspEntity;
            const key = encoded?.slice(prefix.length);
            if (!encoded || !key) {
                return;
            }
            const field = feature?.settings.find(
                (item): item is Extract<SettingField, {kind: "entity";}> => item.kind === "entity" && item.key === key,
            );
            const val = field ?
                normalizeEntityValue(config[key], field).value :
                (Array.isArray(config[key]) ? (config[key] as string[]) : String(config[key] ?? ""));
            this.inner.syncEntityValue(container, encoded, val);
        });
        root.querySelectorAll<HTMLElement>(`[data-psp-icon-wrap^="${prefix}"]`).forEach((wrap) => {
            const encoded = wrap.dataset.pspIconWrap;
            const key = encoded?.slice(prefix.length);
            if (!encoded || !key) {
                return;
            }
            const field = feature?.settings.find(
                (item): item is Extract<SettingField, {kind: "icon";}> => item.kind === "icon" && item.key === key,
            );
            const val = field ? normalizeIconValue(config[key], field).value : String(config[key] ?? "");
            this.inner.syncIconValue(wrap, encoded, val);
        });
        root.querySelectorAll<HTMLElement>(`[data-psp-file^="${prefix}"]`).forEach((container) => {
            const encoded = container.dataset.pspFile;
            const key = encoded?.slice(prefix.length);
            if (!encoded || !key) {
                return;
            }
            const field = feature?.settings.find(
                (item): item is Extract<SettingField, {kind: "file";}> => item.kind === "file" && item.key === key,
            );
            const val = field ? normalizeFileValue(config[key], field).value : config[key];
            this.inner.syncFileValue(container, encoded, val);
        });
        root.querySelectorAll<HTMLElement>(`[data-psp-carousel^="${prefix}"][data-psp-carousel-selectable="1"]`)
            .forEach((carousel) => {
                const key = carousel.dataset.pspCarousel?.slice(prefix.length);
                if (key) {
                    this.inner.syncCarouselValue(carousel, String(config[key] ?? ""));
                }
            });
        root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
            `[data-psp-number^="${prefix}"], [data-psp-text^="${prefix}"], [data-psp-textarea^="${prefix}"]`,
        ).forEach((input) => {
            const encoded = input.dataset.pspNumber ?? input.dataset.pspText ?? input.dataset.pspTextarea;
            const key = encoded?.slice(prefix.length);
            if (encoded && key) {
                const nextValue = String(config[key] ?? "");
                input.value = nextValue;
                if (input instanceof HTMLTextAreaElement) {
                    this.inner.syncCodeEditor(input);
                }
                const group = input.closest<HTMLElement>("[data-psp-input-group]");
                const copyBtn = group?.querySelector<HTMLButtonElement>("[data-psp-input-copy]");
                if (copyBtn) {
                    copyBtn.disabled = input.disabled || nextValue === "";
                }
                const clearBtn = group?.querySelector<HTMLButtonElement>("[data-psp-input-clear]");
                if (clearBtn) {
                    clearBtn.classList.toggle("fn__none", nextValue === "");
                }
            }
        });
    }

    /** 面板打开期间外部接管 / 提示变化时，原地同步控件值、禁用态、黄色提示行与折叠头。 */
    private syncExternalState(targetFeatureId: string): void {
        const root = this.root;
        if (!root) {
            return;
        }
        const targets = targetFeatureId === "*" ?
            this.options.features :
            this.options.features.filter((feature) => feature.id === targetFeatureId);
        if (targets.length === 0) {
            return;
        }
        const readonly = isReadonlyHost();
        const touchedPanes = new Set<HTMLElement>();

        for (const feature of targets) {
            const takenOver = this.options.externalControl?.isTakenOver(feature.id) === true;
            this.applyTakenOverToRows(root, feature.id, takenOver, readonly);
            this.syncFeatureControlsDom(root, feature.id);
            const lines = this.externalNoticeLinesOf(feature);

            root.querySelectorAll<HTMLElement>("[data-psp-tab-panel]").forEach((pane) => {
                if (pane.dataset.pspTabPanel === UNAVAILABLE_PANE_ID) {
                    return;
                }
                const rows = [...pane.querySelectorAll<HTMLElement>(".config-item")].filter(
                    (row) => row.dataset.pspItem === feature.id && !row.hasAttribute(UNAVAILABLE_ATTR),
                );
                if (rows.length === 0) {
                    return;
                }
                touchedPanes.add(pane);
                const existingNotice = rows.find((row) => row.hasAttribute(EXTERNAL_NOTICE_ATTR));
                if (lines.length === 0) {
                    if (existingNotice) {
                        // 先加 fn__none 再移出 DOM：即使包内弱缓存仍引用该节点，重算末尾标记也会跳过它
                        existingNotice.classList.add("fn__none");
                        existingNotice.remove();
                        this.syncCollapsibleHeader(pane, feature.id);
                    }
                    return;
                }
                if (existingNotice) {
                    const body = existingNotice.querySelector<HTMLElement>(`.${PANEL_CLASS}__external-notice-body`);
                    if (body) {
                        this.fillNoticeLines(body, lines);
                    }
                    existingNotice.classList.toggle(TAKEN_OVER_CLASS, takenOver);
                    return;
                }
                const doc = pane.ownerDocument;
                const noticeRow = doc.createElement("div");
                noticeRow.className = `${
                    takenOver ? `${TAKEN_OVER_CLASS} ` : ""
                }b3-label config-item ${PANEL_CLASSES.child} ${EXTERNAL_NOTICE_CLASS}`;
                noticeRow.setAttribute(EXTERNAL_NOTICE_ATTR, "1");
                noticeRow.setAttribute("data-psp-item", feature.id);
                if (rows[0].classList.contains("fn__none")) {
                    noticeRow.classList.add("fn__none");
                }
                if (rows[0].classList.contains(PANEL_CLASSES.collapsedSub)) {
                    noticeRow.classList.add(PANEL_CLASSES.collapsedChild);
                }
                const body = doc.createElement("div");
                body.className = `${PANEL_CLASS}__external-notice-body ${PANEL_CLASSES.noteBody}`;
                this.fillNoticeLines(body, lines);
                noticeRow.append(body);
                rows[rows.length - 1].after(noticeRow);
                this.syncCollapsibleHeader(pane, feature.id);
            });
        }

        touchedPanes.forEach((pane) => {
            const grouped = new Map<string, HTMLElement[]>();
            pane.querySelectorAll<HTMLElement>(".config-item").forEach((row) => {
                const id = row.dataset.pspItem;
                if (!id) {
                    return;
                }
                const list = grouped.get(id);
                if (list) {
                    list.push(row);
                } else {
                    grouped.set(id, [row]);
                }
            });
            grouped.forEach((rows) => refreshFeatureChildMarks(rows));
            refreshPaneLastRow(pane);
        });

        if (touchedPanes.size > 0) {
            log.info("synced external control state in panel", {
                target: targetFeatureId,
                panes: touchedPanes.size,
            });
        }
        if (this.inner.isSearchActive()) {
            this.inner.refilterSearch();
        }
    }

    /**
     * 外部提示行增删后同步主行是否可折叠（箭头按钮、`<label>`/`<div>` 语义与交互底色）。
     */
    private syncCollapsibleHeader(pane: HTMLElement, featureId: string): void {
        const rows = [...pane.querySelectorAll<HTMLElement>(".config-item")].filter(
            (row) => row.dataset.pspItem === featureId && !row.hasAttribute(UNAVAILABLE_ATTR),
        );
        if (rows.length === 0) {
            return;
        }
        let mainRow = rows[0];
        const children = rows.slice(1);
        const hasChildren = children.length > 0;
        const doc = pane.ownerDocument;
        const c = PANEL_CLASSES;

        if (hasChildren) {
            const hasSwitch = mainRow.querySelector("[data-psp-switch]") !== null;
            if (mainRow.tagName === "LABEL" && hasSwitch) {
                const next = doc.createElement("div");
                for (const attr of [...mainRow.attributes]) {
                    next.setAttribute(attr.name, attr.value);
                }
                next.classList.add(c.subSwitch);
                next.append(...mainRow.childNodes);
                mainRow.replaceWith(next);
                mainRow = next;
            }
            const collapsed = this.inner.collapseStore.isCollapsed(featureId);
            mainRow.classList.add(c.collapsibleSub, c.interactiveRow);
            mainRow.classList.toggle(c.collapsedSub, collapsed);
            let toggleBtn = mainRow.querySelector<HTMLButtonElement>("[data-psp-collapse-toggle]");
            if (!toggleBtn) {
                const main = mainRow.querySelector<HTMLElement>(".config-item__main");
                const nameEl = main?.querySelector<HTMLElement>(".config-name");
                if (main && nameEl) {
                    let titleRow = main.querySelector<HTMLElement>(`.${c.titleRow}`);
                    if (!titleRow) {
                        titleRow = doc.createElement("div");
                        titleRow.className = c.titleRow;
                        nameEl.before(titleRow);
                        titleRow.append(nameEl);
                    }
                    const label = this.t(collapsed ? "panel.collapse.expand" : "panel.collapse.collapse");
                    toggleBtn = doc.createElement("button");
                    toggleBtn.className = c.collapseBtn;
                    toggleBtn.type = "button";
                    toggleBtn.setAttribute("data-psp-collapse-toggle", featureId);
                    toggleBtn.setAttribute("aria-expanded", collapsed ? "false" : "true");
                    toggleBtn.setAttribute("aria-label", label);
                    toggleBtn.title = label;
                    toggleBtn.innerHTML = '<svg aria-hidden="true"><use xlink:href="#iconRight"></use></svg>';
                    titleRow.append(toggleBtn);
                }
            }
            children.forEach((child) => child.classList.toggle(c.collapsedChild, collapsed));
            return;
        }

        mainRow.classList.remove(c.collapsibleSub, c.collapsedSub);
        const toggleBtn = mainRow.querySelector<HTMLButtonElement>("[data-psp-collapse-toggle]");
        toggleBtn?.remove();
        const titleRow = mainRow.querySelector<HTMLElement>(`.${c.titleRow}`);
        if (titleRow) {
            const nameEl = titleRow.querySelector<HTMLElement>(".config-name");
            if (nameEl) {
                titleRow.before(nameEl);
            }
            titleRow.remove();
        }
        if (mainRow.classList.contains(c.subSwitch)) {
            const next = doc.createElement("label");
            for (const attr of [...mainRow.attributes]) {
                next.setAttribute(attr.name, attr.value);
            }
            next.classList.remove(c.subSwitch);
            next.append(...mainRow.childNodes);
            mainRow.replaceWith(next);
        } else if (mainRow.querySelector("[data-psp-switch]") === null) {
            mainRow.classList.remove(c.interactiveRow);
        }
    }

    // ------------------------------------------------------------ 外部提示文案格式化

    private externalNoticeLinesOf(feature: FeatureDefinition): string[] {
        const view = this.options.externalControl?.viewOf(feature.id);
        if (!view) {
            return [];
        }
        if (view.takenOver) {
            return view.takeovers.map((entry) => this.formatExternalNoticeLine(feature, "takeover", entry));
        }
        if (view.notice) {
            return [this.formatExternalNoticeLine(feature, "changed", view.notice)];
        }
        return [];
    }

    private formatExternalNoticeLine(
        feature: FeatureDefinition,
        kind: "takeover" | "changed",
        entry: {caller: string; displayName?: string; key: string; value: boolean | string; reason?: LocalizedReason;},
    ): string {
        const pluginLabel = resolveCallerDisplayName(this.options.plugin, entry.caller, entry.displayName);
        const switchField = resolveFeatureSwitch(feature);
        let message: string;
        if (switchField?.kind === "select") {
            if (entry.value === switchField.offValue) {
                message = interpolate(
                    this.t(kind === "takeover" ? "panel.external.takeoverDisabled" : "panel.external.changedDisabled"),
                    {plugin: pluginLabel},
                );
            } else {
                const valueLabel = this.selectValueLabelOf(feature, entry.key, String(entry.value));
                message = interpolate(
                    this.t(kind === "takeover" ? "panel.external.takeoverValue" : "panel.external.changedValue"),
                    {plugin: pluginLabel, value: valueLabel},
                );
            }
        } else {
            const enabled = entry.value === true;
            const key = kind === "takeover" ?
                (enabled ? "panel.external.takeoverEnabled" : "panel.external.takeoverDisabled") :
                (enabled ? "panel.external.changedEnabled" : "panel.external.changedDisabled");
            message = interpolate(this.t(key), {plugin: pluginLabel});
        }
        const reason = resolveLocalizedReason(entry.reason);
        if (!reason) {
            return message;
        }
        return interpolate(this.t("panel.external.withReason"), {message, reason});
    }

    private selectValueLabelOf(feature: FeatureDefinition, fieldKey: string, value: string): string {
        const field = feature.settings.find(
            (item): item is Extract<SettingField, {kind: "select" | "segmented";}> =>
                (item.kind === "select" || item.kind === "segmented") && item.key === fieldKey,
        );
        if (!field) {
            return value;
        }
        const raw = field.optionsProvider ? field.optionsProvider() : (field.options ?? []);
        const list = Array.isArray(raw) ? raw : (field.options ?? []);
        const option = list.find((item) => item.value === value);
        return option ? this.t(option.label) : value;
    }
}
