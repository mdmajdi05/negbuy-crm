import { createApp } from "./app.ts";
import { connectMongo } from "./config/db.ts";
import { env } from "./config/env.ts";
import { startEmailWorker } from "./services/emailQueue.ts";
import { startImapPolling } from "./services/imapSync.ts";
// import { seedSuperAdmin } from "./services/seedSuperAdmin.ts";

const app = createApp();

// Initial Super Admin creation from .env (uncomment once to seed into MongoDB, then comment back out)
// await seedSuperAdmin();

await connectMongo();

app.listen(env.port, () => {
  console.log(`ERP Backend listening on http://localhost:${env.port}`);
  startEmailWorker();
  startImapPolling(30000);
});
