# Remnant Division

The Outer Heaven [Remnant Division] site: the board, the war, CCN, ORIS, the Detective Board and the
canon in one place, with one bar across the top of every section.

Live (once Pages is on): https://remnantactual.github.io/RemnantDivision/

## What's where

| Folder | What it is | Copied from |
|---|---|---|
| `index.html` | Home: boot screen, the newest notice, the war, links to every section | new |
| `board/` | Notices, announcements, projects, songs, lore, Null Route and the War tab | this repo's issues |
| `ccn/` | The CCN server site, **built on each publish** from the CCN repo (not kept here) | CCN |
| `oris/` | ORIS studio | ORIS `web/` |
| `detective/` | Detective Board | DetectiveBoard |
| `canon/` | Palingenesis, in the site's style (`canon/division.css`). Two prebuilt Detective Boards, built on each publish by `scripts/canon-boards.js`: the Verse (`verse-board.json`, from `verse-web.json`; it replaced the connection web, and `connections.html` now sends old links to it) and the Bible (`bible-board.json`, from `bible-web.json`; it replaced the Bible web, and `bible-web.html` sends old links to it). Open them at `detective/?board=verse` and `?board=bible` | palingenesis |
| `ccn-app/` | CCN's manifest and icons; the publish copies them into `ccn/` so CCN can be added to a home screen | new |
| `construction/` | Under construction page for a section that isn't ready: link to `construction/?s=Name` and it shows that name. | new |
| `hub/` | The bar (`hub.js`, `hub.css`): the one menu for the whole site, the board's pages included. Each page loads `hub.js` at the end of its `<body>` | new |
| `personnel/` | Personnel: the roster, members' files, the intake form and editing your own file. Signed in with Discord; everything goes through Core Systems on its sealed Discord-webhook mailbox (the bot's `lib/personnel/`). Core Systems keeps the webhook alive and commits its current address to `personnel/hook.json`; `config.js` holds the Discord app's client ID, the first address and the bot's public key | new |

The old repos are not touched. The copies here won't pick up later changes made there.

## Adding a section to a home screen

Every item in the bar can be added to a phone's home screen (or installed from the browser) as an app of its own:
Notices (`board/`), War, Projects, Song of the Day, Lore and Null Route (Lore's page is in the bar under the one Lore item it shares with Canon) (`board/war.html`, `projects.html`,
`songs.html`, `lore.html`, `nullroute.html`), CCN, ORIS, Detective Board and Canon. Each has its own manifest and `id`.
The board's tab pages are copies of `board/index.html` made on each publish by `scripts/board-pages.js` (they're not
kept in the repo: edit `board/index.html`); their manifests are `board/<tab>.webmanifest`. `board/#war` and the
other old addresses still work.

## Setup

1. **Settings → Pages → Source: GitHub Actions.**
2. **Settings → Actions → General → Workflow permissions: Read and write** (the hourly job saves board data).

`.github/workflows/site.yml` runs on every push to main, every hour, and by hand. It saves the board's posts
and the war into `board/data/`, builds `ccn/` from the CCN repo, and publishes.

## Where posts and the war come from

Posts and war moves are issues on this repo, opened by RemnantActual: Remnant Division Core Systems (`/site`, `/war`)
and CCN (the active order) post them. The war started on MessageBoard's "War moves" issue; those moves, with their
original times, are in `board/war/archive.json` and are played before this repo's War moves comments, so the war
carried over unchanged. Never edit that file or the War moves comments: the war is replayed from them.
