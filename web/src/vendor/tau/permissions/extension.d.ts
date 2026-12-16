/**
 * The approval step as an extension (P75, D75; until then the kernel's tool preflight: P15,
 * P26b, P35, P37a, P53c). createToolPermissions hooks `before_tool_execution` — after every
 * tool_call handler has rewritten and voted and the arguments validated — and decides as the
 * kernel did, line for line: the policy's deny, the hooks' votes (an "allow" skips risk-based
 * asks but not an ask rule; an "ask" forces one), a policy that refuses to ask (ci), then the
 * host's `ask`, else ctx.ui.confirm, else a denial; an abort while waiting denies. Every
 * denial text is the kernel's, so the model reads the same tool results. A `context_with_system`
 * handler takes whole-tool-denied tools off each request's declarations.
 *
 * P117: `ask` also gets the call's abort signal, so a host can take back a prompt nobody will
 * answer; a call cancelled while it waits reads "approval cancelled", apart from the user's "no"
 * ("approval declined"). Where nobody can be asked the denial says what the host can change.
 *
 * P98 (docs/archive/2026-12-15/microkernel.md §5): guards only restrict and the host names the one source that may
 * loosen (`allowVotesFrom`, createPermissionVoter). Run by an ancestor for a descendant's call
 * (`event.inherited`), the step denies what its policy denies and hands what it would ask to the
 * descendant's own step; inheritedApprovalGate denies it when the descendant has none.
 */
import type { Extension, ExtensionContext, TauAbortSignal, ToolCallEvent } from "@yophon/tau-kernel";
import type { ApprovalRequest, ToolPolicy } from "./types.js";
/**
 * A tool_call handler's say on the approval step (P35, Claude Code's PreToolUse
 * permissionDecision; was the kernel's ToolCallEventResult.permission): "allow" runs the call
 * without asking where the policy would ask, "ask" asks where it would allow. The policy's own
 * denials (read-only mode, deny rules) still deny. Across handlers "ask" wins over "allow".
 * P98: anyone may vote "ask". Only the voter's own vote, explicitly trusted by the host,
 * can relax an approval. Open "allow" votes remain visible to permissionVote for diagnostics.
 */
export declare function votePermission(call: ToolCallEvent, decision: "allow" | "ask"): void;
/** The vote the tool_call handlers left on `call`, if any ("ask" wins). */
export declare function permissionVote(call: ToolCallEvent): "allow" | "ask" | undefined;
/**
 * P98: the one source a host trusts to loosen its approval step (createPermissionVoter). The host
 * hands it to the code that may vote "allow" (the CLI's PreToolUse hooks) and to createToolPermissions
 * as `allowVotesFrom`; an extension that only has votePermission can still ask, never allow.
 */
export interface PermissionVoter {
    vote(call: ToolCallEvent, decision: "allow" | "ask"): void;
}
/** A fresh voter: its "allow" votes count only where an approval step names it in `allowVotesFrom` (P98). */
export declare function createPermissionVoter(): PermissionVoter;
/**
 * P98: the last before_tool_execution handler of a child whose parent has an approval step
 * (@yophon/tau-ext-subagents adds it after the host's child extensions): a call an ancestor's policy
 * wanted approved, that no approval step of the child's own took up, is denied — never run unasked.
 */
export declare function inheritedApprovalGate(): Extension;
/**
 * The host's approval UI. `signal` is the call's abort signal (P117): once it fires the call is
 * already settled as cancelled and the answer is ignored, so the host closes its prompt.
 */
export type ApprovalHandler = (request: ApprovalRequest, signal?: TauAbortSignal) => Promise<boolean>;
export interface ToolPermissionsOptions {
    /** The policy; a function is read on every call (a host that swaps policies, e.g. per session). */
    policy: ToolPolicy | ((ctx: ExtensionContext) => ToolPolicy);
    /**
     * Asks the user (the host's approval UI). Absent: ctx.ui.confirm with the wording the
     * kernel used; with neither, a call that needs approval is denied — never silently allowed.
     * P117: the second argument is the call's abort signal, to close a prompt left open.
     */
    ask?: ApprovalHandler;
    /** Put on every request this agent makes (a subagent's label; a child that outlives the parent's run). */
    marks?: {
        subagent?: string;
        detached?: boolean;
    };
    /**
     * P98: the only source whose "allow" votes skip this step's risk-based asks (createPermissionVoter).
     * Absent: no vote can bypass a risk-based approval.
     */
    allowVotesFrom?: PermissionVoter;
}
/** The approval step: before_tool_execution decides and asks; context_with_system drops whole-tool-denied declarations. */
export declare function createToolPermissions(options: ToolPermissionsOptions): Extension;
