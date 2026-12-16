// /tree's navigation (P78, D78; pi's AgentSession.navigateTree): which entry selecting one leads to,
// the summary of the branch left behind (a session_before_tree handler's, or the caller's
// summarizer — @yophon/tau-ext-compaction's Compaction.summarizer), the label, the text that goes
// back to an editor, and the tree events. The kernel did all of it as Agent.navigateTo from P38c,
// P40d, P50 (navigation.ts) and P74 (the summarizer) until P77b; it keeps only Agent.moveLeaf, the
// move itself inside the agent's operation lock. The steps, results and errors are unchanged.
// session_before_tree and session_tree keep their names and shapes (defined here with defineEvent,
// as P72 and P74 moved subagent_start/stop and the compaction events).
//
// P79 (D79): the questions a host asks before it leaves a session too — session_before_fork and
// session_before_switch, the kernel registry's runSessionBeforeFork / runSessionBeforeSwitch until
// P78 (pi fires them from AgentSessionRuntime, its product layer). The same extension defines them;
// TreeNavigation runs them, with the rules they had. Names and shapes unchanged.
import { createServiceKey, SessionError, TauError, userContentText, } from "@yophon/tau-kernel";
/**
 * Collect the entries a navigation leaves behind (pi collectEntriesForBranchSummary, P67: moved
 * here from branch.ts, whose summarization went to @yophon/tau-ext-compaction; P78: from the kernel).
 */
export async function collectEntriesForBranchSummary(store, oldLeafId, targetId) {
    if (!oldLeafId) {
        return { entries: [], commonAncestorId: null };
    }
    const oldPath = new Set((await store.getPathToRoot(oldLeafId)).map((entry) => entry.id));
    const targetPath = await store.getPathToRoot(targetId);
    let commonAncestorId = null;
    for (let i = targetPath.length - 1; i >= 0; i--) {
        if (oldPath.has(targetPath[i].id)) {
            commonAncestorId = targetPath[i].id;
            break;
        }
    }
    const entries = [];
    let current = oldLeafId;
    while (current && current !== commonAncestorId) {
        const entry = await store.getEntry(current);
        if (!entry)
            throw new SessionError("invalid_session", `Entry ${current} not found`);
        entries.push(entry);
        current = entry.parentId;
    }
    entries.reverse();
    return { entries, commonAncestorId };
}
/**
 * pi's choice (P38c): a user or custom message moves the leaf to its parent and its text goes back
 * to edit and send again; any other entry is the leaf itself.
 */
export function editTarget(entry) {
    if (entry.type === "message" && entry.message.role === "user") {
        return { leafId: entry.parentId, editorText: userContentText(entry.message.content) };
    }
    if (entry.type === "custom_message")
        return { leafId: entry.parentId, editorText: userContentText(entry.content) };
    return { leafId: entry.id };
}
/** defineEvent by a name the augmentation above adds (cast: technical debt #42, as provider-events.ts). */
function define(api, event) {
    return api.defineEvent(event);
}
const NAVIGATION = createServiceKey("sessions.navigation");
/** The currently published navigation, if any. */
export function treeNavigationOf(registry) {
    return registry.events.service(NAVIGATION);
}
/**
 * /tree's navigation for one registry (like createCompaction: the events it dispatches are that
 * registry's). Navigating an agent of another registry would send the events to the wrong place.
 */
export function createTreeNavigation() {
    let beforeTree;
    let tree;
    let beforeFork;
    let beforeSwitch;
    /** session_before_tree: cancel short-circuits; summary/customInstructions merge (later wins). A failing handler fails the navigation. */
    const runBeforeTree = async (event, ctx) => {
        const merged = {};
        for (const handler of beforeTree?.handlers() ?? []) {
            const result = await handler({ type: "session_before_tree", ...event }, ctx);
            if (!result)
                continue;
            if (result.cancel)
                return { cancel: true };
            if (result.summary)
                merged.summary = result.summary;
            if (result.customInstructions !== undefined)
                merged.customInstructions = result.customInstructions;
            if (result.replaceInstructions !== undefined)
                merged.replaceInstructions = result.replaceInstructions;
            if (result.label !== undefined)
                merged.label = result.label;
        }
        return merged;
    };
    const navigation = {
        extension: {
            name: "tree-navigation",
            factory: (api) => {
                beforeTree = define(api, "session_before_tree");
                tree = define(api, "session_tree");
                beforeFork = define(api, "session_before_fork");
                beforeSwitch = define(api, "session_before_switch");
                // The first navigation a registry loads owns its events (P71: the first definer wins).
                if (!api.service(NAVIGATION))
                    api.provide(NAVIGATION, navigation);
            },
        },
        async runSessionBeforeFork(event, ctx) {
            for (const handler of beforeFork?.handlers() ?? []) {
                const result = await handler({ type: "session_before_fork", ...event }, ctx);
                if (result?.cancel)
                    return result;
            }
            return {};
        },
        async runSessionBeforeSwitch(event, ctx) {
            for (const handler of beforeSwitch?.handlers() ?? []) {
                const result = await handler({ type: "session_before_switch", ...event }, ctx);
                if (result?.cancel)
                    return { cancelled: true };
            }
            return { cancelled: false };
        },
        async navigate(agent, entryId, options) {
            const target = options?.target ?? editTarget;
            const ctx = agent.extensionContext();
            let cancelled = false;
            let planned = false;
            let editorText;
            let fromExtension = false;
            const result = await agent.moveLeaf(async ({ oldLeafId, signal, store }) => {
                if (oldLeafId === entryId)
                    return undefined;
                const targetEntry = await store.getEntry(entryId);
                if (!targetEntry)
                    throw new SessionError("not_found", `Entry ${entryId} not found`);
                const { entries, commonAncestorId } = await collectEntriesForBranchSummary(store, oldLeafId, entryId);
                const preparation = {
                    targetId: entryId,
                    oldLeafId,
                    commonAncestorId,
                    entriesToSummarize: entries,
                    userWantsSummary: options?.summarize !== false,
                    customInstructions: options?.customInstructions,
                    ...(options?.replaceInstructions !== undefined ? { replaceInstructions: options.replaceInstructions } : {}),
                    ...(options?.label !== undefined ? { label: options.label } : {}),
                };
                const hook = await runBeforeTree({ preparation, signal }, ctx);
                if (hook.cancel || signal.aborted) {
                    cancelled = true;
                    return undefined;
                }
                // pi: handlers may override the instructions, whether they replace the prompt, and the label.
                const replaceInstructions = hook.replaceInstructions ?? options?.replaceInstructions;
                const label = (hook.label ?? options?.label)?.trim();
                let summaryText = hook.summary?.summary;
                let summaryDetails = hook.summary?.details;
                let summaryUsage = hook.summary?.usage;
                const summarizer = options?.summarizer;
                if (!summaryText && summarizer && options?.summarize !== false && entries.length > 0) {
                    try {
                        const generated = await summarizer({
                            entries,
                            customInstructions: hook.customInstructions ?? options?.customInstructions,
                            ...(replaceInstructions !== undefined ? { replaceInstructions } : {}),
                            signal,
                        });
                        summaryText = generated.summary;
                        summaryDetails = generated.details;
                        summaryUsage = generated.usage;
                    }
                    catch (error) {
                        // As in pi: an aborted summary generation cancels the navigation.
                        if (error instanceof TauError && error.code === "aborted") {
                            cancelled = true;
                            return undefined;
                        }
                        throw error;
                    }
                }
                if (signal.aborted) {
                    cancelled = true;
                    return undefined;
                }
                const destination = target(targetEntry);
                editorText = destination.editorText;
                fromExtension = hook.summary !== undefined;
                planned = true;
                return {
                    leafId: destination.leafId,
                    ...(summaryText
                        ? {
                            branchSummary: {
                                summary: summaryText,
                                details: summaryDetails,
                                usage: summaryUsage,
                                fromHook: fromExtension || undefined,
                            },
                        }
                        : {}),
                    // pi: the label goes on the summary entry, or on the target when there is no summary.
                    ...(label ? { label: summaryText ? { text: label } : { text: label, entryId } } : {}),
                };
            }, options?.signal ? { signal: options.signal } : undefined);
            if (!result.moved)
                return { cancelled: cancelled || planned };
            await tree?.notify({
                type: "session_tree",
                newLeafId: result.newLeafId,
                oldLeafId: result.oldLeafId,
                summaryEntry: result.summaryEntry,
                fromExtension,
            }, ctx);
            return editorText !== undefined ? { cancelled: false, editorText } : { cancelled: false };
        },
    };
    return navigation;
}
