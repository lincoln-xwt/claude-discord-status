// Messages you when Claude needs an answer, or when a longer job is done.
import fs from "node:fs";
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

export async function sendWebhook({ webhook, userId }, text, fetch = globalThis.fetch) {
  const res = await fetch(webhook, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "Claude Code", content: userId ? `<@${userId}> ${text}` : text, allowed_mentions: { users: userId ? [userId] : [] } }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Discord answered ${res.status}`);
}

// For people with their own bot: keeps the latest pings in a file for the bot to deliver.
export function fileSender(file) {
  let recent = [];
  return async (text, now) => {
    recent = [...recent, { id: (recent.at(-1)?.id ?? now) + 1, at: now, text }].slice(-10);
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(recent), { mode: 0o640 });
    fs.renameSync(`${file}.tmp`, file);
  };
}
