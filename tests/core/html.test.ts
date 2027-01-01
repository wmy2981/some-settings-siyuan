// @vitest-environment node
import {
    describe,
    expect,
    it,
} from "vitest";
import {escapeHtml} from "../../src/core/html";

describe("escapeHtml", () => {
    it("escapes all five HTML special characters", () => {
        expect(escapeHtml("<a href=\"x\" title='y'>a & b</a>")).toBe(
            "&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;a &amp; b&lt;/a&gt;",
        );
    });

    it("leaves plain text untouched", () => {
        expect(escapeHtml("hello 思源 123")).toBe("hello 思源 123");
    });
});
