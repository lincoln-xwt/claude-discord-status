// Messages you when Claude needs an answer, or when a longer job is done.
import fs from "node:fs";
import path from "node:path";
import { duration } from "./card.mjs";

const SETTLE_MS = 30_000; // no ping if you answer, or Claude carries on, within this time
const TRIES = 3;
export const WEBHOOK = /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/;

export function createPings({ send, longMs = 5 * 60_000, log = console.log }) {
  const known = new Map();
  let first = true;

  function pingFor(s, k) {
    const name = s.name ? `: ${s.name}` : "";
    if (s.state === "waiting") return `✋ **Claude needs you**${name}\n${s.waitingFor === "permission prompt" ? "It's asking for permission." : "It has a question for you."}`;
    const took = s.since - k.startedAt;
    return s.state === "idle" && k.startedAt && took >= longMs ? `✅ **Claude is done**${name}\nIt took ${duration(took)}.` : null;
  }

  return async function check(sessions, now) {
    for (const id of known.keys()) if (!sessions.some((s) => s.id === id)) known.delete(id);
    for (const s of sessions) {
      const k = known.get(s.id) || { startedAt: 0, handled: first ? s.since : 0, tries: 0 };
      known.set(s.id, k);
      if (s.state === "working") { k.startedAt = Math.max(k.startedAt, s.promptedAt); continue; }
      if (k.handled === s.since || now - s.since < SETTLE_MS) continue;
      const text = pingFor(s, k);
      try { if (text) await send(text, now); }
      catch (e) {
        log(`Ping not sent: ${e.message}`);
        if (++k.tries < TRIES) continue;
      }
      Object.assign(k, { handled: s.since, tries: 0 });
    }
    first = false;
  };
}

export async function sendWebhook({ webhook, userId }, text, { picture, fetch = globalThis.fetch } = {}) {
  const message = JSON.stringify({ username: "Claude Code", content: userId ? `<@${userId}> ${text}` : text, allowed_mentions: { users: userId ? [userId] : [] } });
  let body = message, headers = { "Content-Type": "application/json" };
  if (picture) {
    body = new FormData();
    body.set("payload_json", message);
    body.set("files[0]", new Blob([picture], { type: "image/png" }), "claude-wrapped.png");
    headers = {};
  }
  const res = await fetch(webhook, { method: "POST", headers, body, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`Discord answered ${res.status}`);
}

// For people with their own bot: keeps the latest pings in a file for the bot to deliver.
// A picture is saved next to it, with its file name in "picture".
export function fileSender(file) {
  const write = (name, data) => { fs.writeFileSync(`${name}.tmp`, data, { mode: 0o640 }); fs.renameSync(`${name}.tmp`, name); };
  return async (text, now, picture) => {
    let recent = [];
    try { recent = JSON.parse(fs.readFileSync(file, "utf8")); } catch { /* none yet */ }
    const id = Math.max(now, (recent.at(-1)?.id ?? 0) + 1), name = picture && `wrapped-${id}.png`;
    if (picture) write(path.join(path.dirname(file), name), picture);
    const all = [...recent, { id, at: now, text, ...(name ? { picture: name } : {}) }];
    for (const old of all.slice(0, -10)) if (old.picture) fs.rmSync(path.join(path.dirname(file), path.basename(old.picture)), { force: true });
    write(file, JSON.stringify(all.slice(-10)));
  };
}
