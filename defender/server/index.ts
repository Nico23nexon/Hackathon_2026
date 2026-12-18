import { serve } from "@hono/node-server";
import { loadServerAgents } from "./agents.js";
import { createApp } from "./app.js";
import { loadDemoController } from "./demo.js";

async function main(): Promise<void> {
  const port = Number(process.env.PORT ?? 8787);
  const agents = await loadServerAgents();
  const demo = loadDemoController();
  const app = createApp(agents.writeProperties, agents.pickRules, {
    isMockAgents: agents.isMock,
    demo,
  });

  serve({ fetch: app.fetch, port }, (info) => {
    const agentMode = agents.isMock ? "MOCK fallback agents" : "tester Grok agents";
    const demoMode = demo === null ? "demo off" : demo.local ? "local anvil demo" : "Fuji live demo";
    console.log(`defender server listening on http://127.0.0.1:${info.port} (${agentMode}, ${demoMode})`);
  });
}

void main();
