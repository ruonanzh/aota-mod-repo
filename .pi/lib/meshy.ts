import { askAssetPermissionResult, type TripoSettings } from "./tripo.ts";

export type MeshySettings = TripoSettings;

export interface MeshyConfig extends MeshySettings {
  readonly baseUrl: string;
  readonly apiKey: string;
}

export const MESHY_BASE_URLS = {
  cn: "https://api.meshy.cn/openapi/v2",
  global: "https://api.meshy.ai/openapi/v2",
} as const;

interface SettingsSource {
  getSettings(): unknown;
}

interface CredentialSource {
  modelRegistry: {
    getApiKeyForProvider(provider: string): Promise<string | undefined>;
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function getMeshySettings(pi: SettingsSource): Readonly<MeshySettings> {
  const settings = pi.getSettings();
  if (!isRecord(settings)) throw new Error("MESHY_CONFIG_INVALID: expected a settings object.");
  const config = settings.meshy;
  if (config !== undefined && !isRecord(config))
    throw new Error("MESHY_CONFIG_INVALID: expected a Meshy settings object.");

  const region = config?.region === undefined ? "cn" : config.region;
  const confirmBeforeUse = config?.confirmBeforeUse === undefined ? true : config.confirmBeforeUse;
  if ((region !== "cn" && region !== "global") || typeof confirmBeforeUse !== "boolean")
    throw new Error("MESHY_CONFIG_INVALID: check the Meshy region and confirmation settings.");
  return Object.freeze({ region, confirmBeforeUse });
}

/** Contains a secret. Keep this object out of tool results and logs. */
export async function getMeshyConfig(pi: SettingsSource, ctx: CredentialSource): Promise<Readonly<MeshyConfig>> {
  const settings = getMeshySettings(pi);
  const apiKey = (await ctx.modelRegistry.getApiKeyForProvider(`meshy-${settings.region}`))?.trim();
  if (!apiKey) throw new Error("MESHY_KEY_REQUIRED: configure the selected Meshy site in app settings.");
  return Object.freeze({ ...settings, baseUrl: MESHY_BASE_URLS[settings.region], apiKey });
}

export async function askMeshyPermission(
  ctx: Parameters<typeof askAssetPermissionResult>[0],
  settings: Pick<MeshySettings, "confirmBeforeUse">,
  options: { title: string; message: string; signal?: AbortSignal },
): Promise<boolean> {
  return (await askMeshyPermissionResult(ctx, settings, options)) === "confirmed";
}

export function askMeshyPermissionResult(
  ctx: Parameters<typeof askAssetPermissionResult>[0],
  settings: Pick<MeshySettings, "confirmBeforeUse">,
  options: { title: string; message: string; signal?: AbortSignal },
) {
  return askAssetPermissionResult(ctx, settings, options, { provider: "meshy", operation: "image" });
}
