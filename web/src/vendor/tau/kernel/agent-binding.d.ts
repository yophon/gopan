import type { ExtensionHostActions } from "./extension-types.js";
type Owner = {
    readonly isIdle: boolean;
    flush(): Promise<void>;
};
export declare class AgentBindings {
    private owner?;
    /** P121: the current owner's, called once a handover replaced it. */
    private onReplaced?;
    private token;
    private switching;
    private accepting;
    private actions;
    private readonly assertActive;
    constructor(assertActive: () => void);
    /** Whether the registry is still live (assertActive passes). */
    private active;
    attach(actions: ExtensionHostActions): void;
    lookup<K extends keyof ExtensionHostActions>(key: K): ExtensionHostActions[K];
    capture(): () => void;
    bind(actions: ExtensionHostActions, owner: Owner, onReplaced?: () => void): {
        check: () => void;
        writer: Readonly<Required<Pick<ExtensionHostActions, "sendMessage" | "trySendMessage" | "sendUserMessage" | "appendEntry" | "setSessionName" | "setLabel" | "setModel" | "setThinkingLevel" | "getAllTools" | "getActiveTools" | "setActiveTools">>>;
        hostAction: <K extends keyof ExtensionHostActions>(name: K) => ExtensionHostActions[K];
        readonly current: boolean;
    };
    handover<T extends Owner>(build: () => T): Promise<T>;
}
export {};
