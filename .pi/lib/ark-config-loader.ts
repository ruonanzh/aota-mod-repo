import type { getArkConfig } from "./ark.ts";

let arkModule: Promise<typeof import("./ark.ts")> | undefined;

export async function loadArkConfig(pi: Parameters<typeof getArkConfig>[0]) {
  // The Pi module loader can expose a partially initialized import on a concurrent cold load.
  arkModule ??= import("./ark.ts").catch(error => {
    arkModule = undefined;
    throw error;
  });
  const { getArkConfig } = await arkModule;
  return getArkConfig(pi);
}
