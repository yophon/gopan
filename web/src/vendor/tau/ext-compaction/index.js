// Context compaction for tau (P67; P74, D74: entirely outside the kernel). createCompaction() is
// compaction under the agent's control flow: an extension that reads how full the context is before
// each turn, compacts, recovers from a context overflow, and defines the three compaction events;
// the host calls compact() for /compact, usage() for how full the context is and summarizer() for
// /tree's branch summaries (@yophon/tau-sessions' navigate). createCompactor() is the policy it uses by default: pi's
// compaction and branch summarization. createContextTools() (P87) is a separate opt-in extension:
// tools the model calls to inspect, prune, compact and recall its own tool outputs.
// createEditableContext() (P89) is another: the model edits the history its requests send as a
// working copy (a file or the host's store), the log untouched. Pure ES: runs wherever the kernel runs.
export { BRANCH_SUMMARY_MAX_TOKENS, BRANCH_SUMMARY_PREAMBLE, generateBranchSummary, prepareBranchEntries, } from "./branch.js";
export { compactionSettingsForWindow, computeFileLists, DEFAULT_COMPACTION_SETTINGS, extractFileOpsFromMessage, findCutPoint, findTurnStartIndex, formatFileOperations, generateSummary, generateSummaryWithUsage, prepareCompaction, runCompaction, SUMMARIZATION_SYSTEM_PROMPT, serializeConversation, shouldCompact, } from "./compaction.js";
export { CONTEXT_EDIT_MARKER, createContextTools, } from "./context-tools.js";
export { createCompaction, } from "./control.js";
export { EDITABLE_SUMMARY_TYPE } from "./editable-budget.js";
export { createEditableContext, } from "./editable-context.js";
export { editableNotes, parseItems, repairPairs } from "./editable-items.js";
export { checkpointPathFor, createFileStore, createMemoryStore, serializeItems, } from "./editable-store.js";
export { compactionChannels, compactionEvents, defineCompactionEvents, notifySessionCompact, notifySessionCompactFailed, runSessionBeforeCompact, } from "./events.js";
export { createCompactor, } from "./policy.js";
export { contextUsage, estimateProjectedContextTokens, } from "./usage.js";
