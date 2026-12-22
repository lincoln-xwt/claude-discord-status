# Claude Discord Status

Shows on **your own Discord profile** when you're coding with Claude Code:

> **Playing Claude Code**
> ⚡ Cooking…
> with Claude Opus 5.6
> 12:34 elapsed

You can set it up entirely from an iPhone. Most Discord status tools need the Discord desktop app open on a computer. This one doesn't: it runs next to Claude Code and talks to Discord directly.

## What you need

- Claude Code running on a Linux server you connect to from your phone (for example with Termius)
- Node.js 22 or newer on that server
- A Discord account with a verified email

It sees Claude Code on the machine it's installed on. It can't see the Claude chat app, or Claude Code sessions that run in Anthropic's cloud.

## Set up from your iPhone

### 1. Make a Discord app

In Safari, open the [Discord Developer Portal](https://discord.com/developers/applications). If the page looks cramped, use **Request Desktop Website**.

1. Tap **New Application** and give it any name, such as `My Coding Status`. Discord may refuse `Claude Code`. The card sends its own title, so the app's name doesn't need to match.
2. On the **OAuth2** page, turn on **Public Client** and save.
3. Under **Discord Social SDK**, open **Getting Started**, then fill in and submit the form. This lets the app set a status.
4. On **General Information**, copy the **Application ID**. You can also upload a picture there as the app icon, such as [icon.png](icon.png) from this repo.

The Application ID isn't a secret. You never need to share a password, a token or the client secret.

### 2. Install

In your SSH app, as the user you run Claude Code with:

```bash
git clone https://github.com/lincoln-xwt/claude-discord-status
cd claude-discord-status
./install.sh YOUR_APPLICATION_ID
```

### 3. Approve it

The installer shows a link and a code. Open the link on your phone and tap **Authorize**. The card appears the next time Claude Code is working.

If it doesn't show, check that Discord is sharing your activity: **Settings > Activity Privacy**. It also stays hidden while you're set to Invisible.

## Commands

| Command | What it does |
|---|---|
| `node src/cli.mjs status` | Shows whether Discord is linked and what Claude is doing |
| `node src/cli.mjs unlink` | Takes the card down and disconnects Discord |
| `./install.sh remove` | Stops it running in the background |
| `journalctl -u claude-discord-status` | Shows its log |

Without systemd, run `node src/cli.mjs link YOUR_APPLICATION_ID` once, then keep `node src/cli.mjs run` running. Only Linux has been tested.

## Change it

- **Words on the card:** edit `src/card.mjs`.
- **Time before it hides:** the card goes away after 10 idle minutes. Set `IDLE_MINUTES` to change that.
- **Picture:** set `CARD_IMAGE` to an `https://` image address. Otherwise the app's icon is used.

Restart it afterwards with `sudo systemctl restart claude-discord-status`. To set the two options, use `sudo systemctl edit claude-discord-status` and add, for example:

```ini
[Service]
Environment=IDLE_MINUTES=5
```

## Privacy

Discord gets the model name, whether Claude is working, how many sessions are busy, and the start time. Your prompts, code, file names and project names are never sent.

Your Discord sign-in is stored on your own server in `~/.config/claude-discord-status`, readable only by you. Discord's approve screen also mentions your friends list, because the permission for setting a status includes it. This project doesn't use it.

## Before you use it

This isn't a self-bot: you approve it on Discord's own screen, and it never touches your account token. But the Discord address it uses to set a status (`headless-sessions`) **isn't in Discord's official documentation**. Discord could change or remove it, or decide that this use isn't allowed under its developer terms. Use it at your own risk.

Not made or endorsed by Anthropic or Discord.
