/** Optional helper. Copy this file into a mod repo that uses desktop Tripo settings. */
export interface TripoSettings {
  readonly region: "cn" | "global";
  readonly confirmBeforeUse: boolean;
}

export interface TripoConfig extends TripoSettings {
  readonly baseUrl: string;
  readonly apiKey: string;
}

interface SettingsSource {
  getSettings(): unknown;
}

interface CredentialSource {
  modelRegistry: {
    getApiKeyForProvider(provider: string): Promise<string | undefined>;
  };
}

type TripoOperation = "image" | "model";

interface ConfirmationContext {
  hasUI: boolean;
  signal?: AbortSignal;
  ui: {
    confirm(
      title: string,
      message: string,
      options?: { signal?: AbortSignal; timeout?: number },
    ): Promise<boolean>;
    confirmLocalized?(
      title: string,
      message: string,
      localization: { id: "tripo.credits"; operation: TripoOperation },
      options?: { signal?: AbortSignal; timeout?: number },
    ): Promise<boolean>;
  };
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Read once per tool invocation. Does not read credentials or make network requests. */
export function getTripoSettings(pi: SettingsSource): Readonly<TripoSettings> {
  const settings = pi.getSettings();
  if (!record(settings))
    throw new Error("TRIPO_CONFIG_INVALID: expected a settings object.");
  const config = settings.tripo;
  if (config !== undefined && !record(config))
    throw new Error("TRIPO_CONFIG_INVALID: expected a tripo settings object.");
  const region = config?.region === undefined ? "cn" : config.region;
  const confirmBeforeUse =
    config?.confirmBeforeUse === undefined ? true : config.confirmBeforeUse;
  if (
    (region !== "cn" && region !== "global") ||
    typeof confirmBeforeUse !== "boolean"
  )
    throw new Error(
      "TRIPO_CONFIG_INVALID: check Tripo region and confirmation settings.",
    );
  return Object.freeze({ region, confirmBeforeUse });
}

/** Contains a secret. Do not put this object in tool content, details, or logs. */
export async function getTripoConfig(
  pi: SettingsSource,
  ctx: CredentialSource,
): Promise<Readonly<TripoConfig>> {
  const settings = getTripoSettings(pi);
  const provider = settings.region === "cn" ? "tripo-cn" : "tripo-global";
  const apiKey = (
    await ctx.modelRegistry.getApiKeyForProvider(provider)
  )?.trim();
  if (!apiKey)
    throw new Error(
      "TRIPO_KEY_REQUIRED: configure the selected Tripo site in app settings.",
    );
  return Object.freeze({
    ...settings,
    baseUrl:
      settings.region === "cn"
        ? "https://openapi.tripo3d.com/v3"
        : "https://openapi.tripo3d.ai/v3",
    apiKey,
  });
}

/** Call before a paid operation. The caller decides which operations require permission. */
export async function askTripoPermission(
  ctx: ConfirmationContext,
  settings: Pick<TripoSettings, "confirmBeforeUse">,
  options: {
    message: string;
    title?: string;
    signal?: AbortSignal;
    operation?: TripoOperation;
  },
): Promise<boolean> {
  const signals = [ctx.signal, options.signal].filter(
    (signal): signal is AbortSignal => signal !== undefined,
  );
  const signal = signals.length ? AbortSignal.any(signals) : undefined;
  if (signal?.aborted) return false;
  if (settings.confirmBeforeUse === false) return true;
  if (!ctx.hasUI) return false;
  const title = options.title ?? "Use Tripo API credits?";
  const dialogOptions = {
    signal,
    timeout: 120_000,
  };
  const localized = ctx.ui.confirmLocalized;
  const confirmed = await (
    options.operation !== undefined && localized
      ? localized.call(
          ctx.ui,
          title,
          options.message,
          { id: "tripo.credits", operation: options.operation },
          dialogOptions,
        )
      : ctx.ui.confirm(title, options.message, dialogOptions)
  );
  return confirmed === true && !signal?.aborted;
}
