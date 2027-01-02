/**
 * `siyuan` 模块的测试替身。
 *
 * npm 上的 `siyuan` 只有类型声明，运行时由宿主注入，所以单元测试里必须整块替换。
 * 测试想要改变宿主行为时，改这里导出的 `mockState`（前端类型、内核响应、对话框结构、
 * confirm 的答案），而不是去 mock 被测模块内部的私有状态。
 */
import {vi} from "vitest";

/** 宿主 `confirm()` 的一次调用记录。 */
export interface ConfirmCall {
    title: string;
    text: string;
    /** 调用方点的是「确定」还是「取消」。 */
    accepted: boolean;
}

/** `showMessage()` 的一次调用记录。 */
export interface MessageCall {
    text: string;
    timeout?: number;
    type?: string;
}

/**
 * 思源桌面程序的 UA：`app/electron` 拼出来的那条，带 `Electron` 标识。
 *
 * 判「是不是 Electron 外壳」只能看它，所以默认取这条 —— 与默认的 `frontend: "desktop"` 一致。
 */
export const electronDesktopUserAgent =
    "SiYuan/3.8.7 https://b3log.org/siyuan Electron Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";

/**
 * 移动端 App 在平板上开着「桌面模式」的 UA：同一个 App，加载的却是桌面端构建。
 *
 * 它同样以 `SiYuan/` 开头、同样没有 Electron 标识，`getFrontend()` 与桌面程序给不出区别。
 */
export const mobileAppUserAgent =
    "SiYuan/3.8.7 https://b3log.org/siyuan Mozilla/5.0 (Linux; Android 14; SM-X910) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";

/** 浏览器里打开思源的 UA：没有 `SiYuan/` 前缀，也没有 Electron。 */
export const browserUserAgent =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";

/**
 * 全部可驱动的宿主状态。
 *
 * 每个测试开始前由 `tests/setup.ts` 复位，测试里只改自己关心的字段。
 */
export const mockState = {
    /** `getFrontend()` 的返回值：desktop / desktop-window / mobile / browser-mobile。 */
    frontend: "desktop",
    /** `navigator.userAgent`：默认是桌面程序，移动端 App / 浏览器按场景换掉。 */
    userAgent: electronDesktopUserAgent,
    /** `confirm()` 统一按「确定」处理，改成 false 就走取消分支。 */
    confirmAnswer: true,
    confirms: [] as ConfirmCall[],
    /** `confirm()` 每一次收到的归一化参数（对象参数与位置参数都归到同一种形状），供断言选项。 */
    confirmOptions: [] as Record<string, unknown>[],
    /**
     * 宿主 `openMobileSheetDialog()` 收到的每一次入参，供断言「弹窗有没有走底部抽屉这条路」。
     */
    sheetDialogs: [] as Record<string, unknown>[],
    /** 当前尚未销毁的宿主 `Dialog` 实例（含移动端 `openMobileSheetDialog` 创建的面板抽屉）。 */
    dialogs: [] as Dialog[],
    messages: [] as MessageCall[],
    /** 宿主 `Setting.open()` 建出来的对话框实例，供断言「面板有没有打开」。 */
    settings: [] as Setting[],
    /** `Setting.open()` 收到的标题，供断言「面板标题用的是哪个名字」。 */
    settingTitles: [] as (string | undefined)[],
    /** 让 `Setting.open()` 抛错，用于验证面板清理状态。 */
    settingOpenError: null as Error | null,
    /** 让 `Setting.open()` 不建对话框（结构异常的宿主版本）。 */
    settingDialogMissing: false,
    /** 让 `Setting.open()` 建一个没有 `.b3-dialog__body` 的对话框。 */
    settingBodyMissing: false,
    /** 让正文区里没有 `.b3-dialog__content` / `.b3-dialog__action`（结构不同的宿主版本）。 */
    settingRegionsMissing: false,
    /** 让 `Setting.open()` 建一个「独立设置窗口」形态的对话框。 */
    settingAsWindow: false,
    /** 独立窗口模式：`Setting.open()` 不当场建对话框，等测试调用 `Setting.releaseDialog()`。 */
    settingWindowPending: false,
    /** 独立窗口模式：把对话框建在另一份文档里（模拟 Electron 独立设置窗口的 `ownerDocument`）。 */
    settingWindowDocument: null as Document | null,
    /** 让 `showMessage()` 抛错，用于验证「提示本身失败也不影响主流程」。 */
    showMessageError: null as Error | null,
    /** `fetchSyncPost()` 的固定响应；给函数时按入参决定。 */
    fetchSyncPost: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({code: 0, data: []})),
    /** `fetchPost()` 的固定响应。 */
    fetchPost: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({code: 0, data: null})),
    /** `setEditorFontSize()` 的每次调用（宿主导出的字号设置函数）。 */
    fontSizes: [] as {fontSize: number; options?: {notify?: boolean;};}[],
};

/**
 * 收掉测试遗留的面板实例。
 *
 * 宿主的 `Setting` 在关闭时才触发 `destroyCallback`，面板的核心清理（定时器、
 * 静默期补写）都在那里；测试直接把实例丢掉，就等于留了一个还在轮询的定时器。
 * `tests/setup.ts` 在每个测试后调用一次，模拟宿主机收掉所有还开着的对话框。
 */
export const closeOpenSettings = (): void => {
    const open = mockState.settings.filter((setting) => setting.dialog !== undefined || setting.pendingWindow);
    mockState.settings = [];
    open.forEach((setting) => {
        try {
            setting.close();
        } catch (error) {
            // 测试可能已经把宿主的依赖替身卸掉了；收尾失败不该污染测试结果。
            void error;
        }
    });
    const openDialogs = mockState.dialogs.filter((dialog) => !dialog.destroyed);
    mockState.dialogs = [];
    openDialogs.forEach((dialog) => {
        try {
            dialog.destroy();
        } catch (error) {
            void error;
        }
    });
};

/** 复位所有宿主状态；`tests/setup.ts` 在每个测试前调用。 */
export const resetMockState = (): void => {
    mockState.frontend = "desktop";
    mockState.userAgent = electronDesktopUserAgent;
    mockState.confirmAnswer = true;
    mockState.confirms = [];
    mockState.confirmOptions = [];
    mockState.sheetDialogs = [];
    mockState.dialogs = [];
    mockState.messages = [];
    mockState.settings = [];
    mockState.settingTitles = [];
    mockState.settingOpenError = null;
    mockState.settingDialogMissing = false;
    mockState.settingBodyMissing = false;
    mockState.settingRegionsMissing = false;
    mockState.settingAsWindow = false;
    mockState.settingWindowPending = false;
    mockState.settingWindowDocument = null;
    mockState.showMessageError = null;
    mockState.fetchSyncPost.mockReset();
    mockState.fetchSyncPost.mockResolvedValue({code: 0, data: []});
    mockState.fetchPost.mockReset();
    mockState.fetchPost.mockResolvedValue({code: 0, data: null});
    mockState.fontSizes = [];
};

/**
 * 造一段与宿主一致的对话框标记。
 *
 * 宿主的 `Dialog.element` 是一个外层 `<div>`，`.b3-dialog` 是它的子元素
 * （`windowDialog.ts` 就是靠 `element.querySelector(".b3-dialog")` 挂窗口类的），
 * 所以这里也分成外层容器与内层 `.b3-dialog`，别把两者合并成一个。
 */
export const dialogMarkup = (
    options: {asWindow?: boolean; withBody?: boolean; withRegions?: boolean;} = {},
): string => {
    const regions = options.withRegions === false ? "" : `<div class="b3-dialog__content"></div>
        <div class="b3-dialog__action fn__none"></div>`;
    const body = options.withBody === false ? "" : `<div class="b3-dialog__body">${regions}</div>`;
    return `<div class="b3-dialog${options.asWindow ? " b3-dialog--window" : ""}">
        <div class="b3-dialog__container">
            <div class="b3-dialog__header"></div>
            ${body}
        </div>
    </div>`;
};

/** 宿主的对话框对象：中心逻辑只用它的 `element`。 */
export class Dialog {
    element: HTMLElement;
    destroyed = false;
    private readonly destroyCallback?: () => void;

    constructor(options: {content?: string; destroyCallback?: () => void;} = {}) {
        this.destroyCallback = options.destroyCallback;
        const wrapper = document.createElement("div");
        wrapper.innerHTML = dialogMarkup();
        this.element = wrapper;
        if (options.content) {
            if (options.content.includes("b3-dialog__content")) {
                const body = this.element.querySelector(".b3-dialog__body");
                if (body) {
                    body.innerHTML = options.content;
                }
            } else {
                const content = this.element.querySelector(".b3-dialog__content");
                if (content) {
                    content.innerHTML = options.content;
                }
            }
        }
        document.body.append(this.element);
        mockState.dialogs.push(this);
    }

    destroy(): void {
        if (this.destroyed) {
            return;
        }
        this.destroyed = true;
        this.element.remove();
        this.destroyCallback?.();
    }
}

/** 宿主的 `Setting`：`open()` 建对话框，`close()` 收掉并触发 `destroyCallback`。 */
export class Setting {
    dialog?: Dialog;
    closed = false;
    destroyCallback?: () => void;
    /** 构造参数 `openInWindow`：面板有没有请宿主把设置开到独立窗口里。 */
    openInWindow = false;
    /**
     * 独立窗口模式下「已请求开窗、对话框还没建出来」的那一段。
     *
     * 它与 `dialog === undefined` 不是一回事：宿主建不出对话框时面板会当场放弃，
     * 而这个状态下面板还在等窗口，测试收尾必须把它也收掉（否则留下一个轮询定时器）。
     */
    pendingWindow = false;

    constructor(options: {destroyCallback?: () => void; openInWindow?: boolean;} = {}) {
        this.destroyCallback = options.destroyCallback;
        this.openInWindow = options.openInWindow === true;
        mockState.settings.push(this);
    }

    open(title?: string): void {
        mockState.settingTitles.push(title);
        if (mockState.settingOpenError) {
            throw mockState.settingOpenError;
        }
        if (mockState.settingWindowPending) {
            this.pendingWindow = true;
            return;
        }
        if (mockState.settingDialogMissing) {
            return;
        }
        this.createDialog();
    }

    /** 模拟独立设置窗口那边把对话框建出来（`open()` 之后由测试调用）。 */
    releaseDialog(): void {
        this.pendingWindow = false;
        this.createDialog();
    }

    close(): void {
        this.closed = true;
        this.pendingWindow = false;
        this.dialog?.element.remove();
        this.dialog = undefined as unknown as Dialog | undefined;
        this.destroyCallback?.();
    }

    private createDialog(): void {
        const ownerDoc = mockState.settingWindowDocument ?? document;
        const wrapper = ownerDoc.createElement("div");
        wrapper.innerHTML = dialogMarkup({
            asWindow: mockState.settingAsWindow,
            withBody: !mockState.settingBodyMissing,
            withRegions: !mockState.settingRegionsMissing,
        });
        ownerDoc.body.append(wrapper);
        this.dialog = {element: wrapper} as unknown as Dialog;
    }
}

/** 宿主的菜单对象：只提供核心用到的 `addItem` / `open`。 */
export class Menu {
    items: {label: string; click?: () => void;}[] = [];

    addItem(options: {label: string; click?: () => void;}): void {
        this.items.push(options);
    }

    open(): void {}
}

/** 插件基类：核心只把它当类型用，这里给一个能实例化的最小实现。 */
export class Plugin {
    name = "some-settings-siyuan";
    displayName = "some settings";
    i18n: Record<string, string> = {};
    eventBus = {on: vi.fn(), off: vi.fn(), emit: vi.fn()};
    protyleSlash: unknown[] = [];

    constructor(options: Record<string, unknown> = {}) {
        Object.assign(this, options);
    }

    loadData = vi.fn(async () => "");
    saveData = vi.fn(async () => ({code: 0}));
    removeData = vi.fn(async () => ({code: 0}));
    addTopBar = vi.fn();
    removeTopBar = vi.fn();
    addCommand = vi.fn();
    addIcons = vi.fn();
    addStatusBar = vi.fn();
    addDock = vi.fn();
    removeDock = vi.fn();
    addTab = vi.fn();
}

/** 当前前端；`frontend.ts` 与 `ui.ts` 都从这里取值。 */
export const getFrontend = (): string => mockState.frontend;

/** 宿主的提示条。 */
export const showMessage = (text: string, timeout?: number, type?: string): void => {
    if (mockState.showMessageError) {
        throw mockState.showMessageError;
    }
    mockState.messages.push({text, timeout, type});
};

/**
 * 宿主的确认框；按 `mockState.confirmAnswer` 决定回调哪一个。
 *
 * 两种调用形态都收：思源 3.9.0-rc.1 起的对象参数（`mobileSheet` 在里面）与旧的位置参数，
 * 记录成同一种 `ConfirmCall`，断言不必关心功能走的是哪一种。
 */
export const confirm = (
    title: string | ConfirmOptions,
    text?: string,
    yes?: () => void,
    no?: () => void,
): void => {
    const options = typeof title === "object" && title !== null ?
        title :
        {title: String(title), text: text ?? "", confirm: yes, cancel: no};
    const accepted = mockState.confirmAnswer;
    mockState.confirms.push({title: options.title, text: options.text, accepted});
    mockState.confirmOptions.push({...options});
    if (accepted) {
        options.confirm?.();
        return;
    }
    options.cancel?.();
};

/** 确认框对象参数里替身用到的字段（文案与两个回调）。 */
interface ConfirmOptions {
    title: string;
    text: string;
    confirm?: () => void;
    cancel?: () => void;
}

/**
 * 宿主的 `openMobileSheetDialog()`：记录入参后建对话框。
 *
 * `ctor` 留给局部替身注入自己派生的 `Dialog`（宿主内部也是「抽屉路径里 new 一个对话框类」，
 * 文件内 `vi.mock` 换掉 `Dialog` 时得把它传进来，否则替身会绕开那层派生类）。
 * 移动端照宿主的做法在最外层加上抽屉类名，断言据此认出「这次走的是抽屉」。
 */
export const openMobileSheetDialog = (options: Record<string, unknown>, ctor: typeof Dialog = Dialog): Dialog => {
    mockState.sheetDialogs.push(options);
    const dialog = new ctor(options);
    if (mockState.frontend === "mobile" || mockState.frontend === "browser-mobile") {
        dialog.element.classList.add("mobile-bottom-sheet-dialog");
    }
    return dialog;
};

/** 宿主的单输入框弹窗替身（`@wmy2981/plugin-settings-panel-siyuan` 运行期会导入它）。 */
export const openInputDialog = (options: Record<string, unknown> = {}): Dialog => new Dialog(options);

/** 内核同步请求；响应由 `mockState.fetchSyncPost` 决定。 */
export const fetchSyncPost = (...args: unknown[]): Promise<unknown> => mockState.fetchSyncPost(...args);

/** 内核异步请求。 */
export const fetchPost = (...args: unknown[]): Promise<unknown> => mockState.fetchPost(...args);

/** 宿主导出的字号设置函数；照宿主的做法改内存里的字号，方便断言。 */
export const setEditorFontSize = (fontSize: number, options?: {notify?: boolean;}): number => {
    mockState.fontSizes.push({fontSize, options});
    if (window.siyuan?.config?.editor) {
        window.siyuan.config.editor.fontSize = fontSize;
    }
    return fontSize;
};

/** 编辑器列表；核心不碰它，但功能模块在 import 阶段会引用。 */
export const getAllEditor = (): unknown[] => [];

/** 打开页签。 */
export const openTab = vi.fn();

/** 移动端按 id 打开文件。 */
export const openMobileFileById = vi.fn();

/** 平台判断工具；核心不用，功能模块在 import 阶段会引用。 */
export const platformUtils = {
    isDesktop: (): boolean => mockState.frontend === "desktop" || mockState.frontend === "desktop-window",
    isMobile: (): boolean => mockState.frontend === "mobile" || mockState.frontend === "browser-mobile",
    isBrowser: (): boolean => mockState.frontend === "browser-mobile",
};
