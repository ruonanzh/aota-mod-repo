import { readFile } from "node:fs/promises";
import { join } from "node:path";

export type AssetPurposeTranslations = Readonly<Record<"en-US" | "zh-CN" | "zh-TW", string>>;

type ArkCreditTarget = {
  provider: "ark";
  operation: "image" | "video";
  model?: string;
  purpose?: string;
  cost?: {
    amount: number;
    unit: "CNY" | "USD" | "AFP" | "credits";
    estimated?: boolean;
  };
};

export type ConsentDialog = { title: string; message: string; purposeByLanguage?: AssetPurposeTranslations };
type ConfirmationOptions = ConsentDialog & { signal?: AbortSignal };
type DialogOptions = { signal?: AbortSignal; timeout?: number };
type ConfirmationResult = "confirmed" | "cancelled" | "unconfirmed";

interface ConfirmationContext {
  hasUI: boolean;
  signal?: AbortSignal;
  ui: {
    confirm(title: string, message: string, options?: DialogOptions): Promise<boolean>;
    readonly supportedAssetCreditsProviders?: readonly string[];
    confirmLocalizedResult?(
      title: string,
      message: string,
      localization: { id: "asset.credits" } & ArkCreditTarget,
      options?: DialogOptions,
    ): Promise<ConfirmationResult>;
  };
}

async function readDesktopLanguage(signal?: AbortSignal): Promise<keyof AssetPurposeTranslations> {
  const directory = process.env.PI_DESKTOP_USER_DATA;
  if (!directory) return "en-US";
  try {
    const state = await readFile(join(directory, "ui-state.json"), { encoding: "utf8", signal });
    const language: unknown = JSON.parse(state)?.language;
    if (language === "zh-CN" || language === "zh-TW") return language;
  } catch {
    // The desktop may not have saved a readable language preference yet.
  }
  return "en-US";
}

export async function askAssetPermissionResult(
  ctx: ConfirmationContext,
  settings: { readonly confirmBeforeUse: boolean },
  options: ConfirmationOptions,
  target: ArkCreditTarget,
): Promise<ConfirmationResult> {
  const signals = [ctx.signal, options.signal].filter(
    (signal): signal is AbortSignal => signal !== undefined,
  );
  const signal = signals.length ? AbortSignal.any(signals) : undefined;
  if (signal?.aborted) return "unconfirmed";
  if (settings.confirmBeforeUse === false) return "confirmed";
  if (!ctx.hasUI) return "unconfirmed";
  const { title, message, purposeByLanguage } = options;
  const dialogOptions = { signal, timeout: 120_000 };
  if (ctx.ui.supportedAssetCreditsProviders?.includes(target.provider) && ctx.ui.confirmLocalizedResult) {
    const purpose = purposeByLanguage?.[await readDesktopLanguage(signal)];
    if (signal?.aborted) return "unconfirmed";
    const result = await ctx.ui.confirmLocalizedResult(title, message, {
      ...target,
      id: "asset.credits",
      ...(purpose === undefined ? {} : { purpose }),
    }, dialogOptions);
    return result === "confirmed" && signal?.aborted ? "unconfirmed" : result;
  }
  const confirmed = await ctx.ui.confirm(title, message, dialogOptions);
  return confirmed === true && !signal?.aborted ? "confirmed" : "unconfirmed";
}
