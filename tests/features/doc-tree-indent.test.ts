/**
 * 文档树缩进宽度。
 *
 * 两个缩进值是直接拼进样式表的，所以断言的重点是：
 * 1. **数值夹在声明范围内**：配置文件里被手改成越界值或非数字时，不能原样拼进 CSS。
 * 2. **选择器盖得住内核**：桌面端 `.sy__file` 与移动端 `#sidebar` 都要覆盖，
 *    而且比内核那条 `.file-tree__row` 更具体，不以样式表先后顺序取胜。
 * 3. **悬停抹平是可选的**，而且只在 `(hover: hover)` 下生效，触屏上不会粘住。
 */
import {
    afterEach,
    describe,
    expect,
    it,
} from "vitest";
import type {FeatureHost} from "../../src/core/types";
import definition from "../../src/features/doc-tree-indent";
import {mountDocTreeIndent} from "../../src/features/doc-tree-indent/style";
import {
    configKeysOf,
    mountFeature,
} from "../helpers/feature-host";

/** 该功能注入的 `<style>` 是否唯一：重复挂载、配置变更都不该堆叠第二张。 */
const styleCount = (): number =>
    document.head.querySelectorAll('style[data-some-settings-style="doc-tree-indent"]').length;

const DESKTOP = "body .sy__file .file-tree__row";
const MOBILE = 'body #sidebar [data-type="sidebar-file"] .file-tree__row';
// 拖拽经过的行（dragover / dragover__top / dragover__bottom）不抹平：宿主用 --file-toggle-width 画插入线
const HOVER = "body .sy__file .file-tree__row:hover:not(.dragover):not(.dragover__top):not(.dragover__bottom)";
/** 移动端那条规则：连选择器一起比，避免只比 `Npx; }` 时误命中桌面端规则的右花括号。 */
const mobileRule = (px: number) =>
    `${MOBILE},\nbody #sidebarRight [data-type="sidebar-file"] .file-tree__row {\n    --file-tree-indent: ${px}px;\n}`;

describe("indent width of the document tree", () => {
    const mounted: {dispose: () => void;}[] = [];

    const mount = (config?: Record<string, unknown>) => {
        const harness = mountFeature(definition, config ? {config} : {});
        mounted.push(harness);
        return harness;
    };

    afterEach(() => {
        mounted.splice(0).forEach((harness) => harness.dispose());
    });

    it("declaration: the category is the document tree, the switch defaults to off, the indents default to 16 / 22 and hover flatten defaults to off", () => {
        expect(definition.category).toEqual(["doc-tree"]);
        expect(definition.frontends).toBeUndefined();
        expect(definition.minAppVersion).toBe("3.8.10-beta.2");
        expect(configKeysOf(definition.settings)).toEqual(["enabled", "indent", "mobileIndent", "hoverFlatten"]);
        expect(definition.settings[0]).toMatchObject({kind: "switch", key: "enabled", default: false});
        expect(definition.settings[1]).toMatchObject({kind: "slider", key: "indent", default: 16, min: 4, max: 32});
        expect(definition.settings[2]).toMatchObject({
            kind: "slider",
            key: "mobileIndent",
            default: 22,
            min: 6,
            max: 40,
        });
        expect(definition.settings[3]).toMatchObject({
            kind: "switch",
            key: "hoverFlatten",
            default: false,
        });
    });

    it("default config: desktop 16px, mobile 22px and no hover rule", () => {
        const css = mount().css();

        expect(css).toContain(`${DESKTOP} {\n    --file-tree-indent: 16px;\n}`);
        expect(css).toContain(mobileRule(22));
        expect(css).not.toContain(":hover");
        expect(styleCount()).toBe(1);
    });

    it("the indents are rounded and clamped to their declared range, non-numbers fall back to the declared defaults", () => {
        [
            [3, 4],
            [12.6, 13],
            [40, 32],
        ].forEach(([input, expected]) => {
            expect(mount({indent: input}).css()).toContain(
                `body .sy__file .file-tree__row {\n    --file-tree-indent: ${expected}px;`,
            );
        });
        [Number.NaN, Number.POSITIVE_INFINITY, "abc", undefined].forEach((indent) => {
            expect(mount({indent}).css()).toContain("body .sy__file .file-tree__row {\n    --file-tree-indent: 16px;");
        });
        [
            [2, 6],
            [30, 30],
            [99, 40],
        ].forEach(([input, expected]) => {
            expect(mount({mobileIndent: input}).css()).toContain(mobileRule(expected));
        });
        [Number.NaN, "abc", undefined].forEach((indent) => {
            expect(mount({mobileIndent: indent}).css()).toContain(mobileRule(22));
        });
    });

    it("hover flatten only goes into the stylesheet when switched on, and only under (hover: hover)", () => {
        expect(mount({hoverFlatten: false}).css()).not.toContain(HOVER);
        expect(mount({hoverFlatten: "off"}).css()).not.toContain(HOVER);
        expect(mount({hoverFlatten: "yes"}).css()).not.toContain(HOVER);

        const css = mount({hoverFlatten: true}).css();
        expect(css).toContain(`@media (hover: hover) {\n    ${HOVER} {\n        --file-tree-indent: 0px;\n    }\n}`);
        // 抹平规则要排在默认规则之后，否则会被同优先级的默认值盖回去
        expect(css.indexOf(HOVER)).toBeGreaterThan(css.indexOf(DESKTOP));
        expect(styleCount()).toBe(1);
    });

    it("a config change reinjects the same stylesheet without stacking a second one", () => {
        const harness = mount();
        expect(styleCount()).toBe(1);

        harness.config.indent = 10;
        harness.config.hoverFlatten = true;
        harness.notifyConfigChange();

        expect(styleCount()).toBe(1);
        expect(harness.records.styles).toHaveLength(2);
        const css = harness.styleElement()?.textContent ?? "";
        expect(css).toBe(harness.records.styles.at(-1));
        expect(css).toContain("--file-tree-indent: 10px;");
        expect(css).toContain(HOVER);
    });

    it("mount applies once and subscribes later changes to onConfigChange", () => {
        const styles: string[] = [];
        const listeners: (() => void)[] = [];
        const infos: string[] = [];
        const host = {
            config: {indent: 8, mobileIndent: 18, hoverFlatten: true},
            addStyle: (css: string) => {
                styles.push(css);
            },
            onConfigChange: (listener: () => void) => {
                listeners.push(listener);
            },
            log: {info: (line: string) => infos.push(line)},
        } as unknown as FeatureHost;

        expect(mountDocTreeIndent(host)).toEqual({});
        expect(styles).toHaveLength(1);
        expect(styles[0]).toContain("--file-tree-indent: 8px;");
        expect(styles[0]).toContain("--file-tree-indent: 18px;");
        expect(infos).toEqual(["mounted: desktop 8px, mobile 18px, hover flatten on"]);
        expect(listeners).toHaveLength(1);
    });

    it("dispose removes the <style> from <head> along with the config subscription", () => {
        const harness = mount();
        const injected = harness.records.styles.length;

        harness.dispose();

        expect(styleCount()).toBe(0);
        expect(harness.styleElement()).toBeNull();
        expect(harness.records.configListeners).toHaveLength(0);
        harness.notifyConfigChange();
        expect(harness.records.styles).toHaveLength(injected);
    });
});
