/**
 * 设置面板的全局搜索（issue #119）：DOM 侧的显隐、分组、高亮与滚动位置。
 *
 * 搜索只是面板的**过滤机制**：命中时把原来那些页签里的行就地显隐、拼成一列结果
 * （分类名作为分组标题），**不重建面板**，所以输入框焦点、滚动位置与还在静默期里的输入都不受影响。
 * 开关由 `settings-search` 功能承载（`core/search.ts`），关着时搜索框整块收起、快捷键交还宿主。
 * 匹配、高亮分段的纯逻辑同样在 `core/search.ts`；这里只管 DOM。
 *
 * 行与功能的对应靠行上的私有元数据（`data-ss-tab-panel` / `data-ss-feature`），
 * 见 `panel/rows.ts`。
 */
import type {Plugin} from "siyuan";
// 搜索要把静态文案的**所有语言**都索引进同一个匹配域，而宿主只交出当前语言那一份 i18n，
// 所以这里把全部语言文件一起打进包里：它们本来就是插件自带的，读取时不经过任何运行时 API。
import enLocale from "../../i18n/en.json";
import zhLocale from "../../i18n/zh-CN.json";
import zhTWLocale from "../../i18n/zh-TW.json";
import {isShowUnavailable} from "../availability";
import {categoryKey} from "../i18n-key";
import {createLogger} from "../log";
import {isFlatLayout} from "../panel-mode";
import {
    fieldOf,
    highlightSegments,
    isSearchEnabled,
    matchIndex,
    parseQuery,
} from "../search";
import type {
    SearchField,
    SearchIndex,
    SearchRecord,
} from "../search";
import {FEATURE_CATEGORIES} from "../types";
import type {
    FeatureActionContext,
    FeatureCategory,
    FeatureDefinition,
    SettingField,
} from "../types";
import {PANEL_CLASS} from "../ui";
import {
    refreshChildMarks,
    refreshLastRow,
    rowsByFeature,
    UNAVAILABLE_PANE_ID,
} from "./rows";

const log = createLogger("core.panel");

const CATEGORY_ORDER: FeatureCategory[] = FEATURE_CATEGORIES;

/** `NodeFilter.SHOW_TEXT`：直接写数值，省得依赖全局 NodeFilter（测试环境里不一定有）。 */
const SHOW_TEXT = 4;

/** 命中文字外面那层 `<mark>` 的类名。 */
const HIT_CLASS = `${PANEL_CLASS}__hit`;

/** 搜索结果视图挂在面板根上的状态类。 */
const SEARCH_CLASS = `${PANEL_CLASS}--search`;

/**
 * 移动端页签栏收起 / 展开的过场时长（毫秒），与 `PANEL_CSS` 里那段 `height` 过渡同一个数。
 *
 * 它只用来决定「什么时候把过渡起点那个自定义属性删掉」，不参与动画本身。
 */
const TABBAR_ANIM_MS = 200;

/** 移动端页签栏收起前，把实测高度写进这个自定义属性当 `height` 过渡的起点。 */
const TABBAR_HEIGHT_VAR = "--ss-tabbar-height";

/** 焦点是不是停在「可以输入文字」的控件上：这时 `/` 属于用户要输入的字符，不是快捷键。 */
const isEditingControl = (element: Element | null): boolean => {
    if (!element) {
        return false;
    }
    const tag = element.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (element as HTMLElement).isContentEditable;
};

/**
 * 静态 i18n 文案的其余语言文件。
 *
 * 搜索要把同一个字段的多语言版本当成一个匹配域，而宿主的 `plugin.i18n` 只含当前语言。
 * 各语言文件本来就是插件自带的资源，直接读它们即可，不经过任何运行时 API。
 */
const LOCALE_TEXTS: readonly Record<string, string>[] = [enLocale, zhLocale, zhTWLocale];

/** 搜索前的滚动位置：桌面端每页自己滚，移动端滚的是宿主的内容区，两处都要记。 */
interface SearchSnapshot {
    /** 弹窗内容区的滚动位置（移动端整块由它滚）。 */
    content: number;
    /** 页签容器的滚动位置（桌面端搜索时结果列由它滚）。 */
    views: number;
    /** 每一页各自的滚动位置，键是分类 id。 */
    panes: Map<string, number>;
}

/** 搜索需要从面板拿到的东西：面板上看得见的文案、折叠与页签的 DOM 操作。 */
export interface PanelSearchHost {
    /** 对话框元素（没打开时为 `undefined`）。 */
    readonly root: HTMLElement | undefined;
    /** 面板此刻是否打开着（快捷键只在这时属于我们）。 */
    readonly isOpen: boolean;
    readonly plugin: Plugin;
    visibleFeatures(category: FeatureCategory): FeatureDefinition[];
    /** 面板里会出现的全部（可用）功能，顺序与注册表一致。 */
    visibleFeaturesAll(): FeatureDefinition[];
    /** 声明视图里在当前宿主上不可用的功能，面板为它们单留一份「不可用」分组。 */
    unavailableFeaturesAll(): FeatureDefinition[];
    /** 某个分类下不可用的功能，顺序与注册表一致。 */
    unavailableFeatures(category: FeatureCategory): FeatureDefinition[];
    /** 下拉候选集在当前语言下的标签。 */
    selectOptionsOf(field: Extract<SettingField, {kind: "select";}>): {value: string; label: string;}[];
    /** 动作按钮此刻的文案（字符串是 i18n key；函数型每次求值）。 */
    actionLabel(label: string | ((context: FeatureActionContext) => string), featureId: string): string;
    /** 一个功能此刻要展示的外部接管 / 修改提示文案。 */
    externalNoticeLinesOf(feature: FeatureDefinition): string[];
    /** 把一个功能的子行切成折叠 / 展开态（搜索命中时临时展开）。 */
    setFeatureDomCollapsed(
        pane: HTMLElement,
        featureId: string,
        rows: HTMLElement[],
        collapsed: boolean,
        animate: boolean,
    ): void;
    activateTab(id: string): void;
    readonly currentTab: FeatureCategory | undefined;
    /** 按「显示不可用的设置」此刻的状态把不可用条目显隐掉（回到分类视图时重新露出）。 */
    applyUnavailableVisibility(): void;
    /** 退出搜索后按存储中的折叠状态整体还原。 */
    syncAllCollapseStates(): void;
    /** 进入搜索视图前收掉进行中的移动端内容区滑动过渡。 */
    cancelSwipe?(): void;
}

export class PanelSearch {
    /** 搜索是否正在生效（结果是「搜索状态」而不是「有没有输入框焦点」）。 */
    private active = false;
    /** 上一次真正过滤用的查询原文：文本没变就不重算，也不清空当前结果。 */
    private searchText = "";
    /** 搜索前的滚动位置，清空搜索时原样还给用户。 */
    private searchSnapshot?: SearchSnapshot;
    /** 面板打开期间挂在 document 上的快捷键监听。 */
    private searchKeys?: (event: KeyboardEvent) => void;
    /** 快捷键监听挂在哪份文档上：独立设置窗口模式下它不是插件所属窗口的那一份。 */
    private searchKeysDocument?: Document;
    /** 恢复滚动位置的那一帧（个别内核算不到滚动高度时补一次），以及它排在哪个窗口上。 */
    private scrollFrame?: number;
    private scrollFrameView?: Window;
    /** 移动端页签栏展开后，删掉过渡起点高度的那个定时器。 */
    private tabBarTimer?: number;

    constructor(private readonly host: PanelSearchHost) {}

    /** 搜索状态是否正在生效（面板据此决定折叠、不可用条目等是否只做临时视图切换）。 */
    get isActive(): boolean {
        return this.active;
    }

    /**
     * 绑定搜索框与快捷键。搜索只是面板自己的过滤机制；开关由 `settings-search` 功能承载，
     * 这里始终绑定，功能关着时由 `handleSearchKey()` 把快捷键交还宿主。
     *
     * 输入事件即时过滤，但**组合输入（中文输入法）期间什么都不做**：一个词还没上屏，
     * 过滤出来的是半成品，而且高亮会把正在拼的字拆散。
     */
    bind(panel: HTMLElement): void {
        const input = panel.querySelector<HTMLInputElement>("[data-ss-search]");
        if (!input) {
            return;
        }
        input.addEventListener("input", (event) => {
            if ((event as InputEvent).isComposing) {
                return;
            }
            this.updateSearch(input.value);
        });
        // 个别输入法在组合结束时不再补发 input，这里按最终文本再兜一次；文本没变就自己跳过。
        input.addEventListener("compositionend", () => this.updateSearch(input.value));

        // 一键清空：输入框里那颗图标按钮。点了等于把词删空 —— 回到搜索前的视图，焦点留在搜索框里。
        panel.querySelector<HTMLButtonElement>("[data-ss-search-clear]")?.addEventListener("click", () => {
            input.value = "";
            this.updateSearch("");
            this.focusSearch(input);
        });
        this.syncSearchClear();

        // 快捷键挂在面板自己那份文档的捕获阶段：宿主的「在文档里搜索」也听着 Ctrl/Cmd + F，
        // 只有捕获阶段才能赶在它前面把键拦下来。面板关闭时由 dispose() 收掉。
        this.releaseSearchKeys();
        const onKeyDown = (event: KeyboardEvent): void => this.handleSearchKey(event);
        this.searchKeys = onKeyDown;
        this.searchKeysDocument = panel.ownerDocument;
        panel.ownerDocument.addEventListener("keydown", onKeyDown, true);
    }

    /**
     * 收掉快捷键监听；幂等。
     *
     * 必须记住当初挂在哪份文档上：独立设置窗口模式下它不是插件所属窗口的 `document`，
     * 照着 `document` 删会留下一个永远解不掉的监听。
     */
    private releaseSearchKeys(): void {
        if (!this.searchKeys) {
            return;
        }
        this.searchKeysDocument?.removeEventListener("keydown", this.searchKeys, true);
        this.searchKeys = undefined;
        this.searchKeysDocument = undefined;
    }

    /**
     * 面板打开期间的快捷键：`/` 与 `Ctrl/Cmd + F` 聚焦搜索框，`Esc` 分层清空。
     *
     * - `/` 在编辑控件（文本 / 数字 / 下拉 / 可编辑区）里是用户要输入的字符，不劫持
     * - `Esc` 有查询时只清空搜索、回到搜索前的视图并保留搜索框焦点，面板不关；
     *   没有查询时不拦，交还宿主原本的行为（关面板）
     * - 组合输入期间的按键属于输入法，一律不处理
     */
    private handleSearchKey(event: KeyboardEvent): void {
        // 面板没开（或正在关闭）时这些键不属于我们
        const root = this.host.root;
        if (!this.host.isOpen || !root) {
            return;
        }
        // 搜索功能关着时一个键都不碰：`Ctrl/Cmd + F`、`/`、`Esc` 全部交还宿主。
        if (!isSearchEnabled()) {
            return;
        }
        if (event.isComposing || event.keyCode === 229) {
            return;
        }
        const input = root.querySelector<HTMLInputElement>("[data-ss-search]");
        if (!input) {
            return;
        }
        const withCommand = (event.ctrlKey || event.metaKey) && !event.altKey;
        if (withCommand && event.key.toLowerCase() === "f") {
            event.preventDefault();
            event.stopPropagation();
            this.focusSearch(input);
            return;
        }
        if (event.key === "Escape") {
            if (!this.active) {
                return;
            }
            event.preventDefault();
            event.stopPropagation();
            input.value = "";
            this.updateSearch("");
            this.focusSearch(input);
            return;
        }
        if (event.key === "/" && !withCommand) {
            if (isEditingControl(root.ownerDocument.activeElement)) {
                return;
            }
            event.preventDefault();
            event.stopPropagation();
            this.focusSearch(input);
        }
    }

    /** 输入框里有内容才露出那颗一键清空按钮；空的时候整颗收起，不占位也不进 Tab 序。 */
    private syncSearchClear(): void {
        const root = this.host.root;
        const input = root?.querySelector<HTMLInputElement>("[data-ss-search]");
        const clear = root?.querySelector<HTMLElement>("[data-ss-search-clear]");
        if (!input || !clear) {
            return;
        }
        clear.classList.toggle("fn__none", input.value === "");
    }

    /** 聚焦搜索框并选中已有查询：接着打字就是替换，按一次退格还能回到原来的词。 */
    private focusSearch(input: HTMLInputElement): void {
        input.focus();
        input.select();
    }

    /**
     * 输入变化的唯一入口：**文本真的变了才重算**。
     *
     * 同样的文本再触发一次（组合输入结束、`/` 选中已有查询）不重算 —— 期间改过的动态文案
     * （运行时下拉选项、函数型按钮文字）不打断当前结果；等下一次真正的输入再按最新索引算。
     */
    updateSearch(raw: string): void {
        // 清空按钮跟着输入框里的内容走：不管这次是打字、点按钮还是 Esc 清的，都只在这里同步一次
        this.syncSearchClear();
        const keywords = parseQuery(raw);
        if (keywords.length === 0) {
            this.searchText = "";
            this.quitSearch();
            return;
        }
        if (this.active && raw === this.searchText) {
            return;
        }
        if (!this.active) {
            this.beginSearch();
        }
        this.searchText = raw;
        this.filterSearch(keywords);
    }

    /**
     * 按上一次真正过滤用的查询原文再过滤一遍（显隐被别处改过时用：页签切换、不可用条目显隐、
     * 外部接管状态变化）。没有在搜索时什么都不做。
     */
    refilter(): void {
        if (this.active) {
            this.filterSearch(parseQuery(this.searchText));
        }
    }

    /**
     * 进入搜索状态：记下滚动位置，收起分类导航，给面板根挂上结果视图的类。
     *
     * 只加类、不动内容 —— 面板结构原样留着，切回来时一点都不用重建。
     */
    private beginSearch(): void {
        const root = this.host.root;
        if (!root) {
            return;
        }
        this.captureScroll(root);
        this.active = true;
        // 分类导航给结果视图让位：桌面端整根收起左侧栏，移动端收起顶部页签栏，
        // 两者都只加这一个类，怎么收由 `--search` 那两段 CSS 决定（宽度 / 高度过渡）——
        // 这里刻意不加 fn__none：display:none 没有过渡，一开一收就是硬跳。
        // 页签栏的高度是内容撑出来的，收起前先把实测高度交给 CSS 当起点。
        this.lockTabBarHeight(root);
        this.host.cancelSwipe?.();
        root.querySelector<HTMLElement>(`.${PANEL_CLASS}`)?.classList.add(SEARCH_CLASS);
        log.info("search started");
    }

    /**
     * 按查询显隐现成的行，不重建任何东西。
     *
     * 命中粒度是「功能」：分类名命中 → 该分类全部功能；功能或它的任一设置项命中 →
     * 显示该功能的**全部**可见设置项（包括没直接命中的字段）。分类与功能都按声明顺序排，
     * 不做相关度排序。每次过滤都现拼索引，所以拿到的是「最新」的动态文案。
     */
    filterSearch(keywords: string[]): void {
        const root = this.host.root;
        if (!root) {
            return;
        }
        const hits = matchIndex(this.buildSearchIndex(), keywords);
        this.clearHighlights(root);
        const showUnavailable = isShowUnavailable();
        const unavailableAll = this.host.unavailableFeaturesAll();
        const unavailableIds = new Set(unavailableAll.map((feature) => feature.id));
        const unavailableCategoriesOf = new Map(unavailableAll.map((feature) => [feature.id, feature.category]));
        let shown = 0;
        root.querySelectorAll<HTMLElement>("[data-ss-tab-panel]").forEach((pane) => {
            if (pane.dataset.ssTabPanel === UNAVAILABLE_PANE_ID) {
                // 汇总页在下面单独处理：它要按「开关 + 命中」决定，还要排在所有分类之后
                return;
            }
            const category = pane.dataset.ssTabPanel as string;
            const showAll = hits.categories.has(category);
            const featureRows = rowsByFeature(pane);
            let visible = 0;
            featureRows.forEach((rows, id) => {
                // 不可用条目统一在结果末尾的「不可用」分组里出现，分类页里那一份始终收起
                const show = !unavailableIds.has(id) && (showAll || hits.features.has(id));
                if (show) {
                    visible += 1;
                    this.host.setFeatureDomCollapsed(pane, id, rows, false, false);
                }
                rows.forEach((row) => row.classList.toggle("fn__none", !show));
            });
            pane.classList.toggle("fn__none", visible === 0);
            pane.querySelector<HTMLElement>("[data-ss-search-group]")?.classList.toggle("fn__none", visible === 0);
            if (visible === 0) {
                return;
            }
            shown += visible;
            refreshLastRow(pane);
            refreshChildMarks(featureRows);
            this.highlightPane(pane, keywords);
        });
        // 「不可用」分组：所有不可用的功能汇总在结果最底部，只有开关打开且真的命中时才出现。
        // 搜「不可用」这三个字（分组名本身）也命中这一组，与分类名命中的规则一致。
        const dedicated = root.querySelector<HTMLElement>(`[data-ss-tab-panel="${UNAVAILABLE_PANE_ID}"]`);
        if (dedicated) {
            const showAll = hits.categories.has(UNAVAILABLE_PANE_ID);
            const featureRows = rowsByFeature(dedicated);
            let visible = 0;
            featureRows.forEach((rows, id) => {
                // 分类名命中时，该分类里不可用的功能也跟着出现（与分类分组「命中即整组显示」一致）
                const show = showUnavailable &&
                    (showAll || hits.features.has(id) ||
                        (unavailableCategoriesOf.get(id) ?? []).some((category) => hits.categories.has(category)));
                if (show) {
                    visible += 1;
                    this.host.setFeatureDomCollapsed(dedicated, id, rows, false, false);
                }
                rows.forEach((row) => row.classList.toggle("fn__none", !show));
            });
            dedicated.classList.toggle("fn__none", visible === 0);
            dedicated.querySelector<HTMLElement>("[data-ss-search-group]")?.classList.toggle("fn__none", visible === 0);
            if (visible > 0) {
                shown += visible;
                refreshLastRow(dedicated);
                refreshChildMarks(featureRows);
                this.highlightPane(dedicated, keywords);
            }
        }
        // 无结果时只留这一行提示：空分类已经整页收起，这里也不挂清除按钮
        root.querySelector<HTMLElement>(`.${PANEL_CLASS}__search-empty`)?.classList.toggle("fn__none", shown > 0);
        log.info("search filtered", {keywords, features: shown, unavailable: showUnavailable});
    }

    /**
     * 退出搜索：恢复分类导航、当前页签、每一页的最后一行标记与搜索前的滚动位置。
     *
     * 只动显隐类与文字，不重建面板 —— 搜索结果里正在编辑的输入框、还没落盘的文本都留在原处。
     */
    quitSearch(): void {
        if (!this.active) {
            return;
        }
        this.active = false;
        const root = this.host.root;
        if (!root) {
            return;
        }
        // 扁平化布局本来就没有页签、分类名一直当分组小标题：退出搜索时不能把它们收回去。
        const flat = isFlatLayout();
        // 去掉 `--search`：桌面端左侧栏、移动端页签栏一起按 CSS 过渡滑回来。
        // 页签栏的过渡起点还留着，展开完再把它删掉，让高度回到 auto。
        root.querySelector<HTMLElement>(`.${PANEL_CLASS}`)?.classList.remove(SEARCH_CLASS);
        this.releaseTabBarHeight(root);
        root.querySelector<HTMLElement>(`.${PANEL_CLASS}__search-empty`)?.classList.add("fn__none");
        root.querySelectorAll<HTMLElement>("[data-ss-tab-panel]").forEach((pane) => {
            pane.classList.remove("fn__none");
            // 只有被搜索藏起来的行需要恢复：搜索之外没有任何代码给行加 fn__none
            pane.querySelectorAll<HTMLElement>(".config-item.fn__none").forEach((row) =>
                row.classList.remove("fn__none")
            );
            pane.querySelector<HTMLElement>("[data-ss-search-group]")?.classList.toggle("fn__none", !flat);
            refreshLastRow(pane);
            refreshChildMarks(rowsByFeature(pane));
        });
        this.clearHighlights(root);
        if (!flat && this.host.currentTab) {
            this.host.activateTab(this.host.currentTab);
        }
        // 搜索期间不可用条目一律收起（统一放在结果末尾的「不可用」分组里），
        // 回到分类视图时按开关的状态重新露出，并重算每一页的最后一行。
        this.host.applyUnavailableVisibility();
        this.host.syncAllCollapseStates();
        this.restoreScroll(root);
        log.info("search cleared");
    }

    /** 给一页里可见的行与分组标题上高亮；只有当前界面真的看得见的文字才高亮。 */
    private highlightPane(pane: HTMLElement, keywords: string[]): void {
        pane.querySelectorAll<HTMLElement>(".config-item").forEach((row) => {
            if (row.classList.contains("fn__none")) {
                return;
            }
            row.querySelectorAll<HTMLElement>(
                `.config-item__main, .${PANEL_CLASS}__note-body, .${PANEL_CLASS}__external-notice-body, .b3-button`,
            )
                .forEach((target) => this.highlightText(target, keywords));
        });
        const group = pane.querySelector<HTMLElement>("[data-ss-search-group]");
        if (group && !group.classList.contains("fn__none")) {
            this.highlightText(group, keywords);
        }
    }

    /**
     * 把一段可见文案切成「命中 / 未命中」的片段写回 DOM。
     *
     * 只新建文本节点与 `<mark>`（`textContent` 赋值），**不拼 HTML 字符串**：
     * 关键词来自用户输入，走 innerHTML 就是一次注入。`<select>` 里的文本节点不动 ——
     * 下拉选项标签参与匹配，但那里塞不进标记。
     */
    private highlightText(element: HTMLElement, keywords: string[]): void {
        // 先用整块文字判一次：绝大多数元素里一个关键词都没有，省掉一次 TreeWalker
        // 与逐节点分段。命中的元素仍按 text node 走，切分结果不变。
        const text = element.textContent ?? "";
        if (text === "") {
            return;
        }
        const haystack = text.toLowerCase();
        if (!keywords.some((keyword) => haystack.includes(keyword))) {
            return;
        }
        const walker = element.ownerDocument.createTreeWalker(element, SHOW_TEXT);
        const nodes: Text[] = [];
        while (walker.nextNode()) {
            const node = walker.currentNode as Text;
            if (!node.parentElement?.closest("select, textarea")) {
                nodes.push(node);
            }
        }
        nodes.forEach((node) => {
            const segments = highlightSegments(node.data, keywords);
            if (!segments.some((segment) => segment.hit)) {
                return;
            }
            const fragment = element.ownerDocument.createDocumentFragment();
            segments.forEach((segment) => {
                if (!segment.hit) {
                    fragment.append(element.ownerDocument.createTextNode(segment.text));
                    return;
                }
                const mark = element.ownerDocument.createElement("mark");
                mark.className = HIT_CLASS;
                mark.textContent = segment.text;
                fragment.append(mark);
            });
            node.replaceWith(fragment);
        });
    }

    /** 拆掉所有高亮，把文本节点合回去（下一次过滤重新算，切回普通视图时也不留痕迹）。 */
    private clearHighlights(root: HTMLElement): void {
        // 只合并真正被切开过的元素：原先对整页每个行都 normalize 一遍，
        // 而没有被高亮过的子树里根本没有相邻文本节点，合并没有任何效果。
        const touched = new Set<Element>();
        root.querySelectorAll(`mark.${HIT_CLASS}`).forEach((mark) => {
            const parent = mark.parentElement;
            mark.replaceWith(root.ownerDocument.createTextNode(mark.textContent ?? ""));
            if (parent) {
                touched.add(parent);
            }
        });
        touched.forEach((element) => element.normalize());
    }

    /**
     * 生成只读索引：面板当前展示的每个分类、功能、字段各一个匹配域。
     *
     * 索引内容只有面板上能看到的东西：分类名；功能的 id / 名称 / 说明；设置项的 key / 标题 / 说明；
     * 输入框 placeholder；下拉选项标签；说明块的文字、值与标签；按钮的标题、说明与当前文字。
     * **不收**用户填写的值、开关状态、当前选中值，也不读任何配置文件。
     *
     * 静态 i18n 文案把各语言文件里的同一条都算进同一个匹配域（不同语言可混着搜），
     * 运行时才知道的文案（动态下拉候选集、函数型按钮文字）只收此刻解析出的可见内容。
     *
     * 每次过滤现算：查询一变就要用最新索引，改过设置之后再输入才能命中新文案。
     */
    private buildSearchIndex(): SearchIndex {
        const categories: Record<string, SearchField> = {};
        const features: SearchRecord[] = [];
        const unavailable = this.host.unavailableFeaturesAll();
        CATEGORY_ORDER.forEach((category) => {
            if (
                this.host.visibleFeatures(category).length === 0 && this.host.unavailableFeatures(category).length === 0
            ) {
                return;
            }
            categories[category] = this.staticField(categoryKey(category));
        });
        // 「不可用」分组名本身也是一个匹配域：搜「不可用」就能把这一组整个翻出来，
        // 与分类名命中的规则一致（命中分组名 → 该组全部条目）。
        if (unavailable.length > 0) {
            categories[UNAVAILABLE_PANE_ID] = this.staticField("panel.unavailable.group");
        }
        this.host.visibleFeaturesAll().forEach((feature) => features.push(this.searchRecordOf(feature)));
        unavailable.forEach((feature) => features.push(this.searchRecordOf(feature)));
        return {categories, features};
    }

    /** 一个功能的匹配域：id、名称、说明，以及它每个设置项上看得见的文案。 */
    private searchRecordOf(feature: FeatureDefinition): SearchRecord {
        const fields: SearchField[] = [fieldOf(feature.id), this.staticField(feature.name)];
        if (feature.description) {
            fields.push(this.staticField(feature.description));
        }
        feature.settings.forEach((field) => {
            // 内部 key 始终可搜，与它有没有文案无关
            fields.push(fieldOf(field.key));
            if (field.kind === "note") {
                // 说明块：可见文字（各语言）+ 占位符的值与链接标签，算同一个字段
                fields.push(fieldOf(
                    ...this.localeTexts(field.text),
                    ...Object.values(field.values ?? {}),
                    ...Object.values(field.labels ?? {}),
                ));
                return;
            }
            fields.push(this.staticField(field.title));
            if (field.description) {
                fields.push(this.staticField(field.description));
            }
            if ((field.kind === "text" || field.kind === "textarea") && field.placeholder) {
                fields.push(this.staticField(field.placeholder));
            }
            if (field.kind === "select") {
                if (field.optionsProvider) {
                    // 候选集只有运行时才知道（笔记本、插件列表），只收此刻解析出的标签
                    fields.push(fieldOf(...this.host.selectOptionsOf(field).map((option) => option.label)));
                } else {
                    (field.options ?? []).forEach((option) => fields.push(this.staticField(option.label)));
                }
            }
            if (field.kind === "button") {
                // 字符串型按钮文字是 i18n key（各语言都收）；函数型跟着运行期状态变，
                // 只收此刻算出来的那一份
                fields.push(
                    typeof field.label === "function" ?
                        fieldOf(this.host.actionLabel(field.label, feature.id)) :
                        this.staticField(field.label),
                );
            }
        });
        const externalLines = this.host.externalNoticeLinesOf(feature);
        if (externalLines.length > 0) {
            fields.push(fieldOf(...externalLines));
        }
        return {id: feature.id, fields};
    }

    /** 一条静态 i18n 文案的匹配域：当前语言那一份，加上各语言文件里的同一条。 */
    private staticField(key: string): SearchField {
        return fieldOf(...this.localeTexts(key));
    }

    /**
     * 一个 i18n key 的全部语言版本。
     *
     * 当前语言取宿主给的 `plugin.i18n`（也就是面板上真正显示的那份），其余语言直接读插件自带的
     * 语言文件；查不到的 key 一律丢掉，不要让「找不到文案时回退成 key 本身」污染索引。
     */
    private localeTexts(key: string): string[] {
        const current = this.host.plugin.i18n?.[key];
        const texts = [current, ...LOCALE_TEXTS.map((locale) => locale[key])];
        return texts.filter((text): text is string => typeof text === "string" && text.trim() !== "");
    }

    /** 记下搜索前的滚动位置：桌面端每页自己滚，移动端滚的是宿主的内容区，两处都要记。 */
    private captureScroll(root: HTMLElement): void {
        const panes = new Map<string, number>();
        root.querySelectorAll<HTMLElement>("[data-ss-tab-panel]").forEach((pane) => {
            panes.set(pane.dataset.ssTabPanel as string, pane.scrollTop);
        });
        this.searchSnapshot = {
            content: root.querySelector<HTMLElement>(".b3-dialog__content")?.scrollTop ?? 0,
            views: root.querySelector<HTMLElement>(`.${PANEL_CLASS}__panes`)?.scrollTop ?? 0,
            panes,
        };
    }

    /**
     * 把滚动位置还给搜索前的视图。
     *
     * 刚显示回来的容器偶尔还量不到滚动高度（赋值被吞掉），所以下一帧再补一次：
     * 已经生效的内核上这一次是空操作，卡片关闭时由 `dispose()` 收掉这一帧。
     */
    private restoreScroll(root: HTMLElement): void {
        const snapshot = this.searchSnapshot;
        if (!snapshot) {
            return;
        }
        this.searchSnapshot = undefined;
        const apply = (): void => {
            const content = root.querySelector<HTMLElement>(".b3-dialog__content");
            const views = root.querySelector<HTMLElement>(`.${PANEL_CLASS}__panes`);
            if (content) {
                content.scrollTop = snapshot.content;
            }
            if (views) {
                views.scrollTop = snapshot.views;
            }
            root.querySelectorAll<HTMLElement>("[data-ss-tab-panel]").forEach((pane) => {
                pane.scrollTop = snapshot.panes.get(pane.dataset.ssTabPanel as string) ?? 0;
            });
        };
        apply();
        // 帧要排在面板所属的窗口上：独立设置窗口模式下主窗口被挡住时它的帧会停，
        // 排到主窗口上这一帧就一直不跑
        const view = root.ownerDocument.defaultView;
        if (!view || typeof view.requestAnimationFrame !== "function") {
            return;
        }
        if (this.scrollFrame !== undefined) {
            this.scrollFrameView?.cancelAnimationFrame(this.scrollFrame);
        }
        this.scrollFrameView = view;
        this.scrollFrame = view.requestAnimationFrame(() => {
            this.scrollFrame = undefined;
            this.scrollFrameView = undefined;
            if (root.isConnected) {
                apply();
            }
        });
    }

    /**
     * 收起移动端页签栏之前，把它此刻的真实高度写进 `--ss-tabbar-height`。
     *
     * 这条的高度由内容撑出来（`auto`），`auto → 0` 没法过渡；量成像素值当起点之后，
     * CSS 里那条 `height: var(--ss-tabbar-height, auto)` 就能从它平滑收到 0。
     * 桌面端没有这条页签栏，`querySelector` 直接取不到、什么都不做。
     *
     * 变量还在时不再重量：收起 / 展开的过渡途中量到的是动画中间的高度，
     * 拿它当起点会把下一次展开收到一半就停住。等展开结束（`releaseTabBarHeight`）再删。
     */
    private lockTabBarHeight(root: HTMLElement): void {
        const bar = root.querySelector<HTMLElement>(".layout-tab-bar");
        if (!bar || bar.style.getPropertyValue(TABBAR_HEIGHT_VAR)) {
            return;
        }
        // 正常状态下 offsetHeight 就是自然高度；已经在收起途中（高度 0）时退回 scrollHeight，
        // 它量的是内容高度、不受当前动画高度影响。量不到（0）就不写，CSS 退回 auto。
        const height = bar.offsetHeight || bar.scrollHeight;
        if (height > 0) {
            bar.style.setProperty(TABBAR_HEIGHT_VAR, `${height}px`);
            // 强制一次回流：自定义属性必须和后面的类分两次样式计算落地，否则浏览器只看到
            // 「auto → 0」——起点不可过渡，收起会直接跳过去。读一次 offsetHeight 就分开了。
            void bar.offsetHeight;
        }
    }

    /**
     * 展开过渡结束之后，删掉那个起点高度，让页签栏的高度回到 `auto`。
     *
     * 留着它也能用（它就是当时的自然高度），但方向变了、字号变了、页签折行了，
     * 这个像素值就成了死数 —— 过渡一完就交还给内容自己算。
     */
    private releaseTabBarHeight(root: HTMLElement): void {
        if (this.tabBarTimer !== undefined) {
            window.clearTimeout(this.tabBarTimer);
            this.tabBarTimer = undefined;
        }
        const bar = root.querySelector<HTMLElement>(".layout-tab-bar");
        if (!bar) {
            return;
        }
        this.tabBarTimer = window.setTimeout(() => {
            this.tabBarTimer = undefined;
            bar.style.removeProperty(TABBAR_HEIGHT_VAR);
        }, TABBAR_ANIM_MS);
    }

    /** 收掉搜索留下的东西：快捷键监听、补帧与状态；幂等，面板关闭与重新打开都会走这里。 */
    dispose(): void {
        this.releaseSearchKeys();
        if (this.scrollFrame !== undefined) {
            this.scrollFrameView?.cancelAnimationFrame(this.scrollFrame);
            this.scrollFrame = undefined;
            this.scrollFrameView = undefined;
        }
        if (this.tabBarTimer !== undefined) {
            window.clearTimeout(this.tabBarTimer);
            this.tabBarTimer = undefined;
        }
        this.active = false;
        this.searchText = "";
        this.searchSnapshot = undefined;
    }
}
