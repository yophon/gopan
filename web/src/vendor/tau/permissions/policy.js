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
import { patchTargets } from "@yophon/tau-tools";
import { canonicalPath, deniesWholeTool, matchPermissionRules } from "./permission-rules.js";
/**
 * Modes from strictest to most permissive. ci allows what accept-edits does but never asks, so it sits
 * between supervised and accept-edits: a ci parent keeps an accept-edits child from asking (P53c).
 */
const MODE_ORDER = ["read-only", "supervised", "ci", "accept-edits", "autonomous", "bypass"];
/** The stricter of two permission modes (a subagent never outranks its parent). */
export function stricterMode(a, b) {
    if (b === undefined)
        return a;
    return MODE_ORDER.indexOf(b) < MODE_ORDER.indexOf(a) ? b : a;
}
/**
 * mode × risk → action. read-only denies everything non-read, supervised asks
 * for medium and high, autonomous asks only for high, bypass allows all.
 * accept-edits is supervised here; the default policy additionally allows file
 * edits inside the working directory in it (P26d, yo-agent / Claude Code). ci (P53c,
 * yo-agent's unattended mode) is accept-edits whose asks are denied instead (deniesAsks).
 */
export function resolvePolicyAction(mode, risk) {
    switch (mode) {
        case "bypass":
            return "allow";
        case "read-only":
            return risk === "low" ? "allow" : "deny";
        case "supervised":
        case "ci":
        case "accept-edits":
            return risk === "low" ? "allow" : "ask";
        case "autonomous":
            return risk === "high" ? "ask" : "allow";
    }
}
/**
 * Built-in protected paths. Entries are segment sequences matched anywhere in
 * the target path ("~/" is stripped); a trailing "*" prefix-matches a segment.
 * ".env*" therefore hits ".env", ".env.local", and "config/.env.prod".
 */
export const DEFAULT_PROTECTED_PATHS = [
    ".git",
    ".ssh",
    ".env*",
    "~/.tau/trust.json",
    "~/.tau/permissions.json",
    // Permission rules live here (P37a): the model may not quietly widen its own permissions.
    ".tau/settings.json",
    ".tau/settings.local.json",
];
const DEFAULT_DANGEROUS_PATTERNS = [
    {
        pattern: /\brm\s+(?:[^|;&>]*\s)?-(?:[a-z]*[rf][a-z]*|-recursive|-force|-no-preserve-root)\b/i,
        label: "rm with recursive/force flags",
    },
    { pattern: /\bsudo\b/, label: "sudo" },
    {
        pattern: /\bch(?:mod|own)\b[^|;&]*\s(?:-[a-zA-Z]*R[a-zA-Z]*|--recursive)\b[^|;&]*\s\/(?:\s|$)/,
        label: "recursive chmod/chown on /",
    },
    {
        pattern: /\b(?:curl|wget)\b[^|;&]*\|\s*(?:sudo\s+)?(?:ba|z|da|fi)?sh\b/i,
        label: "pipes a downloaded script into a shell",
    },
    { pattern: /\bgit\s+push\b[^|;&]*(?:--force\b(?!-)|\s-f\b)/, label: "git push --force" },
    {
        pattern: /(?:>\s*|\bdd\b[^|;&]*\bof=)\/dev\/(?!null\b|stdout\b|stderr\b|tty\b|zero\b)\w/i,
        label: "writes to a raw device",
    },
    { pattern: /\bmkfs\b/i, label: "mkfs" },
    {
        pattern: /:\(\)\s*\{\s*:\s*\|\s*:|(\w+)\s*\(\)\s*\{[^}]*\b\1\s*\|\s*\1\b/,
        label: "fork bomb",
    },
    // Windows: the Node host routes native commands to cmd.exe, so these run for real there.
    { pattern: /\b(?:rd|rmdir)\b[^|&\r\n]*\s\/s\b/i, label: "recursive directory removal (rd /s)" },
    { pattern: /\b(?:del|erase)\b[^|&\r\n]*\s\/[sqf]\b/i, label: "recursive/forced delete (del /s, /q, /f)" },
    { pattern: /\bformat(?:\.com)?\s+[a-z]:/i, label: "format drive" },
    { pattern: /\bdiskpart\b/i, label: "diskpart" },
    { pattern: /\breg(?:\.exe)?\s+delete\b/i, label: "registry delete" },
    {
        pattern: /\b(?:Remove-Item|ri)\b[^|;\r\n]*\s-(?:Recurse|Force|r|fo)\b/i,
        label: "PowerShell Remove-Item -Recurse/-Force",
    },
];
/** Argument keys probed for target paths on write/edit-shaped calls (content fields are deliberately excluded). */
const PATH_PROBE_KEYS = ["path", "file_path", "file", "filename", "dest", "target"];
/** Argument keys probed for the command text on bash-shaped calls. */
const COMMAND_PROBE_KEYS = ["command", "cmd", "script"];
const READ_TOOLS = new Set(["read", "listDir", "grep", "find", "ls"]);
const WRITE_TOOLS = new Set(["write", "edit", "apply_patch"]);
/** Tools accept-edits allows without asking (inside the working directory, off protected paths). */
const ACCEPT_EDITS_TOOLS = new Set(["write", "edit", "apply_patch", "memory_write"]);
/**
 * Whether a target path stays inside `cwd`: relative without escaping, or absolute
 * under it. Paths are compared in canonical form (P37a): `.`/`..` folded, and on
 * Windows the Git Bash, WSL and Cygwin spellings (`/d/…`, `/mnt/d/…`,
 * `/cygdrive/d/…`) read as the drive path, case-insensitively.
 */
export function isInsideCwd(path, cwd) {
    const target = path.replace(/\\/g, "/");
    const absolute = target.startsWith("/") || /^[A-Za-z]:/.test(target);
    if (!absolute && !cwd) {
        let depth = 0;
        for (const segment of target.split("/")) {
            if (segment === "..")
                depth--;
            else if (segment !== "" && segment !== ".")
                depth++;
            if (depth < 0)
                return false;
        }
        return true;
    }
    if (!cwd)
        return false;
    const base = canonicalPath(cwd, undefined);
    const resolved = canonicalPath(path, cwd);
    return resolved === base || resolved.startsWith(base === "/" ? "/" : `${base}/`);
}
/** Inside the working directory or one of the additional working directories (P37a). */
function isInsideWorkingDirectories(path, cwd, extra) {
    if (isInsideCwd(path, cwd))
        return true;
    return extra.some((dir) => {
        const base = canonicalPath(dir, cwd);
        const resolved = canonicalPath(path, cwd);
        return resolved === base || resolved.startsWith(`${base}/`);
    });
}
/** Shell tools: medium, high when the command matches a dangerous pattern (P40b: powershell like bash). */
const BASH_TOOLS = new Set(["bash", "powershell"]);
/** Lower-cased segments with `.` and `..` folded (P37a: `.tau/x/../settings.json` is the protected file it writes). */
function pathSegments(path) {
    const out = [];
    for (const segment of path.replace(/\\/g, "/").toLowerCase().split("/")) {
        if (segment === "" || segment === "." || segment === "~")
            continue;
        if (segment === "..") {
            // Above the start of a relative path: keep it, so an escape is not mistaken for a protected entry.
            if (out.length > 0 && out[out.length - 1] !== "..")
                out.pop();
            else
                out.push(segment);
            continue;
        }
        out.push(segment);
    }
    return out;
}
function segmentMatches(pattern, segment) {
    if (pattern.endsWith("*"))
        return segment.startsWith(pattern.slice(0, -1));
    return segment === pattern;
}
function pathHitsEntry(segments, entrySegments) {
    if (entrySegments.length === 0)
        return false;
    outer: for (let start = 0; start + entrySegments.length <= segments.length; start++) {
        for (let offset = 0; offset < entrySegments.length; offset++) {
            if (!segmentMatches(entrySegments[offset], segments[start + offset]))
                continue outer;
        }
        return true;
    }
    return false;
}
/** The files an edit-shaped call writes: apply_patch names them in its patch (P55a), the others in path arguments. */
function editTargets(call) {
    return call.toolName === "apply_patch" ? patchTargets(call.args.input) : probeStrings(call.args, PATH_PROBE_KEYS);
}
function probeStrings(args, keys) {
    const found = [];
    for (const key of keys) {
        const value = args[key];
        if (typeof value === "string" && value !== "")
            found.push(value);
    }
    return found;
}
const permissionPolicies = new WeakSet();
/** Whether `policy` came from createDefaultPolicy (and so has modes). */
export function isPermissionPolicy(policy) {
    return permissionPolicies.has(policy);
}
/**
 * The policy for a child an agent definition puts in `mode` (ext-subagents): the
 * parent's own forChild when it is a permission policy; otherwise the stricter
 * decision of the parent's policy and a default policy in that mode, so a foreign
 * policy keeps its say and the mode still holds.
 */
export function childPolicy(parent, mode) {
    if (isPermissionPolicy(parent))
        return parent.forChild(mode);
    const inMode = createDefaultPolicy({ mode });
    const parentChild = parent.forChild?.() ?? parent;
    const weight = { allow: 0, ask: 1, deny: 2 };
    return {
        assess(call) {
            const a = parentChild.assess(call);
            const b = inMode.assess(call);
            return weight[b.action] > weight[a.action] ? b : a;
        },
        deniesTool: (toolName) => parentChild.deniesTool?.(toolName) ?? false,
        deniesAsks: () => parentChild.deniesAsks?.(),
    };
}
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
export function createDefaultPolicy(options) {
    const protectedEntries = [...DEFAULT_PROTECTED_PATHS, ...(options?.protectedPaths ?? [])].map((entry) => ({
        entry,
        segments: pathSegments(entry),
    }));
    const dangerousPatterns = [
        ...DEFAULT_DANGEROUS_PATTERNS,
        ...(options?.dangerousPatterns ?? []).map((pattern) => ({ pattern, label: "custom dangerous pattern" })),
    ];
    const classify = (call) => {
        if (READ_TOOLS.has(call.toolName))
            return { risk: "low" };
        if (WRITE_TOOLS.has(call.toolName)) {
            for (const target of editTargets(call)) {
                const segments = pathSegments(target);
                for (const { entry, segments: entrySegments } of protectedEntries) {
                    if (pathHitsEntry(segments, entrySegments)) {
                        return {
                            risk: "high",
                            reason: `"${target}" touches protected path "${entry}"`,
                            protectedPath: entry,
                        };
                    }
                }
            }
            return { risk: "medium" };
        }
        if (BASH_TOOLS.has(call.toolName)) {
            for (const command of probeStrings(call.args, COMMAND_PROBE_KEYS)) {
                for (const { pattern, label } of dangerousPatterns) {
                    if (pattern.test(command))
                        return { risk: "high", reason: `command matches: ${label}` };
                }
            }
            return { risk: "medium" };
        }
        return { risk: call.declaredRisk ?? "medium" };
    };
    const workingDirectories = () => options?.workingDirectories?.() ?? [];
    const decide = (call, mode) => {
        const { risk, reason, protectedPath } = classify(call);
        const base = {
            risk,
            ...(protectedPath ? { protectedPath } : {}),
            riskText: `${risk}-risk tool call in ${mode} mode`,
        };
        const rules = options?.rules?.();
        const match = rules
            ? matchPermissionRules(rules, { toolName: call.toolName, args: call.args, cwd: call.cwd, home: options?.home })
            : undefined;
        if (match) {
            const rule = {
                kind: match.kind,
                text: match.rule.text,
                ...(match.rule.source ? { source: match.rule.source } : {}),
            };
            const from = match.rule.source ? ` in ${match.rule.source}` : "";
            if (match.kind === "deny")
                return { ...base, action: "deny", reason: `${rule.text} (deny rule${from})`, rule };
            if (match.kind === "ask")
                return { ...base, action: "ask", reason: `${rule.text} (ask rule${from})`, rule };
            // allow: no say in read-only (still read-only) or bypass (allows anyway); never over protected paths.
            if (mode !== "read-only" && mode !== "bypass" && !protectedPath) {
                return { ...base, action: "allow", reason: reason ?? `${rule.text} (allow rule${from})`, rule };
            }
        }
        if ((mode === "accept-edits" || mode === "ci") && risk !== "high" && ACCEPT_EDITS_TOOLS.has(call.toolName)) {
            const targets = editTargets(call);
            const extra = workingDirectories();
            if (targets.every((target) => isInsideWorkingDirectories(target, call.cwd, extra))) {
                return { ...base, action: "allow", reason };
            }
            return { ...base, action: "ask", reason: reason ?? "edit outside the working directory" };
        }
        return { ...base, action: resolvePolicyAction(mode, risk), reason };
    };
    const build = (start) => {
        let current = start;
        const policy = {
            assess(call, mode) {
                const decision = decide(call, mode ?? current);
                options?.onDecision?.(call, decision);
                return decision;
            },
            deniesTool(toolName) {
                const rules = options?.rules?.();
                return rules ? deniesWholeTool(rules, toolName) : false;
            },
            mode: () => current,
            setMode(mode) {
                current = mode;
            },
            deniesAsks: () => (current === "ci" ? "ci mode never asks" : undefined),
            forChild: (mode) => build(stricterMode(current, mode)),
        };
        permissionPolicies.add(policy);
        return policy;
    };
    return build(options?.mode ?? "supervised");
}
