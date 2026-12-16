import type { TauAbortSignal } from "@yophon/tau-kernel";
import type { UiForm, UiFormResult } from "./ui-form.js";
declare module "@yophon/tau-kernel" {
    interface ExtensionContext {
        /**
         * The host's dialogs (P77b: supplied through AgentOptions.hostContext, see hostUiContext).
         * Headless hosts omit it and extensions must degrade gracefully.
         */
        ui?: UiCapability;
        /**
         * Whether project-local resources are trusted (pi; P77b: supplied through
         * AgentOptions.hostContext). Only an explicit host decision counts (D20-3): read project
         * settings, skills or prompts only when this returns true.
         */
        isProjectTrusted?: () => boolean;
    }
}
/** pi ExtensionUIDialogOptions: dismiss a dialog from code, or after `timeout` ms (it then resolves undefined). */
export interface UiDialogOptions {
    signal?: TauAbortSignal;
    timeout?: number;
}
/**
 * Optional UI capability a host may provide to extensions. Terminal hosts back
 * it with readline/TUI, web hosts with dialogs; headless hosts omit it and
 * extensions must degrade gracefully.
 */
export interface UiCapability {
    confirm(title: string, message?: string): Promise<boolean>;
    input(title: string, placeholder?: string): Promise<string | undefined>;
    /** `options` (pi, P45): hosts that cannot dismiss a dialog ignore it. */
    select(title: string, options: string[], dialog?: UiDialogOptions): Promise<string | undefined>;
    notify(message: string, level?: "info" | "warning" | "error"): void;
    /** Edit text in a full editor (pi ui.editor); undefined when cancelled. Hosts without one omit it. */
    editor?(title: string, prefill?: string): Promise<string | undefined>;
    /** Pick any number of options (tau, P35); undefined when cancelled. Hosts without one omit it. */
    selectMany?(title: string, options: string[]): Promise<string[] | undefined>;
    /**
     * Fill in a form in one dialog (tau, P44; MCP elicitation); undefined when cancelled,
     * also when `signal` aborts. Hosts without one omit it: askFormStepByStep asks field by field.
     */
    form?(form: UiForm, options?: {
        signal?: TauAbortSignal;
    }): Promise<UiFormResult | undefined>;
}
/** The ui_prompt kinds tau's dialogs are reported as (a subset of index.js's UIPromptKind). */
export type UiPromptKind = "confirm" | "input" | "select" | "editor";
/** Runs one dialog between ui_prompt_start and ui_prompt_end (index.js's decorateUi supplies it). */
export type UiPromptBracket = <T>(kind: UiPromptKind, title: string, run: () => Promise<T>) => Promise<T>;
/**
 * `ui` with its dialogs run through `around` (P78b, debt #43; P40d's decorateUi kept six members).
 * Every member the ui has is there: the dialogs bracketed, other methods forwarded, other members
 * read and written through, all with `ui` as `this` and looked up when used. A member the ui lacks
 * stays absent, so `"form" in` still tells whether the host has a form dialog.
 */
export declare function bracketDialogs<U extends UiCapability>(ui: U, around: UiPromptBracket): U;
