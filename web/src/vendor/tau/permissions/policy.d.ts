/**
 * Permission modes and the default policy (P15; P66: out of the kernel). Since P75 the
 * kernel has no permission concept at all: the policy shapes (types.ts) and the approval
 * step (extension.ts, createToolPermissions) live here too, and an agent without them
 * allows everything. This file is the stance: modes, the mode × risk matrix, permission
 * rules, protected paths, dangerous commands, accept-edits and ci.
 * Concept shapes follow yo-agent's PolicyEngine/assessRisk, rewritten pure-ES (D20).
 *
 * The static rules reduce accidents; they do not defend against a malicious
 * model or user. Defense in depth comes from the mode ladder, not from
 * pattern exhaustiveness.
 */
import { type PermissionRules } from "./permission-rules.js";
import type { PolicyAction, PolicyDecision, RiskLevel, ToolPolicy, ToolPolicyCall } from "./types.js";
/** How much the host trusts the agent. createDefaultPolicy starts in supervised. */
export type PermissionMode = "read-only" | "supervised" | "ci" | "accept-edits" | "autonomous" | "bypass";
/** The stricter of two permission modes (a subagent never outranks its parent). */
export declare function stricterMode(a: PermissionMode, b: PermissionMode | undefined): PermissionMode;
/**
 * mode × risk → action. read-only denies everything non-read, supervised asks
 * for medium and high, autonomous asks only for high, bypass allows all.
 * accept-edits is supervised here; the default policy additionally allows file
 * edits inside the working directory in it (P26d, yo-agent / Claude Code). ci (P53c,
 * yo-agent's unattended mode) is accept-edits whose asks are denied instead (deniesAsks).
 */
export declare function resolvePolicyAction(mode: PermissionMode, risk: RiskLevel): PolicyAction;
/**
 * Built-in protected paths. Entries are segment sequences matched anywhere in
 * the target path ("~/" is stripped); a trailing "*" prefix-matches a segment.
 * ".env*" therefore hits ".env", ".env.local", and "config/.env.prod".
 */
export declare const DEFAULT_PROTECTED_PATHS: readonly string[];
/**
 * Whether a target path stays inside `cwd`: relative without escaping, or absolute
 * under it. Paths are compared in canonical form (P37a): `.`/`..` folded, and on
 * Windows the Git Bash, WSL and Cygwin spellings (`/d/…`, `/mnt/d/…`,
 * `/cygdrive/d/…`) read as the drive path, case-insensitively.
 */
export declare function isInsideCwd(path: string, cwd: string | undefined): boolean;
export interface DefaultPolicyOptions {
    /** The mode to start in (P66: the mode lives here, not on the Agent); default supervised. */
    mode?: PermissionMode;
    /** Appended to DEFAULT_PROTECTED_PATHS. */
    protectedPaths?: string[];
    /** Appended to the built-in dangerous bash patterns. */
    dangerousPatterns?: RegExp[];
    /** Permission rules (P37a), read on every assess so edited settings apply from the next call. */
    rules?: () => PermissionRules;
    /** Extra roots that count as inside the working directory for accept-edits (P37a). */
    workingDirectories?: () => readonly string[];
    /** The home directory "~/" in rules resolves to. */
    home?: string;
    /** Called after every decision (the CLI's audit records rule allows and denies here, P32c). */
    onDecision?(call: ToolPolicyCall, decision: PolicyDecision): void;
}
/** The default policy: a ToolPolicy that holds its mode (P66: was Agent.permissionMode). */
export interface PermissionPolicy extends ToolPolicy {
    /**
     * Decides one call in the current mode, or in `mode` when given (a one-off
     * assessment for tests and risk lookups; the current mode does not change).
     */
    assess(call: ToolPolicyCall, mode?: PermissionMode): PolicyDecision;
    /** The mode now. */
    mode(): PermissionMode;
    /** Applies from the next tool call (TUI /mode, Shift+Tab, ACP, the hub). */
    setMode(mode: PermissionMode): void;
    /** ci: every call that would ask is denied instead, with this reason. */
    deniesAsks(): string | undefined;
    /**
     * A spawned child's policy: the same rules and options, in the stricter of this
     * mode and `mode`, fixed now — a later setMode here does not reach a running child
     * (P26b: spawning a child is never a policy escape hatch).
     */
    forChild(mode?: PermissionMode): PermissionPolicy;
}
/** Whether `policy` came from createDefaultPolicy (and so has modes). */
export declare function isPermissionPolicy(policy: ToolPolicy): policy is PermissionPolicy;
/**
 * The policy for a child an agent definition puts in `mode` (ext-subagents): the
 * parent's own forChild when it is a permission policy; otherwise the stricter
 * decision of the parent's policy and a default policy in that mode, so a foreign
 * policy keeps its say and the mode still holds.
 */
export declare function childPolicy(parent: ToolPolicy, mode: PermissionMode): ToolPolicy;
/**
 * The default static policy: read tools are low; write/edit are medium unless
 * the target hits a protected path (high); bash is medium unless the command
 * matches a dangerous pattern (high); unknown tools take their declared risk,
 * defaulting to medium. Options append to (never replace) the built-in lists.
 *
 * Permission rules (P37a, Claude Code) come first: deny denies and ask asks in
 * every mode; allow allows in supervised, accept-edits and autonomous (dangerous
 * commands included), except writes to protected paths, and does not lift
 * read-only. Without a matching rule the mode × risk matrix decides.
 */
export declare function createDefaultPolicy(options?: DefaultPolicyOptions): PermissionPolicy;
