import { type Agent, type EventBus, type ExtensionContext, type InlineExtension, type SessionEntry, type SessionStore, type TauAbortSignal, type Usage } from "@yophon/tau-kernel";
declare module "@yophon/tau-kernel" {
    interface ExtensionEventMap {
        session_before_tree: {
            event: SessionBeforeTreeEvent;
            result: SessionBeforeTreeResult;
        };
        session_tree: {
            event: SessionTreeEvent;
            result: undefined;
        };
        session_before_fork: {
            event: SessionBeforeForkEvent;
            result: SessionBeforeForkResult;
        };
        session_before_switch: {
            event: SessionBeforeSwitchEvent;
            result: SessionBeforeSwitchResult;
        };
    }
}
/** Fired before forking a session; may cancel the fork. */
export interface SessionBeforeForkEvent {
    type: "session_before_fork";
    entryId: string;
    position: "before" | "at";
}
/** pi also has skipConversationRestore (product-layer restore concern); tau omits it. */
export type SessionBeforeForkResult = {
    cancel?: boolean;
} | undefined;
/** Fired before the host switches to another session (pi shape). Handlers may cancel. */
export interface SessionBeforeSwitchEvent {
    type: "session_before_switch";
    reason: "new" | "resume";
    targetSessionFile?: string;
}
export type SessionBeforeSwitchResult = {
    cancel?: boolean;
} | undefined;
/** What a tree navigation is about to do (pi TreePreparation). */
export interface TreePreparation {
    targetId: string;
    oldLeafId: string | null;
    commonAncestorId: string | null;
    entriesToSummarize: SessionEntry[];
    /** P40d (pi): whether the user asked for a summary of the branch left behind. */
    userWantsSummary: boolean;
    customInstructions?: string;
    /** P40d (pi): customInstructions replace the default prompt instead of being appended. */
    replaceInstructions?: boolean;
    /** P40d (pi): a label for the branch summary entry. */
    label?: string;
}
/** Fired before tree navigation; may cancel it or supply the branch summary. */
export interface SessionBeforeTreeEvent {
    type: "session_before_tree";
    preparation: TreePreparation;
    /** Aborts with the navigation (pi: required). */
    signal: TauAbortSignal;
}
export type SessionBeforeTreeResult = {
    cancel?: boolean;
    /** Extension-provided summary; skips generation. */
    summary?: {
        summary: string;
        details?: unknown;
        usage?: Usage;
    };
    /** Override custom instructions for summarization. */
    customInstructions?: string;
    /** Override whether customInstructions replace the default prompt (P40d, pi). */
    replaceInstructions?: boolean;
    /** Override the label for the branch summary entry (P40d, pi). */
    label?: string;
} | undefined;
/** Fired after tree navigation completed. */
export interface SessionTreeEvent {
    type: "session_tree";
    newLeafId: string | null;
    oldLeafId: string | null;
    summaryEntry?: SessionEntry;
    fromExtension?: boolean;
}
/**
 * Writes the summary of the branch a navigation leaves (P74, D74), when no session_before_tree
 * handler supplied one: the entries left behind, oldest first, and the instructions as the
 * handlers left them. Throwing TauError("aborted") cancels the navigation; another error fails it.
 */
export type BranchSummarizer = (request: {
    entries: readonly SessionEntry[];
    customInstructions?: string;
    replaceInstructions?: boolean;
    signal: TauAbortSignal;
}) => Promise<{
    summary: string;
    details?: unknown;
    usage?: Usage;
}>;
/** Entries selected for branch summarization. */
export interface CollectEntriesResult {
    /** Entries to summarize in chronological order. */
    entries: SessionEntry[];
    /** Deepest common ancestor between the previous leaf and target entry. */
    commonAncestorId: string | null;
}
/**
 * Collect the entries a navigation leaves behind (pi collectEntriesForBranchSummary, P67: moved
 * here from branch.ts, whose summarization went to @yophon/tau-ext-compaction; P78: from the kernel).
 */
export declare function collectEntriesForBranchSummary(store: Pick<SessionStore, "getEntry" | "getPathToRoot">, oldLeafId: string | null, targetId: string): Promise<CollectEntriesResult>;
/** Where selecting an entry takes the leaf, and the text that goes back to an editor. */
export interface NavigationTarget {
    leafId: string | null;
    editorText?: string;
}
/**
 * pi's choice (P38c): a user or custom message moves the leaf to its parent and its text goes back
 * to edit and send again; any other entry is the leaf itself.
 */
export declare function editTarget(entry: SessionEntry): NavigationTarget;
export interface NavigateOptions {
    summarize?: boolean;
    customInstructions?: string;
    /** P40d (pi): customInstructions replace the default summary prompt. */
    replaceInstructions?: boolean;
    /** P40d (pi): a label for the branch summary entry (or the target, without a summary). */
    label?: string;
    signal?: TauAbortSignal;
    /**
     * P74: writes the summary of the branch left behind when no session_before_tree handler supplied
     * one (@yophon/tau-ext-compaction's Compaction.summarizer). Absent: no summary.
     */
    summarizer?: BranchSummarizer;
    /** Where the selected entry takes the leaf (default editTarget); a host may continue after a message instead. */
    target?: (entry: SessionEntry) => NavigationTarget;
}
/** What navigateTo returned (the branch_summary entry a move wrote is in session_tree, and Agent.moveLeaf's result). */
export interface NavigateResult {
    cancelled: boolean;
    editorText?: string;
}
/** /tree, and the questions before a fork or a switch, for one registry's agents. */
export interface TreeNavigation {
    /**
     * Register in the agent's registry: defines session_before_tree and session_tree, and (P79)
     * session_before_fork and session_before_switch. Without it navigate still works, without
     * events, and the two questions have no handlers to ask.
     */
    extension: InlineExtension;
    /**
     * Navigate the session tree to another entry (was Agent.navigateTo; pi navigateTree): summarize
     * the branch being left with `summarizer` (unless summarize: false or a session_before_tree
     * handler supplies or cancels it), move the leaf (Agent.moveLeaf: busy while a run holds the
     * agent, abort cancels), record the branch summary and the label, and rebuild the conversation.
     */
    navigate(agent: Agent, entryId: string, options?: NavigateOptions): Promise<NavigateResult>;
    /**
     * session_before_fork, before a host forks the session at an entry (P79: was the kernel
     * registry's runSessionBeforeFork): handlers in order, a cancel short-circuits and is returned.
     * A throwing handler fails the fork.
     */
    runSessionBeforeFork(event: Omit<SessionBeforeForkEvent, "type">, ctx: ExtensionContext): Promise<NonNullable<SessionBeforeForkResult>>;
    /**
     * session_before_switch, before a host switches to another session (P79: was the kernel
     * registry's runSessionBeforeSwitch): the first cancel wins (pi). A throwing handler fails the switch.
     */
    runSessionBeforeSwitch(event: Omit<SessionBeforeSwitchEvent, "type">, ctx: ExtensionContext): Promise<{
        cancelled: boolean;
    }>;
}
/** The currently published navigation, if any. */
export declare function treeNavigationOf(registry: {
    readonly events: EventBus;
}): TreeNavigation | undefined;
/**
 * /tree's navigation for one registry (like createCompaction: the events it dispatches are that
 * registry's). Navigating an agent of another registry would send the events to the wrong place.
 */
export declare function createTreeNavigation(): TreeNavigation;
