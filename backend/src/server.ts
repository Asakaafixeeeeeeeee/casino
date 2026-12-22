import {initPush} from "./services/push.js";
import {startReminders} from "./services/reminders.js";
import { startMoolreChecks } from './services/withdrawals.js';
import {startSports} from "./services/sportsFeed.js";
import {tickSports} from "./services/sportsControl.js";
// src/server.ts
// Entrypoint. Bootstraps the pool, seeds the in-memory currency catalog, then
// listens. Separated from app.ts so `createApp` is unit-testable without a port.

import { db } from "./db.js";
import { loadCurrencyCatalog } from "./bootstrap.js";
import { createApp } from "./app.js";
import { startPendingRecheck } from "./routes/payments.js";
import { startFlightSweep } from "./games/flights.js";
import { startLiveSweep } from "./games/minesLive.js";
import { startSessionSweep } from "./games/sessions.js";
import { startSkySweep } from "./games/skyRush.js";
import { startLottoSweep } from "./games/lotto.js";
import { startSupportAiSweep } from "./services/supportAi.js";
import { startBncSweep } from "./games/bncWin.js";
import { startPartnerSweep } from "./services/affiliates.js";
import { startKeepWarm } from "./keepWarm.js";

const PORT = Number(process.env.PORT ?? 8781);

async function main(): Promise<void> {
  // Catalog first; money.ts throws until it is loaded, so nothing can run cold.
  const client = await db.connect();
  try {
    const catalog = await loadCurrencyCatalog(client);
    console.log(`loaded ${catalog.length} active assets`);
  } finally {
    client.release();
  }

  try{await initPush(db);startReminders(db);}catch{console.error("Push setup unavailable");}
  const app = createApp(db);
  const http=app.listen(PORT, () => console.log(`balance service on :${PORT}`));
  startSports(db,http,()=>tickSports(db));
  startPendingRecheck(db);
  startMoolreChecks(db);
  startFlightSweep(db);
  startLiveSweep(db);
  startSessionSweep(db);
  startSkySweep(db);
  startLottoSweep(db);
  startSupportAiSweep(db);
  startBncSweep(db);
  startPartnerSweep(db);
  startKeepWarm();
}

main().catch((err) => {
  console.error("fatal:", err);
  process.exit(1);
});
