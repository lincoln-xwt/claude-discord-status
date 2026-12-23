import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHistory, dayOf, pastDays } from "../src/history.mjs";

const at = (day, h = 12, m = 0) => new Date(2026, 11, day, h, m).getTime();
function store(days) { const f = days ? { history: { days } } : {}; return { f, load: (n) => f[n] || null, save: (n, v) => { f[n] = structuredClone(v); } }; }

test("counts only working time, and not time it wasn't running", () => {
  const s = store(), h = createHistory(s), t = at(10);
  h.tick(t, true); h.tick(t + 5_000, true); h.tick(t + 10_000, false); h.tick(t + 15_000, true);
  assert.equal(h.stats(t).todayMs, 10_000);
  h.tick(t + 3_600_000, true);
  assert.equal(h.stats(t).todayMs, 25_000);
  h.flush();
  assert.equal(createHistory(s).stats(t).todayMs, 25_000);
});

test("streak survives until today is over, and breaks on a missed day", () => {
  const h = createHistory(store({ "2026-12-07": 1e6, "2026-12-09": 1e6, "2026-12-10": 1e6 }));
  assert.equal(h.stats(at(10)).streak, 2);
  assert.equal(h.stats(at(11)).streak, 2);
  assert.equal(h.stats(at(12)).streak, 0);
});

test("streak crosses months and years", () => {
  const h = createHistory(store({ "2026-12-30": 1e6, "2026-12-31": 1e6, "2027-01-01": 1e6 }));
  assert.equal(h.stats(new Date(2027, 0, 1, 9).getTime()).streak, 3);
});

test("finds earlier days in saved sessions, without counting your typing time", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "history-test-"));
  fs.mkdirSync(path.join(dir, "projects", "p"), { recursive: true });
  const line = (type, t, content = "hi") => JSON.stringify({ type, timestamp: new Date(t).toISOString(), message: { content } });
  fs.writeFileSync(path.join(dir, "projects", "p", "a.jsonl"), [
    line("user", at(10, 12, 0)), line("assistant", at(10, 12, 3)), // works 12:00 to 12:03
    line("user", at(10, 12, 7)), line("user", at(10, 12, 9), [{ type: "tool_result" }]), // typed, then works 12:07 to 12:09
    "not json", line("assistant", at(11, 9, 0)),
  ].join("\n"));
  assert.deepEqual(await pastDays(dir), { [dayOf(at(10))]: 7 * 60_000, [dayOf(at(11))]: 60_000 });
});
