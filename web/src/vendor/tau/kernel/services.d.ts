/**
 * P101: typed services one extension provides to the others of the same registry. Borrowed: DSH's
 * typed keys whose lifetime follows the provider, pi's per-extension registrations (each extension
 * owns what it registered), OpenCode's prepared batch published at once (core/plugin.ts activate).
 * tau's choices: a key is an object compared by identity, its type parameter invariant; api.provide
 * only stages during the provider's setup and the value is visible from the moment its extension is
 * published until it is unloaded, its setup failed or the registry was disposed. A second provider of
 * a key is refused and its whole extension (with its children) rolled back, even if its setup caught
 * the error. Lookups see one registry's published values only: no global directory, no reflection,
 * no proxies, no restart of consumers. P108: hasProvider answers who provides a key now, so a plan
 * checks the provider a consumer named against the registry instead of trusting the declaration.
 */
import { TauError } from "./errors.js";
import type { ExtensionScope } from "./extension-scope.js";
declare const serviceValue: unique symbol;
/**
 * A typed service key (P101). Compared by identity: two keys with the same name are different
 * services. `T` is invariant: a key of a subtype is not a key of its supertype, nor the reverse.
 */
export interface ServiceKey<T> {
    /** For messages only; not unique. */
    readonly name: string;
    /** Type only (no runtime member): makes `T` invariant. */
    readonly [serviceValue]: (value: T) => T;
}
/** A new service key; share the key object between the provider and its consumers. */
export declare function createServiceKey<T>(name: string): ServiceKey<T>;
/** One registry's services: the published values and the keys claimed by setups still running. */
export declare class ServiceTable {
    private readonly published;
    /** Claimed by a setup in progress: a second claim conflicts even before the first is published. */
    private readonly reserved;
    /** Scopes refused for a duplicate provide: their setup fails even if it caught the error. */
    private readonly refused;
    /** api.provide: staged now, visible once `scope` is published, withdrawn with it. */
    provide(scope: ExtensionScope, key: unknown, value: unknown): void;
    /** Why `scope`'s setup must fail (a refused duplicate), if it must. */
    refusal(scope: ExtensionScope): TauError | undefined;
    /** The published value of `key`, or undefined (none, not yet published, withdrawn or stale). */
    get<T>(key: ServiceKey<T>): T | undefined;
    /**
     * P108: whether the extension named `name` provides `key` now. `name` is a top-level name, as in
     * `requires` and unload(): a service one of its api.plugin children provides is its own (it is
     * withdrawn with it), and a child's own name is no provider. False while the key is only claimed
     * by a setup in progress, once the provider left, and for an object that is not a key.
     */
    hasProvider(key: object, name: string): boolean;
    /** `key`'s entry while its provider is published and live. */
    private live;
    /** Who holds `key`: a live published provider or a live setup that claimed it (stale claims are dropped). */
    private ownerOf;
}
export {};
