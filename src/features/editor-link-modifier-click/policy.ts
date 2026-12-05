/**
 * 编辑态链接需要修饰键才跳转：判定部分，纯逻辑。
 *
 * 宿主在正文的 click 里自己认链接：`span[data-type="a"][data-href]`（网页链接，
 * 含 `siyuan://blocks/` 块链接）和 `span[data-type~="block-ref"][data-id]`（块引用）。
 * 只要没有选中文字，单击就跳转。本功能把这些点击分成两类：
 *
 * - 按着 Ctrl / Cmd 的点击放行，跳转（连同在哪个页签打开）仍由宿主决定；
 *   Alt + 点击（右侧分屏打开）与 Shift + 点击（下分屏打开）是宿主自己的快捷键，同样放行；
 * - 没按修饰键的真实点击拦下：事件不再传到正文的 click 处理，光标留在链接文字里。
 *
 * 不拦的四类：程序补发的 click（`detail` 为 0，别的功能确认跳转后会让宿主重放一次点击，
 * 不能被这里吃掉）、选中了文字的点击（宿主本来就不跳）、可编辑正文以外的链接
 * （只读文档、预览模式、嵌入块、数据库，没有编辑态误触的问题）、正文里的只读区域。
 */
/** 正文里会被宿主接管跳转的两类元素。 */
export const LINK_SELECTOR = "[data-type~='a'][data-href], [data-type~='block-ref'][data-id]";

/** 正文里的只读区域：嵌入块、数据库（属性视图）。它们里面的链接照常单击跳转。 */
export const READONLY_REGION_SELECTOR = ".protyle-wysiwyg__embed, [data-type='NodeAttributeView']";

export interface LinkClickSample {
    /** 这次点击按着 Ctrl / Cmd / Alt / Shift 中的任意一个。 */
    modifier: boolean;
    /** 点在可编辑正文里、且不在只读区域；只读文档、预览模式都算 false。 */
    inEditableEditor: boolean;
    /** 当前没有选中文字。 */
    selectionEmpty: boolean;
    /** 鼠标真实点的（`detail` ≥ 1）；程序补发的 click 为 0。 */
    realClick: boolean;
}

export const shouldBlockLinkClick = (sample: LinkClickSample): boolean =>
    sample.realClick && !sample.modifier && sample.inEditableEditor && sample.selectionEmpty;

/**
 * 不分平台，Ctrl 与 Cmd 都认：Windows 上按着 Win 键点击时宿主按普通点击处理，无害。
 * Alt 与 Shift 也放行：宿主自己拿它们当「右侧分屏 / 下分屏打开」的快捷键，拦下来就废了。
 */
export const hasLinkModifier = (event: Pick<MouseEvent, "altKey" | "ctrlKey" | "metaKey" | "shiftKey">): boolean =>
    event.ctrlKey || event.metaKey || event.altKey || event.shiftKey;
