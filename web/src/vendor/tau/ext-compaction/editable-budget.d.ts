import { type ExtensionContext, type TurnEndEvent } from "@yophon/tau-kernel";
import type { ContextItem } from "./editable-items.js";
export interface EditableBudget {
    /** Tokens kept free below the window; default pi's 16384, capped at a quarter of the window. */
    reserveTokens?: number;
    /** Recent working tokens kept verbatim; default pi's 20000, capped at a quarter of the window. */
    keepRecentTokens?: number;
    /** Opt-in rolling summary: compact whenever the working context exceeds this many tokens. */
    thresholdTokens?: number;
    /**
     * The summary of the older working items; default: requests over the agent's channel without its
     * context (one, or a prefix too large for one folded in order chunk by chunk), each request's usage recorded.
     */
    summarize?: (items: readonly ContextItem[], ctx: ExtensionContext) => Promise<string>;
}
/** customType of the item that replaces the summarized working items. */
export declare const EDITABLE_SUMMARY_TYPE = "editable_summary";
/** True when the turn failed because the request did not fit (the transport's verdict, else pi's table). */
export declare function isOverflow(event: TurnEndEvent): boolean;
/**
 * Compact the working copy when it is due: `force` (the provider reported an overflow), the opt-in
 * threshold, or a known window with less than the reserve left. Returns the whole new working copy,
 * or undefined when nothing is due or nothing new can be summarized (a lone earlier summary is never
 * re-summarized).
 *
 * First the older prefix: a summary item replaces everything before a safe cut at or before the
 * latest user request, the cut about keepRecent tokens from the end and moved later while the rest
 * does not fit (forced with less than keepRecent in all: the newest cut). When the latest request
 * with what follows it does not fit by itself, has no prefix to summarize while forced, or is over
 * keepRecent while forced, the whole prefix goes and the completed older tool loops after the
 * request are replaced by a second summary item right after it (a middle range), keeping about
 * keepRecent tokens, fewer while that does not fit, and always the newest loop. The latest request
 * is kept as it is and no tool call is separated from its result. Throws TauError("invalid_options")
 * on a budget that is not an integer (≥ 0; threshold ≥ 1), and when a summary fails, is empty,
 * does not shrink the copy, or the operation is aborted. Never mutates `items`.
 */
export declare function compactWorking(items: readonly ContextItem[], ctx: ExtensionContext, budget: EditableBudget, force: boolean): Promise<ContextItem[] | undefined>;
