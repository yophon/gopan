import { type ExtensionAPI, type ExtensionContext } from "@yophon/tau-kernel";
import type { ContextItem } from "./editable-items.js";
export interface EditableResultsOptions {
    /** Preview results over this many tokens (chars / 4); default 1/20 of the known window, at least 1000. */
    thresholdTokens?: number;
    /** Most characters one page returns (default 8000; never more than the threshold's characters). */
    maxPageChars?: number;
}
export interface EditableResults {
    /** Name of the paging tool register() adds. */
    readonly toolName: string;
    /** Register the paging tool. */
    register(api: ExtensionAPI): void;
    /** The working copy with eligible giant results previewed; unchanged items are the same objects. */
    preview(items: readonly ContextItem[], ctx: ExtensionContext): ContextItem[];
}
export declare const RESULT_PREVIEW_MARKER = "[tau:result ";
export declare function createEditableResults(options?: EditableResultsOptions): EditableResults;
