import { createApp } from "./app";
import { runCron } from "./cron";
import type { Env } from "./env";

const app = createApp();

export default {
  fetch: app.fetch,
  async scheduled(_controller: ScheduledController, env: Env, _ctx: ExecutionContext) {
    const report = await runCron(env);
    console.log("cron", JSON.stringify(report));
  },
} satisfies ExportedHandler<Env>;
