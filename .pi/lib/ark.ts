import { readStoredCredential } from "@earendil-works/pi-coding-agent";

type ArkRegion = "cn" | "global";
type ArkBilling = "agent-plan" | "payg";
type ArkSettingsKey = "ark-agent-plan" | "ark";

interface SettingsSource {
  getSettings(): unknown;
}

export interface ArkConfig {
  readonly billing: ArkBilling;
  readonly region: ArkRegion;
  readonly confirmBeforeUse: boolean;
  readonly baseUrl: string;
  readonly models: Readonly<{ image: string; video: string }>;
  readonly apiKey: string;
}

const sites = {
  cn: "https://ark.cn-beijing.volces.com",
  global: "https://ark.ap-southeast.bytepluses.com",
} as const;

const routes = {
  "ark-agent-plan": {
    billing: "agent-plan",
    path: "/api/plan/v3",
    models: {
      cn: { image: "doubao-seedream-5.5", video: "doubao-seedance-2.5-flash" },
      global: { image: "dola-seedream-5.5", video: "dreamina-seedance-2.5-flash" },
    },
  },
  ark: {
    billing: "payg",
    path: "/api/v3",
    models: {
      cn: { image: "doubao-seedream-5-5-261028", video: "doubao-seedance-2-5-flash-261115" },
      global: { image: "dola-seedream-5-5-261028", video: "dreamina-seedance-2-5-flash-261115" },
    },
  },
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readRoute(settings: Record<string, unknown>, provider: ArkSettingsKey, authPath?: string): ArkConfig | undefined {
  const config = settings[provider];
  if (config !== undefined && !isRecord(config)) {
    throw new Error(`ARK_CONFIG_INVALID: expected a ${provider} settings object.`);
  }
  const region = config?.region === undefined ? "cn" : config.region;
  const confirmBeforeUse = config?.confirmBeforeUse === undefined ? true : config.confirmBeforeUse;
  if ((region !== "cn" && region !== "global") || typeof confirmBeforeUse !== "boolean") {
    throw new Error(`ARK_CONFIG_INVALID: check the ${provider} region and confirmation settings.`);
  }
  // Read the saved entry without resolving environment credentials or refreshing OAuth.
  const stored = readStoredCredential(`${provider}-${region}`, authPath);
  const apiKey = stored?.type === "api_key" && typeof stored.key === "string" ? stored.key.trim() : "";
  if (!apiKey) return undefined;

  const route = routes[provider];
  return {
    billing: route.billing,
    region,
    confirmBeforeUse,
    baseUrl: sites[region] + route.path,
    models: Object.freeze({ ...route.models[region] }),
    apiKey,
  };
}

/** Resolves a route from local settings and credentials. Keep the returned key out of tool output and logs. */
export function getArkConfig(pi: SettingsSource, authPath?: string): Readonly<ArkConfig> {
  const settings = pi.getSettings();
  if (!isRecord(settings)) throw new Error("ARK_CONFIG_INVALID: expected a settings object.");
  const config = readRoute(settings, "ark-agent-plan", authPath) ?? readRoute(settings, "ark", authPath);
  if (!config) throw new Error("ARK_KEY_REQUIRED: configure an API key for the selected Ark or Ark Agent Plan site.");
  return Object.freeze(config);
}
