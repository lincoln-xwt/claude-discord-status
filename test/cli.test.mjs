// Runs the real commands against a stand-in for Discord.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";

const CLI = new URL("../src/cli.mjs", import.meta.url).pathname;

test("link, show, stop and unlink", async (t) => {
  const seen = [];
  let polls = 0;
  const server = http.createServer(async (req, res) => {
    let raw = ""; for await (const c of req) raw += c;
    const body = req.headers["content-type"].includes("json") ? JSON.parse(raw) : Object.fromEntries(new URLSearchParams(raw));
    seen.push({ url: req.url, auth: req.headers.authorization, body });
    const reply = (code, json) => { res.writeHead(code, { "content-type": "application/json" }); res.end(json ? JSON.stringify(json) : undefined); };
    if (req.url === "/oauth2/device/authorize") return reply(200, { device_code: "dev", user_code: "ABCD", verification_uri_complete: "https://discord.com/activate?user_code=ABCD", expires_in: 30, interval: 0.05 });
    if (req.url === "/oauth2/token") return ++polls < 3 ? reply(400, { error: "authorization_pending" }) : reply(200, { access_token: "at", refresh_token: "rt", expires_in: 604800 });
    if (req.url === "/users/@me/headless-sessions") return reply(200, { token: "sess", activities: [] });
    if (req.url === "/oauth2/token/revoke") return reply(200, {});
    reply(204);
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cli-test-"));
  fs.mkdirSync(path.join(dir, "claude", "sessions"), { recursive: true });
  fs.writeFileSync(path.join(dir, "claude", "sessions", `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: "abc", status: "busy" }));
  const env = { ...process.env, DISCORD_API: `http://127.0.0.1:${server.address().port}`, CONFIG_DIR: path.join(dir, "config"), CLAUDE_DIR: path.join(dir, "claude") };
  const cli = (...args) => spawn(process.execPath, [CLI, ...args], { env, stdio: "pipe" });
  const auth = path.join(dir, "config", "auth.json");

  const [linked] = await once(cli("link", "123456789012345678"), "exit");
  assert.equal(linked, 0);
  assert.equal(fs.statSync(auth).mode & 0o777, 0o600);

  const running = cli("run");
  while (!seen.some((r) => r.url === "/users/@me/headless-sessions")) await new Promise((r) => setTimeout(r, 20));
  await new Promise((r) => setTimeout(r, 100));
  running.kill("SIGTERM");
  assert.equal((await once(running, "exit"))[0], 0);
  const shown = seen.find((r) => r.url === "/users/@me/headless-sessions");
  assert.equal(shown.auth, "Bearer at");
  assert.equal(shown.body.activities[0].application_id, "123456789012345678");
  assert.deepEqual(seen.at(-1).body, { token: "sess" });
  assert.equal(seen.at(-1).url, "/users/@me/headless-sessions/delete");

  assert.equal((await once(cli("unlink"), "exit"))[0], 0);
  assert.equal(seen.at(-1).url, "/oauth2/token/revoke");
  assert.equal(fs.existsSync(auth), false);
});

test("on Monday the running service sends last week's picture, once", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cli-test-")), monday = new Date(2026, 11, 21, 9, 5).getTime();
  const project = path.join(dir, "claude", "projects", "p"), pings = path.join(dir, "pings.json");
  fs.mkdirSync(project, { recursive: true });
  fs.writeFileSync(path.join(project, "a.jsonl"), JSON.stringify({ type: "assistant", timestamp: new Date(2026, 11, 16, 15).toISOString(), message: { id: "1", model: "claude-opus-5-6" } }));
  const env = {
    ...process.env, CONFIG_DIR: path.join(dir, "config"), CLAUDE_DIR: path.join(dir, "claude"), PING_FILE: pings, TMPDIR: dir,
    NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(`const n=Date.now,s=n();Date.now=()=>${monday}+n()-s`)}`,
  };
  for (let i = 0; i < 2; i++) {
    const running = spawn(process.execPath, [CLI, "run"], { env, stdio: "ignore" });
    for (let t = 0; t < 100 && !fs.existsSync(path.join(dir, "config", "wrapped.json")); t++) await new Promise((r) => setTimeout(r, 50));
    await new Promise((r) => setTimeout(r, 300));
    running.kill("SIGTERM");
    await once(running, "exit");
  }
  const sent = JSON.parse(fs.readFileSync(pings));
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /week/);
  assert.equal(fs.readFileSync(path.join(dir, sent[0].picture)).subarray(1, 4).toString(), "PNG");
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.startsWith("claude-wrapped")), []);
});
