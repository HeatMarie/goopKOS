import test from "node:test";
import assert from "node:assert/strict";
import { KosClient, KosApiError } from "../src/index.ts";

/** A fake server that counts what it was sent, like the real /api/incidents. */
function fakeServer(options = {}) {
  const batches = [];
  const fetchImpl = async (_url, init) => {
    const { incidents } = JSON.parse(init.body);
    batches.push(incidents.length);
    if (options.status) return new Response("nope", { status: options.status });
    const body = {
      received: incidents.length,
      inserted: incidents.length - (options.duplicatesPerBatch ?? 0),
      duplicates: options.duplicatesPerBatch ?? 0,
      rejected: options.rejectFirst && batches.length === 1 ? [{ clientId: "x", reason: "bad" }] : [],
    };
    return new Response(JSON.stringify(body), { status: 200 });
  };
  return { batches, client: new KosClient({ baseUrl: "http://site/", apiKey: "k", fetchImpl }) };
}

const make = (n) => Array.from({ length: n }, (_, i) => ({ clientId: `c-${i}` }));

test("a short list goes up in one request", async () => {
  const { client, batches } = fakeServer();
  const result = await client.sendIncidents(make(3));
  assert.deepEqual(batches, [3]);
  assert.deepEqual(result, { received: 3, inserted: 3, duplicates: 0, rejected: [] });
});

test("a list over the server limit is split, and the answers are added up", async () => {
  const { client, batches } = fakeServer({ duplicatesPerBatch: 1, rejectFirst: true });
  const result = await client.sendIncidents(make(2500));
  assert.deepEqual(batches, [1000, 1000, 500]);
  assert.equal(result.received, 2500);
  assert.equal(result.duplicates, 3);
  assert.equal(result.inserted, 2497);
  assert.deepEqual(result.rejected, [{ clientId: "x", reason: "bad" }]);
});

test("an error from the server is thrown with its status", async () => {
  const { client } = fakeServer({ status: 401 });
  await assert.rejects(client.sendIncidents(make(1)), (err) => err instanceof KosApiError && err.status === 401);
});
