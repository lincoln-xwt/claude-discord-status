#!/usr/bin/env node
import { claudeActivity, readSessions } from "./claude.mjs";
import { duration } from "./card.mjs";
import { discordClient } from "./discord.mjs";
import { createHistory, pastDays } from "./history.mjs";
import { createPings, fileSender, sendWebhook, WEBHOOK } from "./pings.mjs";
import { fileStore } from "./store.mjs";
import { createUpdater } from "./updater.mjs";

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

async function run() {
  const history = createHistory(store);
  const toFile = process.env.PING_FILE && fileSender(process.env.PING_FILE);
  const ping = createPings({
    longMs: minutes("PING_MINUTES", 5),
    send: async (text, now) => {
      if (toFile) await toFile(text, now);
      const settings = store.load("pings");
      if (settings) await sendWebhook(settings, text);
    },
  });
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

const [command, arg] = process.argv.slice(2);
const commands = { link: () => link(arg), unlink, run, status, pings: () => pings(arg) };
if (!commands[command]) {
  console.log("Usage: node src/cli.mjs link [application id] | status | pings <webhook address | off> | unlink | run");
  process.exit(command ? 1 : 0);
}
try { await commands[command](); } catch (e) { console.error(e.message); process.exit(1); }
