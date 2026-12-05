/**
 * 设置面板里「行与页」的标记。
 *
 * 面板的行是先用 HTML 字符串拼出来、再一次写进 DOM 的，所以标记分两层：
 * - 拼行层：往行 HTML 串上打类名与私有属性（这一行属于哪个功能、是不是「不可用」条目、
 *   是不是整页最后一行）。只认带 `config-item` 整词的 class 属性，行内部的元素不会被碰到；
 * - DOM 层：按功能给一页里的行分组、重算「这一页最后一行」与「功能内最后一个子行」。
 *   显隐一变（搜索过滤、不可用条目露出、折叠）这两处标记就要重算，分割线与层级引导线的
 *   收尾都靠它们。
 *
 * 这里不持有面板状态，`setting-dialog.ts` 与 `src/core/panel/` 下的几个子模块共用。
 */
import {
    CHILD_CLASS,
    COLLAPSED_CHILD_CLASS,
    escapeHtml,
    LAST_CHILD_CLASS,
    PANEL_CLASS,
} from "../ui";

/**
 * 每个控件用「功能 id + 字段 key」复合标识，避免不同功能重名时互相串台。
 *
 * 分隔符必须是可打印字符：这里最终会写进 HTML 属性，
 * 而 HTML 解析器会把属性里的 U+0000 换成 U+FFFD（实测会变成 65533），
 * 于是 id 永远匹配不上、草稿也永远查不到——这正是此前「保存后依旧是默认值」的根因。
 * 功能 id 只允许小写字母/数字/连字符，字段 key 只允许字母/数字/下划线，
 * 因此 "::" 不会与任何一侧冲突。用 indexOf 取第一个分隔符，
 * 即使 key 里含 "::" 也能正确切分。
 */
const BIND_SEPARATOR = "::";
export const bindKey = (featureId: string, key: string): string => `${featureId}${BIND_SEPARATOR}${key}`;
export const parseBindKey = (value: string): [string, string] => {
    const index = value.indexOf(BIND_SEPARATOR);
    return index < 0 ?
        [value, ""] :
        [value.slice(0, index), value.slice(index + BIND_SEPARATOR.length)];
};

/** 「这一页最后一行」的标记类名：去掉它多余的下分割线。 */
export const LAST_ROW_CLASS = "config-item--last-visible";

/** 行上的面板私有元数据：这一行属于哪个功能。搜索按它显隐整个功能。 */
export const ROW_FEATURE_ATTR = "data-ss-feature";

/** 行上的面板私有元数据：这一行属于「不可用」条目。显隐、灰显与搜索都按它认。 */
export const UNAVAILABLE_ATTR = "data-ss-unavailable";

/** 不可用条目的行类名：整块灰显、不可操作。 */
export const UNAVAILABLE_CLASS = `${PANEL_CLASS}__unavailable`;

/** 被外部插件接管的功能行类名：标题、说明与黄色提示正常显示，仅控件禁用变灰。 */
export const TAKEN_OVER_CLASS = `${PANEL_CLASS}__taken-over`;

/** 外部接管 / 修改提示行的私有属性标记。 */
export const EXTERNAL_NOTICE_ATTR = "data-ss-external-notice";

/**
 * 搜索结果里「不可用」那一组的页签 id。
 *
 * 它不是一个功能分类：只在搜索时出现，把各分类里不可用的功能汇总到结果最底部，
 * 与现有的分类分组同一套做法（分组标题 + 该组的行）。平时整页收起。
 */
export const UNAVAILABLE_PANE_ID = "__unavailable";

/** 「显示不可用的设置」打开时挂在面板根上的状态类（面板此刻的显示模式，测试与调试都认它）。 */
export const SHOW_UNAVAILABLE_CLASS = `${PANEL_CLASS}--show-unavailable`;

/**
 * 判断一份 class 属性是不是「一个行」的：行带 `config-item` 这个整词。
 *
 * 说明块这类行内部还有自己的元素与 class（段落是 `b3-label__text`、
 * 数字行是 `config-item__number`），照着别的词下手会改到行内部去。
 */
const isRowClass = (classes: string): boolean => classes.split(/\s+/).includes("config-item");

/**
 * 给一段行 HTML 里最后一行打上「不可见最后一行」标记。
 *
 * 一个页签是一张 `.config-items` 卡片，但它的行要跨功能拼出来，
 * CSS 的 :last-child 只能看见 DOM 里的最后一个元素，所以由这里显式标记。
 * 认的是最后一份带 `config-item` 这个整词的 class 属性：说明块这类行内部还有自己的元素与
 * class（段落是 `b3-label__text`），照着最后一个 class 属性下手会标记到段落的头上。
 */
export const markLastRow = (rowsHtml: string): string => {
    const pattern = /class="([^"]*)"/g;
    let index = -1;
    let match = pattern.exec(rowsHtml);
    while (match) {
        const tokens = match[1].split(/\s+/);
        if (tokens.includes("config-item") && !tokens.includes("fn__none") && !tokens.includes(COLLAPSED_CHILD_CLASS)) {
            index = match.index;
        }
        match = pattern.exec(rowsHtml);
    }
    if (index < 0) {
        return rowsHtml;
    }
    const head = rowsHtml.slice(0, index + 'class="'.length);
    const tail = rowsHtml.slice(index + 'class="'.length);
    return `${head}${LAST_ROW_CLASS} ${tail}`;
};

/**
 * 给一个功能的全部行打上「这一行属于哪个功能」的元数据。
 *
 * 搜索要把「分类 / 功能 / 字段」和 DOM 行对应起来：字段本来就能从 `data-ss-row`
 * （`功能 id::字段 key`）读出来，功能却只在行与行之间隐含 —— 于是这里在拼行时补上。
 * 做法与 `markLastRow()` 一致：只认带 `config-item` 整词的 class 属性，
 * 不会标记到行内部那块文案上，也不依赖任何行构造器的参数（新行类型自动带上）。
 */
export const tagRows = (rowsHtml: string, featureId: string): string =>
    rowsHtml.replace(
        /class="([^"]*)"/g,
        (whole: string, classes: string) =>
            isRowClass(classes) ? `${whole} ${ROW_FEATURE_ATTR}="${escapeHtml(featureId)}"` : whole,
    );

/**
 * 把一段行 HTML 里的每一行都标成「不可用」：加类名（灰显）与元数据（显隐、搜索都按它认）。
 *
 * 与 `tagRows()` 同一套做法：只认带 `config-item` 整词的 class 属性，
 * 所以说明块内部的段落不会被一起标记。属性必须加在整个 `class="…"` 之后，
 * 加在引号里会把类名拼坏。
 */
export const markUnavailableRows = (rowsHtml: string, hidden = false): string =>
    rowsHtml.replace(
        /class="([^"]*)"/g,
        (whole: string, classes: string) =>
            isRowClass(classes) ?
                `${
                    whole.replace(classes, `${hidden ? "fn__none " : ""}${UNAVAILABLE_CLASS} ${classes}`)
                } ${UNAVAILABLE_ATTR}="1"` :
                whole,
    );

/** 把一段行 HTML 里的每一行打上「已被外部接管」的类名（仅用于样式区分，不做整行半透明）。 */
export const markTakenOverRows = (rowsHtml: string): string =>
    rowsHtml.replace(
        /class="([^"]*)"/g,
        (whole: string, classes: string) =>
            isRowClass(classes) ? whole.replace(classes, `${TAKEN_OVER_CLASS} ${classes}`) : whole,
    );

/** 把一段子行 HTML 标记为初始折叠态（不碰行内部子元素）。 */
export const markCollapsedChildRows = (rowsHtml: string): string =>
    rowsHtml.replace(
        /class="([^"]*)"/g,
        (whole: string, classes: string) =>
            isRowClass(classes) ? whole.replace(classes, `${COLLAPSED_CHILD_CLASS} ${classes}`) : whole,
    );

/**
 * 一页里的行按功能分组的结果，按 pane 元素缓存。
 *
 * 搜索期间行只改变显隐、不增删，分组结果可以按 pane 缓存；面板重绘会换掉整块
 * innerHTML，pane 变成新对象后旧缓存自然失效，不需要手工清理。行被就地增删过
 * （外部提示行动态写入、主行被改写成可折叠结构）时由调用方 `delete(pane)` 丢掉那一份。
 */
export const featureRowsCache = new WeakMap<HTMLElement, Map<string, HTMLElement[]>>();

/** 按功能 id 把一页里的行分组：显隐、收尾标记与高亮都按「一个功能」为单位处理。 */
export const rowsByFeature = (pane: HTMLElement): Map<string, HTMLElement[]> => {
    const cached = featureRowsCache.get(pane);
    if (cached) {
        return cached;
    }
    const features = new Map<string, HTMLElement[]>();
    pane.querySelectorAll<HTMLElement>(".config-item").forEach((row) => {
        const id = row.dataset.ssFeature;
        if (!id) {
            return;
        }
        const rows = features.get(id);
        if (rows) {
            rows.push(row);
            return;
        }
        features.set(id, [row]);
    });
    featureRowsCache.set(pane, features);
    return features;
};

/**
 * 重新算出这一页里可见行的最后一行。
 *
 * 过滤后行会整块消失，渲染时打的 `config-item--last-visible` 就不一定还落在最后一个可见行上；
 * 这一页的下分割线、层级引导线的收尾都靠它，所以每次显隐变化后重算一遍。
 */
export const refreshLastRow = (pane: HTMLElement): void => {
    // 整页同时只有一行带这个标记（渲染时打一个，之后每次重算都先摘掉再打），
    // 所以摘标记只需要动那一行，不必把全部行扫一遍。
    pane.querySelector<HTMLElement>(`.${LAST_ROW_CLASS}`)?.classList.remove(LAST_ROW_CLASS);
    const rows = pane.querySelectorAll<HTMLElement>(`.config-item:not(.fn__none):not(.${COLLAPSED_CHILD_CLASS})`);
    rows[rows.length - 1]?.classList.add(LAST_ROW_CLASS);
};

/**
 * 重新算出每个功能里「最后一个子行」的收尾标记。
 *
 * 层级引导线在那个子行上画成 └。过滤只整块显隐功能，渲染时打的标记本来就还落在它的
 * 最后一个子行上；这里仍按同一套规则重算一遍，搜索与恢复走的是同一条路径，
 * 将来若出现「单独藏起某一行」的用法也不会漏。
 */
export const refreshChildMarks = (features: Map<string, HTMLElement[]>): void => {
    features.forEach((rows) => {
        let last: HTMLElement | undefined;
        rows.forEach((row) => {
            if (!row.classList.contains(CHILD_CLASS)) {
                return;
            }
            // 每个功能里同样只有一行带收尾标记：只摘那一行，不给全部子行各写一次
            if (row.classList.contains(LAST_CHILD_CLASS)) {
                row.classList.remove(LAST_CHILD_CLASS);
            }
            if (!row.classList.contains("fn__none") && !row.classList.contains(COLLAPSED_CHILD_CLASS)) {
                last = row;
            }
        });
        last?.classList.add(LAST_CHILD_CLASS);
    });
};
