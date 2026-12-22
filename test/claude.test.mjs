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
  assert.deepEqual(a, { working: true, busy: 1, model: "Opus 5.6" });
  assert.doesNotMatch(JSON.stringify(buildCard(a, { appId: "1", since: Date.now() })), /secret/);
});

test("hides after the idle time, and for closed sessions", () => {
  const now = Date.now();
  assert.equal(claudeActivity({ now, dir: claudeDir({ status: "idle", statusUpdatedAt: now - 5 * 60_000 }) }).working, false);
  assert.equal(claudeActivity({ now, dir: claudeDir({ status: "idle", statusUpdatedAt: now - 11 * 60_000 }) }), null);
  assert.equal(claudeActivity({ dir: claudeDir({ status: "busy", pid: 2 ** 30 }) }), null);
});
