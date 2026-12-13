import { MongoClient } from "mongodb";
import mongoose from "mongoose";
import { mongoConfig } from "../Config/mongodb.config.js";

const client = new MongoClient(mongoConfig.uri, { serverSelectionTimeoutMS: 10000 });
export const db = client.db(mongoConfig.dbName);
export const database_disconnect = async () => {
  await mongoose.disconnect();
  await client.close();
};

async function ensureUniqueIndex(collection, key, { sparse = false } = {}) {
  const target = db.collection(collection);
  const indexes = await target.listIndexes().toArray().catch((error) => {
    if (error.code === 26) return [];
    throw error;
  });
  // An existing unique index may be stricter than the current sparse policy.
  // Keep it; changing index options must never race Mongoose or drop live data.
  if (indexes.some((index) => index.unique === true && JSON.stringify(index.key) === JSON.stringify(key))) return;
  // Older parent records used a short random display code and can share it.
  // IDs and email identify accounts; preserve those legacy display values.
  const legacyParentCode = collection === "parents" && Object.keys(key).length === 1 && key.parent_code === 1;
  if (legacyParentCode && indexes.some((index) => JSON.stringify(index.key) === JSON.stringify(key))) return;
  try { await target.createIndex(key, { unique: true, ...(sparse ? { sparse: true } : {}) }); }
  catch (error) {
    if (!legacyParentCode || error.code !== 11000) throw error;
    await target.createIndex(key, { sparse: true });
    console.log("Legacy parent display codes preserved with a lookup index.");
  }
}

export const database_connect = async () => {
  let operation = "connecting";
  try {
    await client.connect();

    await mongoose.connect(mongoConfig.uri, { dbName: mongoConfig.dbName, serverSelectionTimeoutMS: 10000, autoIndex: false });

    operation = "creating required indexes";
    await ensureUniqueIndex("admins", { email: 1 });
    await ensureUniqueIndex("students", { email: 1 });
    await ensureUniqueIndex("students", { student_code: 1 }, { sparse: true });
    await ensureUniqueIndex("teachers", { email: 1 });
    await ensureUniqueIndex("teachers", { teacher_code: 1 }, { sparse: true });
    await ensureUniqueIndex("parents", { email: 1 });
    await ensureUniqueIndex("parents", { parent_code: 1 }, { sparse: true });
    await ensureUniqueIndex("teachergroups", { class_code: 1 }, { sparse: true });
    await ensureUniqueIndex("lesson_generations", { job_id: 1 }, { sparse: true });
    await ensureUniqueIndex("student_lesson_sessions", { session_id: 1 }, { sparse: true });
    // Keep every registered model's query indexes when automatic indexing is
    // disabled. Central initialization also prevents competing unique options.
    for (const model of Object.values(mongoose.models)) {
      for (const [key, options] of model.schema.indexes()) {
        if (options.unique) await ensureUniqueIndex(model.collection.name, key, { sparse: Boolean(options.sparse) });
        else await db.collection(model.collection.name).createIndex(key, options);
      }
    }
    await db.collection("parent_messages").createIndex({ from_parent_id: 1 });
    await db.collection("parent_messages").createIndex({ to_teacher_id: 1 });
    await db.collection("posts").createIndex({ author_id: 1 });
    await db.collection("posts").createIndex({ created_at: -1 });
    await db.collection("auth_sessions").createIndex({ expires_at: 1 }, { expireAfterSeconds: 0 });
    await db.collection("auth_sessions").createIndex({ user_id: 1, revoked: 1 });
    await db.collection("rate_limits").createIndex({ resetTime: 1 }, { expireAfterSeconds: 0 });
    await db.collection("challenges").createIndex({ participant_ids: 1, created_at: -1 });
    await db.collection("challenges").createIndex({ invitee_id: 1, state: 1, phase_ends_at: 1 });
    await db.collection("challenge_locks").createIndex({ expires_at: 1 }, { expireAfterSeconds: 0 });
    await db.collection("challenge_leagues").createIndex({ member_ids: 1, created_at: -1 });
    await db.collection("challenge_series").createIndex({ participant_ids: 1, created_at: -1 });
    await db.collection("challenge_series").createIndex({ league_id: 1, state: 1, completed_at: 1 });
    await db.collection("challenges").createIndex({ league_id: 1, completed_at: 1 });
    console.log("Database connected");
  } catch (error) {
    // Driver error messages can include connection details or document values.
    const codes = [error?.name, error?.code, error?.cause?.code, error?.cause?.cause?.code]
      .filter((code) => typeof code === "number" || (typeof code === "string" && /^\w+$/.test(code)));
    const details = codes.length ? ` (${[...new Set(codes)].join(", ")})` : "";
    throw new Error(`MongoDB startup failed while ${operation}${details}. The API was not started.`);
  }
};
