/**
 * 设置项的可用性。
 *
 * 复用 `@wmy2981/plugin-settings-panel-siyuan` 的前端与版本区间判定，
 * 并在其上补充本插件特有的用户级补丁来源区分（`userDisabled` vs `disabled`）。
 *
 * 判定只有这一处：`activeFeatures()`（registry）就是「没有原因」的那批功能，
 * 不会出现「面板里说不可用、装载器却挂上了」这种两边不一致的状态。
 */
import {
    hostRangeProblem,
    supportsCurrentFrontend,
} from "@wmy2981/plugin-settings-panel-siyuan";
import {createLogger} from "./log";
import type {FeatureDefinition} from "./types";

const log = createLogger("core.availability");

/**
 * 一个功能不可用的原因。
 *
 * - `disabled`：开发者把它从插件里撤下了（声明 `enabled: false`）
 * - `userDisabled`：用户在 `.patch.yml` 里把它关掉了（`enabled: false`）
 * - `frontend`：只在另一端存在（例如移动端专有功能出现在桌面端），或者补丁把适用端设成了空
 * - `minAppVersion`：宿主版本低于它声明的下限
 * - `maxAppVersion`：宿主版本高于它声明的上限（上游已原生实现，这份补丁退役）
 */
export type UnavailableReason = "disabled" | "userDisabled" | "frontend" | "minAppVersion" | "maxAppVersion";

/**
 * 该功能此刻为什么不可用；可用时返回空数组。
 * 顺序固定为「功能还要不要 → 这台设备有没有这块界面 → 版本区间」。
 */
export const unavailableReasons = (definition: FeatureDefinition): UnavailableReason[] => {
    const reasons: UnavailableReason[] = [];
    if (!definition.enabled) {
        reasons.push(definition.fromPatch?.enabled === false ? "userDisabled" : "disabled");
    }
    if (!supportsCurrentFrontend(definition)) {
        reasons.push("frontend");
    }
    const range = hostRangeProblem(definition, log);
    if (range) {
        reasons.push(range);
    }
    return reasons;
};
