import assert from "node:assert/strict";
import test from "node:test";
import { createSyncQueue } from "./sync-queue.ts";

test("sync queue procesa operaciones en orden FIFO", async () => {
  const queue = createSyncQueue();
  const events: string[] = [];

  const first = queue.enqueue(async () => {
    events.push("first:start");
    await Promise.resolve();
    events.push("first:end");
    return "uno";
  });
  const second = queue.enqueue(async () => {
    events.push("second");
    return "dos";
  });

  assert.deepEqual(await Promise.all([first, second]), ["uno", "dos"]);
  assert.deepEqual(events, ["first:start", "first:end", "second"]);
});

test("sync queue reintenta errores transitorios con backoff", async () => {
  const queue = createSyncQueue();
  let attempts = 0;
  const waits: number[] = [];

  const result = await queue.enqueue(async () => {
    attempts += 1;
    if (attempts < 3) throw new Error("temporal");
    return "confirmado";
  }, { retryDelayMs: 100, sleep: async (milliseconds) => { waits.push(milliseconds); } });

  assert.equal(result, "confirmado");
  assert.equal(attempts, 3);
  assert.deepEqual(waits, [100, 200]);
});

test("sync queue rechaza después del máximo de intentos", async () => {
  const queue = createSyncQueue();
  let attempts = 0;

  await assert.rejects(
    queue.enqueue(async () => {
      attempts += 1;
      throw new Error("Apps Script caído");
    }, { maxAttempts: 2, sleep: async () => undefined }),
    /Apps Script caído/,
  );
  assert.equal(attempts, 2);
});
