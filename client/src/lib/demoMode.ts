const truthy = new Set(["1", "true", "yes", "on", "public"]);
const value = String(import.meta.env.VITE_AIRWAVES_DEMO ?? "").toLowerCase();

/**
 * Demo mode: sample data stands in whenever no manager answers. Set
 * VITE_AIRWAVES_DEMO=1 at build time. Never set on device builds.
 */
export const demoModeEnabled = truthy.has(value);

/**
 * Public demo (VITE_AIRWAVES_DEMO=public, `npm run build:demo`): a standalone
 * site that never contacts a manager, for hosting on the internet.
 */
export const demoOnly = value === "public";
