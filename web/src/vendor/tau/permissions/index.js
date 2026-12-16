// @yophon/tau-permissions (P66, P75): permission modes, the default policy, permission rules
// and the shell / PowerShell command parsing behind them, the policy and approval shapes and
// the approval step itself. The kernel has no permission concept (D75) and allows everything;
// register createToolPermissions({ policy: createDefaultPolicy(), ask }) for the stance the
// CLI has. Pure ES (no host APIs).
export { createPermissionVoter, createToolPermissions, inheritedApprovalGate, permissionVote, votePermission, } from "./extension.js";
export { bashPatternMatches, canonicalPath, deniesWholeTool, EMPTY_PERMISSION_RULES, hostOf, matchPermissionRules, mergePermissionRules, parsePermissionRule, parseShellCommand, powerShellPatternMatches, } from "./permission-rules.js";
export { childPolicy, createDefaultPolicy, DEFAULT_PROTECTED_PATHS, isInsideCwd, isPermissionPolicy, resolvePolicyAction, stricterMode, } from "./policy.js";
export { canonicalPowerShellCommand, parsePowerShellCommand, } from "./powershell-command.js";
export { ALLOW_ALL_POLICY, } from "./types.js";
