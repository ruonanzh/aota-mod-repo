import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { registerHooks } from "node:module";

export const arkPlanImageEndpoint = "https://ark.cn-beijing.volces.com/api/plan/v3/images/generations";

export function useArkImageCredential(t, cwd, provider = "ark-agent-plan-cn") {
  const agent = join(cwd, "agent");
  mkdirSync(agent);
  writeFileSync(join(agent, "auth.json"), JSON.stringify({ [provider]: { type: "api_key", key: "ark-fixture-key" } }));
  const oldAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agent;
  const sdk = new URL("../../../pi-desktop/node_modules/@earendil-works/pi-coding-agent/dist/index.js", import.meta.url);
  const hook = registerHooks({
    resolve(specifier, context, next) {
      return next(specifier === "@earendil-works/pi-coding-agent" ? sdk.href : specifier, context);
    },
  });
  t.after(() => {
    hook.deregister();
    if (oldAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = oldAgentDir;
  });
}

export function arkPngResponse(bytes) {
  return Response.json({ data: [{ b64_json: bytes.toString("base64") }] });
}
