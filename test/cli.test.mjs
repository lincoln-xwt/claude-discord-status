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
