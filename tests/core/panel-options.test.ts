// @vitest-environment node
import {
    describe,
    expect,
    it,
    vi,
} from "vitest";
import {
    getPanelOption,
    getPanelOptions,
    resetPanelOptions,
    setPanelOption,
    subscribePanelOptions,
} from "../../src/core/panel-options";

describe("panel-options", () => {
    it("exposes safe defaults when panel features are not mounted", () => {
        expect(getPanelOptions()).toEqual({
            showUnavailable: false,
            searchEnabled: false,
            collapseMode: "disabled",
            layout: "tabs",
            mobileNewTabBar: false,
            windowMode: "follow",
        });
    });

    it("notifies subscribers only when a value actually changes and supports unsubscribe", () => {
        const listener = vi.fn();
        const unsubscribe = subscribePanelOptions(listener);

        setPanelOption("layout", "tabs");
        expect(listener).not.toHaveBeenCalled();

        setPanelOption("layout", "flat");
        expect(getPanelOption("layout")).toBe("flat");
        expect(listener).toHaveBeenCalledTimes(1);
        expect(listener).toHaveBeenCalledWith("layout");

        unsubscribe();
        setPanelOption("layout", "tabs");
        expect(listener).toHaveBeenCalledTimes(1);

        resetPanelOptions();
        expect(getPanelOption("layout")).toBe("tabs");
    });
});
