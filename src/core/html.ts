/**
 * HTML 文本转义。
 *
 * 供需要自己拼弹窗或提示 DOM 的功能复用；一次正则扫完整串，避免多次分配中间字符串。
 */
const HTML_ESCAPES: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
};

const HTML_ESCAPE_PATTERN = /[&"'<>]/g;

export const escapeHtml = (value: string): string => value.replace(HTML_ESCAPE_PATTERN, (char) => HTML_ESCAPES[char]);
