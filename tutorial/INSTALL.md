# Iuno Scraper: Setup by Cloning

🌐 **Language:** English · [Bahasa Indonesia](SETUP.id.md)

---

## What you need

- [Node.js](https://nodejs.org) **20 or newer**
- [Git](https://git-scm.com)
- A WhatsApp account for the bot

Check them:

```bash
node -v
git --version
```

## 1. Clone the repository

```bash
git clone https://github.com/not-incogn170/iuno-aislop-edition.git
cd iuno-aislop-edition
```

## 2. Install dependencies

```bash
npm install
```

## 3. Configure

```bash
cp .env.example .env
```

On Windows (PowerShell): `copy .env.example .env`

Open `.env` and fill in at least these two:

```ini
OWNER_NUMBER=628123456789   # your number, country code, no "+"
BOT_NUMBER=628987654321     # the bot's number (for pairing code login)
```

Optional keys (leave empty if you don't need the feature):

| Key | Feature |
|---|---|
| `MAL_CLIENT_ID` | MyAnimeList commands ([get one](https://myanimelist.net/apiconfig), App Type: other) |
| `SAUCENAO_API_KEY` | `/sauce` for manga and artwork ([get one](https://saucenao.com)) |
| `R34_API_KEY`, `R34_USER_ID` | `/r34` |

> [!WARNING]
> Never share or commit `.env` or the `auth/` folder.

## 4. Start

```bash
npm start
```

## 5. Link WhatsApp

On the bot's phone: **WhatsApp → Settings → Linked devices → Link a device → Link with phone number instead**, then type the pairing code shown in the terminal.

No `BOT_NUMBER`? A QR code is shown instead. Scan it from the same screen.

When you see `Bot is ready.`, it works. You only need to link once.

## 6. Test

Send `/menu` or `/up` to the bot.

## Keep it running

```bash
npm install -g pm2
pm2 start index.js --name iuno
pm2 save
```

## Update later

```bash
git pull
npm install
pm2 restart iuno   # or stop the bot and run `npm start` again
```

Your `.env`, `auth/` and `data.json` are not tracked by Git, so updates won't overwrite them.

## Common problems

| Problem | Fix |
|---|---|
| `git clone` fails | Check your internet connection and that the repository URL is correct and public |
| `npm install` fails | Check that Node is 20+ and Git is installed, then retry |
| `Logged out` message | Delete the `auth/` folder, run `npm start`, link again |
| `Connection replaced` | The bot is already running somewhere else. Stop the other copy |
| A command says "not set up" | Add its key to `.env` and restart |
