import type {Plugin} from "siyuan";
import {
    isShowUnavailable,
    unavailableReasons,
} from "../availability";
import type {UnavailableReason} from "../availability";
import {isCollapseEnabled} from "../collapse";
import {
    defaultConfig,
    type ConfigStore,
} from "../config";
import {
    resolveCallerDisplayName,
    resolveFeatureSwitch,
    resolveLocalizedReason,
} from "../external-api";
import type {
    ExternalControlManager,
    LocalizedReason,
} from "../external-api";
import {categoryKey} from "../i18n-key";
import {createLogger} from "../log";
import {isMobileNewTabBarEnabled} from "../mobile-tab-bar";
import {isFlatLayout} from "../panel-mode";
import type {
    FeatureActionContext,
    FeatureCategory,
    FeatureConfig,
    FeatureDefinition,
    FeatureFrontend,
    SettingField,
} from "../types";
import {FEATURE_CATEGORIES} from "../types";
import {
    actionButtonHtml,
    buttonRowHtml,
    categoryEmptyHtml,
    COLLAPSE_DISABLED_CLASS,
    escapeHtml,
    FLAT_LAYOUT_CLASS,
    externalNoticeRowHtml,
    isMobileFrontend,
    MOBILE_NEW_TAB_BAR_CLASS,
    markLastChildRow,
    noteBodyHtml,
    noteRowHtml,
    numberRowHtml,
    PANEL_CLASS,
    type PanelTab,
    searchBoxHtml,
    searchGroupHtml,
    selectControlHtml,
    selectRowHtml,
    subtitleRowHtml,
    switchControlHtml,
    switchRowHtml,
    TABS_LAYOUT_CLASS,
    tabBarHtml,
    tabItemHtml,
    tabPaneHtml,
    tabSideHtml,
    tabViewsHtml,
    textareaRowHtml,
    textRowHtml,
    unavailableReasonRowHtml,
} from "../ui";
import type {PanelCollapse} from "./collapse-dom";
import {
    bindKey,
    markCollapsedChildRows,
    markLastRow,
    markTakenOverRows,
    markUnavailableRows,
    SHOW_UNAVAILABLE_CLASS,
    tagRows,
    UNAVAILABLE_PANE_ID,
} from "./rows";

const log = createLogger("core.panel");

const CATEGORY_ORDER: FeatureCategory[] = FEATURE_CATEGORIES;

/**
 * 页签图标（思源内置 symbol 名），两端都显示。
 *
 * 分类与图标的对应只在这里维护：图标说的是「这个页签改的是哪块原生界面」，
 * 与分类名一一对应，不随某个功能增删而变。
 */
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

const isReadonly = (): boolean => Boolean(window.siyuan?.config?.readonly || window.siyuan?.isPublish);

/** 不可用原因 → i18n key。版本两种原因带 `{version}`，平台那种带 `{platform}`。 */
const REASON_KEYS: Record<UnavailableReason, string> = {
    disabled: "panel.unavailable.disabled",
    userDisabled: "panel.unavailable.userDisabled",
    frontend: "panel.unavailable.frontend",
    minAppVersion: "panel.unavailable.minVersion",
    maxAppVersion: "panel.unavailable.maxVersion",
};

/**
 * 适用端被补丁设成空数组（两端都不适用）时的说明：这时没有端名可以填进 `{platform}`，
 * 直接沿用上一条会渲染成「仅适用于 」，等于什么都没说。
 */
const NO_FRONTEND_KEY = "panel.unavailable.frontendNone";

/** 适用端标识 → 端名文案。`electron-desktop` 是 `desktop` 的子集，端名也单独一条。 */
const FRONTEND_LABEL_KEYS: Record<FeatureFrontend, string> = {
    "desktop": "common.scope.desktop",
    "mobile": "common.scope.mobile",
    "electron-desktop": "common.scope.electronDesktop",
};

/** 渲染需要从面板拿到的东西。 */
export interface PanelRenderHost {
    readonly root: HTMLElement | undefined;
    t(key: string, fallback?: string): string;
    /** 面板里会出现的全部（可用）功能，面板按它们拼页签。 */
    readonly features: FeatureDefinition[];
    readonly plugin: Plugin;
    readonly store: ConfigStore;
    /** 不可用功能在磁盘上的配置（只作显示）；没读过或没有这个文件时为 `undefined`。 */
    unavailableConfigOf(feature: FeatureDefinition): FeatureConfig | undefined;
    /** 整份声明视图里在当前宿主上不可用的功能，按分类灰显在每个页签底部。 */
    unavailableFeatures(category: FeatureCategory): FeatureDefinition[];
    unavailableFeaturesAll(): FeatureDefinition[];
    /** 外部插件接管与修改提示管理器；没有时为 `undefined`。 */
    readonly externalControl: ExternalControlManager | undefined;
    /** 动作按钮此刻的文案（字符串是 i18n key；函数型每次求值）。 */
    actionLabel(label: string | ((context: FeatureActionContext) => string), featureId: string): string;
    /** 渲染完把事件绑上去：`full` 为假时面板没有页签（一个功能都没有），只绑控件。 */
    bindPanel(panel: HTMLElement, full: boolean): void;
}

export class PanelRender {
    constructor(
        private readonly host: PanelRenderHost,
        private readonly collapse: PanelCollapse,
    ) {}

    /** 渲染整块面板；返回默认打开的那个页签（一个功能都没有时为 `undefined`）。 */
    render(): FeatureCategory | undefined {
        // 面板直接落在弹窗内容区里（与参考插件同构）：桌面端滚动交给每一页自己，
        // 移动端交给宿主的内容区，插件不再自己套一层滚动容器——多一层就多一份内边距。
        const panel = this.host.root?.querySelector<HTMLElement>(`.${PANEL_CLASS}`);
        if (!panel) {
            return undefined;
        }
        const readonly = isReadonly();
        const mobile = isMobileFrontend();
        const showUnavailable = isShowUnavailable();
        // 布局由「插件自身」页签的 `settings-panel-layout` 功能决定：扁平化时不渲染页签，
        // 每一页常驻文档流、分类名当分组小标题（与搜索结果的排布同构）。
        const flat = isFlatLayout();
        panel.classList.toggle(FLAT_LAYOUT_CLASS, flat);
        panel.classList.toggle(TABS_LAYOUT_CLASS, !flat);
        panel.classList.toggle(SHOW_UNAVAILABLE_CLASS, showUnavailable);
        panel.classList.toggle(COLLAPSE_DISABLED_CLASS, !isCollapseEnabled());
        panel.classList.toggle(MOBILE_NEW_TAB_BAR_CLASS, mobile && isMobileNewTabBarEnabled());
        // 渲染前先清掉已经从宿主卸载的接管方，避免残留已停用插件的锁与提示
        this.host.externalControl?.pruneStaleTakeovers();
        const tabs: PanelTab[] = [];
        const panes: string[] = [];
        CATEGORY_ORDER.forEach((category) => {
            const features = this.host.features.filter((feature) => feature.category.includes(category));
            const unavailable = this.host.unavailableFeatures(category);
            if (features.length === 0 && unavailable.length === 0) {
                return;
            }
            // 一页是一张连续的行列表：功能名与它下面的设置行全部平铺在一起，
            // 因此「哪一行是最后一行」要跨功能判定，不能交给 :last-child。
            const rows: string[] = [];
            features.forEach((feature) => {
                const takenOver = this.host.externalControl?.isTakenOver(feature.id) === true;
                const externalNotices = this.externalNoticeLinesOf(feature);
                const blockHtml = this.featureBlockHtml(
                    feature,
                    this.host.store.get(feature.id),
                    readonly || takenOver,
                    [],
                    externalNotices,
                );
                const tagged = tagRows(blockHtml, feature.id);
                rows.push(takenOver ? markTakenOverRows(tagged) : tagged);
            });
            // 这个分类一个可用的功能都没有：平时只显示这句提示；打开「显示不可用的设置」后
            // 由下面那些灰显条目替代（之后翻开关由 applyUnavailableVisibility() 切 fn__none）。
            if (features.length === 0) {
                rows.push(categoryEmptyHtml(this.host.t("panel.categoryEmpty"), showUnavailable));
            }
            const unavailableRows = unavailable.map((feature) =>
                markUnavailableRows(
                    tagRows(this.unavailableBlockHtml(feature, this.unavailableConfigOf(feature)), feature.id),
                    !showUnavailable,
                )
            ).join("");
            // 首次拼行就直接落下正确的显隐与最后一行标记，不再把整块 DOM 扫描、改写第二遍。
            const body = showUnavailable ?
                markLastRow(rows.join("") + unavailableRows) :
                markLastRow(rows.join("")) + unavailableRows;
            // 页签只在这里出现一次：顺序、文案与图标都由这一处决定，默认打开第一个有内容的页签
            tabs.push({
                id: category,
                label: this.host.t(categoryKey(category), category),
                icon: CATEGORY_ICONS[category],
            });
            // 分类名那一行是搜索结果的分组标题：平时收起，搜索时显示（见 searchGroupHtml）。
            // 扁平化布局没有页签，它就是分类之间唯一的分界，所以始终显示。
            panes.push(tabPaneHtml(
                category,
                searchGroupHtml(category, this.host.t(categoryKey(category), category), !flat) + body,
                flat || tabs.length === 1,
            ));
        });
        // 搜索结果里的「不可用」分组：把各分类里不可用的功能汇总到结果最底部，平时整页收起。
        // 它与分类页里那份是两套行（同一时刻只有一份可见），这样搜索仍然只是「切显隐」，
        // 不用在进 / 出搜索时搬运 DOM。
        const unavailableAll = this.host.unavailableFeaturesAll();
        if (unavailableAll.length > 0) {
            const rows = unavailableAll.map((feature) =>
                markUnavailableRows(
                    tagRows(this.unavailableBlockHtml(feature, this.unavailableConfigOf(feature)), feature.id),
                    !showUnavailable,
                )
            ).join("");
            panes.push(tabPaneHtml(
                UNAVAILABLE_PANE_ID,
                searchGroupHtml(UNAVAILABLE_PANE_ID, this.host.t("panel.unavailable.group")) +
                    (showUnavailable ? markLastRow(rows) : rows),
                false,
            ));
        }
        if (tabs.length === 0) {
            panel.innerHTML = `<div class="${PANEL_CLASS}__empty">${escapeHtml(this.host.t("panel.empty"))}</div>`;
            this.host.bindPanel(panel, false);
            return undefined;
        }
        // 搜索框两端各在自己的位置上：桌面端在内容区顶部（设置行上方），
        // 移动端在面板标题下方、页签栏上方。两端都不自动聚焦。
        const search = searchBoxHtml(this.host.t("panel.search.placeholder"), this.host.t("panel.search.clear"));
        // 「无结果」只在搜索时可能露出来，平时一直收起。
        const empty = `<div class="${PANEL_CLASS}__empty ${PANEL_CLASS}__search-empty fn__none">${
            escapeHtml(this.host.t("panel.search.empty"))
        }</div>`;
        if (flat) {
            // 扁平化：不渲染任何页签导航，每一页都留在文档流里，搜索框仍各在自己的位置上。
            panel.innerHTML = mobile ?
                search + tabViewsHtml("", panes.join(""), empty) :
                tabViewsHtml(search, panes.join(""), empty);
        } else {
            const items = tabs.map((tab, index) => tabItemHtml(tab, index === 0, mobile)).join("");
            panel.innerHTML = mobile ?
                search + tabBarHtml(items, {
                    start: this.host.t("panel.tabBar.scrollLeft"),
                    end: this.host.t("panel.tabBar.scrollRight"),
                }) + tabViewsHtml("", panes.join(""), empty) :
                tabSideHtml(items) + tabViewsHtml(search, panes.join(""), empty);
        }
        this.host.bindPanel(panel, true);
        log.info(`panel rendered with ${tabs.length} tab(s)`, {
            layout: flat ? "flat" : "tabs",
            categories: tabs.map((tab) => tab.id),
        });
        // 扁平化下没有「当前页签」：面板里所有分类同时可见。
        return flat ? undefined : tabs[0].id;
    }

    /**
     * 一个功能在页签里的全部行：功能名那一行（带它自己的开关）+ 它下面的设置行。
     *
     * `disabled` 为真时所有控件都是 disabled（只读工作空间、或这个功能不可用）。
     * `reasons` 只给不可用条目：它们作为这个功能的最后一行排在参数行之后，逐条说明为什么用不了。
     */
    featureBlockHtml(
        feature: FeatureDefinition,
        config: FeatureConfig,
        disabled: boolean,
        reasons: string[] = [],
        externalNotices: string[] = [],
    ): string {
        // 功能自己的开关跟着功能名走，不单独占一行；剩下的才是它的参数
        const toggle = feature.settings.find(
            (field): field is Extract<SettingField, {kind: "switch";}> =>
                field.kind === "switch" && field.key === "enabled",
        );
        // 拿 selector 当开关的功能（声明了 isEnabled）没有 enabled 开关，
        // 那个 selector 就是它的开关，同样提到功能名那一行，不另起一行。
        // 只有 select 型才会被提上来：别的控件不是「开关」这个角色的写法。
        const inlineSelect = !toggle && feature.isEnabled ?
            feature.settings.find((field): field is Extract<SettingField, {kind: "select";}> =>
                field.kind === "select"
            ) :
            undefined;
        const inline = toggle ?
            {
                key: bindKey(feature.id, toggle.key),
                html: switchControlHtml(
                    bindKey(feature.id, toggle.key),
                    this.host.t(toggle.title),
                    Boolean(config[toggle.key]),
                    disabled,
                ),
                toggles: true,
            } :
            inlineSelect && {
                key: bindKey(feature.id, inlineSelect.key),
                html: selectControlHtml(
                    bindKey(feature.id, inlineSelect.key),
                    this.selectOptionsOf(inlineSelect),
                    String(config[inlineSelect.key] ?? inlineSelect.default),
                    disabled,
                ),
            };
        // 子行先各自成串，再给这个功能的最后一行打上标记：层级引导线要在那里收尾（画成 └）。
        // 不能交给 CSS 的 :last-child —— 行是跨功能平铺的，它只看得见整页最后一行。
        const childRows: string[] = [];
        feature.settings
            .filter((field) => field !== toggle && field !== inlineSelect)
            .forEach((field) => childRows.push(this.fieldHtml(feature, field, config, disabled)));
        if (reasons.length > 0) {
            childRows.push(unavailableReasonRowHtml(reasons));
        }
        if (externalNotices.length > 0) {
            childRows.push(externalNoticeRowHtml(externalNotices));
        }
        const collapsible = childRows.length > 0;
        const collapsed = collapsible && this.collapse.store.isCollapsed(feature.id);
        const childrenHtml = markLastChildRow(childRows.join(""));
        return subtitleRowHtml(
            this.nameOf(feature),
            feature.description ? this.host.t(feature.description) : "",
            inline || undefined,
            collapsible ?
                {
                    featureId: feature.id,
                    collapsed,
                    label: this.collapse.collapseLabel(collapsed),
                } :
                undefined,
        ) + (collapsed ? markCollapsedChildRows(childrenHtml) : childrenHtml);
    }

    /** 功能名在当前语言下的文案。 */
    private nameOf(feature: FeatureDefinition): string {
        return this.host.t(feature.name, feature.id);
    }

    /**
     * 一个不可用功能的全部行。
     *
     * 它的配置不会被装载（`activeFeatures()` 已经把它筛掉），面板把配置文件直接读出来
     * 只用于显示；读到之前、或者根本没有这个文件时，按声明里的默认值灰显出来。
     * 无论显示的是哪一份，控件都不可操作。
     */
    unavailableBlockHtml(feature: FeatureDefinition, config: FeatureConfig): string {
        return this.featureBlockHtml(
            feature,
            config,
            true,
            this.reasonTextsOf(feature),
        );
    }

    /** 没有可显示的磁盘配置（面板还没读回来、或者根本没有这个文件）时按声明里的默认值灰显。 */
    private unavailableConfigOf(feature: FeatureDefinition): FeatureConfig {
        return this.host.unavailableConfigOf(feature) ?? defaultConfig(feature.settings);
    }

    /** 一个不可用功能的全部原因文案：命中的每一条各占一行，顺序与 `unavailableReasons()` 一致。 */
    reasonTextsOf(feature: FeatureDefinition): string[] {
        return unavailableReasons(feature).map((reason) => {
            const template = this.host.t(REASON_KEYS[reason]);
            switch (reason) {
                case "frontend": {
                    const platforms = this.platformLabelsOf(feature);
                    // 空数组（两端都不适用）时没有端名可填
                    return platforms ? template.replace("{platform}", platforms) : this.host.t(NO_FRONTEND_KEY);
                }
                case "minAppVersion":
                    return feature.minAppVersion ? template.replace("{version}", feature.minAppVersion) : template;
                case "maxAppVersion":
                    return feature.maxAppVersion ? template.replace("{version}", feature.maxAppVersion) : template;
                default:
                    return template;
            }
        });
    }

    /**
     * 功能声明的适用端名字：`["mobile"]` → 「移动端」。空数组时返回空串，调用方改用另一条文案。
     */
    private platformLabelsOf(feature: FeatureDefinition): string {
        return (feature.frontends ?? []).map((frontend) => this.host.t(FRONTEND_LABEL_KEYS[frontend])).join(" / ");
    }

    /** 一个功能此刻要展示的外部接管 / 修改黄色提示文案（每条来源一行）。 */
    externalNoticeLinesOf(feature: FeatureDefinition): string[] {
        const view = this.host.externalControl?.viewOf(feature.id);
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
        const interpolate = (template: string, values: Record<string, string>): string =>
            template.replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole);
        const pluginLabel = resolveCallerDisplayName(this.host.plugin, entry.caller, entry.displayName);
        const switchField = resolveFeatureSwitch(feature);
        let message: string;
        if (switchField?.kind === "select") {
            if (entry.value === switchField.offValue) {
                message = interpolate(
                    this.host.t(
                        kind === "takeover" ? "panel.external.takeoverDisabled" : "panel.external.changedDisabled",
                    ),
                    {plugin: pluginLabel},
                );
            } else {
                const valueLabel = this.selectValueLabelOf(feature, entry.key, String(entry.value));
                message = interpolate(
                    this.host.t(kind === "takeover" ? "panel.external.takeoverValue" : "panel.external.changedValue"),
                    {plugin: pluginLabel, value: valueLabel},
                );
            }
        } else {
            const enabled = entry.value === true;
            const key = kind === "takeover" ?
                (enabled ? "panel.external.takeoverEnabled" : "panel.external.takeoverDisabled") :
                (enabled ? "panel.external.changedEnabled" : "panel.external.changedDisabled");
            message = interpolate(this.host.t(key), {plugin: pluginLabel});
        }
        const reason = resolveLocalizedReason(entry.reason);
        if (!reason) {
            return message;
        }
        return interpolate(this.host.t("panel.external.withReason"), {message, reason});
    }

    /** 把下拉选项的值解析成当前语言下的展示标签，找不到时回落值本身。 */
    private selectValueLabelOf(feature: FeatureDefinition, fieldKey: string, value: string): string {
        const field = feature.settings.find(
            (item): item is Extract<SettingField, {kind: "select";}> => item.kind === "select" && item.key === fieldKey,
        );
        if (!field) {
            return value;
        }
        const option = this.selectOptionsOf(field).find((item) => item.value === value);
        return option?.label ?? value;
    }

    /**
     * 下拉的候选集。功能自己那一行与参数行都要用它，所以只在这里算一次。
     * 候选集可以在打开面板时才算出来（笔记本、插件列表这类运行时数据）；
     * 两者同时给出时以动态来源为准，避免静态列表与真实数据打架。
     */
    selectOptionsOf(field: Extract<SettingField, {kind: "select";}>): {value: string; label: string;}[] {
        const raw = field.optionsProvider ? field.optionsProvider() : (field.options ?? []);
        return raw.map((option) => ({value: option.value, label: this.host.t(option.label)}));
    }

    private fieldHtml(
        feature: FeatureDefinition,
        field: SettingField,
        config: FeatureConfig,
        readonly: boolean,
    ): string {
        switch (field.kind) {
            case "switch":
                return switchRowHtml(
                    bindKey(feature.id, field.key),
                    this.host.t(field.title),
                    Boolean(config[field.key]),
                    field.description ? this.host.t(field.description) : "",
                    readonly,
                );
            case "select":
                return selectRowHtml(
                    bindKey(feature.id, field.key),
                    this.host.t(field.title),
                    this.selectOptionsOf(field),
                    String(config[field.key] ?? field.default),
                    field.description ? this.host.t(field.description) : "",
                    readonly,
                );
            case "note":
                // 只读说明块：没有取值，只把 i18n 文案里的 {version} / {repo} 之类的占位符填上。
                // 它底部的按钮与动作行同一套语义：只读 / 发布模式下禁用，点击统一走 runPendingClick
                return noteRowHtml(
                    bindKey(feature.id, field.key),
                    noteBodyHtml(this.host.t(field.text), field.values, field.labels),
                    (field.actions ?? [])
                        .map((action) =>
                            actionButtonHtml(
                                bindKey(feature.id, action.key),
                                this.host.actionLabel(action.label, feature.id),
                                {
                                    disabled: readonly,
                                    appearance: action.appearance,
                                    tone: action.tone,
                                    icon: action.icon,
                                    iconSvg: action.iconSvg,
                                },
                            )
                        )
                        .join(""),
                );
            case "button":
                return buttonRowHtml(
                    bindKey(feature.id, field.key),
                    this.host.t(field.title),
                    this.host.actionLabel(field.label, feature.id),
                    {
                        description: field.description ? this.host.t(field.description) : "",
                        // 动作行在只读/发布模式下不提供，避免点了没有反应
                        disabled: readonly,
                        appearance: field.appearance,
                        tone: field.tone,
                        icon: field.icon,
                        iconSvg: field.iconSvg,
                    },
                );
            case "number":
                return numberRowHtml(
                    bindKey(feature.id, field.key),
                    this.host.t(field.title),
                    Number(config[field.key] ?? field.default),
                    {
                        min: field.min,
                        max: field.max,
                        step: field.step,
                        // 单位同样按 i18n key 解析：像 "px" 这种查不到的会原样返回，
                        // 而 "feature.kernelAutoReconnect.times" 这种才能翻成「次」/ "times"。
                        // 以前这里直接把 key 当字面量渲染，面板上真的会显示那串 key。
                        unit: field.unit ? this.host.t(field.unit) : undefined,
                        description: field.description ? this.host.t(field.description) : "",
                        disabled: readonly,
                    },
                );
            case "text":
                return textRowHtml(
                    bindKey(feature.id, field.key),
                    this.host.t(field.title),
                    String(config[field.key] ?? field.default),
                    {
                        placeholder: field.placeholder ? this.host.t(field.placeholder) : "",
                        description: field.description ? this.host.t(field.description) : "",
                        disabled: readonly,
                    },
                );
            case "textarea":
                return textareaRowHtml(
                    bindKey(feature.id, field.key),
                    this.host.t(field.title),
                    String(config[field.key] ?? field.default),
                    {
                        placeholder: field.placeholder ? this.host.t(field.placeholder) : "",
                        description: field.description ? this.host.t(field.description) : "",
                        disabled: readonly,
                        rows: field.rows,
                    },
                );
            default:
                return "";
        }
    }
}
