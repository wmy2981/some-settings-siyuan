/**
 * 文档树缩进的实现：一段 CSS，两个缩进值都来自配置。
 *
 * 数值会被四舍五入并夹在设置项声明的范围内：面板里的数字框已经拦了一道，这里是第二道，
 * 防止配置文件里被手改成别的值后拼进样式表。
 *
 * 选择器比内核多一个 `body`：内核那条是 `.file-tree__row { --file-tree-indent }`，移动端是
 * `.b3-list--mobile .file-tree__row`，不以样式表先后顺序取胜。
 */
import type {
    FeatureHost,
    FeatureInstance,
} from "../../core/types";

const DESKTOP_RANGE = {min: 4, max: 32, fallback: 16};
const MOBILE_RANGE = {min: 6, max: 40, fallback: 22};

const indentOf = (value: unknown, range: {min: number; max: number; fallback: number;}): number => {
    const number = Number(value);
    if (!Number.isFinite(number)) {
        return range.fallback;
    }
    return Math.min(range.max, Math.max(range.min, Math.round(number)));
};

const buildCss = (desktop: number, mobile: number, flatten: boolean): string => {
    const lines = [
        "/* 文档树每层的缩进宽度：桌面端一个值，移动端一个值 */",
        "body .sy__file .file-tree__row {",
        `    --file-tree-indent: ${desktop}px;`,
        "}",
        'body #sidebar [data-type="sidebar-file"] .file-tree__row,',
        'body #sidebarRight [data-type="sidebar-file"] .file-tree__row {',
        `    --file-tree-indent: ${mobile}px;`,
        "}",
    ];
    if (flatten) {
        // 只在真有鼠标的设备上生效：触屏上 :hover 会一直粘住，抹平就收不回去了。
        // 拖拽经过的那一行不抹平：宿主用 --file-toggle-width 画插入指示线，行与线要一起动或一起不动
        lines.push(
            "/* 鼠标停在文档树的某一行上时，这一行的缩进临时抹平到最左 */",
            "@media (hover: hover) {",
            "    body .sy__file .file-tree__row:hover:not(.dragover):not(.dragover__top):not(.dragover__bottom) {",
            "        --file-tree-indent: 0px;",
            "    }",
            "}",
        );
    }
    return `${lines.join("\n")}\n`;
};

export const mountDocTreeIndent = (host: FeatureHost): FeatureInstance => {
    const apply = (reason: "mounted" | "config changed") => {
        const desktop = indentOf(host.config.indent, DESKTOP_RANGE);
        const mobile = indentOf(host.config.mobileIndent, MOBILE_RANGE);
        const flatten = host.config.hoverFlatten === "on";
        host.addStyle(buildCss(desktop, mobile, flatten));
        host.log.info(`${reason}: desktop ${desktop}px, mobile ${mobile}px, hover flatten ${flatten ? "on" : "off"}`);
    };

    apply("mounted");
    host.onConfigChange(() => apply("config changed"));

    return {};
};
