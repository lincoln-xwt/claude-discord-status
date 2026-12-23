// Works out what Claude Code is doing on this machine from its own session files.
// Prompts, replies, file names and folders are never used. Session names are only
// used in your own pings (pings.mjs), never on the card.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const TAIL = 512 * 1024;

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
const list = (d) => { try { return fs.readdirSync(d); } catch { return []; } };

// Same process as when the session started, not a later one that reused its number.
function alive(s) {
  if (process.platform !== "linux") {
    try { process.kill(Number(s.pid), 0); return true; } catch (e) { return e.code === "EPERM"; }
  }
  try {
    const start = fs.readFileSync(`/proc/${Number(s.pid)}/stat`, "utf8").split(") ").pop().split(" ")[19];
    return !s.procStart || start === String(s.procStart);
  } catch { return false; }
}

// "claude-sonnet-4-5-20250929" -> "Sonnet 4.5". Anything unfamiliar is just "Claude".
export function modelName(id) {
  const m = /^claude-(opus|sonnet|haiku|fable)-(\d{1,2})(?:-(\d{1,2}))?(?!\d)/.exec(id || "");
  return m ? `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ""}` : "Claude";
}

// Model of the newest reply, from the end of the session's transcript.
function lastModel(dir, id) {
  if (!/^[\w-]+$/.test(id || "")) return null;
  const root = path.join(dir, "projects");
  for (const project of list(root)) {
    let fd;
    try { fd = fs.openSync(path.join(root, project, `${id}.jsonl`), "r"); } catch { continue; }
    try {
      const { size } = fs.fstatSync(fd), buf = Buffer.alloc(Math.min(size, TAIL));
      fs.readSync(fd, buf, 0, buf.length, size - buf.length);
      for (const line of buf.toString("utf8").split("\n").reverse()) {
        if (!line.includes('"assistant"')) continue;
        let e; try { e = JSON.parse(line); } catch { continue; }
        if (e.type === "assistant" && !e.isSidechain && e.message?.model && e.message.model !== "<synthetic>") return e.message.model;
      }
    } finally { fs.closeSync(fd); }
  }
  return null;
}

const claudeDir = () => process.env.CLAUDE_DIR || path.join(os.homedir(), ".claude");
const STATES = { idle: "idle", waiting: "waiting" }; // anything else means it's working

// Every open session: is it working, waiting for your answer, or idle, and since when.
export function readSessions(dir = claudeDir()) {
  return list(path.join(dir, "sessions")).filter((f) => /^\d+\.json$/.test(f))
    .map((f) => readJson(path.join(dir, "sessions", f)))
    .filter((s) => s?.status && alive(s))
    .map((s) => ({
      id: s.sessionId,
      state: STATES[s.status] || "working",
      since: s.statusUpdatedAt || 0,
      promptedAt: s.promptedAt || s.startedAt || 0,
      waitingFor: s.waitingFor,
      name: s.nameSource === "derived" ? null : s.name, // "derived" is just the folder and a number
    }));
}

// What the card shows. null when Claude Code isn't in use.
export function claudeActivity({ dir = claudeDir(), sessions = readSessions(dir), idleMs = 10 * 60_000, now = Date.now() } = {}) {
  const rank = { working: 2, waiting: 1, idle: 0 };
  const live = sessions.filter((s) => s.state === "working" || now - s.since < idleMs)
    .sort((a, b) => rank[b.state] - rank[a.state] || b.promptedAt - a.promptedAt);
  if (!live.length) return null;
  return { state: live[0].state, busy: live.filter((s) => s.state === "working").length, model: modelName(lastModel(dir, live[0].id)) };
}
