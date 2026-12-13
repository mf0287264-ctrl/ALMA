import test from "node:test";
import assert from "node:assert/strict";
import { MongoClient } from "mongodb";
import mongoose from "mongoose";
import { db, database_connect } from "../src/DB/db.connection.js";

function indexStore(t, failure) {
  const indexes = new Map(), calls = [];
  t.mock.method(MongoClient.prototype, "connect", async function () { return this; });
  t.mock.method(mongoose, "connect", async () => mongoose);
  t.mock.method(db, "collection", (name) => ({
    listIndexes: () => ({ toArray: async () => indexes.get(name) || [] }),
    createIndex: async (key, options = {}) => {
      calls.push({ name, key, options });
      if (failure(name, key, options)) throw Object.assign(new Error("Duplicate legacy value"), { code: 11000 });
      const entries = indexes.get(name) || [];
      entries.push({ key, ...options }); indexes.set(name, entries);
    },
  }));
  return { indexes, calls };
}

test("duplicate legacy parent display codes use a lookup index and permit repeated startup", async (t) => {
  const store = indexStore(t, (name, key, options) => name === "parents" && key.parent_code === 1 && options.unique);
  await database_connect();
  await database_connect();
  const parentCode = store.indexes.get("parents").find((index) => index.key.parent_code === 1);
  assert.equal(parentCode.unique, undefined);
  assert.equal(parentCode.sparse, true);
  assert.equal(store.calls.filter((call) => call.name === "parents" && call.key.parent_code === 1 && call.options.unique).length, 1);
  assert.equal(store.indexes.get("parents").find((index) => index.key.email === 1).unique, true);
  assert.equal(store.indexes.get("students").find((index) => index.key.email === 1).unique, true);
});

test("duplicate account emails still prevent database startup", async (t) => {
  indexStore(t, (name, key, options) => name === "students" && key.email === 1 && options.unique);
  await assert.rejects(database_connect(), /creating required indexes.*11000/);
});
