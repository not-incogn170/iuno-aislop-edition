# Iuno Scraper: Setup by Cloning

🌐 **Language:** English · [Bahasa Indonesia](INSTALL.id.md)

💻 **Works on:** Windows · Linux

Every step below shows the command for both systems. Use the one that matches your machine and skip the other.

---

## What you need

| | Windows | Linux |
|---|---|---|
| [Node.js](https://nodejs.org) **20 or newer** | required | required |
| [Git](https://git-scm.com) | required | required |
| Python 3.9 or newer | not needed | needed for the downloader (`/dl`, `/mp3`) |
| A WhatsApp account for the bot | required | required |

ffmpeg (stickers, audio, video conversion) comes bundled with the bot. If you already have ffmpeg installed system-wide, the bot uses that one instead.

## 0. Install the requirements

Skip this if `node -v` already shows version 20 or higher and `git --version` works.

### Windows

Open **PowerShell** and run:

```powershell
winget install OpenJS.NodeJS.LTS
winget install Git.Git
```

No `winget`? Download the installers from [nodejs.org](https://nodejs.org) and [git-scm.com](https://git-scm.com) instead.

Then **close PowerShell and open it again**, so it can find the new programs.

### Linux

**Debian / Ubuntu**

```bash
sudo apt update
sudo apt install -y git python3 curl
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
```

The `nodejs` package in the default Debian and Ubuntu repositories is often older than 20, which is why Node comes from NodeSource here.

**Fedora**

```bash
sudo dnf install -y nodejs git python3
```

**Arch**

```bash
sudo pacman -S --needed nodejs npm git python
```

### Check them (both systems)

```bash
node -v
git --version
```

On Linux also run `python3 --version`.

## 1. Clone the repository

Same on both systems:

```bash
git clone https://github.com/not-incogn170/iuno-aislop-edition.git
cd iuno-aislop-edition
```

## 2. Install dependencies

```bash
npm install
```

## 3. Configure

Copy the example settings file.

**Windows (PowerShell)**

```powershell
copy .env.example .env
notepad .env
```

**Linux**

```bash
cp .env.example .env
nano .env
```

Fill in at least these two:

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

Same on both systems:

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

Closing the terminal stops the bot. To keep it running in the background, use pm2.

### Windows

```powershell
npm install -g pm2
pm2 start index.js --name iuno
pm2 save
```

pm2 does not start itself when Windows boots. To start the bot at every login, create a scheduled task (change the folder to where you cloned the bot):

```powershell
schtasks /create /tn "Iuno" /sc onlogon /tr "cmd /c cd /d C:\path\to\iuno-aislop-edition && node index.js"
```

### Linux

```bash
sudo npm install -g pm2
pm2 start index.js --name iuno
pm2 save
pm2 startup
```

`pm2 startup` prints one more command. Copy it, run it, and the bot will start after a reboot.

Using a hosting panel? Upload the project, run `npm install` once in the panel's console, and set the startup command to `npm start`.

Useful pm2 commands on both systems: `pm2 logs iuno`, `pm2 restart iuno`, `pm2 stop iuno`.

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
| `node` or `git` is "not recognized" (Windows) | Close PowerShell and open it again. If it still fails, reinstall and tick the option to add it to PATH |
| `npm.ps1 cannot be loaded because running scripts is disabled` (Windows) | Run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once, or use Command Prompt (`cmd`) instead of PowerShell |
| `npm install` fails | Check that Node is 20+ and Git is installed, then retry |
| Node is older than 20 (Linux) | Install it from NodeSource as shown in step 0, then run `node -v` again |
| `EACCES: permission denied` on `npm install -g` (Linux) | Run it with `sudo`, as in the pm2 steps above |
| `Python 3.9+ is required for the downloader` (Linux) | Install Python 3 (`sudo apt install python3`), then restart the bot |
| `Logged out` message | Delete the `auth/` folder, run `npm start`, link again |
| `Connection replaced` | The bot is already running somewhere else. Stop the other copy |
| A command says "not set up" | Add its key to `.env` and restart |
