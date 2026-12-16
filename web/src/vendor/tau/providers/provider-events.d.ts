import { type ChatStreamEvent, type ChatTransport, type Extension, type ExtensionContext, type TransportRequest } from "@yophon/tau-kernel";
declare module "@yophon/tau-kernel" {
    interface ExtensionEventMap {
        before_provider_headers: {
            event: BeforeProviderHeadersEvent;
            result: undefined;
        };
        before_provider_request: {
            event: BeforeProviderRequestEvent;
            result: BeforeProviderRequestEventResult;
        };
        after_provider_response: {
            event: AfterProviderResponseEvent;
            result: undefined;
        };
        provider_stream_event: {
            event: ProviderStreamEvent;
            result: undefined;
        };
    }
}
/**
 * Fired before every provider request (P23d, pi 0.80.4): handlers edit
 * `headers` in place — a string adds or replaces, null deletes — and the
 * changes are applied after the transport's configured headers. The transport's
 * own headers are not visible here (D21). The return value is ignored.
 */
export interface BeforeProviderHeadersEvent {
    type: "before_provider_headers";
    headers: Record<string, string | null>;
}
/** Fired before a provider request is sent (P40d, pi): a handler's non-undefined result replaces the payload. */
export interface BeforeProviderRequestEvent {
    type: "before_provider_request";
    payload: unknown;
}
export type BeforeProviderRequestEventResult = unknown;
/** Fired after a provider response arrives and before its stream is read (P40d, pi). */
export interface AfterProviderResponseEvent {
    type: "after_provider_response";
    status: number;
    headers: Record<string, string>;
}
/** Fired for each parsed provider stream event before tau converts it (P40d, pi). Read-only. */
export interface ProviderStreamEvent {
    type: "provider_stream_event";
    provider: string;
    api: string;
    model: string;
    data: unknown;
}
/** What a providers transport accepts beyond the kernel's request (P77a: the kernel's TransportRequest fields until P76). */
export interface ProviderRequest extends TransportRequest {
    /**
     * Header changes (P23d, pi ProviderHeaders): a string adds or replaces, null deletes,
     * case-insensitively, after the transport's configured headers.
     */
    headers?: Record<string, string | null>;
    /** P40d (pi before_provider_request): the request body just before it is sent; a value returned replaces it. */
    onPayload?: (payload: unknown) => Promise<unknown>;
    /** P40d (pi after_provider_response): the status and headers, before the stream is read. */
    onResponse?: (response: {
        status: number;
        headers: Record<string, string>;
    }) => Promise<void>;
    /** P40d (pi provider_stream_event): each parsed stream event, before it is converted. */
    onStreamEvent?: (data: unknown) => void;
}
/**
 * A transport that may honor ProviderRequest's fields (the four built-in protocols do, and say so).
 * Interchangeable with the kernel's ChatTransport: the extra request fields are optional.
 */
export type ProviderTransport = ((request: ProviderRequest) => AsyncGenerator<ChatStreamEvent>) & {
    provider?: string;
    api?: string;
    /** The transport applies ProviderRequest.headers; required before before_provider_headers handlers may run (P23d). */
    supportsHeaders?: boolean;
    /** The transport calls onPayload / onResponse / onStreamEvent (P40d); required before those handlers may run. */
    supportsProviderEvents?: boolean;
};
export interface ProviderEvents {
    /** Defines the four events (P71 defineEvent, names unchanged). Load it into the agent's registry. */
    readonly extension: Extension;
    /**
     * The agent's transport with the four events bridged: for each request, before_provider_headers
     * handlers build the header changes, the other handlers become onPayload/onResponse/onStreamEvent.
     * `context` builds the agent's extension context (handlers get it). No handlers: the request
     * passes through untouched. Whatever the transport throws comes out as it was thrown (its
     * failureInfo, P76, is what retries and compaction read).
     */
    wrap(transport: ChatTransport, context: () => ExtensionContext): ChatTransport;
}
/** The four provider events for one registry: load `extension` there, wrap the agent's transports. */
export declare function createProviderEvents(): ProviderEvents;
/** The transport under a wrap() (or the transport itself): a child agent's requests skip the parent's handlers. */
export declare function unwrapProviderEvents(transport: ChatTransport): ChatTransport;
