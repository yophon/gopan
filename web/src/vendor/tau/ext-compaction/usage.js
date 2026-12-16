// How full the context is (P74, D74: moved out of the kernel with Agent.getContextUsage): the
// projected estimate that does not trust usage from before a compaction or context edit (pi 1.2.0
// estimateProjectedContextTokens), the model's window and the tokens a compaction keeps free. The
// token counting itself stays in the kernel (estimateTokens, estimateContextTokens: pure ES helpers).
import { estimateContextTokens, estimateTokens, getCurrentSystemMessage, } from "@yophon/tau-kernel";
/**
 * Estimate the projected context without trusting usage captured before a
 * later context edit or compaction on the branch (pi 1.2.0
 * estimateProjectedContextTokens): the kept tail of a compaction still carries
 * assistant usage from the pre-compaction context, and a /compact right below
 * the threshold would otherwise compact again on the next turn.
 */
export function estimateProjectedContextTokens(projection, branchEntries) {
    const estimate = estimateContextTokens(projection.messages);
    if (estimate.lastUsageIndex !== null) {
        let projectedMessageIndex = 0;
        let usageEntryId;
        for (const entry of projection.entries) {
            const nextMessageIndex = projectedMessageIndex + entry.messages.length;
            if (estimate.lastUsageIndex < nextMessageIndex) {
                usageEntryId = entry.sourceEntry.id;
                break;
            }
            projectedMessageIndex = nextMessageIndex;
        }
        const usageEntryIndex = usageEntryId ? branchEntries.findIndex((entry) => entry.id === usageEntryId) : -1;
        let latestInvalidatingEntryIndex = -1;
        for (let i = branchEntries.length - 1; i >= 0; i--) {
            const entry = branchEntries[i];
            if (entry.type === "context_edit" || entry.type === "compaction") {
                latestInvalidatingEntryIndex = i;
                break;
            }
        }
        if (usageEntryIndex > latestInvalidatingEntryIndex)
            return estimate;
    }
    const currentSystem = getCurrentSystemMessage(projection.messages);
    let tokens = currentSystem ? estimateTokens(currentSystem) : 0;
    for (const message of projection.messages) {
        if (message.role !== "system")
            tokens += estimateTokens(message);
    }
    return { tokens, usageTokens: 0, trailingTokens: tokens, lastUsageIndex: null };
}
/**
 * How full the context of `source` is now: the projected estimate and the model's window, with
 * `reserveTokens` when a reserve for that window is given (Compaction.usage passes the policy's).
 */
export function contextUsage(source, reserveFor) {
    const manager = typeof source.sessionManager === "function" ? source.sessionManager() : source.sessionManager;
    const window = source.modelInfo?.contextWindow;
    const estimate = manager
        ? estimateProjectedContextTokens(manager.buildSessionProjection(), manager.getBranch())
        : { tokens: 0, usageTokens: 0, trailingTokens: 0, lastUsageIndex: null };
    const reserveTokens = window !== undefined ? reserveFor?.(window) : undefined;
    return { ...estimate, contextWindow: window, ...(reserveTokens !== undefined ? { reserveTokens } : {}) };
}
