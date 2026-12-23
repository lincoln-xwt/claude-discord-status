// The card people see on your profile. Change the words here to make it yours.
const WORDS = ["Cooking", "Pondering", "Tinkering", "Brewing", "Crafting", "Conjuring", "Noodling", "Building"];

const IMAGE = "https://raw.githubusercontent.com/lincoln-xwt/claude-discord-status/main/icon.png";

// 45m, 2h, 2h 10m
export function duration(ms) {
  const min = Math.floor(ms / 60_000), h = Math.floor(min / 60);
  return h ? `${h}h${min % 60 ? ` ${min % 60}m` : ""}` : `${min}m`;
}

export function buildCard({ state, busy, model, todayMs = 0, streak = 0 }, { appId, since, now = Date.now(), image = process.env.CARD_IMAGE || IMAGE }) {
  const word = WORDS[Math.floor(Math.max(0, now - since) / 60_000) % WORDS.length];
  const doing = state === "idle" ? "💤 Taking a break" : state === "waiting" ? "✋ Waiting for me" : busy > 1 ? `⚡ ${word} ${busy} things` : `⚡ ${word}…`;
  const progress = [streak > 1 && `🔥 ${streak}-day streak`, todayMs >= 60_000 && `${duration(todayMs)} today`].filter(Boolean).join(" · ");
  return {
    type: 0, // "Playing"
    name: "Claude Code",
    details: `${doing} with ${model}`,
    ...(progress ? { state: progress } : {}),
    timestamps: { start: since },
    assets: { large_image: image, large_text: "Claude Code" },
    platform: "desktop",
    application_id: appId,
  };
}
