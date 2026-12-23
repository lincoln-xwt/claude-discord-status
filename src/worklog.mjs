// Reads the times, models and number of requests from Claude Code's saved sessions.
// What you and Claude wrote isn't kept.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";

const GAP_MIN = 5;
const ls = (d) => { try { return fs.readdirSync(d); } catch { return []; } };

// Something you asked for yourself, not an automatic message.
function askedByYou(e) {
  if (e.origin) return e.origin.kind === "human";
  const c = e.message?.content, text = typeof c === "string" ? c : c?.find?.((x) => x.type === "text")?.text || "";
  return !e.isMeta && !e.isCompactSummary && !e.isSidechain && !!text && !/^\s*</.test(text);
}

// minutes: every minute Claude was working. replies: when and which model. asks: when you asked. All in minutes since 1970.
export async function readWork({ dir = process.env.CLAUDE_DIR || path.join(os.homedir(), ".claude"), from = 0 } = {}) {
  const minutes = new Set(), replies = new Map(), asks = [], root = path.join(dir, "projects");
  for (const project of ls(root)) for (const name of ls(path.join(root, project)).filter((f) => f.endsWith(".jsonl"))) {
    const file = path.join(root, project, name);
    let prev = null;
    try {
      if (fs.statSync(file).mtimeMs < from) continue;
      for await (const line of readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity })) {
        if (!line.includes('"timestamp"') || !/"type":"(assistant|user)"/.test(line)) continue;
        let e; try { e = JSON.parse(line); } catch { continue; }
        const min = Math.floor(Date.parse(e.timestamp) / 60_000);
        if (!min || (e.type !== "assistant" && e.type !== "user")) continue;
        minutes.add(min);
        const result = e.type === "user" && Array.isArray(e.message?.content) && e.message.content.some((c) => c.type === "tool_result");
        // Fill in the time Claude spent working, but not the time you spent typing.
        if ((e.type === "assistant" || result) && prev !== null && min - prev <= GAP_MIN) for (let m = prev + 1; m < min; m++) minutes.add(m);
        prev = min;
        if (e.type === "assistant") { if (e.message?.model && e.message.model !== "<synthetic>") replies.set(e.message.id || e.uuid, { min, model: e.message.model }); }
        else if (!result && askedByYou(e)) asks.push(min);
      }
    } catch { /* unreadable file: skip it */ }
  }
  return { minutes, replies: [...replies.values()], asks };
}
