// tau's session repositories (P69, D69): which sessions a place has and how they are kept in
// files. The kernel knows one SessionStore per agent (the entry format, InMemorySessionStore,
// SessionRecorder, restoreSession); listing, creating, opening, deleting and forking sessions, and
// the JSONL files they live in, are the host's and live here. Pure ES on the kernel's FileSystem
// capability: the CLI (Node) and the browser host (OPFS) share it.
//
// P78 (D78): /tree's navigation too (navigation.ts: createTreeNavigation, the branch summary's
// entries, the session_before_tree / session_tree events) — the kernel keeps Agent.moveLeaf.
// P79 (D79): and the questions before a fork or a switch (session_before_fork,
// session_before_switch), defined by the same extension and run by TreeNavigation.
export { JsonlSessionRepo, sessionDirSlug } from "./jsonl.js";
export { collectEntriesForBranchSummary, createTreeNavigation, editTarget, treeNavigationOf, } from "./navigation.js";
export { getEntriesToFork, InMemorySessionRepo, } from "./repo.js";
