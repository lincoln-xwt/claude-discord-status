// Claude Wrapped: a picture of when Claude worked over a week or a month.
import { fileURLToPath } from "node:url";
import { modelName } from "./claude.mjs";
import { duration } from "./card.mjs";
import { dayOf } from "./history.mjs";
import { readWork } from "./worklog.mjs";

const BREAK_MIN = 10; // a longer pause ends a run
const MIN = 60_000;
const LINK = "github.com/lincoln-xwt/claude-discord-status";

const midnight = (t, add = 0) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + add).getTime(); };
const say = (t, options) => new Intl.DateTimeFormat("en-GB", options).format(t);

// from and to are the first and last day. words finishes the sentence "Claude and I worked 8h ...".
export function period(kind, now = Date.now()) {
  const d = new Date(now), monday = midnight(now, -((d.getDay() + 6) % 7));
  switch (kind) {
    case "week": return { from: midnight(now, -6), to: midnight(now), words: "in 7 days" };
    case "month": return { from: midnight(now, -29), to: midnight(now), words: "in 30 days" };
    case "last-week": return { from: midnight(monday, -7), to: midnight(monday, -1), words: "last week" };
    case "last-month": { const from = new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime(); return { from, to: new Date(d.getFullYear(), d.getMonth(), 0).getTime(), words: `in ${say(from, { month: "long" })}` }; }
    default: throw new Error("Choose week, month, last-week or last-month.");
  }
}

// The picture to send now, if any: last week's on Monday, last month's on the 1st, from 9am.
export function dueWrapped(now, sent = {}) {
  const d = new Date(now), day = dayOf(now);
  if (d.getHours() < 9) return null;
  if (d.getDay() === 1 && sent["last-week"] !== day) return { kind: "last-week", day, text: "**Your week with Claude is ready.** Save the picture to share it." };
  if (d.getDate() === 1 && sent["last-month"] !== day) return { kind: "last-month", day, text: "**Your month with Claude is ready.** Save the picture to share it." };
  return null;
}

export function summarise({ minutes, replies, asks }, { from, to }) {
  const end = midnight(to, 1), inside = (m) => m * MIN >= from && m * MIN < end;
  const worked = [...minutes].filter(inside).sort((a, b) => a - b);
  if (!worked.length) return null;
  const days = [];
  for (let t = from; t < end; t = midnight(t, 1)) days.push({ start: t, minutes: [] });
  const byDay = new Map(days.map((d) => [dayOf(d.start), d]));
  let run = null, longest = null;
  for (const m of worked) {
    byDay.get(dayOf(m * MIN)).minutes.push(m);
    if (run && m - run.to <= BREAK_MIN) run.to = m; else run = { from: m, to: m };
    if (!longest || run.to - run.from > longest.to - longest.from) longest = { ...run };
  }
  const models = {};
  for (const r of replies) if (inside(r.min)) { const n = modelName(r.model); models[n] = (models[n] || 0) + 1; }
  const [model, count] = Object.entries(models).sort((a, b) => b[1] - a[1])[0] || [];
  return {
    days, longest, model, modelShare: count / Object.values(models).reduce((a, b) => a + b, 0),
    total: worked.length, asks: asks.filter(inside).length, daysWorked: days.filter((d) => d.minutes.length).length,
    busiest: days.reduce((a, b) => (b.minutes.length > a.minutes.length ? b : a)),
  };
}

const W = 1080, H = 1350, EDGE = 76;
const C = { water: "#A8DCEB", ink: "#083344", work: "#0A6C93", empty: "#C6E9F2", yolk: "#FFB700" };
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);

export function drawSvg(s, { from, to, words }) {
  const many = s.days.length > 7, left = EDGE + (many ? 64 : 92), width = W - EDGE - left;
  const top = 500, step = 420 / s.days.length, thick = Math.min(40, step * 0.74);
  const x = (m) => { const d = new Date(m * MIN); return left + ((d.getHours() * 60 + d.getMinutes()) / 1440) * width; };
  const perMin = width / 1440;

  const rows = s.days.map((d, i) => {
    const y = top + i * step, bar = (a, b, fill) => `<rect x="${x(a).toFixed(1)}" y="${y.toFixed(1)}" width="${((b - a + 1) * perMin).toFixed(1)}" height="${thick.toFixed(1)}" fill="${fill}"/>`;
    const parts = [];
    for (const m of d.minutes) { const p = parts.at(-1); if (p && m - p[1] <= 2) p[1] = m; else parts.push([m, m]); }
    const a = Math.max(s.longest.from, d.start / MIN), b = Math.min(s.longest.to, midnight(d.start, 1) / MIN - 1);
    const label = !many ? say(d.start, { weekday: "short" }) : i === 0 || new Date(d.start).getDay() === 1 ? String(new Date(d.start).getDate()) : "";
    return `<clipPath id="r${i}"><rect x="${left}" y="${y}" width="${width}" height="${thick}" rx="${Math.min(10, thick / 3)}"/></clipPath>
<text x="${EDGE}" y="${y + thick / 2 + (many ? 9 : 11)}" class="small">${label}</text>
<g clip-path="url(#r${i})"><rect x="${left}" y="${y}" width="${width}" height="${thick}" fill="${C.empty}"/>${parts.map(([p, q]) => bar(p, q, C.work)).join("")}${b >= a ? bar(a, b, C.yolk) : ""}</g>`;
  }).join("\n");

  const axisY = top + 420 + 30;
  const axis = [[0, "Midnight", "start"], [6, "6am", "middle"], [12, "Noon", "middle"], [18, "6pm", "middle"], [24, "Midnight", "end"]]
    .map(([h, t, anchor]) => `<text x="${left + (h / 24) * width}" y="${axisY}" text-anchor="${anchor}" class="small">${t}</text>`).join("");

  const dayName = (t) => say(t, many ? { day: "numeric", month: "long" } : { weekday: "long" });
  const clock = (m) => say(m * MIN, { hour: "numeric", minute: "2-digit", hour12: true }).replace(/\s/g, "").replace(":00", "");
  const b = (t) => `<tspan class="strong">${esc(t)}</tspan>`;
  const facts = [
    `Longest run: ${b(duration((s.longest.to - s.longest.from + 1) * MIN))}, from ${clock(s.longest.from)} on ${dayName(s.longest.from * MIN)}`,
    `Busiest day: ${b(dayName(s.busiest.start))}, with ${duration(s.busiest.minutes.length * MIN)} of work`,
    s.model && `Favourite model: ${b(s.model === "Claude" ? "Claude" : `Claude ${s.model}`)}, for ${Math.max(1, Math.round(s.modelShare * 100))}% of replies`,
    s.asks > 0 && `I asked for ${b(s.asks === 1 ? "1 thing" : `${s.asks.toLocaleString("en-GB")} things`)} over ${s.daysWorked === 1 ? "1 day" : `${s.daysWorked} days`}`,
  ].filter(Boolean);
  const factY = 1046;
  const sameMonth = new Date(from).getMonth() === new Date(to).getMonth();
  const dates = `${say(from, sameMonth ? { day: "numeric" } : { day: "numeric", month: "short" })} to ${say(to, { day: "numeric", month: sameMonth ? "long" : "short", year: "numeric" })}`;

  const total = s.total >= 6000 ? `${Math.floor(s.total / 60)}h` : duration(s.total * MIN); // over 100h, minutes don't fit

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<style>text{font-family:Gabarito;font-weight:500;fill:${C.ink}}.big{font-size:128px;font-weight:800;letter-spacing:-3px}.small{font-size:28px}.fact{font-size:37px}.strong{font-weight:800}</style>
<rect width="${W}" height="${H}" fill="${C.water}"/>
${["Claude and I", `worked ${total}`, words].map((t, i) => `<text x="${EDGE - 5}" y="${174 + i * 120}" class="big">${esc(t)}</text>`).join("\n")}
${rows}
${axis}
<rect x="${EDGE}" y="${factY - 28}" width="30" height="30" rx="7" fill="${C.yolk}"/>
${facts.map((f, i) => `<text x="${EDGE + (i ? 0 : 46)}" y="${factY + i * 56}" class="fact">${f}</text>`).join("\n")}
<text x="${EDGE}" y="${H - 58}" class="small">${dates}</text>
<text x="${W - EDGE}" y="${H - 58}" text-anchor="end" class="small">${LINK}</text>
</svg>`;
}

const font = (n) => fileURLToPath(new URL(`../fonts/Gabarito-${n}.ttf`, import.meta.url));

// null when Claude didn't work in that time.
export async function makeWrapped(kind, { now = Date.now(), dir } = {}) {
  const range = period(kind, now), stats = summarise(await readWork({ dir, from: range.from }), range);
  if (!stats) return null;
  const { Resvg } = await import("@resvg/resvg-js").catch(() => { throw new Error("The drawing part isn't installed. Run: npm ci"); });
  return new Resvg(drawSvg(stats, range), { font: { fontFiles: [font(500), font(800)], loadSystemFonts: false, defaultFontFamily: "Gabarito" } }).render().asPng();
}
