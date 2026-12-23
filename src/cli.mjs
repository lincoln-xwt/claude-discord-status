#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { claudeActivity, readSessions } from "./claude.mjs";
import { duration } from "./card.mjs";
import { discordClient } from "./discord.mjs";
import { createHistory, pastDays } from "./history.mjs";
import { createPings, fileSender, sendWebhook, WEBHOOK } from "./pings.mjs";
import { fileStore } from "./store.mjs";
import { createUpdater } from "./updater.mjs";
import { dueWrapped, makeWrapped } from "./wrapped.mjs";

// The Discord app everyone uses unless they give their own. An application ID is public, not a secret.
const SHARED_APP_ID = "";
const EVERY_MS = 5_000;
const discord = discordClient(), store = fileStore();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const minutes = (name, normal) => (Number(process.env[name]) || normal) * 60_000;
const idleMs = minutes("IDLE_MINUTES", 10);

async function link(appId = process.env.DISCORD_APP_ID || SHARED_APP_ID) {
  if (!/^\d{15,25}$/.test(appId)) throw new Error("Give the Application ID from the Discord Developer Portal: node src/cli.mjs link 123456789012345678");
  let start;
  try { start = await discord.startLink(appId); }
  catch (e) {
    if (e.code === "invalid_scope") throw new Error("Discord says this app can't set a status yet. In the Developer Portal, open the app > Discord Social SDK > Getting Started and submit the form.");
    if (e.status === 401 || e.code === "invalid_client") throw new Error("Discord didn't accept that app. Check the Application ID, and turn on Public Client on the app's OAuth2 page.");
    throw e;
  }
  console.log(`\nOpen this on your phone and approve it:\n\n  ${start.verification_uri_complete || start.verification_uri}\n\nCode: ${start.user_code}\n\nWaiting…`);
  let every = (start.interval || 5) * 1000;
  const until = Date.now() + (start.expires_in || 300) * 1000;
  while (Date.now() < until) {
    await sleep(every);
    try {
      store.save("auth", { appId, ...(await discord.finishLink(appId, start.device_code)) });
      console.log("Linked. Your card appears the next time Claude Code is working.");
      return;
    } catch (e) {
      if (e.code === "slow_down") every += 5_000;
      else if (e.code === "access_denied") throw new Error("You declined it on Discord, so nothing was linked.");
      else if (e.code === "expired_token") break;
      else if (e.code !== "authorization_pending" && e.status && e.status !== 429 && e.status < 500) throw e;
    }
  }
  throw new Error("The code ran out. Run the command again for a new one.");
}

async function unlink() {
  const auth = store.load("auth"), session = store.load("session");
  if (!auth) return console.log("Not linked.");
  store.remove("auth"); // first, so the running service stops using it
  store.remove("session");
  if (session) await discord.hide(auth.accessToken, session.token).catch(() => {});
  try { await discord.revoke(auth.appId, auth.refreshToken); console.log("Unlinked."); }
  catch { console.log("Removed from this machine, but Discord didn't confirm. Also remove it in Discord: Settings > Authorized Apps."); }
}

async function pings(target) {
  if (target === "off") { store.remove("pings"); return console.log("Pings are off."); }
  if (!WEBHOOK.test(target || "")) throw new Error("Give a Discord webhook address, or off: node src/cli.mjs pings https://discord.com/api/webhooks/...");
  const auth = store.load("auth");
  const userId = auth ? await discord.me(auth.accessToken).then((me) => me?.user?.id, () => null) : null;
  const settings = { webhook: target, userId };
  await sendWebhook(settings, "👋 Pings are on. You'll hear from me when Claude needs you or finishes a longer job.");
  store.save("pings", settings);
  console.log("Pings are on. Check Discord for a test message.");
}

// Sends to every place that's set up: a file for your own bot, a webhook, or both.
function sender() {
  const toFile = process.env.PING_FILE && fileSender(process.env.PING_FILE);
  return {
    ready: () => !!(toFile || store.load("pings")),
    async send(text, now, picture) {
      if (toFile) await toFile(text, now, picture);
      const settings = store.load("pings");
      if (settings) await sendWebhook(settings, text, { picture });
    },
  };
}

async function wrapped(args) {
  const send = args.includes("--send"), [kind = "week", file = "claude-wrapped.png"] = args.filter((a) => a !== "--send");
  const picture = await makeWrapped(kind);
  if (!picture) throw new Error("Claude hasn't worked in that time, so there's nothing to draw.");
  if (send) {
    const to = sender();
    if (!to.ready()) throw new Error("Turn on pings first, so there's somewhere to send it: node src/cli.mjs pings YOUR_WEBHOOK_URL");
    await to.send("**Your time with Claude.** Save the picture to share it.", Date.now(), picture);
    return console.log("Sent.");
  }
  fs.writeFileSync(file, picture);
  console.log(`Saved ${path.resolve(file)}`);
}

// Sends last week's picture on Monday and last month's on the 1st.
function wrappedOnTime(to) {
  let busy = false, waitUntil = 0;
  return async (now) => {
    const sent = store.load("wrapped") || {}, due = dueWrapped(now, sent);
    if (!due || busy || now < waitUntil || !to.ready()) return;
    busy = true;
    const file = path.join(os.tmpdir(), `claude-wrapped-${process.pid}.png`);
    try {
      // Drawn in its own process, so the memory it needs is given back.
      const drawn = await promisify(execFile)(process.execPath, [fileURLToPath(import.meta.url), "wrapped", due.kind, file], { timeout: 120_000 })
        .then(() => true, (e) => { if (/nothing to draw/.test(e.stderr)) return false; throw e; });
      if (drawn) await to.send(due.text, now, fs.readFileSync(file));
      store.save("wrapped", { ...sent, [due.kind]: due.day });
    } catch (e) {
      waitUntil = now + 10 * 60_000;
      console.error(`Wrapped not sent: ${e.stderr?.trim() || e.message}`);
    } finally { fs.rmSync(file, { force: true }); busy = false; }
  };
}

async function run() {
  const history = createHistory(store), to = sender(), sendWrapped = wrappedOnTime(to);
  const ping = createPings({ longMs: minutes("PING_MINUTES", 5), send: to.send });
  let sessions = [];
  const updater = createUpdater({
    discord, store,
    activity: (now) => { const a = claudeActivity({ sessions, idleMs, now }); return a && { ...a, ...history.stats(now) }; },
  });
  if (history.isNew()) pastDays().then((days) => history.merge(days)).catch((e) => console.error(e.message));

  let stopping = false, wake = () => {};
  for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => { stopping = true; wake(); });
  while (!stopping) {
    try {
      const now = Date.now();
      sessions = readSessions();
      history.tick(now, sessions.some((s) => s.state === "working"));
      sendWrapped(now);
      await Promise.all([ping(sessions, now), updater.tick(now)]);
    } catch (e) { console.error(e.message); }
    if (!stopping) await new Promise((r) => { wake = r; setTimeout(r, EVERY_MS); });
  }
  history.flush();
  await updater.stop();
  process.exit(0);
}

function status() {
  const { todayMs, streak } = createHistory(store).stats(Date.now()), a = claudeActivity({ idleMs });
  console.log("Discord:", store.load("auth") ? "linked" : "not linked");
  console.log("Card:   ", store.load("session") ? "showing" : "not showing");
  console.log("Claude: ", a ? `${a.state}, ${a.model}` : "not in use");
  console.log("Today:  ", `${duration(todayMs)}, ${streak}-day streak`);
  console.log("Pings:  ", store.load("pings") ? "on" : "no webhook set");
}

const [command, ...args] = process.argv.slice(2), [arg] = args;
const commands = { link: () => link(arg), unlink, run, status, pings: () => pings(arg), wrapped: () => wrapped(args) };
if (!commands[command]) {
  console.log("Usage: node src/cli.mjs link [application id] | status | pings <webhook address | off> | wrapped [week | month] [file] [--send] | unlink | run");
  process.exit(command ? 1 : 0);
}
try { await commands[command](); } catch (e) { console.error(e.message); process.exit(1); }
