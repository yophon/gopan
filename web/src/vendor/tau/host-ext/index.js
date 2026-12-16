// The extension points of a host with a user interface (P71, D71): keyboard shortcuts, message,
// entry and tool renderers, markdown transformers, widgets, header and footer items, diagnostics,
// command-line flags, input completion, and the host's events user_bash, ui_prompt_start,
// ui_prompt_end and project_trust. They used to live in the kernel's ExtensionRegistry
// (extensions.ts, P8–P44); the kernel only stored them for the CLI's terminal UI. The code,
// validation and conflict rules moved here as they were. A host gives createUiHost().points to
// ExtensionRegistry.load; every extension's api then has UiHostApi's members.
//
// P77b (D77b): the dialogs too — UiCapability and the forms (ui.ts, ui-form.ts) moved here from the
// kernel, and an agent's extensions get `ctx.ui` through AgentOptions.hostContext (hostUiContext),
// with the prompts that wait for the user bracketed by ui_prompt_start/end (was decorateUi).
//
// P78 (D78): slash commands too (commands.ts) — the command table, running a command, command_prompt
// and handling text like typed input (runCommandText) moved here from the kernel; UiHost.runCommand
// is the one dispatch the hosts share.
//
// P79 (D79): thinking_level_select too — an interactive host's question before it changes the
// reasoning level (pi fires it from AgentSession, its product layer); the kernel registry's
// runThinkingLevelSelectBefore / notifyThinkingLevelSelected until P78, same event and rules.
//
// Pure ES (no host APIs): any host with an interface can use it; the CLI does.
import { TauError, toError, } from "@yophon/tau-kernel";
import { createCommandTable, } from "./commands.js";
import { bracketDialogs } from "./ui.js";
export { commandPromptContent, } from "./commands.js";
export { askFormStepByStep, formErrors, formFieldError, formFieldTitle, formValueText, hasFormValue, initialFormValues, parseFormText, } from "./ui-form.js";
/** The host events a UiHost defines and dispatches. */
export const UI_HOST_EVENTS = [
    "user_bash",
    "ui_prompt_start",
    "ui_prompt_end",
    "project_trust",
    "command_prompt",
    "thinking_level_select",
];
/** A user_bash result is an object whose present fields have the right types. */
function isValidUserBashResult(value) {
    if (typeof value !== "object" || value === null || Array.isArray(value))
        return false;
    const result = value;
    if (result.cancel !== undefined && typeof result.cancel !== "boolean")
        return false;
    if (result.reason !== undefined && typeof result.reason !== "string")
        return false;
    if (result.command !== undefined && typeof result.command !== "string")
        return false;
    if (result.recordInContext !== undefined && typeof result.recordInContext !== "boolean")
        return false;
    return true;
}
const hosts = new WeakMap();
/** The UiHost serving a registry (the one whose points it was loaded with), if any. */
export function uiHostOf(registry) {
    return hosts.get(registry);
}
/** A fresh set of user interface extension points; give `points` to one ExtensionRegistry.load. */
export function createUiHost() {
    const shortcuts = new Map();
    const messageRenderers = new Map();
    const entryRenderers = new Map();
    const markdownTransformerMap = new Map();
    const toolRenderers = new Map();
    const widgets = new Map();
    const headerItems = new Map();
    const footerItems = new Map();
    const diagnostics = new Map();
    const flags = new Map();
    const flagOwners = new Map();
    const flagValues = new Map();
    let registry;
    const commandTable = createCommandTable(() => registry, () => registry?.channel("command_prompt"));
    const maps = [
        ...commandTable.maps,
        shortcuts,
        messageRenderers,
        entryRenderers,
        markdownTransformerMap,
        toolRenderers,
        widgets,
        headerItems,
        footerItems,
        diagnostics,
        flags,
        flagOwners,
    ];
    /** P95: the published registrations in order; the maps are what replaying them gives. */
    const registrations = [];
    const replayAll = () => {
        for (const map of maps)
            map.clear();
        for (const replay of registrations)
            replay();
    };
    const channel = (event) => registry?.channel(event);
    const getFlag = (name) => flagValues.get(name) ?? flags.get(name)?.default;
    const points = {
        events: UI_HOST_EVENTS,
        attach(attached) {
            if (registry && registry !== attached) {
                throw new TauError("invalid_extension", "A UiHost serves one registry; create another with createUiHost()");
            }
            registry = attached;
            hosts.set(attached, host);
        },
        api(name, staging) {
            // P95: each registration is published with this extension (a failed setup's never shows) and
            // taken out when it is unloaded: the maps are replayed from the live registrations in order,
            // so names, suffixes and first-wins flags come out as if it had never registered.
            const register = (replay, check) => staging.publish(() => {
                check?.();
                registrations.push(replay);
                replay();
                return () => {
                    const index = registrations.indexOf(replay);
                    if (index < 0)
                        return;
                    registrations.splice(index, 1);
                    replayAll();
                };
            });
            return {
                ...commandTable.api(name, register),
                registerShortcut: (shortcutName, options) => {
                    register(() => shortcuts.set(shortcutName, { name: shortcutName, ...options }));
                },
                registerMessageRenderer: (rendererName, options) => {
                    register(() => messageRenderers.set(rendererName, { name: rendererName, ...options }));
                },
                registerEntryRenderer: (rendererName, options) => {
                    register(() => entryRenderers.set(rendererName, { name: rendererName, ...options }));
                },
                registerMarkdownTransformer: (transformer) => {
                    if (typeof transformer !== "function") {
                        throw new TauError("invalid_extension", `registerMarkdownTransformer in "${name}" needs a function.`);
                    }
                    register(() => markdownTransformerMap.set(name, transformer));
                },
                registerToolRenderer: (rendererName, options) => {
                    register(() => toolRenderers.set(rendererName, { name: rendererName, ...options }));
                },
                registerWidget: (widgetName, options) => {
                    register(() => widgets.set(widgetName, { name: widgetName, ...options }));
                },
                registerHeaderItem: (itemName, options) => {
                    register(() => headerItems.set(itemName, { name: itemName, ...options }));
                },
                registerFooterItem: (itemName, options) => {
                    register(() => footerItems.set(itemName, { name: itemName, ...options }));
                },
                registerDiagnostic: (diagnosticName, options) => {
                    register(() => diagnostics.set(diagnosticName, { name: diagnosticName, ...options }));
                },
                registerFlag: (flagName, options) => {
                    if (options.default !== undefined && typeof options.default !== options.type) {
                        throw new TauError("invalid_extension", `Invalid default for flag "${flagName}": expected ${options.type}, got ${typeof options.default}`);
                    }
                    // First registration wins; the conflict is reported when this one is published.
                    register(() => {
                        if (flagOwners.has(flagName))
                            return;
                        flagOwners.set(flagName, name);
                        flags.set(flagName, { name: flagName, ...options });
                    }, () => {
                        const owner = flagOwners.get(flagName);
                        if (owner !== undefined)
                            staging.warn(`Flag "--${flagName}" conflicts with ${owner}`);
                    });
                },
                getFlag: (flagName) => getFlag(flagName),
            };
        },
    };
    decorators.set(points, (ui, ctx) => decorateUi(ui, ctx, channel));
    const host = {
        points,
        commands: commandTable.commands,
        runCommand: commandTable.runCommand,
        shortcuts,
        messageRenderers,
        entryRenderers,
        toolRenderers,
        widgets,
        headerItems,
        footerItems,
        diagnostics,
        flags,
        markdownTransformers: () => [...markdownTransformerMap.values()],
        setFlagValues(values) {
            for (const [name, value] of Object.entries(values))
                flagValues.set(name, value);
        },
        getFlag,
        async runUserBash(event, ctx) {
            const current = { type: "user_bash", ...event };
            const cancelled = (reason) => ({
                cancel: true,
                reason,
                command: current.command,
                recordInContext: current.recordInContext,
            });
            for (const handler of channel("user_bash")?.handlers() ?? []) {
                // Fail closed (pi 0.86.0): a throwing handler or a malformed result cancels the
                // command instead of letting it run unchecked.
                let result;
                try {
                    result = await handler(current, ctx);
                }
                catch (error) {
                    return cancelled(`user_bash handler failed: ${toError(error).message}`);
                }
                if (result === undefined || result === null)
                    continue;
                if (!isValidUserBashResult(result))
                    return cancelled("user_bash handler returned an invalid result");
                if (result.cancel)
                    return {
                        cancel: true,
                        reason: result.reason,
                        command: current.command,
                        recordInContext: current.recordInContext,
                    };
                if (result.command !== undefined)
                    current.command = result.command;
                if (result.recordInContext !== undefined)
                    current.recordInContext = result.recordInContext;
            }
            return { command: current.command, recordInContext: current.recordInContext };
        },
        async runProjectTrust(cwd, ctx) {
            for (const handler of channel("project_trust")?.handlers() ?? []) {
                const result = await handler({ type: "project_trust", cwd }, ctx);
                if (result && result.trusted !== "undecided")
                    return result;
            }
            return { trusted: "undecided" };
        },
        async runThinkingLevelSelectBefore(event, ctx) {
            const current = {
                type: "thinking_level_select",
                phase: "before",
                currentLevel: event.currentLevel,
                requestedLevel: event.requestedLevel,
                selectedLevel: event.requestedLevel,
            };
            for (const handler of channel("thinking_level_select")?.handlers() ?? []) {
                const result = await handler(current, ctx);
                if (!result)
                    continue;
                if (result.cancel)
                    return { cancel: true, reason: result.reason, level: current.selectedLevel };
                if (result.level !== undefined)
                    current.selectedLevel = result.level;
            }
            return { level: current.selectedLevel };
        },
        async notifyThinkingLevelSelected(event, ctx) {
            for (const handler of channel("thinking_level_select")?.handlers() ?? []) {
                await handler({
                    type: "thinking_level_select",
                    phase: "after",
                    currentLevel: event.previousLevel,
                    requestedLevel: event.requestedLevel,
                    selectedLevel: event.selectedLevel,
                }, ctx);
            }
        },
    };
    return host;
}
/** The ui_prompt_* channels a UiHost's registry defines, by the points it was loaded with. */
const decorators = new WeakMap();
/**
 * ctx.ui for extensions (P40d, pi): a prompt that waits for the user is bracketed by
 * ui_prompt_start and ui_prompt_end. Approvals do not go through it (pi: extension prompts only).
 * P71's HostExtensionPoints.decorateUi until P77b. P78b (debt #43): the wrapped ui keeps every
 * member of the host's, form bracketed too (bracketDialogs, ui.ts).
 */
function decorateUi(ui, ctx, channel) {
    const start = channel("ui_prompt_start");
    const end = channel("ui_prompt_end");
    if (!start || !end || (start.handlers().length === 0 && end.handlers().length === 0))
        return ui;
    const around = async (kind, title, run) => {
        const context = ctx();
        await start.notify({ type: "ui_prompt_start", reason: "ui_prompt", kind, title }, context);
        try {
            return await run();
        }
        finally {
            await end.notify({ type: "ui_prompt_end", reason: "ui_prompt", kind, title }, context);
        }
    };
    return bracketDialogs(ui, around);
}
/**
 * The AgentOptions.hostContext that hands an agent's extensions `ui` (P77b, D77b; was
 * AgentOptions.ui). With the UiHost of the agent's registry (uiHostOf), prompts that wait for the
 * user are bracketed by ui_prompt_start / ui_prompt_end (P40d; was HostExtensionPoints.decorateUi).
 * Without `ui` the members are empty: extensions see no ctx.ui, as when a host gave none.
 */
export function hostUiContext(ui, host) {
    const decorate = host ? decorators.get(host.points) : undefined;
    return (ctx) => (ui ? { ui: decorate ? decorate(ui, ctx) : ui } : {});
}
