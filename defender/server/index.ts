import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { loadServerAgents } from "./agents.js";
import { createApp } from "./app.js";
import { loadDemoController } from "./demo.js";

const ROOT_ENV_PATH = join(fileURLToPath(new URL("../../", import.meta.url)), ".env");
if (existsSync(ROOT_ENV_PATH) && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(ROOT_ENV_PATH);
}

async function main(): Promise<void> {
  const port = Number(process.env.PORT ?? 8787);
  // Bind loopback by default so LAN clients cannot hit /runs or /demo/reset.
  const hostname = process.env.HOST?.trim() || "127.0.0.1";
  const agents = await loadServerAgents();
  const demo = loadDemoController();
  const app = createApp(agents.writeProperties, agents.pickRules, {
    isMockAgents: agents.isMock,
    demo,
  });

  serve({ fetch: app.fetch, port, hostname }, (info) => {
    const agentMode = agents.isMock ? "MOCK fallback agents" : "tester Grok agents";
    const demoMode = demo === null ? "demo off" : demo.local ? "local anvil demo" : "Fuji live demo";
    console.log(
      `defender server listening on http://${hostname}:${info.port} (${agentMode}, ${demoMode})`,
    );
  });
}

void main();
