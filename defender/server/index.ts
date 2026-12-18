import { serve } from "@hono/node-server";
import { loadServerAgents } from "./agents.js";
import { createApp } from "./app.js";

async function main(): Promise<void> {
  const port = Number(process.env.PORT ?? 8787);
  const agents = await loadServerAgents();
  const app = createApp(agents.writeProperties, agents.pickRules, { isMockAgents: agents.isMock });

  serve({ fetch: app.fetch, port }, (info) => {
    const mode = agents.isMock ? "MOCK fallback agents" : "tester Grok agents";
    console.log(`defender server listening on http://127.0.0.1:${info.port} (${mode})`);
  });
}

void main();
