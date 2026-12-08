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

type ConfirmationOptions = { title: string; message: string; signal?: AbortSignal };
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
  const { title, message } = options;
  const dialogOptions = { signal, timeout: 120_000 };
  if (ctx.ui.supportedAssetCreditsProviders?.includes(target.provider) && ctx.ui.confirmLocalizedResult) {
    const result = await ctx.ui.confirmLocalizedResult(title, message, { ...target, id: "asset.credits" }, dialogOptions);
    return result === "confirmed" && signal?.aborted ? "unconfirmed" : result;
  }
  const confirmed = await ctx.ui.confirm(title, message, dialogOptions);
  return confirmed === true && !signal?.aborted ? "confirmed" : "unconfirmed";
}
