// The card people see on your profile. Change the words here to make it yours.
const WORDS = ["Cooking", "Pondering", "Tinkering", "Brewing", "Crafting", "Conjuring", "Noodling", "Building"];

export function buildCard(activity, { appId, since, now = Date.now(), image = process.env.CARD_IMAGE }) {
  const word = WORDS[Math.floor(Math.max(0, now - since) / 60_000) % WORDS.length];
  return {
    type: 0, // "Playing"
    name: "Claude Code",
    details: !activity.working ? "💤 Taking a break" : activity.busy > 1 ? `🔥 ${word} ${activity.busy} things at once` : `⚡ ${word}…`,
    state: activity.model === "Claude" ? "with Claude" : `with Claude ${activity.model}`,
    timestamps: { start: since },
    ...(image ? { assets: { large_image: image, large_text: "Claude Code" } } : {}),
    platform: "desktop",
    application_id: appId,
  };
}
