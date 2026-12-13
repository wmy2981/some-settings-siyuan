/**
 * 插件设置面板。
 *
 * 面板走思源原生的 `Setting`：对话框由宿主创建，插件只往它的正文里填自己的面板，
 * 因此移动端**不需要插件做任何事**就会被新版宿主渲染成底部抽屉（抓手、遮罩、拖动、
 * 返回键、可视视口与键盘避让全部由宿主接管），桌面端仍是居中的设置弹窗。
 *
 * 打开方式默认跟随用户在「设置 - 应用 - 常规」里的「在独立窗口中打开设置界面」（「插件自身」页签的
 * `settings-window` 功能可以固定成独立窗口或弹窗，见 `core/settings-window.ts`）：要开独立窗口就按
 * `Setting({openInWindow})` 请宿主开。那一条路径有两个额外约束 ——
 * 对话框**异步**在**另一个窗口的文档**里建出来（`waitForWindowDialog()`），所以面板样式表与
 * 快捷键都按对话框自己的 `ownerDocument` 落位，不借插件所属窗口的 `document`。
 *
 * 结构与参考插件的面板同构：`.b3-dialog__content > .config > (页签 + .config-items)*`。
 *
 * - 每个分类（按作用到的原生功能划分）各是一个页签，没有内容的不出现
 * - 桌面端是弹窗左侧的一列页签（照抄内核设置的 `.config__side`），
 *   移动端是顶部一条可左右滑动的页签栏（照抄内核代码片段弹窗的 `.layout-tab-bar`）
 * - 每一页里第一行是功能名与说明，随后就是设置行，**没有任何嵌套分组**
 * - 每一行都是「左侧文案 + 右侧控件」，控件用思源的 b3-* 类
 * - 行与行之间保留内核 `.b3-label` 自带的分割线，只有整页的最后一行去掉
 * - 没有底部动作区：面板里不出现任何「保存 / 取消」按钮，宿主的动作区整块收起
 *
 * 布局有两种，开关是「插件自身」页签的 `settings-panel-layout` 功能（默认多页签）：
 * 上面那套多页签结构，或扁平化 —— 不分页签，全部功能按分类顺序平铺成一列，分类名当分组小标题，
 * 与搜索结果的排布同构（`core/panel-mode.ts`）。切换后当场重排，不必关掉重开。
 *
 * 滚动：桌面端每一页自己滚（`.some-settings-panel__view`），内容区不滚，页签栏不会被滚走；
 * 移动端的抽屉高度由宿主按内容量出来，所以整块面板按自然高度排版、由宿主的内容区滚动，
 * 页签栏吸顶。
 *
 * 保存机制：**改完即落盘**。控件一变就写进该功能自己的配置文件，没有草稿、也没有「保存」，
 * 界面显示的值永远等于磁盘上的值。开关与下拉改一次写一次；文本 / 数字框在打字过程中按静默期
 * 合并写盘，失焦立即写，关面板时把还没落地的那一次补上。写盘失败时 store 已把内存态退回改动
 * 之前，面板再把控件改回磁盘上的值并让错误可见。
 *
 * 搜索：面板内置全局搜索（分类名、功能、设置项一起搜），它只是面板的**过滤机制** ——
 * 开关由 `settings-search` 这个功能承载（默认开启，保持它加入之前的行为），关闭时搜索框
 * 整块收起、快捷键交还宿主，面板内容一点不变。命中时把原来那些页签里的行就地显隐、
 * 拼成一列结果（分类名作为分组标题），**不重建面板**，所以输入框焦点、滚动位置与还在
 * 静默期里的输入都不受影响。
 * 匹配、高亮分段的纯逻辑在 `core/search.ts`；DOM 侧由 `panel/search-dom.ts` 管。
 *
 * 生命周期同样只有显式入口：关面板、插件卸载（外加内核自己的 Esc）。关面板时补写待落地的改动。
 * **不监听窗口失焦，也不监听 `document` 可见性** —— 两者都不等于「用户离开了」，
 * 详见 `docs/development.md` 的「交互」一节。
 *
 * ## 文件拆分
 *
 * 这个文件只留生命周期与编排：开关面板、订阅各功能的开关、把子模块接起来。
 * 各块机制在同名前缀的子模块里，都只依赖 `SettingsPanel` 提供的一小圈宿主能力
 * （取对话框元素、取文案、按分类列功能……），彼此不互相 import：
 *
 * - `panel/rows.ts`：行与页的标记（拼行时打的类名 / 属性、按功能分组、最后一行重算）
 * - `panel/render.ts`：把声明拼成页签与行的 HTML（`render()`、`featureBlockHtml()`、`fieldHtml()`）
 * - `panel/actions.ts`：控件事件委托与动作行（`bindControls()`、`actionContext()`）
 * - `panel/edits.ts`：改完即落盘（静默期、在途改动、失败回滚控件）
 * - `panel/search-dom.ts`：搜索的 DOM 侧（过滤显隐、高亮、滚动位置、快捷键）
 * - `panel/collapse-dom.ts`：设置项折叠的 DOM 侧（箭头、过渡动画、主行结构同步）
 * - `panel/tabs.ts`：页签切换、指示条联动、滚进可见范围、记住上次的页签
 * - `panel/swipe.ts`：移动端内容区左右滑动切换分类页签与双页过渡
 * - `panel/layout.ts`：桌面端宽度与内边距、移动端抽屉内边距、视口轮询
 */
import {Setting} from "siyuan";
import type {
    Dialog,
    Plugin,
} from "siyuan";
import {
    isShowUnavailable,
    SHOW_UNAVAILABLE_FEATURE_ID,
    unavailableReasons,
} from "./availability";
import {
    CollapseStateStore,
    subscribeCollapseMode,
} from "./collapse";
import type {ConfigStore} from "./config";
import {
    normalizeConfig,
    storageNameOf,
} from "./config";
import {reportError} from "./error";
import {type ExternalControlManager} from "./external-api";
import {withoutMobileInputFocus} from "./frontend";
import {preheatDialogLayer} from "./layer";
import {createLogger} from "./log";
import {
    type MessageType,
    showMessageInDocument,
} from "./message";
import {
    isMobileNewTabBarEnabled,
    subscribeMobileNewTabBar,
} from "./mobile-tab-bar";
import {
    isFlatLayout,
    panelLayoutMode,
    subscribePanelLayoutMode,
} from "./panel-mode";
import {PanelActions} from "./panel/actions";
import {PanelCollapse} from "./panel/collapse-dom";
import {PanelEdits} from "./panel/edits";
import {PanelLayout} from "./panel/layout";
import {PanelRender} from "./panel/render";
import {
    EXTERNAL_NOTICE_ATTR,
    featureRowsCache,
    refreshChildMarks,
    refreshLastRow,
    ROW_FEATURE_ATTR,
    rowsByFeature,
    TAKEN_OVER_CLASS,
    UNAVAILABLE_ATTR,
    UNAVAILABLE_PANE_ID,
    SHOW_UNAVAILABLE_CLASS,
} from "./panel/rows";
import {PanelSearch} from "./panel/search-dom";
import {PanelSwipe} from "./panel/swipe";
import {PanelTabs} from "./panel/tabs";
import {
    isSearchEnabled,
    SEARCH_FEATURE_ID,
} from "./search";
import {
    openSettingsInWindow,
    settingsWindowMode,
} from "./settings-window";
import {readStoredFile} from "./storage";
import type {
    FeatureActionContext,
    FeatureCategory,
    FeatureConfig,
    FeatureDefinition,
    SettingField,
} from "./types";
import {
    CHILD_CLASS,
    COLLAPSED_CHILD_CLASS,
    COLLAPSED_SUB_CLASS,
    ensurePanelCss,
    isMobileFrontend,
    MOBILE_NEW_TAB_BAR_CLASS,
    PANEL_CLASS,
} from "./ui";

const log = createLogger("core.panel");

const isReadonly = (): boolean => Boolean(window.siyuan?.config?.readonly || window.siyuan?.isPublish);

export interface SettingsPanelOptions {
    plugin: Plugin;
    store: ConfigStore;
    /** 当前宿主上真正可用的功能（`activeFeatures()`），面板按它们拼页签。 */
    features: FeatureDefinition[];
    /**
     * 整份声明视图（应用用户补丁之后的），用来找出「不可用」的那部分
     * （开发者禁用 / 用户禁用 / 平台不符 / 版本区间不符）。
     *
     * 不传就当作没有不可用功能：面板测试里直接给一份功能清单时不必额外准备第二份。
     */
    allFeatures?: FeatureDefinition[];
    /**
     * 外部插件接管与修改提示管理器；不传则视为没有外部接管与提示。
     */
    externalControl?: ExternalControlManager;
    /**
     * 设置项折叠状态持久化存储；不传时由面板自行按 plugin 实例建一份。
     */
    collapseStore?: CollapseStateStore;
}

/**
 * 取对话框里的一个区域（正文区 / 动作区），没有就补一个。
 *
 * 宿主的 `Setting.open()` 正常会建好正文区；补建只是兜底 —— 结构略有差异的宿主版本上
 * 宁可自己补一个，也不能让面板没有正文。节点必须建在**父节点自己那份文档**里：
 * 独立设置窗口模式下对话框不在插件所属窗口的文档中。
 */
const ensureRegion = (parent: HTMLElement, className: string): HTMLElement => {
    const existing = parent.querySelector<HTMLElement>(`.${className}`);
    if (existing) {
        return existing;
    }
    const element = parent.ownerDocument.createElement("div");
    element.className = className;
    parent.append(element);
    return element;
};

/**
 * 宿主的 `Setting` 比 SDK 的类型声明多出几样东西（宿主源码里都是 public）：
 * - 构造参数 `openInWindow`：桌面端在独立原生窗口里打开设置；
 * - `open()` 会把建好的对话框挂在 `setting.dialog` 上（独立窗口模式下由另一个窗口稍后创建）；
 * - `close()` 会按「普通对话框 / 独立设置窗口」分别收掉。
 * 这里只做一处窄类型扩展，不扩散成全局断言。
 */
interface SettingOptions {
    destroyCallback?: () => void;
    openInWindow?: boolean;
}
type SettingWithDialog = Setting & {
    dialog?: Dialog;
    close?: () => void;
};
type SettingConstructor = new(options: SettingOptions) => SettingWithDialog;

/** 独立设置窗口模式下等它建出对话框的轮询间隔与上限。 */
const SETTINGS_WINDOW_POLL_MS = 50;
const SETTINGS_WINDOW_TIMEOUT_MS = 30000;

/** 按宿主真实的构造参数建 `Setting`：SDK 的类型里还没有 `openInWindow`。 */
const createSetting = (options: SettingOptions): SettingWithDialog =>
    new (Setting as unknown as SettingConstructor)(options);

export class SettingsPanel {
    private readonly options: SettingsPanelOptions;
    private setting?: SettingWithDialog;
    private dialog?: Dialog;
    /** 独立窗口模式下等对话框的轮询定时器；面板一关就收掉，不留到超时。 */
    private windowDialogTimer?: number;
    /** 插件卸载中：这时不再补写待落地的改动（宿主已经不再接受写入）。 */
    private disposed = false;
    /**
     * 不可用功能在磁盘上的配置，键是功能 id。
     *
     * 它们不进 store（`activeFeatures()` 已经把它们筛掉，既不装载也不挂载），面板只把文件读出来
     * 按实际值灰显，控件依旧 `disabled`。读到之前用声明里的默认值拼行。
     */
    private unavailableConfigs = new Map<string, FeatureConfig>();
    /** 这一次打开是否已经读过不可用功能的配置：只读一次，翻开关时不必再读。 */
    private unavailableConfigsLoaded = false;
    /** 「显示不可用的设置」开关的订阅：开着面板时翻开关，不可用条目立刻显隐。 */
    private toggleUnsubscribe?: () => void;
    /** 「设置面板搜索」开关的订阅：开着面板时翻开关，搜索框立刻显隐。 */
    private searchToggleUnsubscribe?: () => void;
    /** 「设置面板布局」的订阅：开着面板时切换布局，当场按新布局重排。 */
    private layoutUnsubscribe?: () => void;
    /** 「新版页签交互」的订阅：开着面板时切换开关，移动端页签栏当场切换样式。 */
    private mobileTabBarUnsubscribe?: () => void;
    /** 外部插件接管 / 提示状态的订阅：面板开着时实时同步控件与黄色提示。 */
    private externalUnsubscribe?: () => void;
    /** 设置项折叠状态的持久化存储（单文件 `collapse-state`）。 */
    private readonly collapseStore: CollapseStateStore;
    /** 折叠状态变更订阅：单条回滚或批量折叠/展开时同步面板。 */
    private collapseUnsubscribe?: () => void;
    /** 「新功能默认折叠状态」变更订阅：改默认状态后未记录的功能立即同步。 */
    private defaultCollapseUnsubscribe?: () => void;
    /** 面板的这一次打开；异步读盘回来时，旧的打开过程不能覆盖新面板。 */
    private showGeneration = 0;
    /** 独立窗口尚未建出对话框前收到的提示（例如补丁无效），等对话框挂上后立刻在设置窗口里显示。 */
    private pendingMessages: {text: string; timeout?: number; type?: MessageType;}[] = [];

    // 子模块：各自持有一块机制与它自己的状态，只通过下面「宿主能力」那一圈成员访问面板。
    private readonly layout: PanelLayout;
    private readonly edits: PanelEdits;
    private readonly tabs: PanelTabs;
    private readonly swipe: PanelSwipe;
    private readonly search: PanelSearch;
    private readonly collapse: PanelCollapse;
    private readonly renderer: PanelRender;
    private readonly actions: PanelActions;

    constructor(options: SettingsPanelOptions) {
        this.options = options;
        this.collapseStore = options.collapseStore ?? new CollapseStateStore(options.plugin);
        this.layout = new PanelLayout(this);
        this.edits = new PanelEdits(this);
        this.tabs = new PanelTabs(this);
        this.swipe = new PanelSwipe(this);
        this.search = new PanelSearch(this);
        this.collapse = new PanelCollapse(this, this.collapseStore);
        this.renderer = new PanelRender(this, this.collapse);
        this.actions = new PanelActions(this, this.edits, this.collapse);
    }

    get isOpen(): boolean {
        return Boolean(this.setting);
    }

    // ------------------------------------------------------------ 宿主能力：子模块只经由这些成员访问面板

    /** 宿主建的对话框元素（没打开时为 `undefined`）。 */
    get root(): HTMLElement | undefined {
        return this.dialog?.element;
    }

    get plugin(): Plugin {
        return this.options.plugin;
    }

    get store(): ConfigStore {
        return this.options.store;
    }

    get features(): FeatureDefinition[] {
        return this.options.features;
    }

    get allFeatures(): FeatureDefinition[] | undefined {
        return this.options.allFeatures;
    }

    get externalControl(): ExternalControlManager | undefined {
        return this.options.externalControl;
    }

    visibleFeaturesAll(): FeatureDefinition[] {
        return this.features;
    }

    /** 当前分类（页签）下要显示设置界面的功能。 */
    visibleFeatures(category: FeatureCategory): FeatureDefinition[] {
        return this.features.filter((feature) => feature.category.includes(category));
    }

    /**
     * 声明视图里在当前宿主上不可用的功能（开发者禁用 / 用户禁用 / 平台不符 / 版本区间不符）。
     *
     * 面板默认不显示它们；「显示不可用的设置」打开后，每个页签底部会灰显出来并注明原因。
     * 它们不参与配置装载（`activeFeatures()` 已经把它们筛掉了），配置由
     * `loadUnavailableConfigs()` 直接从文件读回来只作显示，读到之前用声明里的默认值。
     */
    unavailableFeaturesAll(): FeatureDefinition[] {
        return (this.options.allFeatures ?? []).filter((feature) => unavailableReasons(feature).length > 0);
    }

    /** 当前分类（页签）下不可用的功能，顺序与注册表一致。 */
    unavailableFeatures(category: FeatureCategory): FeatureDefinition[] {
        return this.unavailableFeaturesAll().filter((feature) => feature.category.includes(category));
    }

    t(key: string, fallback?: string): string {
        const value = this.options.plugin.i18n?.[key];
        if (typeof value === "string" && value) {
            return value;
        }
        return fallback ?? key;
    }

    isDisposed(): boolean {
        return this.disposed;
    }

    /** 这一次打开是否还是当前面板（连续关闭 / 重开时旧的异步结果不能写进新面板）。 */
    isCurrentGeneration(generation: number): boolean {
        return generation === this.showGeneration;
    }

    get currentTab(): FeatureCategory | undefined {
        return this.tabs.current;
    }

    activateTab(id: string): void {
        this.tabs.activateTab(id);
    }

    commitSwipeTab(id: string): void {
        this.tabs.commitSwipeTab(id);
    }

    cancelSwipe(): void {
        this.swipe.cancel();
    }

    /** 按上一次真正过滤用的查询原文再过滤一遍；没有在搜索时什么都不做。 */
    refilterSearch(): void {
        this.search.refilter();
    }

    isSearchActive(): boolean {
        return this.search.isActive;
    }

    isFrozen(): boolean {
        return this.edits.isFrozen;
    }

    isFeatureCollapsedInDom(featureId: string): boolean {
        return this.collapse.isFeatureCollapsedInDom(featureId);
    }

    setFeatureCollapse(featureId: string, collapsed: boolean): void {
        this.collapse.setFeatureCollapse(featureId, collapsed);
    }

    setFeatureDomCollapsed(
        pane: HTMLElement,
        featureId: string,
        rows: HTMLElement[],
        collapsed: boolean,
        animate: boolean,
    ): void {
        this.collapse.setFeatureDomCollapsed(pane, featureId, rows, collapsed, animate);
    }

    syncAllCollapseStates(): void {
        this.collapse.syncAllCollapseStates();
    }

    syncAllCollapseStatesDuringSearch(): void {
        this.collapse.syncAllCollapseStates(true);
    }

    unavailableConfigOf(feature: FeatureDefinition): FeatureConfig | undefined {
        return this.unavailableConfigs.get(feature.id);
    }

    selectOptionsOf(field: Extract<SettingField, {kind: "select";}>): {value: string; label: string;}[] {
        return this.renderer.selectOptionsOf(field);
    }

    actionLabel(label: string | ((context: FeatureActionContext) => string), featureId: string): string {
        return this.actions.actionLabel(label, featureId);
    }

    externalNoticeLinesOf(feature: FeatureDefinition): string[] {
        return this.renderer.externalNoticeLinesOf(feature);
    }

    applyUnavailableVisibility(): void {
        this.applyUnavailableVisibilityImpl();
    }

    /**
     * 在设置面板所属窗口里显示一条 toast。
     *
     * 独立设置窗口模式下，对话框尚未创建完时先暂存，等 `attachDialog()` 拿到设置窗口的
     * `ownerDocument` 后立即在设置窗口里弹出；对话框已就绪时直接路由到对应窗口。
     */
    showMessage(text: string, timeout?: number, type?: MessageType): void {
        if (this.dialog) {
            showMessageInDocument(this.dialog.element.ownerDocument, text, timeout, type);
            return;
        }
        if (this.setting) {
            this.pendingMessages.push({text, timeout, type});
            return;
        }
        showMessageInDocument(undefined, text, timeout, type);
    }

    // ------------------------------------------------------------ 生命周期

    show(): void {
        if (this.setting) {
            return;
        }
        // 打开方式默认跟随用户在「设置 - 应用 - 常规」里的选择：勾了「在独立窗口中打开设置界面」
        // 就请宿主把本插件的设置也开到独立窗口里，没勾（或旧宿主没有这个设置）仍是弹窗；
        // 用户在「插件自身」页签固定成独立窗口 / 弹窗时不再看思源那边的开关。每次打开现读。
        const openInWindow = openSettingsInWindow();
        const mobile = isMobileFrontend();
        log.info("opening the settings panel", {
            frontend: mobile ? "mobile" : "desktop",
            features: this.options.features.length,
            settingsWindow: openInWindow,
            openMode: settingsWindowMode(),
        });

        const generation = ++this.showGeneration;
        // 已落盘状态属于这一次打开，不能被上一次关闭的异步写盘顺带改掉；
        // 上一次打开留下的补滚帧指向旧的对话框，一并收掉。
        this.tabs.resetForShow();
        // 不可用功能的配置也属于这一次打开：开关关着时根本没读，读出来的旧值不能留给下一个面板。
        this.unavailableConfigs = new Map();
        this.unavailableConfigsLoaded = false;
        // 滑动手势、搜索状态与快捷键监听一并复位。
        this.swipe.dispose();
        this.search.dispose();
        this.pendingMessages = [];
        const setting = createSetting({
            openInWindow,
            destroyCallback: () => {
                // 关面板时把还在静默期里的那一次补上：用户改完直接关窗，改动也不会丢。
                void this.edits.flushPending();
                void this.tabs.saveTab(generation);
                this.setting = undefined;
                this.dialog = undefined;
                this.pendingMessages = [];
                this.edits.reset();
                this.layout.stopViewportWatch();
                this.swipe.dispose();
                this.tabs.cancelRevealFrame();
                this.tabs.unwatchTabBarEdges();
                this.search.dispose();
                this.toggleUnsubscribe?.();
                this.toggleUnsubscribe = undefined;
                this.searchToggleUnsubscribe?.();
                this.searchToggleUnsubscribe = undefined;
                this.layoutUnsubscribe?.();
                this.layoutUnsubscribe = undefined;
                this.mobileTabBarUnsubscribe?.();
                this.mobileTabBarUnsubscribe = undefined;
                this.externalUnsubscribe?.();
                this.externalUnsubscribe = undefined;
                this.collapseUnsubscribe?.();
                this.collapseUnsubscribe = undefined;
                this.defaultCollapseUnsubscribe?.();
                this.defaultCollapseUnsubscribe = undefined;
                this.collapse.clearAllCollapseAnimations();
            },
        });
        this.setting = setting;

        // 对话框由宿主建：宿主在移动端用 AdaptiveDialog（旧版叫 MobileDialog）把它渲染成底部抽屉，
        // 桌面端仍是居中弹窗；设置窗口模式下 Setting.close() 还会替我们收掉那个窗口。
        // 普通打开时 open() 是同步的，返回时正文已经就绪，因此这里一次性填好整块面板内容 ——
        // 不逐项插入、不异步挂载，入场动画开始前内容就是完整的。
        //
        // 移动端还要挡掉宿主在 open() 里对正文输入控件的自动聚焦：那一下会顶起软键盘、
        // 压缩可视视口，抽屉跟着重排（见 core/frontend.ts）。
        try {
            withoutMobileInputFocus(() => {
                setting.open(this.options.plugin.displayName || this.options.plugin.name);
            });
        } catch (error) {
            // 宿主建对话框失败时不能留下「已打开」的状态，否则之后再点设置都不会有反应。
            this.setting = undefined;
            reportError("settings.open", error);
            return;
        }

        const dialog = setting.dialog;
        if (dialog) {
            this.attachDialog(dialog, generation);
            return;
        }
        // 独立窗口模式：对话框由宿主在另一个窗口里建，这一刻还拿不到（见 waitForWindowDialog）。
        if (openInWindow) {
            this.waitForWindowDialog(setting, generation);
            return;
        }
        // 宿主没有建出对话框：收干净状态并报错，不留一个关不掉的半成品面板。
        this.setting = undefined;
        reportError("settings.open", new Error("the host did not create a settings dialog"));
    }

    /**
     * 等独立设置窗口把对话框建出来。
     *
     * `Setting.open()` 走独立窗口时**不同步**给出对话框：它只是请宿主去开窗，那个窗口启动完
     * （加载语言、外观与插件）才回调挂载，主窗口这边这时才拿得到 `setting.dialog`。
     * 所以这里轮询等它出现，出现之后再把面板画进去；面板关掉、重开或一直等不到都立刻停
     * （`close()` 里显式清定时器，不依赖宿主的关闭回调把 `setting` 清掉）。
     *
     * 30 秒等不到就当作窗口没建起来：收掉这次打开（`Setting.close()` 会取消还没落地的开窗请求），
     * 不让用户对着一个空白窗口、也不留下一个永远等下去的定时器。
     */
    private waitForWindowDialog(setting: SettingWithDialog, generation: number): void {
        const started = Date.now();
        this.clearWindowDialogTimer();
        this.windowDialogTimer = window.setInterval(() => {
            if (this.disposed || generation !== this.showGeneration || this.setting !== setting) {
                this.clearWindowDialogTimer();
                return;
            }
            const dialog = setting.dialog;
            if (!dialog) {
                if (Date.now() - started < SETTINGS_WINDOW_TIMEOUT_MS) {
                    return;
                }
                this.clearWindowDialogTimer();
                reportError("settings.open", new Error("the settings window did not create a dialog"));
                this.close();
                return;
            }
            this.clearWindowDialogTimer();
            log.info("the settings window created the dialog", {elapsedMs: Date.now() - started});
            this.attachDialog(dialog, generation);
        }, SETTINGS_WINDOW_POLL_MS);
    }

    private clearWindowDialogTimer(): void {
        if (this.windowDialogTimer === undefined) {
            return;
        }
        window.clearInterval(this.windowDialogTimer);
        this.windowDialogTimer = undefined;
    }

    /**
     * 把面板画进宿主建好的对话框。
     *
     * 独立设置窗口模式下这个对话框在**另一个窗口的文档**里：面板样式、快捷键都必须落在
     * 那份文档上，不能借用插件所属窗口的 `document`（宿主给插件设置窗口的文档说明里
     * 也写明了这一点）。
     */
    private attachDialog(dialog: Dialog, generation: number): void {
        this.dialog = dialog;
        const mobile = isMobileFrontend();
        // 面板样式表跟着对话框自己的文档走：独立窗口模式下主窗口那份管不到它。
        ensurePanelCss(dialog.element.ownerDocument);

        // 入场图层预热：宿主的 Dialog 在 50ms 后才加 b3-dialog--open，这里在 open() 返回后
        // 同步补类，样式在过渡开始前就已生效（见 core/layer.ts）。
        preheatDialogLayer(dialog);

        // 面板根节点在这里就带上布局类：页签的两种外观（桌面端左侧列表 / 移动端顶部页签栏）
        // 由它决定，render() 只管往里填内容。
        const body = dialog.element.querySelector<HTMLElement>(".b3-dialog__body");
        if (!body) {
            reportError("settings.open", new Error("the settings dialog has no body"));
            this.close();
            return;
        }
        const content = ensureRegion(body, "b3-dialog__content");
        // 布局类（`--tabs` / `--flat`）由 render() 按当前布局补上：它会随功能开关变化。
        content.innerHTML = `<div class="config ${PANEL_CLASS}${mobile ? ` ${PANEL_CLASS}--mobile` : ""}"></div>`;

        if (mobile) {
            this.layout.applySheetLayout();
        } else {
            this.layout.applyDesktopLayout();
        }

        this.render();
        this.hideActionBar();
        // 开关一翻就重算不可用条目的显隐：面板开着的时候，功能会被装载器当场挂载 / 卸载，
        // 面板读到的标记随之改变，这里只负责把结果画出来。
        this.toggleUnsubscribe?.();
        this.toggleUnsubscribe = this.options.store.subscribe(SHOW_UNAVAILABLE_FEATURE_ID, () => {
            // 面板开着的时候才翻开关：这一刻才需要那些灰显行，配置也就这一刻才读
            if (isShowUnavailable()) {
                void this.loadUnavailableConfigs(generation);
            }
            this.applyUnavailableVisibility();
        });
        // 「设置面板搜索」同理：功能会在配置落盘时当场挂载 / 卸载，面板再按标记显隐搜索框。
        this.searchToggleUnsubscribe?.();
        this.searchToggleUnsubscribe = this.options.store.subscribe(SEARCH_FEATURE_ID, () => {
            this.applySearchAvailability();
        });
        // 「设置面板布局」：功能挂载 / 卸载会翻转 `core/panel-mode.ts` 里的标记，
        // 面板按新布局当场重排（不需要关掉重开）。
        this.layoutUnsubscribe?.();
        this.layoutUnsubscribe = subscribePanelLayoutMode(() => {
            this.applyPanelLayout();
        });
        // 「新版页签交互」：移动端开关翻转时当场切换样式并重算页签栏溢出与箭头。
        this.mobileTabBarUnsubscribe?.();
        this.mobileTabBarUnsubscribe = subscribeMobileNewTabBar(() => {
            this.applyMobileTabBarStyle();
        });
        // 外部插件调用 API 接管 / 释放 / 修改配置时，实时刷新对应功能的控件值、禁用态与黄色提示行。
        this.externalUnsubscribe?.();
        this.externalUnsubscribe = this.options.externalControl?.subscribe((featureId) => {
            this.syncExternalState(featureId);
        });
        this.collapseUnsubscribe?.();
        this.collapseUnsubscribe = this.collapseStore.subscribe(() => {
            this.collapse.syncAllCollapseStates();
        });
        this.defaultCollapseUnsubscribe?.();
        this.defaultCollapseUnsubscribe = subscribeCollapseMode(() => {
            this.collapse.applyCollapseAvailability();
        });
        if (!this.collapseStore.isLoaded) {
            void this.collapse.loadCollapseStates(generation);
        }
        // 开关本来就开着：把不可用功能存过的值读回来，让灰显行显示实际配置而不是默认值。
        if (isShowUnavailable()) {
            void this.loadUnavailableConfigs(generation);
        }
        void this.tabs.restoreTab(generation);

        if (isReadonly()) {
            this.showMessage(this.t("panel.readonlyTip"), 5000);
        }
        const queued = this.pendingMessages.splice(0);
        queued.forEach((item) => {
            showMessageInDocument(dialog.element.ownerDocument, item.text, item.timeout, item.type);
        });
    }

    /** 插件被禁用/重载/卸载时收掉面板；幂等。 */
    close(): void {
        if (this.setting) {
            log.info("closing the settings panel");
        }
        // 独立窗口还没建出对话框就被收掉：等它的轮询与暂存提示一并清掉
        this.clearWindowDialogTimer();
        this.pendingMessages = [];
        // Setting.close() 自己区分「普通对话框」与「独立设置窗口」两种收法。
        this.setting?.close?.();
    }

    /**
     * 插件卸载：收掉面板，并执行动作行注册的清理回调（它们打开的窗口不在挂载实例里）。
     * 与 `close()` 分开：用户关面板只收面板，动作行开的窗口仍然留着。
     */
    dispose(): void {
        this.disposed = true;
        this.close();
        this.swipe.dispose();
        this.collapse.clearAllCollapseAnimations();
        this.collapseUnsubscribe?.();
        this.collapseUnsubscribe = undefined;
        this.defaultCollapseUnsubscribe?.();
        this.defaultCollapseUnsubscribe = undefined;
        this.layoutUnsubscribe?.();
        this.layoutUnsubscribe = undefined;
        this.mobileTabBarUnsubscribe?.();
        this.mobileTabBarUnsubscribe = undefined;
        this.actions.dispose();
    }

    // ------------------------------------------------------------ 渲染与显隐

    private render(): void {
        this.tabs.setCurrent(this.renderer.render());
    }

    /**
     * 渲染完把事件绑上去：`full` 为假时面板没有页签（一个功能都没有），只绑控件。
     * 搜索框的显隐跟着「设置面板搜索」这个功能走：关掉时整块收起，不占位。
     */
    bindPanel(panel: HTMLElement, full: boolean): void {
        this.actions.bindControls(panel);
        if (!full) {
            return;
        }
        this.tabs.bindTabs(panel);
        this.swipe.bind(panel);
        this.search.bind(panel);
        this.applySearchAvailability();
        this.collapse.syncCollapseActionButtons();
    }

    /**
     * 按「设置面板搜索」此刻的状态把搜索框显隐掉。
     *
     * 搜索框始终留在 DOM 里，开关只切 `fn__none`：关掉时输入框不占位、也进不了 Tab 序，
     * 打开时不必重建面板。关掉的那一刻如果正在搜索，先退回分类视图 —— 结果视图依赖搜索框，
     * 留着会把分类导航一直收着。
     */
    private applySearchAvailability(): void {
        const root = this.root;
        if (!root) {
            return;
        }
        const enabled = isSearchEnabled();
        root.querySelector<HTMLElement>(`.${PANEL_CLASS}__search`)?.classList.toggle("fn__none", !enabled);
        if (!enabled) {
            const input = root.querySelector<HTMLInputElement>("[data-ss-search]");
            if (input) {
                input.value = "";
            }
            this.search.updateSearch("");
        }
        log.info("search availability applied", {enabled});
    }

    /**
     * 按「设置面板布局」此刻的状态把整块面板重排一遍（多页签 ⇄ 扁平化）。
     *
     * 两种布局的 DOM 结构不一样（页签导航在不在、每一页是否留在文档流里），所以这里不就地
     * 改类名，而是整块重画 —— 重画之后控件事件、搜索框、折叠状态都由 `render()` 与
     * `bindPanel()` 按当前声明重新接好。
     *
     * 重排会换掉整块 DOM，所以先把静默期里还没落盘的输入补写上：用户刚敲的字不能因为
     * 换了个布局就丢掉。搜索状态属于旧 DOM（搜索框、结果视图都是重新生成的），一并清掉。
     */
    /** 按「新版页签交互」此刻的状态就地切换移动端页签栏样式，并立即重算两端溢出与箭头。 */
    private applyMobileTabBarStyle(): void {
        const panel = this.root?.querySelector<HTMLElement>(`.${PANEL_CLASS}`);
        if (!panel) {
            return;
        }
        const enabled = isMobileFrontend() && isMobileNewTabBarEnabled();
        if (!enabled) {
            this.swipe.cancel();
        }
        panel.classList.toggle(MOBILE_NEW_TAB_BAR_CLASS, enabled);
        this.tabs.refreshTabBarEdges();
        log.info("mobile tab bar style applied", {enabled});
    }

    private applyPanelLayout(): void {
        const root = this.root;
        if (!root) {
            return;
        }
        // 连续切两次时以最新布局为准：`render()` 每次现读标记，这里只在重画之后记一行
        void this.edits.flushPending().then(() => {
            if (!this.dialog) {
                return;
            }
            this.swipe.dispose();
            this.search.dispose();
            this.render();
            if (!isFlatLayout()) {
                // 切回多页签时回到切走之前那一页，而不是被扔回第一个页签
                this.tabs.restoreLastTab();
            }
            log.info("panel layout re-applied", {layout: panelLayoutMode()});
        });
    }

    /**
     * 按「显示不可用的设置」此刻的状态把不可用条目显隐掉。
     *
     * 平时它们带着 `fn__none`：不占位、也不参与「最后一行」的判定；打开后重新露出，
     * 并重算每页最后一行与功能内最后一个子行的标记（层级引导线的 └ 要在新的最后一行上收尾）。
     * 搜索视图里由 `filterSearch()` 按命中与开关决定，这里只更新根上的类再重过滤一次。
     */
    private applyUnavailableVisibilityImpl(): void {
        const root = this.root;
        if (!root) {
            return;
        }
        const show = isShowUnavailable();
        this.panelElement(root)?.classList.toggle(SHOW_UNAVAILABLE_CLASS, show);
        if (this.search.isActive) {
            this.search.refilter();
            return;
        }
        root.querySelectorAll<HTMLElement>("[data-ss-tab-panel]").forEach((pane) => {
            const dedicated = pane.dataset.ssTabPanel === UNAVAILABLE_PANE_ID;
            pane.querySelectorAll<HTMLElement>(`[${UNAVAILABLE_ATTR}]`).forEach((row) => {
                row.classList.toggle("fn__none", !show);
            });
            // 一个可用的功能都没有的分类：开关关着时只有这句提示，打开后换成灰显条目
            pane.querySelector<HTMLElement>(`.${PANEL_CLASS}__category-empty`)?.classList.toggle("fn__none", show);
            refreshLastRow(pane);
            refreshChildMarks(rowsByFeature(pane));
            if (dedicated) {
                // 汇总页只属于搜索结果：平时整页收起（行自己的显隐仍跟着开关，搜索时直接可用）
                pane.classList.add("fn__none");
            }
        });
        log.info("unavailable settings visibility applied", {show});
    }

    /** 面板根元素（带布局类的那个 div）。 */
    private panelElement(root: HTMLElement): HTMLElement | null {
        return root.querySelector<HTMLElement>(`.${PANEL_CLASS}`);
    }

    /**
     * 读回不可用功能在磁盘上的配置，并按实际值把已经画好的灰显控件补齐。
     *
     * 这些功能不装载、不挂载，store 里没有它们的内存态，所以「这个功能此刻是什么状态」只有
     * 配置文件知道：打开「显示不可用的设置」时读一次，用户存过的值才不会被声明默认值顶替。
     * 只读不写：控件保持 `disabled`，功能也不会因为这一次读盘被挂起来。
     *
     * 面板先同步画出来（默认值），读回来再就地改控件的值；只改这一个打开过程里的面板，
     * 关掉又重开时旧结果不会写进新面板。
     */
    private async loadUnavailableConfigs(generation: number): Promise<void> {
        const features = this.unavailableFeaturesAll();
        if (!this.dialog || features.length === 0 || this.unavailableConfigsLoaded) {
            return;
        }
        // 先立标记再读：读是异步的，翻开关时会连着触发两次，没有这个标记就会重复读一遍
        this.unavailableConfigsLoaded = true;
        const reads = await Promise.all(features.map(async (feature) => ({
            feature,
            stored: await readStoredFile(this.options.plugin, storageNameOf(feature.id)),
        })));
        if (generation !== this.showGeneration || !this.dialog) {
            return;
        }
        reads.forEach(({feature, stored}) => {
            const config = normalizeConfig(
                feature.settings,
                stored,
                (message) => log.warn(`${feature.id}: ${message}`),
            );
            this.unavailableConfigs.set(feature.id, config);
            this.edits.applyConfig(feature.id, config);
        });
        log.info(
            `loaded ${reads.length} unavailable configuration(s) for display`,
            reads.map(({feature, stored}) => [feature.id, stored === null ? "defaults" : "stored"]),
        );
    }

    /**
     * 面板打开期间外部接管 / 提示发生变化时，原地同步对应功能的控件值、禁用态与黄色提示行。
     *
     * 不重建整张面板，保留用户当前的页签、滚动位置、搜索词与其他功能的在途输入。
     */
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
        const readonly = isReadonly();
        const touchedPanes = new Set<HTMLElement>();
        targets.forEach((feature) => {
            const takenOver = this.options.externalControl?.isTakenOver(feature.id) === true;
            const disabled = readonly || takenOver;
            if (takenOver) {
                this.edits.discardFeature(feature.id);
            }
            this.edits.syncControls(feature.id);
            const lines = this.renderer.externalNoticeLinesOf(feature);
            root.querySelectorAll<HTMLElement>("[data-ss-tab-panel]").forEach((pane) => {
                if (pane.dataset.ssTabPanel === UNAVAILABLE_PANE_ID) {
                    return;
                }
                const rows = [...pane.querySelectorAll<HTMLElement>(".config-item")].filter(
                    (row) => row.dataset.ssFeature === feature.id && !row.hasAttribute(UNAVAILABLE_ATTR),
                );
                if (rows.length === 0) {
                    return;
                }
                touchedPanes.add(pane);
                rows.forEach((row) => {
                    row.classList.toggle(TAKEN_OVER_CLASS, takenOver);
                    row.querySelectorAll<
                        HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement
                    >("input, select, textarea, button:not([data-ss-collapse-toggle])").forEach((control) => {
                        control.disabled = disabled;
                    });
                });
                const animKey = `${pane.dataset.ssTabPanel ?? ""}::${feature.id}`;
                const existingNotice = rows.find((row) => row.hasAttribute(EXTERNAL_NOTICE_ATTR));
                if (lines.length === 0) {
                    if (existingNotice) {
                        this.collapse.cancelCollapseAnimation(animKey);
                        existingNotice.remove();
                        featureRowsCache.delete(pane);
                        this.collapse.syncFeatureCollapsibleHeader(pane, feature.id);
                    }
                    return;
                }
                const doc = pane.ownerDocument;
                const fillLines = (body: HTMLElement): void => {
                    body.replaceChildren(
                        ...lines.map((line) => {
                            const item = doc.createElement("div");
                            item.className = `${PANEL_CLASS}__external-notice-text`;
                            item.textContent = line;
                            return item;
                        }),
                    );
                };
                if (existingNotice) {
                    const body = existingNotice.querySelector<HTMLElement>(`.${PANEL_CLASS}__external-notice-body`);
                    if (body) {
                        fillLines(body);
                    }
                    existingNotice.classList.toggle(TAKEN_OVER_CLASS, takenOver);
                    return;
                }
                const noticeRow = doc.createElement("div");
                noticeRow.className = `${
                    takenOver ? `${TAKEN_OVER_CLASS} ` : ""
                }b3-label config-item ${CHILD_CLASS} ${PANEL_CLASS}__external-notice`;
                noticeRow.setAttribute(EXTERNAL_NOTICE_ATTR, "1");
                noticeRow.setAttribute(ROW_FEATURE_ATTR, feature.id);
                if (rows[0].classList.contains("fn__none")) {
                    noticeRow.classList.add("fn__none");
                }
                if (rows[0].classList.contains(COLLAPSED_SUB_CLASS)) {
                    noticeRow.classList.add(COLLAPSED_CHILD_CLASS);
                }
                const body = doc.createElement("div");
                body.className = `${PANEL_CLASS}__external-notice-body`;
                fillLines(body);
                this.collapse.cancelCollapseAnimation(animKey);
                noticeRow.append(body);
                rows[rows.length - 1].after(noticeRow);
                featureRowsCache.delete(pane);
                this.collapse.syncFeatureCollapsibleHeader(pane, feature.id);
            });
        });
        touchedPanes.forEach((pane) => {
            refreshChildMarks(rowsByFeature(pane));
            refreshLastRow(pane);
        });
        if (touchedPanes.size > 0) {
            log.info("synced external control state in panel", {
                target: targetFeatureId,
                panes: touchedPanes.size,
            });
        }
        this.search.refilter();
    }

    /**
     * 把宿主的动作区整块收起。
     *
     * 面板没有「保存 / 取消」这一步 —— 控件改动当场落盘，所以宿主建的那条动作区直接
     * 用 `fn__none` 收起来，插件也不往里放任何按钮。宿主没建动作区时什么都不用做。
     */
    private hideActionBar(): void {
        this.dialog?.element.querySelector<HTMLElement>(".b3-dialog__action")?.classList.add("fn__none");
    }
}
