// Counts how long Claude has worked each day, for the streak and "today" on the card.
// Days follow this machine's time zone. Set TZ (for example Europe/London) to change it.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";

const MAX_STEP_MS = 15_000; // a longer gap means this wasn't running
const SAVE_EVERY_MS = 60_000;
const COUNTS_MS = 60_000; // a day counts towards the streak after a minute of work
const GAP_MIN = 5;

const pad = (n) => String(n).padStart(2, "0");
export const dayOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const dayBefore = (day) => { const [y, m, d] = day.split("-").map(Number); return dayOf(new Date(y, m - 1, d - 1, 12)); };

export function createHistory(store) {
  let { days = {}, searched = false } = store.load("history") || {}; // searched: older sessions were looked through
  let last = null, savedAt = 0, dirty = false;
  const save = (now) => { store.save("history", { days, searched }); savedAt = now; dirty = false; };
  return {
    isNew: () => !searched,
    tick(now, working) {
      if (working && last !== null && now > last) {
        const day = dayOf(now);
        days[day] = (days[day] || 0) + Math.min(now - last, MAX_STEP_MS);
        dirty = true;
      }
      last = now;
      if (dirty && now - savedAt >= SAVE_EVERY_MS) save(now);
    },
    // Adds days found in older sessions, keeping whichever count is higher.
    merge(older, now = Date.now()) {
      for (const [day, ms] of Object.entries(older)) days[day] = Math.max(days[day] || 0, ms);
      searched = true;
      save(now);
    },
    flush() { if (dirty) save(Date.now()); },
    stats(now) {
      const today = dayOf(now), counts = (day) => (days[day] || 0) >= COUNTS_MS;
      let streak = 0;
      // Today doesn't break the streak until it's over.
      for (let day = counts(today) ? today : dayBefore(today); counts(day); day = dayBefore(day)) streak++;
      return { todayMs: days[today] || 0, streak };
    },
  };
}

// Works out earlier days from the times in Claude Code's saved sessions. Only used the first time.
export async function pastDays(dir = process.env.CLAUDE_DIR || path.join(os.homedir(), ".claude")) {
  const minutes = new Set(), root = path.join(dir, "projects");
  const ls = (d) => { try { return fs.readdirSync(d); } catch { return []; } };
  for (const project of ls(root)) for (const file of ls(path.join(root, project)).filter((f) => f.endsWith(".jsonl"))) {
    let prev = null;
    try {
      for await (const line of readline.createInterface({ input: fs.createReadStream(path.join(root, project, file)), crlfDelay: Infinity })) {
        if (!line.includes('"timestamp"') || !/"type":"(assistant|user)"/.test(line)) continue;
        let e; try { e = JSON.parse(line); } catch { continue; }
        const min = Math.floor(Date.parse(e.timestamp) / 60_000);
        if (!min || (e.type !== "assistant" && e.type !== "user")) continue;
        minutes.add(min);
        // Fill in the time Claude spent working, but not the time you spent typing.
        const working = e.type === "assistant" || (Array.isArray(e.message?.content) && e.message.content.some((c) => c.type === "tool_result"));
        if (working && prev !== null && min - prev <= GAP_MIN) for (let m = prev + 1; m < min; m++) minutes.add(m);
        prev = min;
      }
    } catch { /* unreadable file: skip it */ }
  }
  const days = {};
  for (const m of minutes) { const day = dayOf(m * 60_000); days[day] = (days[day] || 0) + 60_000; }
  return days;
}
