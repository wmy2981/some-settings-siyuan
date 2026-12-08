/**
 * `core/frontend.ts`：前端二元判别、功能的前端适用范围、移动端打开面板时的
 * 输入框聚焦拦截。
 */
import {
    describe,
    expect,
    it,
} from "vitest";
import {
    currentFrontend,
    currentFrontends,
    isMobile,
    supportsCurrentFrontend,
    withoutMobileInputFocus,
} from "../../src/core/frontend";
import type {FeatureDefinition} from "../../src/core/types";
import {
    browserUserAgent,
    mobileAppUserAgent,
    mockState,
} from "../mocks/siyuan";

const definitionWith = (frontends?: FeatureDefinition["frontends"]): FeatureDefinition => ({
    id: "demo",
    category: ["editor"],
    name: "demo.name",
    enabled: true,
    settings: [],
    frontends,
});

describe("currentFrontend", () => {
    it("desktop and desktop window both count as desktop", () => {
        mockState.frontend = "desktop";
        expect(currentFrontend()).toBe("desktop");
        mockState.frontend = "desktop-window";
        expect(currentFrontend()).toBe("desktop");
    });

    it("mobile and browser-mobile both count as mobile", () => {
        mockState.frontend = "mobile";
        expect(currentFrontend()).toBe("mobile");
        mockState.frontend = "browser-mobile";
        expect(currentFrontend()).toBe("mobile");
    });

    it("an unknown frontend is treated as desktop", () => {
        mockState.frontend = "tablet";
        expect(currentFrontend()).toBe("desktop");
    });

    it("isMobile agrees with currentFrontend", () => {
        mockState.frontend = "mobile";
        expect(isMobile()).toBe(true);
        mockState.frontend = "desktop";
        expect(isMobile()).toBe(false);
    });
});

describe("currentFrontends", () => {
    it("the Electron desktop app satisfies desktop and its subset electron-desktop", () => {
        mockState.frontend = "desktop";
        expect(currentFrontends()).toEqual(["desktop", "electron-desktop"]);
        // 独立窗口也是同一个 Electron 程序
        mockState.frontend = "desktop-window";
        expect(currentFrontends()).toEqual(["desktop", "electron-desktop"]);
    });

    it("a desktop opened in a browser is desktop only", () => {
        mockState.frontend = "browser-desktop";
        mockState.userAgent = browserUserAgent;
        expect(currentFrontends()).toEqual(["desktop"]);
    });

    it("mobile is mobile only, never electron-desktop", () => {
        mockState.frontend = "mobile";
        mockState.userAgent = mobileAppUserAgent;
        expect(currentFrontends()).toEqual(["mobile"]);
        mockState.frontend = "browser-mobile";
        mockState.userAgent = browserUserAgent;
        expect(currentFrontends()).toEqual(["mobile"]);
    });

    it("a tablet mobile app in desktop mode is desktop only", () => {
        // 平板上的移动端 App 开着「桌面模式」时加载的是桌面端构建：UA 同样以 SiYuan/ 开头，
        // 又没有 Electron 的标题栏，`getFrontend()` 与桌面程序给不出区别 —— 但它不是桌面程序
        mockState.userAgent = mobileAppUserAgent;
        mockState.frontend = "desktop-window";
        expect(currentFrontends()).toEqual(["desktop"]);
        mockState.frontend = "desktop";
        expect(currentFrontends()).toEqual(["desktop"]);
    });
});

describe("supportsCurrentFrontend", () => {
    it("both frontends work when frontends is not declared", () => {
        mockState.frontend = "mobile";
        expect(supportsCurrentFrontend(definitionWith())).toBe(true);
        mockState.frontend = "desktop";
        expect(supportsCurrentFrontend(definitionWith())).toBe(true);
    });

    it("an explicitly empty array applies to neither frontend", () => {
        // 用户级补丁用 [] 把一个功能在自己的机器上彻底关掉，所以它和「不写」不是一回事
        mockState.frontend = "desktop";
        expect(supportsCurrentFrontend(definitionWith([]))).toBe(false);
        mockState.frontend = "mobile";
        expect(supportsCurrentFrontend(definitionWith([]))).toBe(false);
    });

    it("applies when only the current frontend is listed", () => {
        mockState.frontend = "browser-mobile";
        expect(supportsCurrentFrontend(definitionWith(["mobile"]))).toBe(true);
        expect(supportsCurrentFrontend(definitionWith(["desktop"]))).toBe(false);
    });

    it("electron-desktop applies only inside the Electron desktop app", () => {
        mockState.frontend = "desktop";
        expect(supportsCurrentFrontend(definitionWith(["electron-desktop"]))).toBe(true);
        mockState.frontend = "desktop-window";
        expect(supportsCurrentFrontend(definitionWith(["electron-desktop"]))).toBe(true);
        // 浏览器里打开的桌面端不算
        mockState.userAgent = browserUserAgent;
        mockState.frontend = "browser-desktop";
        expect(supportsCurrentFrontend(definitionWith(["electron-desktop"]))).toBe(false);
        // 平板上的移动端 App 开着桌面模式也不算：它只是套着桌面端界面，不是 Electron 外壳
        mockState.userAgent = mobileAppUserAgent;
        mockState.frontend = "desktop-window";
        expect(supportsCurrentFrontend(definitionWith(["electron-desktop"]))).toBe(false);
        // 移动端同样不算
        mockState.frontend = "mobile";
        expect(supportsCurrentFrontend(definitionWith(["electron-desktop"]))).toBe(false);
    });

    it("a desktop declaration covers the Electron desktop too", () => {
        mockState.frontend = "desktop";
        expect(supportsCurrentFrontend(definitionWith(["desktop"]))).toBe(true);
        mockState.frontend = "browser-desktop";
        expect(supportsCurrentFrontend(definitionWith(["desktop"]))).toBe(true);
    });

    it("always applies when both frontends are listed", () => {
        mockState.frontend = "desktop";
        expect(supportsCurrentFrontend(definitionWith(["desktop", "mobile"]))).toBe(true);
        mockState.frontend = "mobile";
        expect(supportsCurrentFrontend(definitionWith(["desktop", "mobile"]))).toBe(true);
    });
});

describe("withoutMobileInputFocus", () => {
    it("on desktop it runs the body untouched, without touching focus", () => {
        mockState.frontend = "desktop";
        const original = HTMLElement.prototype.focus;
        const seen: (() => boolean)[] = [];
        const result = withoutMobileInputFocus(() => {
            seen.push(() => HTMLElement.prototype.focus === original);
            return "done";
        });
        expect(result).toBe("done");
        expect(seen[0]()).toBe(true);
    });

    it("on mobile input / textarea focusing is blocked while other elements pass", () => {
        mockState.frontend = "mobile";
        const input = document.createElement("input");
        const area = document.createElement("textarea");
        const box = document.createElement("div");
        box.tabIndex = 0;
        document.body.append(input, area, box);

        withoutMobileInputFocus(() => {
            input.focus();
            expect(document.activeElement).not.toBe(input);
            area.focus();
            expect(document.activeElement).not.toBe(area);
            box.focus();
            expect(document.activeElement).toBe(box);
        });
    });

    it("focus is restored afterwards so the user can still edit", () => {
        mockState.frontend = "mobile";
        const original = HTMLElement.prototype.focus;
        const input = document.createElement("input");
        document.body.append(input);

        withoutMobileInputFocus(() => {
            expect(HTMLElement.prototype.focus).not.toBe(original);
        });
        expect(HTMLElement.prototype.focus).toBe(original);
        input.focus();
        expect(document.activeElement).toBe(input);
    });

    it("focus is restored on throw too, and the error reaches the caller", () => {
        mockState.frontend = "mobile";
        const original = HTMLElement.prototype.focus;
        expect(() =>
            withoutMobileInputFocus(() => {
                throw new Error("host refused");
            })
        ).toThrow("host refused");
        expect(HTMLElement.prototype.focus).toBe(original);
    });

    it("nested calls never restore the host method to the wrapper", () => {
        mockState.frontend = "mobile";
        const original = HTMLElement.prototype.focus;
        withoutMobileInputFocus(() => {
            withoutMobileInputFocus(() => undefined);
            // 内层退出后仍是本层的包装，而不是回到原始实现
            expect(HTMLElement.prototype.focus).not.toBe(original);
        });
        expect(HTMLElement.prototype.focus).toBe(original);
    });
});
