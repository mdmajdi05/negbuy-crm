import { createApp } from "./app.ts";
import { connectMongo } from "./config/db.ts";
import { env, validateProductionEnv } from "./config/env.ts";
import { initAutoConnectPostgres } from "./database/manager.ts";
import { startEmailWorker } from "./services/emailQueue.ts";
import { startImapPolling } from "./services/imapSync.ts";
import { seedDefaultStatuses } from "./services/seedDefaults.ts";
// import { seedSuperAdmin } from "./services/seedSuperAdmin.ts";

const app = createApp();

// Initial Super Admin creation from .env (uncomment once to seed into MongoDB, then comment back out)
// await seedSuperAdmin();

validateProductionEnv();
await connectMongo();
await seedDefaultStatuses().catch((err) =>
  console.warn("[SEED] Default status seeding warning:", err instanceof Error ? err.message : String(err)),
);
void initAutoConnectPostgres();

app.listen(env.port, () => {
  console.log(`ERP Backend listening on http://localhost:${env.port}`);
  startEmailWorker();
  startImapPolling(30000);
});
