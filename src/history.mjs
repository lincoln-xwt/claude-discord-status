// Counts how long Claude has worked each day, for the streak and "today" on the card.
// Days follow this machine's time zone. Set TZ (for example Europe/London) to change it.
import { readWork } from "./worklog.mjs";

const MAX_STEP_MS = 15_000; // a longer gap means this wasn't running
const SAVE_EVERY_MS = 60_000;
const COUNTS_MS = 60_000; // a day counts towards the streak after a minute of work

const pad = (n) => String(n).padStart(2, "0");
export const dayOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const dayBefore = (day) => { const [y, m, d] = day.split("-").map(Number); return dayOf(new Date(y, m - 1, d - 1, 12)); };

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

// Works out earlier days from saved sessions. Only used the first time.
export async function pastDays(dir) {
  const days = {};
  for (const m of (await readWork({ dir })).minutes) { const day = dayOf(m * 60_000); days[day] = (days[day] || 0) + 60_000; }
  return days;
}
