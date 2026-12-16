export declare function messageOf(cause: unknown): string;
/**
 * Network failures and overloaded or restarting servers, worth another connect
 * attempt (pi isTransientError). Errors the Platform's fetch throws count as
 * network failures; protocol, session, timeout and abort errors do not.
 */
export declare function isTransientError(error: unknown): boolean;
