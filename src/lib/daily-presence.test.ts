import assert from "node:assert/strict";
import test from "node:test";
import { dailyPresenceDay, isNameValidForDailySession, normalizePresenceName, samePresenceName } from "./daily-presence.ts";

test("el nombre de sesión vence al cruzar medianoche de Buenos Aires", () => {
  const beforeMidnight = new Date("2026-12-28T02:59:00.000Z");
  const afterMidnight = new Date("2026-12-28T03:00:00.000Z");

  assert.equal(dailyPresenceDay(beforeMidnight), "2026-12-27");
  assert.equal(dailyPresenceDay(afterMidnight), "2026-12-28");
  assert.equal(isNameValidForDailySession("Lucía", "2026-12-27", beforeMidnight), true);
  assert.equal(isNameValidForDailySession("Lucía", "2026-12-27", afterMidnight), false);
});

test("no conserva un nombre vacío ni una sesión sin fecha", () => {
  const today = new Date("2026-12-28T15:00:00.000Z");
  assert.equal(isNameValidForDailySession("  ", "2026-12-28", today), false);
  assert.equal(isNameValidForDailySession("Lucía", null, today), false);
  assert.equal(isNameValidForDailySession("Lucía", "2026-12-27", today), false);
});

test("compara los nombres ignorando mayúsculas, espacios y tildes", () => {
  assert.equal(normalizePresenceName("  Lucía  Pérez "), "LUCIA PEREZ");
  assert.equal(samePresenceName("Lucía Pérez", "LUCIA   PEREZ"), true);
  assert.equal(samePresenceName("Lucía", "Matías"), false);
  assert.equal(samePresenceName("", ""), false);
});
