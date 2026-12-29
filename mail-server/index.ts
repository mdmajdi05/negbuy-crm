import { startLmtp } from "./inbound";
import { startApi } from "./api";
import { startRetentionWorker } from "./retention-worker";

startLmtp();
startRetentionWorker();
startApi().catch((e) => {
  console.error(e);
  process.exit(1);
});