import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createPings, fileSender, sendWebhook, WEBHOOK } from "../src/pings.mjs";

const MIN = 60_000, T = 1_800_000_000_000;
function setup(fail = 0) {
  const sent = [];
  const check = createPings({ log: () => {}, send: async (t) => { if (fail-- > 0) throw new Error("no"); sent.push(t); } });
  const s = (state, since, extra) => [{ id: "a", state, since, promptedAt: T, name: "Fix menu", ...extra }];
  return { sent, check, s };
}

test("a long job pings once, 30 seconds after it ends", async () => {
  const { sent, check, s } = setup(), end = T + 12 * MIN;
  await check(s("working", T), T);
  await check(s("idle", end), end + 5_000);
  assert.equal(sent.length, 0);
  await check(s("idle", end), end + 30_000);
  await check(s("idle", end), end + 60_000);
  assert.deepEqual(sent, ["✅ **Claude is done**: Fix menu\nIt took 12m."]);
});

test("short jobs don't ping", async () => {
  const { sent, check, s } = setup();
  await check(s("working", T), T);
  await check(s("idle", T + 4 * MIN), T + 5 * MIN);
  assert.equal(sent.length, 0);
});

test("needing an answer pings, unless you answer quickly", async () => {
  const { sent, check, s } = setup();
  await check(s("working", T), T);
  await check(s("waiting", T + 1_000), T + 10_000);
  await check(s("working", T + 15_000), T + 40_000);
  assert.equal(sent.length, 0);
  await check(s("waiting", T + MIN, { waitingFor: "permission prompt" }), T + 2 * MIN);
  await check(s("waiting", T + MIN, { waitingFor: "permission prompt" }), T + 3 * MIN);
  assert.deepEqual(sent, ["✋ **Claude needs you**: Fix menu\nIt's asking for permission."]);
});

test("nothing old is pinged when it starts, and unnamed sessions are fine", async () => {
  const { sent, check, s } = setup();
  await check(s("waiting", T), T + 60 * MIN);
  assert.equal(sent.length, 0);
  await check(s("waiting", T + 61 * MIN, { name: null, waitingFor: "input needed" }), T + 62 * MIN);
  assert.deepEqual(sent, ["✋ **Claude needs you**\nIt has a question for you."]);
});

test("tries again if Discord fails, but not forever", async () => {
  for (const [fails, expected] of [[1, 1], [9, 0]]) {
    const { sent, check, s } = setup(fails);
    await check(s("working", T), T);
    for (let i = 1; i < 8; i++) await check(s("waiting", T + 1), T + i * MIN);
    assert.equal(sent.length, expected);
  }
});

test("webhook messages mention only you", async () => {
  let body;
  await sendWebhook({ webhook: "x", userId: "7" }, "hi @everyone", { fetch: async (_u, o) => { body = JSON.parse(o.body); return { ok: true }; } });
  assert.equal(body.content, "<@7> hi @everyone");
  assert.deepEqual(body.allowed_mentions, { users: ["7"] });
  assert.match("https://discord.com/api/webhooks/123/ab-C_1", WEBHOOK);
  assert.doesNotMatch("https://evil.com/?https://discord.com/api/webhooks/123/abc", WEBHOOK);
});

test("a picture is attached to the webhook message", async () => {
  let body;
  await sendWebhook({ webhook: "x" }, "hi", { picture: Buffer.from("png"), fetch: async (_u, o) => { body = o.body; return { ok: true }; } });
  assert.equal(JSON.parse(body.get("payload_json")).content, "hi");
  assert.equal(await body.get("files[0]").text(), "png");
});

test("the file for your own bot keeps ten pings, in order", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pings-test-")), file = path.join(dir, "pings.json");
  await fileSender(file)("first", 5, Buffer.from("png"));
  const send = fileSender(file); // as after a restart
  await send("second", 5);
  let all = JSON.parse(fs.readFileSync(file));
  assert.deepEqual(all.map((p) => [p.id, p.text]), [[5, "first"], [6, "second"]]);
  assert.equal(fs.readFileSync(path.join(dir, all[0].picture), "utf8"), "png");
  for (let i = 0; i < 9; i++) await send(`n${i}`, 100 + i);
  assert.equal(JSON.parse(fs.readFileSync(file)).length, 10);
  assert.deepEqual(fs.readdirSync(dir), ["pings.json"]);
});
