/**
 * 设置项折叠的批量操作：全部折叠 / 全部展开当前已有功能。
 */
import {showMessage} from "siyuan";
import {logInfo} from "../../core/log";
import type {FeatureActionContext} from "../../core/types";

export const collapseAllFeatures = async (context: FeatureActionContext): Promise<void> => {
    const count = await context.setAllFeaturesCollapsed(true);
    logInfo("settings-collapse", "collapsed all existing features", {count});
    showMessage(
        context.i18n("feature.settingsCollapse.collapsedNotice").replace("{count}", String(count)),
        3000,
    );
};

export const expandAllFeatures = async (context: FeatureActionContext): Promise<void> => {
    const count = await context.setAllFeaturesCollapsed(false);
    logInfo("settings-collapse", "expanded all existing features", {count});
    showMessage(
        context.i18n("feature.settingsCollapse.expandedNotice").replace("{count}", String(count)),
        3000,
    );
};
