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

type AssetCreditTarget =
  | { provider: "tripo"; operation: TripoOperation }
  | { provider: "meshy"; operation: "image" }
  | { provider: "ark"; operation: "image" | "video"; referenceImageCount: number };

type CreditLocalization =
  | ({ id: "asset.credits" } & AssetCreditTarget)
  | { id: "tripo.credits"; operation: TripoOperation };

type ConfirmationOptions = { title: string; message: string; signal?: AbortSignal };
type ConfirmationResult = "confirmed" | "cancelled" | "unconfirmed";

interface ConfirmationContext {
  hasUI: boolean;
  signal?: AbortSignal;
  ui: {
    confirm(
      title: string,
      message: string,
      options?: { signal?: AbortSignal; timeout?: number },
    ): Promise<boolean>;
    supportsAssetCreditsConfirmation?: true;
    supportsArkCreditsConfirmation?: true;
    confirmLocalized?(
      title: string,
      message: string,
      localization: CreditLocalization,
      options?: { signal?: AbortSignal; timeout?: number },
    ): Promise<boolean>;
    confirmLocalizedResult?(
      title: string,
      message: string,
      localization: CreditLocalization | undefined,
      options?: { signal?: AbortSignal; timeout?: number },
    ): Promise<ConfirmationResult>;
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
export function askTripoPermission(
  ctx: ConfirmationContext,
  settings: Pick<TripoSettings, "confirmBeforeUse">,
  options: Omit<ConfirmationOptions, "title"> & { title?: string; operation?: TripoOperation },
): Promise<boolean> {
  const { title = "Use Tripo API credits?", operation, ...dialog } = options;
  const target = operation === undefined ? undefined : { provider: "tripo" as const, operation };
  return askAssetPermission(ctx, settings, { title, ...dialog }, target);
}

export async function askAssetPermission(
  ctx: ConfirmationContext,
  settings: Pick<TripoSettings, "confirmBeforeUse">,
  options: ConfirmationOptions,
  target?: AssetCreditTarget,
): Promise<boolean> {
  return (await askAssetPermissionResult(ctx, settings, options, target)) === "confirmed";
}

export async function askAssetPermissionResult(
  ctx: ConfirmationContext,
  settings: Pick<TripoSettings, "confirmBeforeUse">,
  options: ConfirmationOptions,
  target?: AssetCreditTarget,
): Promise<ConfirmationResult> {
  const signals = [ctx.signal, options.signal].filter(
    (signal): signal is AbortSignal => signal !== undefined,
  );
  const signal = signals.length ? AbortSignal.any(signals) : undefined;
  if (signal?.aborted) return "unconfirmed";
  if (settings.confirmBeforeUse === false) return "confirmed";
  if (!ctx.hasUI) return "unconfirmed";
  const { title, message } = options;
  const dialogOptions = {
    signal,
    timeout: 120_000,
  };
  let localization: CreditLocalization | undefined;
  if (target?.provider === "ark") {
    if (ctx.ui.supportsArkCreditsConfirmation === true && ctx.ui.confirmLocalizedResult) {
      localization = { id: "asset.credits", ...target };
    }
  } else if (target && ctx.ui.supportsAssetCreditsConfirmation) {
    localization = { id: "asset.credits", ...target };
  } else if (target?.provider === "tripo") {
    localization = { id: "tripo.credits", operation: target.operation };
  }
  if ((target?.provider === "ark" || (localization && target?.provider === "meshy")) && ctx.ui.confirmLocalizedResult) {
    const result = await ctx.ui.confirmLocalizedResult(title, message, localization, dialogOptions);
    return signal?.aborted ? "unconfirmed" : result;
  }
  const confirmed = await (
    localization && ctx.ui.confirmLocalized
      ? ctx.ui.confirmLocalized(title, message, localization, dialogOptions)
      : ctx.ui.confirm(title, message, dialogOptions)
  );
  return confirmed === true && !signal?.aborted ? "confirmed" : "unconfirmed";
}
