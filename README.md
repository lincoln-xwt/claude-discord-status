# Claude Discord Status

Shows on **your own Discord profile** when you're coding with Claude Code:

> **Playing Claude Code**
> ⚡ Cooking…
> with Claude Opus 5.6
> 12:34 elapsed

You can set it up entirely from an iPhone. Most Discord status tools need the Discord desktop app open on a computer. This one doesn't: it runs next to Claude Code and talks to Discord directly.

## What you need

- An iPhone with an SSH app, such as Termius
- A Linux server where you use Claude Code
- [Node.js](https://nodejs.org/en/download) 22 or newer on that server. Check with `node -v`
- Git on that server. Check with `git --version`
- A Discord account with a verified email

It only sees Claude Code on the server you install it on. It can't see the Claude chat app, or Claude Code sessions that run in Anthropic's cloud.

## Install it from your iPhone

### Step 1: Make a Discord app

1. In Safari, open the [Discord Developer Portal](https://discord.com/developers/applications) and sign in.
2. Tap **New Application** and give it any name, such as `My Coding Status`. Discord may refuse `Claude Code`, but your card will still say Claude Code.
3. Tap the menu (**☰**, top left), open **OAuth2**, turn on **Public Client** and save.
4. Open the [Social SDK form](https://discord.com/developers/applications/select/social-sdk/getting-started) and pick your app if it asks. It's also in the menu under **Discord Social SDK > Getting Started**. This form lets your app set a status.
5. Fill in the form and tap **Submit**. It's written for game makers, so just answer truthfully:
   - **Company Name:** `Personal project` is fine
   - **Work Email:** your normal email is fine
   - **Role:** whichever is closest
   - **About your game:** say it's a personal project that shows on your Discord profile when you're coding
6. In the menu, open **General Information** and copy the **Application ID**. It's the same number as the **Client ID** on the OAuth2 page.

The Application ID isn't a secret. Never share your Discord password, a token or the client secret. This project doesn't need them.

### Step 2: Install it on your server

Open your SSH app and log in as the user you run Claude Code with. Paste these one at a time, with your own Application ID in the last one:

```bash
git clone https://github.com/lincoln-xwt/claude-discord-status
```

```bash
cd claude-discord-status
```

```bash
./install.sh YOUR_APPLICATION_ID
```

It may ask for your server password, so it can keep running in the background and after restarts.

### Step 3: Approve it

The installer shows a link and a code. Within 5 minutes, open the link on your phone and tap **Authorize**. When the installer says **Running**, you're done.

The card appears on your profile the next time Claude Code is working.

## If something goes wrong

| Problem | What to do |
|---|---|
| "Discord didn't accept that app" | Check the Application ID, and that **Public Client** is on and saved |
| "This app can't set a status yet" | Submit the Social SDK form (step 1, part 4) |
| "The code ran out" | Run `./install.sh YOUR_APPLICATION_ID` again for a new one |
| "Node.js 22 or newer is needed" | Install a newer [Node.js](https://nodejs.org/en/download), then run the installer again |
| Installed, but no card | Start something in Claude Code, then run `node src/cli.mjs status`. In Discord, make sure you aren't Invisible and that activity sharing is on in your settings |

Still stuck? [Open an issue](https://github.com/lincoln-xwt/claude-discord-status/issues) and include what `node src/cli.mjs status` says.

## Update it

In the `claude-discord-status` folder:

```bash
git pull && ./install.sh
```

## Commands

Run these in the `claude-discord-status` folder.

| Command | What it does |
|---|---|
| `node src/cli.mjs status` | Shows whether Discord is linked and what Claude is doing |
| `node src/cli.mjs unlink` | Takes the card down and disconnects Discord |
| `./install.sh remove` | Stops it running in the background |
| `sudo journalctl -u claude-discord-status` | Shows its log |

Without systemd, run `node src/cli.mjs link YOUR_APPLICATION_ID` once, then keep `node src/cli.mjs run` running. Only Linux has been tested.

## Change it

- **Words on the card:** edit `src/card.mjs`.
- **Time before it hides:** the card goes away after 10 idle minutes. Set `IDLE_MINUTES` to change that.
- **Picture:** set `CARD_IMAGE` to an `https://` image address. Otherwise it uses [icon.png](icon.png).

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
