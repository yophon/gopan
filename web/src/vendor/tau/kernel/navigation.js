// Moving the session's leaf (P78, D78): the mechanism under /tree — pi's SessionManager.branch and
// branchWithSummary, inside the agent's operation lock. Everything a navigation decides (which entry
// a selection leads to, the branch summary, the label, the text that goes back to an editor, the
// session_before_tree / session_tree events) is @yophon/tau-sessions' createTreeNavigation; it was
// this file's runNavigation from P50 (split out of agent.ts) to P77b. P113: the move is the session
// log's (AgentLog.moveLeaf): the standard log's SessionCoordinator.moveLeaf does it inside its own
// writer, with its own recorder (runLeafMove here until P112), and this file keeps the types.
