import { database_connect, database_disconnect } from "../DB/db.connection.js";
import service from "../Module/Challenges/Challenges.service.js";

await database_connect();
let running = true;
process.once("SIGINT", () => { running = false; });
process.once("SIGTERM", () => { running = false; });
console.log("Challenge generation worker ready.");

async function consume() {
  while (running) {
    let claimed = false;
    try { claimed = await service.claimAndPrepare(); }
    catch { console.error("Challenge worker could not finish its current operation; it will retry after the job lease expires."); }
    if (!claimed && running) await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

try { await Promise.all([consume(), consume()]); }
finally { await database_disconnect(); }
