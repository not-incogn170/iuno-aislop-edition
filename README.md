# Iuno Scraper

WhatsApp bot: manga reading (MangaDex, Komiku), media downloads, stickers (`/st`, and `/sts` for stickers with sound, both via @boruto_vk7/stickengine v4; `/toimg` via ffmpeg), reverse image search (`/sauce`, alias `/wait`), MyAnimeList database and news. Start with `npm install` then `npm start`.

## Where things are

| Folder | What is in it |
|---|---|
| `index.js` | Starts everything |
| `bot/connection.js` | WhatsApp login, reconnecting, passes messages on |
| `bot/handler.js` | One message: who sent it, allowed?, rate limit, run the command |
| `bot/commands/` | The commands, one file per topic (`browse`, `read`, `download`, `adult`, `owner`, ...). `index.js` lists them and their aliases |
| `bot/send.js`, `bot/buttons.js`, `bot/messages.js` | Sending, button taps, reading incoming messages |
| `bot/access.js`, `bot/db.js`, `bot/config.js` | Permissions, saved data (`data.json`), settings |
| `bot/watchtracker.js` | Every hour, tells people about status changes, broadcast days and MAL news for their watched titles |
| `lib/` | Libraries that know nothing about WhatsApp: `sources/` (manga sources, see below), `pdf`, `mangadex`, `mal` (MyAnimeList API v2), `downloader` (`youtube` + `ytdlp`), `rule34`, `sticker`, `sauce` (trace.moe + SauceNAO), `antiban` |
| `src/menu.txt`, `src/reply.txt` | All texts. Editable while the bot runs. In `menu.txt` every `@@ key \| Button label [\| parent]` line is a menu category (with `\| parent` it is a sub-category); max 3 buttons per message, with a Next button when more are needed |

## Debugging

- Every log line is tagged: `13:05:42 [youtube] ...`. The tag is the file that wrote it.
- `DEBUG=true` in `.env` also logs each command, who sent it and how long it took.
- A failing command logs `/<command> failed:` with the full stack, and the user gets a generic error.
- YouTube: `lib/youtube.js` (btch-downloader only). Other sites: `lib/ytdlp.js`. Both are called from `lib/downloader.js`.
- `/dl` and `/mp3` never send a file as it came: `lib/media.js` checks the real format from the first bytes and uses ffmpeg to turn WebM/MKV/VP9/AV1 video into MP4 (H.264/AAC), other audio into MP3 and WebP/AVIF images into JPEG. Videos over 16 MB are sent as a file. `/dlink` (`lib/links.js`) prefers MP4/H.264 links, labels formats WhatsApp may not play, and drops links that answer 404/410 or turn out to be playlists.
- To add a command: write it in the matching `bot/commands/*.js` file (export `name: async (msg, args) => {}`), add its texts to `src/reply.txt` and the menu.

## Manga sources

`/m <title>` searches MangaDex. `/m komiku <title>` searches Komiku. Every ID says where it belongs, so `/i /c /p /pa /f` work the same for both:

| Source | ID looks like | Notes |
|---|---|---|
| MangaDex | `a1c7c817-4e59-43b7-9365-09675a149a6f` | official API, chapters per language |
| Komiku (komiku.org) | `kk:one-piece` | Indonesian only, the `lang` argument is ignored |

Komiku has **no official API**. The bot reads the same pages the website uses (its search host is `api.komiku.org`, which answers with HTML). That means:

- All site-specific selectors are in the `parse*` functions of `lib/sources/komiku.js`. If the site changes its markup, or a command answers "That manga site is not answering right now", that is the place to fix. The log line `[sources]`/`[handler]` shows the real reason (a 403/429 means the site's bot protection).
- **Komiku 403:** the log line says what the site answered (`[Cloudflare]` plus the first words of the page). The bot sends a full browser header set and keeps cookies between requests. If Komiku still answers 403, set `KOMIKU_COOKIE` (the `cf_clearance` cookie) and `KOMIKU_USER_AGENT` in `.env` (steps in `.env.example`). The cookie is tied to that User-Agent and IP and expires, so renew it when needed. Data-center/VPS IPs are often blocked outright; then only a residential connection or a proxy helps.
- Neither site has a rating field. Titles whose genres include Hentai, Adult, Smut, Pornographic or Erotica count as 18+ (hidden unless adult mode is on); loli/shota titles are always blocked, same as MangaDex.
- Favorites (`/f add kk:...`) and new-chapter alerts work for all sources. Scraped sources are checked every 30 minutes with a 2 second gap between titles.
- Chapter pages that are WebP/AVIF are converted to JPEG with ffmpeg before they go into the PDF.
- `npm test` checks the parsers against saved HTML samples in `test/fixtures/`. Replace those samples with a real page from the site when a parser breaks.

## MyAnimeList

Uses the official MyAnimeList API v2. Put a free Client ID in `.env` as `MAL_CLIENT_ID` (create one at https://myanimelist.net/apiconfig, App Type "other"). Without it the MAL commands reply that they are not set up.

`/an <title|id>` anime info, `/mg <title|id>` manga info, `/top anime|manga [filter]` charts, `/season now|upcoming`, `/schedule [day]`, `/news [keyword]`.

API v2 has no news, schedule or episode endpoints, so: `/schedule` is built from the broadcast day and time (Japan time) of the current season's anime, and `/news` reads MAL's public news RSS feed (site-wide, only the latest articles). 18+ titles (MAL's "black" nsfw level) are never shown.

`/wl add [anime|manga] <title|id>`, `/wl remove [anime|manga] <id>`, `/wl list` is the watchlist (max 15 titles per user). You get a message when a watched title changes status, when a watched anime is scheduled to air today (follows MAL's weekly broadcast time, so it can't know about a skipped week), and when MAL news mentions it.

## Status and server info

`/up` (everyone) shows bot uptime, OS/arch, CPU cores, RAM and Node version. `/s` (owner) adds chat counts, server uptime, load average and the bot's own memory. Nothing that identifies the machine (hostname, IP, paths, env values) is ever shown. Code: `lib/sysinfo.js`.

