/**
 * 设置面板的布局模式。
 *
 * - `tabs`（默认）：分类各占一个页签，桌面端左侧一列、移动端顶部一条；
 * - `flat`：不分页签，全部功能按分类顺序平铺在一列里，分类名作为分组小标题 ——
 *   与搜索结果的排布同构，只是不过滤。
 *
 * 模式是模块级标记，开关是「插件自身」页签的 `settings-panel-layout` 功能：
 * 挂载即扁平化、卸载即退回多页签（与 `core/search.ts` 的搜索标记同一套做法）。
 * 面板在渲染时读它，并订阅它的变化 —— 用户改完当场按新布局重排，不必重开面板。
 */
import {createLogger} from "./log";

const log = createLogger("core.panel");

/** 面板布局：多页签（默认）或扁平化。 */
export type PanelLayoutMode = "tabs" | "flat";

/** 当前布局模式；没有功能挂载时是默认的多页签。 */
let mode: PanelLayoutMode = "tabs";

const listeners = new Set<() => void>();

/** 读取当前布局模式。 */
export const panelLayoutMode = (): PanelLayoutMode => mode;

/** 面板此刻是不是扁平化布局（渲染与搜索都按它决定要不要页签）。 */
export const isFlatLayout = (): boolean => mode === "flat";

/** 切换布局模式并通知面板（只在值真的变化时通知）。 */
export const setPanelLayoutMode = (next: PanelLayoutMode): void => {
    if (mode === next) {
        return;
    }
    mode = next;
    log.info("panel layout mode updated", {mode});
    listeners.forEach((listener) => listener());
};

/** 订阅布局模式变化，返回退订函数。 */
export const subscribePanelLayoutMode = (listener: () => void): () => void => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};
