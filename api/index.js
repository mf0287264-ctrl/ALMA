import { createApp } from "../src/app.js";
import { database_connect } from "../src/DB/db.connection.js";

let appInstance = null;
let connectPromise = null;

async function ensureReady() {
  if (!connectPromise) {
    connectPromise = database_connect().catch((err) => {
      connectPromise = null;
      throw err;
    });
  }
  await connectPromise;
  if (!appInstance) {
    appInstance = createApp();
  }
  return appInstance;
}

export default async function handler(req, res) {
  const app = await ensureReady();
  return app(req, res);
}
