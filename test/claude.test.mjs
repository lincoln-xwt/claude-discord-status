import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { claudeActivity, modelName } from "../src/claude.mjs";
import { buildCard } from "../src/card.mjs";

function claudeDir(session, model = "claude-opus-5-6") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "claude-test-"));
  fs.mkdirSync(path.join(dir, "sessions"));
  fs.mkdirSync(path.join(dir, "projects", "-secret-project"), { recursive: true });
  fs.writeFileSync(path.join(dir, "sessions", `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: "abc", name: "secret name", cwd: "/secret", ...session }));
  fs.writeFileSync(path.join(dir, "projects", "-secret-project", "abc.jsonl"), JSON.stringify({ type: "assistant", message: { model, content: "secret text" } }) + "\n");
  return dir;
}

test("model names", () => {
  assert.equal(modelName("claude-opus-5-6"), "Opus 5.6");
  assert.equal(modelName("claude-sonnet-4-5-20250929"), "Sonnet 4.5");
  assert.equal(modelName("claude-sonnet-4-20250514"), "Sonnet 4");
  assert.equal(modelName("other"), "Claude");
});

test("sees a working session, and nothing private reaches the card", () => {
  const a = claudeActivity({ dir: claudeDir({ status: "busy" }) });
  assert.deepEqual(a, { state: "working", busy: 1, model: "Opus 5.6" });
  assert.doesNotMatch(JSON.stringify(buildCard(a, { appId: "1", since: Date.now() })), /secret/);
});

test("hides after the idle time, and for closed sessions", () => {
  const now = Date.now();
  assert.equal(claudeActivity({ now, dir: claudeDir({ status: "idle", statusUpdatedAt: now - 5 * 60_000 }) }).state, "idle");
  assert.equal(claudeActivity({ now, dir: claudeDir({ status: "idle", statusUpdatedAt: now - 11 * 60_000 }) }), null);
  assert.equal(claudeActivity({ dir: claudeDir({ status: "busy", pid: 2 ** 30 }) }), null);
});

test("waiting for you isn't working, and a busy session comes first", () => {
  const now = Date.now(), s = (state, promptedAt) => ({ id: state, state, since: now, promptedAt });
  assert.equal(claudeActivity({ now, dir: claudeDir({ status: "waiting", statusUpdatedAt: now }) }).state, "waiting");
  const a = claudeActivity({ now, dir: "/none", sessions: [s("waiting", 9), s("working", 1), s("idle", 10)] });
  assert.deepEqual([a.state, a.busy], ["working", 1]);
});

test("the card shows the streak and today's time", () => {
  const card = (x) => buildCard({ state: "working", busy: 1, model: "Opus 5.6", ...x }, { appId: "1", since: 0, now: 0 });
  assert.equal(card({}).details, "⚡ Cooking… with Opus 5.6");
  assert.equal("state" in card({}), false);
  assert.equal(card({ streak: 3, todayMs: 130 * 60_000 }).state, "🔥 3-day streak · 2h 10m today");
  assert.equal(card({ streak: 1, todayMs: 45 * 60_000 }).state, "45m today");
});
