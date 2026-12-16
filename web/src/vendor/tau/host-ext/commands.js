// Slash commands (P78, D78): the command table, running a command and the prompt it asks for, the
// command_prompt event, and handling text like typed input (pi sendUserMessage's
// expandPromptTemplates). The kernel held all of it from P8 (registerCommand), P43 (a sent
// `/command`) and P44 (name suffixes, command_prompt) until P77b; the code, the validation and the
// suffix rules moved here as they were. The four dispatches the CLI had (the kernel's
// runSentCommand, headless, the REPL, the hub) are one runCommand; each host keeps parsing what is
// typed its own way, mixed with its built-ins (P78 spec, out of scope).
//
// Types and functions only, no event names by key (technical debt #42): a package that registers
// commands without depending on a host (ext-memory, ext-resources, …) imports the types from
// `@yophon/tau-host-ext/commands` and calls `registerCommand?.(…)`.
import { TauError, toError, } from "@yophon/tau-kernel";
/** The user content a command's prompt sends: its text, followed by its images. */
export function commandPromptContent(output) {
    return output.images && output.images.length > 0
        ? [{ type: "text", text: output.text }, ...output.images]
        : output.text;
}
/** A host's command table; `registry` and `channel` are read when used (the registry attaches later). */
export function createCommandTable(registry, channel) {
    const commands = new Map();
    const commandOwners = new Map();
    const commandOccurrences = new Map();
    /** Register a command; duplicates get pi's occurrence suffixes (`name:1`, `name:2`, …). */
    const addCommand = (name, options, owner) => {
        // The same extension registering a name again replaces its command (pi keeps commands
        // per extension); only another extension's command of that name gets a suffix (P44).
        for (const [invocationName, command] of commands) {
            if (command.name === name && commandOwners.get(invocationName) === owner) {
                commands.set(invocationName, { name, ...options, invocationName });
                return;
            }
        }
        const occurrences = (commandOccurrences.get(name) ?? 0) + 1;
        commandOccurrences.set(name, occurrences);
        if (occurrences === 2) {
            // The first registration was plain `name`; it becomes `name:1` now that there are two.
            const first = commands.get(name);
            if (first) {
                commands.delete(name);
                commands.set(`${name}:1`, { ...first, invocationName: `${name}:1` });
                commandOwners.set(`${name}:1`, commandOwners.get(name) ?? owner);
                commandOwners.delete(name);
            }
        }
        let invocationName = occurrences > 1 ? `${name}:${occurrences}` : name;
        for (let suffix = occurrences; commands.has(invocationName); suffix++)
            invocationName = `${name}:${suffix + 1}`;
        commands.set(invocationName, { name, ...options, invocationName });
        commandOwners.set(invocationName, owner);
    };
    /** command_prompt (P44): a cancel from any handler drops the prompt. */
    const runCommandPrompt = async (event, ctx) => {
        const prompts = channel();
        for (const handler of prompts?.handlers() ?? []) {
            const result = await prompts?.guarded(() => handler({ type: "command_prompt", ...event }, ctx));
            if (result?.cancel)
                return { cancel: true, ...(result.reason ? { reason: result.reason } : {}) };
        }
        return { cancel: false };
    };
    const runCommand = async (name, args, ctx, options) => {
        const command = commands.get(name);
        if (!command)
            return { kind: "unknown" };
        const output = await command.handler(args, ctx);
        await options?.afterHandler?.();
        if (typeof output === "string")
            return { kind: "output", text: output };
        if (output?.action !== "prompt")
            return { kind: "done" };
        if (options?.typed) {
            // P44: UserPromptExpansion hooks may stop the prompt the command expands to.
            const expansion = await runCommandPrompt({ command: name, args, source: command.source ?? "extension", text: output.text }, ctx);
            if (expansion.cancel)
                return { kind: "blocked", ...(expansion.reason ? { reason: expansion.reason } : {}) };
        }
        const images = [...(output.images ?? []), ...(options?.images ?? [])];
        return { kind: "prompt", content: commandPromptContent({ text: output.text, images }) };
    };
    /** The command a text names, with its arguments (P43: the kernel's commandOf). */
    const commandOf = (content) => {
        const text = typeof content === "string"
            ? content
            : content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n");
        if (!text.startsWith("/"))
            return undefined;
        const space = text.search(/\s/);
        const name = (space === -1 ? text : text.slice(0, space)).slice(1);
        return commands.has(name) ? { name, args: space === -1 ? "" : text.slice(space + 1).trim() } : undefined;
    };
    return {
        commands,
        maps: [commands, commandOwners, commandOccurrences],
        runCommand,
        api(extension, register) {
            return {
                registerCommand: (commandName, options) => {
                    if (typeof commandName !== "string" || commandName === "") {
                        throw new TauError("invalid_extension", `Command registered by extension "${extension}" must have a non-empty string name. Use api.registerCommand("name", { description, handler }).`);
                    }
                    if (typeof options?.handler !== "function") {
                        throw new TauError("invalid_extension", `Command "/${commandName}" registered by extension "${extension}" must define handler().`);
                    }
                    register(() => addCommand(commandName, options, extension));
                },
                getCommands: () => [...commands.values()].map((command) => ({
                    name: command.invocationName ?? command.name,
                    description: command.description,
                    source: commandOwners.get(command.invocationName ?? command.name) ?? "extension",
                })),
                runCommandText: (content, options) => {
                    const handle = registry();
                    const contextOf = handle?.hostAction("extensionContext");
                    const found = commandOf(content);
                    if (!handle || !contextOf || !found)
                        return false;
                    // Run at once, even mid-run (P43); the prompt it returns is sent the usual way.
                    void (async () => {
                        try {
                            const ctx = contextOf();
                            const images = typeof content === "string" ? [] : content.filter((part) => part.type === "image");
                            const outcome = await runCommand(found.name, found.args, ctx, { images });
                            // The host shows its text (P77b's commandOutput, the kernel's ui.notify before).
                            if (outcome.kind === "output")
                                ctx.ui?.notify(outcome.text, "info");
                            else if (outcome.kind === "prompt") {
                                const deliverAs = options?.deliverAs;
                                handle.hostAction("sendUserMessage")?.(outcome.content, deliverAs ? { deliverAs } : undefined);
                            }
                        }
                        catch (error) {
                            handle.reportError("send_user_message", toError(error).message);
                        }
                    })();
                    return true;
                },
            };
        },
    };
}
