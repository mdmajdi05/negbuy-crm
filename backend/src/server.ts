import cookieParser from "cookie-parser";
import express from "express";
import { connectMongo } from "./config/db.ts";
import { env } from "./config/env.ts";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.ts";
import { apiRouter } from "./routes/index.ts";
import { startImapPolling } from "./services/imapSync.ts";
// import { seedSuperAdmin } from "./services/seedSuperAdmin.ts";

const app = express();

app.use(express.json({ limit: "10mb" }));
app.use(cookieParser());

// Initial Super Admin creation from .env (uncomment once to seed into MongoDB, then comment back out)
// await seedSuperAdmin();

app.use("/api/v1", apiRouter);
app.use(notFoundHandler);
app.use(errorHandler);

await connectMongo();

app.listen(env.port, () => {
  console.log(`ERP Backend listening on http://localhost:${env.port}`);
  startImapPolling(30000);
});
