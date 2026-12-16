import { generateBranchSummary } from "./branch.js";
import { compactionSettingsForWindow, DEFAULT_COMPACTION_SETTINGS, prepareCompaction, runCompaction, shouldCompact, } from "./compaction.js";
/**
 * pi's compaction policy: a threshold of the window minus reserveTokens, a cut that keeps
 * about keepRecentTokens, structured (iteratively updated) summaries with the files read and
 * changed, split turns, and branch summaries. Small windows scale both budgets down (tau).
 */
export function createCompactor(options = {}) {
    const settings = { ...DEFAULT_COMPACTION_SETTINGS, ...options.settings };
    const summaryModel = options.summaryModel;
    const forWindow = (contextWindow) => compactionSettingsForWindow(settings, contextWindow);
    // Summary requests go to the summary model when there is one, else the agent's model.
    const routed = (complete) => summaryModel
        ? (request) => complete({ ...request, route: { transport: summaryModel.transport, model: summaryModel.model } })
        : complete;
    // The output cap for summary requests: the summary model's when there is one (P53c), else the agent model's.
    const summaryMaxTokens = (agentMaxOutputTokens) => summaryModel ? summaryModel.maxOutputTokens : agentMaxOutputTokens;
    return {
        shouldCompact(usage) {
            const window = usage.contextWindow;
            return window !== undefined && shouldCompact(usage.tokens, window, forWindow(window));
        },
        reserveTokens: (contextWindow) => forWindow(contextWindow).reserveTokens,
        prepare: (path, { contextWindow }) => prepareCompaction(path, forWindow(contextWindow)),
        compact: (preparation, request) => runCompaction(routed(request.complete), preparation, request.customInstructions, summaryMaxTokens(request.maxOutputTokens)),
        async summarizeBranch(request) {
            const maxTokens = summaryMaxTokens(request.maxOutputTokens);
            const generated = await generateBranchSummary(routed(request.complete), [...request.entries], {
                ...(request.customInstructions !== undefined ? { customInstructions: request.customInstructions } : {}),
                ...(request.replaceInstructions !== undefined ? { replaceInstructions: request.replaceInstructions } : {}),
                contextWindow: request.contextWindow,
                ...(maxTokens !== undefined ? { maxTokens } : {}),
                reserveTokens: options.branchSummary?.reserveTokens ?? forWindow(request.contextWindow).reserveTokens,
            });
            return {
                summary: generated.summary,
                details: { readFiles: generated.readFiles, modifiedFiles: generated.modifiedFiles },
                ...(generated.usage ? { usage: generated.usage } : {}),
            };
        },
    };
}
