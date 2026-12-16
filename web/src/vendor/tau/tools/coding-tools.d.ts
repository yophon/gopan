import { type BackgroundShell, type ExtensionToolContext, type FileSystem, type ImageProcessor, type Shell, type Tool } from "@yophon/tau-kernel";
declare module "@yophon/tau-kernel" {
    interface Tool {
        /** Self-declared risk for @yophon/tau-permissions' default policy. */
        risk?: "low" | "medium" | "high";
    }
}
/** Structured bash output for programmatic callers is capped at 1 MiB (pi STRUCTURED_OUTPUT_MAX_BYTES). */
export declare const BASH_STRUCTURED_OUTPUT_MAX_BYTES: number;
/**
 * Keep the first and last half of `maxBytes` (UTF-8) of `text`, cut at character
 * boundaries, with pi's `[... N bytes omitted ...]` marker between (pi readFullOutput).
 */
export declare function limitOutputBytes(text: string, maxBytes: number): {
    content: string;
    truncated: boolean;
};
export declare function mutationQueueKey(path: string, cwd?: string): string;
/** pi read's note for a model without image input. */
export declare const NON_VISION_IMAGE_NOTE = "[Current model does not support images. The image will be omitted from this request.]";
/** The image MIME type when the bytes start with that format's signature (pi detectSupportedImageMimeType). */
export declare function imageMimeType(bytes: Uint8Array): string | undefined;
/** How full the context is, for allow_large (P49): the estimate, the window, the reserve a compaction keeps free. */
export interface ReadContextUsage {
    tokens: number;
    contextWindow?: number;
    reserveTokens?: number;
}
/** read's options: images (P36d) and the context room allow_large reads into (P74). */
export interface ReadToolOptions {
    /** P36d: converts and shrinks images; without it images over 5 MB and BMP files are refused. */
    images?: ImageProcessor;
    /** False when the current model takes no images (read then says so, pi). */
    supportsImages?: () => boolean;
    /**
     * P74 (was ctx.getContextUsage): how full the calling agent's context is, for allow_large's
     * budget — e.g. @yophon/tau-ext-compaction's `(ctx) => compaction.usage(ctx)`. Absent or
     * without a window: a character budget, as for an unknown window.
     */
    contextUsage?: (ctx: ExtensionToolContext | undefined) => ReadContextUsage | undefined;
}
/**
 * A path as the model wrote it, without a leading "@" (pi stripAtPrefix: the model
 * copies `@file` references) and without the quotes a terminal adds around a
 * dropped file with spaces ("C:\My Shots\a.png", a tau addition, P36b).
 */
export declare function cleanReadPath(path: string): string;
/** The read tool (P68: exported on its own, D68). */
export declare function createReadTool(fs: FileSystem, imageOptions?: ReadToolOptions): Tool;
/** The write tool (P68: exported on its own). */
export declare function createWriteTool(fs: FileSystem): Tool;
interface TextEdit {
    oldText: string;
    newText: string;
}
/**
 * Apply edits to the original content (pi 1.x): every oldText must match exactly
 * one place, edits must not overlap, and nothing is written unless all succeed.
 */
export declare function applyEdits(content: string, edits: readonly TextEdit[], path: string): string;
/** The edit tool (P68: exported on its own). */
export declare function createEditTool(fs: FileSystem): Tool;
/**
 * P55a: Codex's apply_patch (apply-patch.ts). Not active by default: `--tools +apply_patch`,
 * settings' defaultTools or setActiveTools turn it on.
 */
/** The apply_patch tool, not active by default (P55a; P68: exported on its own). */
export declare function createApplyPatchTool(fs: FileSystem): Tool;
/** What bash returns for a command started in the background (Claude Code's wording). */
export declare function backgroundStartedText(id: string, outputPath: string): string;
/** What bash returns for a foreground command moved to the background (P39d, Claude Code's wording). */
export declare function backgroundMovedText(reason: "user" | "timeout", timeoutSeconds: number, id: string, outputPath: string): string;
/** The bash tool (P68: exported on its own). */
export declare function createBashTool(shell: Shell, background?: BackgroundShell): Tool;
/** pi's powershell tool (P40b; P68: exported on its own). */
export declare function createPowerShellTool(shell: Shell, background?: BackgroundShell): Tool;
/**
 * Stop a background command (P36a, Claude Code TaskStop). With powershell the description
 * names both shells (P68: exported on its own).
 */
export declare function createTaskStopTool(background: BackgroundShell, options?: {
    powershell?: boolean;
}): Tool;
/**
 * Build the default coding tool set from whatever capabilities the host
 * provides. Missing capabilities simply mean fewer tools — tau never
 * assumes a filesystem or shell exists. With readOnly (a read-only mode) the mutating
 * tools (write/edit/bash) are not registered at all, so they never reach the
 * request wire; the Agent's policy gate stays as the backstop for tools
 * registered by other paths.
 */
export declare function createCodingTools(capabilities: {
    fs?: FileSystem;
    shell?: Shell;
    background?: BackgroundShell;
    images?: ImageProcessor;
    /** P40b (pi's powershell tool): a shell that runs PowerShell, and its view of the background tasks. */
    powershell?: {
        shell: Shell;
        background?: BackgroundShell;
    };
}, options?: {
    readOnly?: boolean;
    supportsImages?: () => boolean;
    /** read's allow_large budget (P74, ReadToolOptions.contextUsage). */
    contextUsage?: ReadToolOptions["contextUsage"];
}): Tool[];
export {};
