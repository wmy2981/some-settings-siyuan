/**
 * 功能注册表。
 *
 * 这是**唯一**一个静态导入所有功能的文件：新增一个功能只需要在这里加一行导入
 * 并放进数组（顺序即设置面板里的显示顺序），其他地方都不用动。
 *
 * 功能之间不得互相 import；跨功能协作只能经由 src/core/。
 */
import agentEnterToSend from "../features/agent-enter-to-send";
import agentThinkingStickyHeader from "../features/agent-thinking-sticky-header";
import agentThinkingTranslate from "../features/agent-thinking-translate";
import agentToolCallDetail from "../features/agent-tool-call-detail";
import assetInfoMenu from "../features/asset-info-menu";
import assetsNewFile from "../features/assets-new-file";
import bazaarAuthorBlocklist from "../features/bazaar-author-blocklist";
import bazaarCustomIcon from "../features/bazaar-custom-icon";
import bookmarkLastPosition from "../features/bookmark-last-position";
import clearConfig from "../features/clear-config";
import codeBlockLangEmpty from "../features/code-block-lang-empty";
import codeSnippetHighlight from "../features/code-snippet-highlight";
import configTransfer from "../features/config-transfer";
import dailyNoteDirect from "../features/daily-note-direct";
import deepseekBalance from "../features/deepseek-balance";
import desktopCommandPanelSlim from "../features/desktop-command-panel-slim";
import devtoolsHotkey from "../features/devtools-hotkey";
import docTreeIndent from "../features/doc-tree-indent";
import docTreeOpenedAccent from "../features/doc-tree-opened-accent";
import docTreeTitleMarkdown from "../features/doc-tree-title-markdown";
import editorFontSizeWheel from "../features/editor-font-size-wheel";
import editorLinkModifierClick from "../features/editor-link-modifier-click";
import exitConfirm from "../features/exit-confirm";
import exitMaskBlur from "../features/exit-mask-blur";
import externalLinkConfirm from "../features/external-link-confirm";
import firstDocIcon from "../features/first-doc-icon";
import headingLevelIcon from "../features/heading-level-icon";
import hideAgentWelcomeExamples from "../features/hide-agent-welcome-examples";
import hideBazaarDownloadedDonate from "../features/hide-bazaar-downloaded-donate";
import hideMobileExit from "../features/hide-mobile-exit";
import hideSelectionToolbar from "../features/hide-selection-toolbar";
import inlineCodeCopy from "../features/inline-code-copy";
import kernelAutoReconnect from "../features/kernel-auto-reconnect";
import kernelReconnectButton from "../features/kernel-reconnect-button";
import logOutput from "../features/log-output";
import mobileBarAnimation from "../features/mobile-bar-animation";
import mobileBlockIconAlways from "../features/mobile-block-icon-always";
import mobileConsoleLog from "../features/mobile-console-log";
import mobileDocTreeTitleSize from "../features/mobile-doc-tree-title-size";
import mobileDockBlur from "../features/mobile-dock-blur";
import mobileLongpressMenuLabel from "../features/mobile-longpress-menu-label";
import mobileNewTabBar from "../features/mobile-new-tab-bar";
import mobilePluginSettingsFullscreen from "../features/mobile-plugin-settings-fullscreen";
import mobileRefPanelHeight from "../features/mobile-ref-panel-height";
import mobileSelectNative from "../features/mobile-select-native";
import mobileSheetAutoHeight from "../features/mobile-sheet-auto-height";
import mobileSyncButton from "../features/mobile-sync-button";
import modalBlur from "../features/modal-blur";
import newDocFixedTarget from "../features/new-doc-fixed-target";
import ossUsage from "../features/oss-usage";
import outlineLevelFilter from "../features/outline-level-filter";
import pluginReminder from "../features/plugin-reminder";
import recordingWindow from "../features/recording-window";
import refCrumbsGuide from "../features/ref-crumbs-guide";
import settingsCollapse from "../features/settings-collapse";
import settingsPanelLayout from "../features/settings-panel-layout";
import settingsSearch from "../features/settings-search";
import settingsWindow from "../features/settings-window";
import showUnavailableSettings from "../features/show-unavailable-settings";
import tabAutoClose from "../features/tab-auto-close";
import tabTitleMarkdown from "../features/tab-title-markdown";
import {unavailableReasons} from "./availability";
import type {
    FeatureCategory,
    FeatureDefinition,
} from "./types";
import {FEATURE_CATEGORIES} from "./types";

export const FEATURES: FeatureDefinition[] = [
    // 第一个必须是「日志输出」：功能装载器按这个顺序挂载，它挂载时才打开详细日志，
    // 排在后面的话，它前面那些功能的装载日志会被开关吞掉。
    logOutput,
    showUnavailableSettings,
    settingsSearch,
    settingsCollapse,
    settingsPanelLayout,
    mobileNewTabBar,
    settingsWindow,
    codeBlockLangEmpty,
    assetInfoMenu,
    assetsNewFile,
    bookmarkLastPosition,
    recordingWindow,
    exitConfirm,
    modalBlur,
    exitMaskBlur,
    editorFontSizeWheel,
    docTreeOpenedAccent,
    docTreeIndent,
    docTreeTitleMarkdown,
    tabTitleMarkdown,
    tabAutoClose,
    outlineLevelFilter,
    headingLevelIcon,
    bazaarCustomIcon,
    hideBazaarDownloadedDonate,
    bazaarAuthorBlocklist,
    mobileDockBlur,
    mobileDocTreeTitleSize,
    mobileBarAnimation,
    mobileSyncButton,
    hideMobileExit,
    hideAgentWelcomeExamples,
    agentEnterToSend,
    agentThinkingStickyHeader,
    agentToolCallDetail,
    agentThinkingTranslate,
    refCrumbsGuide,
    dailyNoteDirect,
    newDocFixedTarget,
    firstDocIcon,
    editorLinkModifierClick,
    externalLinkConfirm,
    kernelReconnectButton,
    kernelAutoReconnect,
    deepseekBalance,
    ossUsage,
    mobileRefPanelHeight,
    mobileSheetAutoHeight,
    mobilePluginSettingsFullscreen,
    mobileSelectNative,
    mobileLongpressMenuLabel,
    mobileBlockIconAlways,
    inlineCodeCopy,
    hideSelectionToolbar,
    desktopCommandPanelSlim,
    codeSnippetHighlight,
    devtoolsHotkey,
    mobileConsoleLog,
    configTransfer,
    clearConfig,
    pluginReminder,
];

/**
 * 当前的声明视图：默认就是源码声明 `FEATURES`，用户级 `.patch.yml` 生效时换成应用补丁后的那份。
 *
 * 只由装载器在 `onload` 阶段整份替换一次（之后不再变）。所有需要知道「一个功能此刻的声明
 * 与它在这台机器上还能不能用」的地方 —— 配置预读、功能装载、设置面板、不可用条目灰显、
 * 搜索分组 —— 都必须读这里，不能自己拿 `FEATURES` 重新判一遍：补丁只改显示、不改装载，
 * 就会出现「面板里说了、功能没跟上」的两套结论。
 */
let declarations: FeatureDefinition[] = FEATURES;

/** 此刻生效的声明视图（默认等于源码声明 `FEATURES`）。 */
export const effectiveFeatures = (): FeatureDefinition[] => declarations;

/**
 * 整份换成应用补丁后的声明视图。
 *
 * 只接受一整份：补丁要么全生效、要么全不生效，逐条打补丁会留下没人看得出来的中间状态。
 * 原始 `FEATURES` 与里面的对象都不会被改动，随时可以整份退回。
 */
export const setEffectiveFeatures = (features: FeatureDefinition[]): void => {
    declarations = features;
};

/** 退回源码声明；插件卸载与测试收尾用。 */
export const resetEffectiveFeatures = (): void => {
    declarations = FEATURES;
};

/**
 * 本宿主上仍然生效的功能：声明里 enabled 为真、适用于当前前端，且宿主版本落在
 * 它声明的支持区间里。
 *
 * 配置装载与设置面板都只认这份清单 —— 判定必须只有一处，
 * 否则会出现「面板里显示了、但功能没挂载」这种两边不一致的状态。
 * 所以这里直接用 `unavailableReasons()` 的结论：设置面板灰显「不可用」的那些，
 * 与这里筛掉的是同一批功能。
 */
export const activeFeatures = (): FeatureDefinition[] =>
    declarations.filter((feature) => unavailableReasons(feature).length === 0);

export const featureById = (id: string): FeatureDefinition | undefined =>
    declarations.find((feature) => feature.id === id);

/** 按分类取功能，顺序与声明视图一致；一个功能可以同时属于多个分类。 */
export const featuresOf = (category: FeatureCategory): FeatureDefinition[] =>
    declarations.filter((feature) => feature.category.includes(category));

export const categoryOrder: FeatureCategory[] = FEATURE_CATEGORIES;
