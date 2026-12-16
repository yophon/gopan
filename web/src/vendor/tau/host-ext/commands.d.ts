import { type ExtensionContext, type ExtensionHandler, type ExtensionRegistryHandle, type ImageContent, type UserContent } from "@yophon/tau-kernel";
/** A command's output: text to show, or a prompt to send (P44: with images, e.g. an MCP prompt's). */
export type RegisteredCommandResult = string | {
    action: "prompt";
    text: string;
    images?: ImageContent[];
} | undefined;
/** One argument completion (pi AutocompleteItem): `value` replaces the text after "/name ". */
export interface CommandCompletion {
    value: string;
    label: string;
    description?: string;
}
/** Host-invocable command (e.g. "/checkpoint" in a REPL). */
export interface RegisteredCommand {
    name: string;
    /**
     * What the user types after "/": the name, or `name:N` when several extensions
     * register the same name (pi: every one of them gets its occurrence suffix).
     */
    invocationName?: string;
    description: string;
    /** P41: left out of command lists (menus, /help) but still run when typed (pi enableSkillCommands: false). */
    hidden?: boolean;
    /** Where the command comes from, for hooks (P44): "skill", "prompt" (a template), "mcp"; absent = an extension's own. */
    source?: string;
    handler: (args: string, ctx: ExtensionContext) => Promise<RegisteredCommandResult> | RegisteredCommandResult;
    /** Completions for the text typed after "/name " (pi); null or [] = none. */
    getArgumentCompletions?: (argumentPrefix: string) => CommandCompletion[] | null | Promise<CommandCompletion[] | null>;
}
/**
 * Fired by hosts before a command the user typed sends the prompt it expands to (P44,
 * tau; Claude Code's UserPromptExpansion hook): skills, prompt templates, MCP prompts.
 * A result with `cancel` drops the prompt; `reason` says why.
 */
export interface CommandPromptEvent {
    type: "command_prompt";
    /** The command's name as typed, without "/". */
    command: string;
    args: string;
    /** "skill" | "prompt" | "mcp" | "extension": where the command comes from. */
    source: string;
    /** The prompt it expands to. */
    text: string;
}
export type CommandPromptEventResult = {
    cancel?: boolean;
    reason?: string;
} | undefined;
/** The user content a command's prompt sends: its text, followed by its images. */
export declare function commandPromptContent(output: {
    text: string;
    images?: ImageContent[];
}): UserContent;
/** The command members of a host's api (P78: were the kernel's registerCommand/getCommands, and sendUserMessage's expandPromptTemplates). */
export interface CommandHostApi {
    /** Register a slash command. The same extension registering a name again replaces it; another extension's gets `name:N` (P44). */
    registerCommand(name: string, options: Omit<RegisteredCommand, "name" | "invocationName">): void;
    /** Slash commands registered in this session (pi getCommands; `source` is the registering extension). */
    getCommands(): {
        name: string;
        description: string;
        source: string;
    }[];
    /**
     * Handle text like typed input (pi sendUserMessage's expandPromptTemplates, P43): when it names a
     * registered command, run it and return true — the prompt it returns is sent with the text's
     * images and `deliverAs`, text it returns goes to ctx.ui.notify(text, "info"), a failure is
     * reported as "send_user_message". False when it names none (or no agent is attached): the caller
     * sends it as a message.
     */
    runCommandText(content: UserContent, options?: {
        deliverAs?: "steer" | "followUp";
    }): boolean;
}
/** What running a command came to: hosts show `text`, send `content`, say `blocked`. */
export type CommandOutcome = {
    kind: "unknown";
} | {
    kind: "output";
    text: string;
} | {
    kind: "prompt";
    content: UserContent;
} | {
    kind: "blocked";
    reason?: string;
} | {
    kind: "done";
};
export interface RunCommandOptions {
    /** Typed by the user: command_prompt handlers may stop the prompt it returns (P44); a sent command skips them. */
    typed?: boolean;
    /** Join the prompt it returns, after its own (a sent message's images). */
    images?: ImageContent[];
    /** Called once the handler returned, before command_prompt (the CLI flushes the writes it made). */
    afterHandler?: () => void | Promise<void>;
}
/** The commands of one host (one registry). */
export interface CommandTable {
    readonly commands: ReadonlyMap<string, RegisteredCommand>;
    /** The maps registrations fill; the host clears them before replaying the live registrations (P95). */
    readonly maps: Map<string, unknown>[];
    /**
     * The api members one extension gets. P95: a registration is handed to `register` as a replay
     * (it fills the maps); the host publishes it with the extension and replays the live ones in
     * order when one goes, so suffixes come out as if the unloaded extension never registered.
     */
    api(extension: string, register: (replay: () => void) => void): CommandHostApi;
    runCommand(name: string, args: string, ctx: ExtensionContext, options?: RunCommandOptions): Promise<CommandOutcome>;
}
type CommandPromptHandler = ExtensionHandler<CommandPromptEvent, CommandPromptEventResult>;
/** The command_prompt channel as the table needs it (looked up by name by the host, #42). */
export interface CommandPromptChannel {
    handlers(): readonly CommandPromptHandler[];
    guarded<R>(run: () => R | Promise<R>): Promise<R | undefined>;
}
/** A host's command table; `registry` and `channel` are read when used (the registry attaches later). */
export declare function createCommandTable(registry: () => ExtensionRegistryHandle | undefined, channel: () => CommandPromptChannel | undefined): CommandTable;
export {};
