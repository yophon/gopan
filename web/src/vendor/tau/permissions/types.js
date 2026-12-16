/** Allows every call (what an agent without createToolPermissions does anyway). */
export const ALLOW_ALL_POLICY = {
    assess: (call) => ({ risk: call.declaredRisk ?? "medium", action: "allow" }),
};
