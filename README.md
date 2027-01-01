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
| `detective/` | Detective Board. `detective/boards/fnaf.json` is the FNaF Timeline project's board, opened at `detective/?board=fnaf` (the button on that project: `PROJECT_BOARDS` in `board/index.html`). It is built outside this repo; don't edit it by hand | DetectiveBoard |
| `creator/` | Character Creator, on Tools. Built outside this repo (the script is named at the top of `creator/index.html`): don't edit these files by hand | new |
| `leaveby/` | Leave-By Calculator, on Tools: when to leave for a time in another time zone. One file | new |
| `nightwatch/` | Night Watch, on Tools: six storm cameras with rain and thunder made live. Built outside this repo: don't edit these files by hand | new |
| `roadmap/` | The year's roadmap, linked from Home and Projects. Its words are all in `roadmap/roadmap.json` (see "The roadmap") | new |
| `canon/` | Palingenesis, in the site's style (`canon/division.css`). Two prebuilt Detective Boards, built on each publish by `scripts/canon-boards.js`: the Verse (`verse-board.json`, from `verse-web.json`; it replaced the connection web, and `connections.html` now sends old links to it) and the Bible (`bible-board.json`, from `bible-web.json`; it replaced the Bible web, and `bible-web.html` sends old links to it). Open them at `detective/?board=verse` and `?board=bible` | palingenesis |
| `404.html` | Page not found, for any address on the site that doesn't exist. Its links start from `/RemnantDivision/`, so it works from any folder | new |
| `ccn-app/` | CCN's manifest and icons; the publish copies them into `ccn/` so CCN can be added to a home screen | new |
| `construction/` | Under construction page for a section that isn't ready: link to `construction/?s=Name` and it shows that name. | new |
| `hub/` | The bar (`hub.js`, `hub.css`): the one menu for the whole site, the board's pages included. Each page loads `hub.js` at the end of its `<body>` | new |
| `personnel/` | Personnel: the roster, members' files, the intake form and editing your own file. Signed in with Discord; everything goes through Core Systems on its sealed Discord-webhook mailbox (the bot's `lib/personnel/`). Core Systems keeps the webhook alive and commits its current address to `personnel/hook.json`; `config.js` holds the Discord app's client ID, the first address and the bot's public key | new |

The old repos are not touched. The copies here won't pick up later changes made there.

## Adding a section to a home screen

Every item in the bar can be added to a phone's home screen (or installed from the browser) as an app of its own:
Notices (`board/`), War, Projects, Tools, Games, Song of the Day, Lore and Null Route (Lore's page is in the bar under the one Lore item it shares with Canon) (`board/war.html`, `projects.html`, `tools.html`, `games.html`,
`songs.html`, `lore.html`, `nullroute.html`), CCN, ORIS, Detective Board and Canon. Each has its own manifest and `id`.
The board's tab pages are copies of `board/index.html` made on each publish by `scripts/board-pages.js` (they're not
kept in the repo: edit `board/index.html`); their manifests are `board/<tab>.webmanifest`. `board/#war` and the
other old addresses still work.

## Projects, Tools and Games

A project is an open `Project: ...` issue. Hidden lines at the top of it set how it shows:

| Line | What it does |
|---|---|
| `<!-- status: active -->` | `active`, `ongoing`, `planned`, `paused` or `done`. `ongoing` is for things that never finish; they always stay on Projects |
| `<!-- due: 2026-12-31 -->` | Optional deadline |
| `<!-- tool: yes -->` | Optional. Once the status is `done`, the project shows on Tools. Without it, a done project folds away on Projects |
| `<!-- updated: 2026-12-31 -->` | Optional "Last updated" date, typed by hand |

All of these can be set from the Council's form on Projects, or with `/site` in Discord.

ORIS, the Detective Board, the Character Creator, the Leave-By Calculator and Night Watch on Tools, and everything on Games, are the `TOOLS` and `GAMES` lists in
`board/index.html`. Each can have an `updated` date too, and one with no `href` is hidden.

## The roadmap

`roadmap/roadmap.json` holds everything the page says, and the home page reads its current season from it.

- A season's `from` and `to` are month numbers; the one that's on is marked "Now" by the visitor's own clock.
- An item has a `title` and can have `text`, `checks` (each `["done" | "doing" | "todo", "what"]`), `redacted` (how many
  blacked-out bars) and `art` (`holloway`, `squad`, `hell` or `flask`: the `ART` list in `roadmap/index.html`).
- Change `updated` when you change anything.
- `poster.jpg` and `share.jpg` (the link preview) are pictures, so they don't follow the file.

## Adding a skin

A skin is how the whole site looks, for everyone. The Council picks the one that's on: **Skin** on the Notices page,
or `/site` → Skin in Discord. It's the newest open `Front: ...` issue; `board/scripts/tick.js` saves its name to
`board/data/skin.json`, which `hub/hub.js` reads on every section. Nothing switches by date.

The factions (`terminids`, `automatons`, `illuminate`) are skins that only colour the board (`FACTIONS` and the
`data-front` styles in `board/index.html`). An active order's own faction colours win over the skin's.

To add one that dresses the whole site:

1. Make `hub/skins/<id>.css` (lowercase letters, numbers and dashes). Start every rule with `html[data-skin="<id>"]`.
   `html[data-rd="home"]` is the home page. `hub/skins/christmas.css` is the example. Turn animations off under
   `prefers-reduced-motion`.
2. Add a line to `SKINS` in `hub/hub.js`: `id`, `css`, and if it has them `greet`, `boot`, `snow` (a layer behind the
   page) and `lights` (a strip under the bar). The
   stylesheet has to style the snow, lights and greeting (`.rd-snow`, `.rd-lights`, `.rd-greet`).
3. Add its name to `SKIN_NAMES` in `board/council-post.js`, and raise that file's `?v=` in `board/index.html`.
4. In Core Systems, add the id to `SKINS` in `src/lib/site.js` and its name to `SKIN_NAMES` in `src/lib/hubs/site.js`.

To look at one without changing it for anyone else, add `?skin=<id>` to a page's address (`?skin=none` for none).
It isn't remembered.

## Taking a section offline

The Council can take a section off the site for a while: **Sections** on the Notices page, or `/site` → Sections in
Discord. The list is the open `Sections offline` issue; `board/scripts/tick.js` saves it to `board/data/sections.json`,
and `hub/hub.js` shows an offline page in the section's place, leaves it off the bar and the home page. The Council
can still open it. Only the page closes: the war goes on, and the site is public, so it isn't a way to keep something
secret. Notices and Personnel can't be taken offline. A new section also goes in `SECTIONS` in Core Systems'
`src/lib/site.js`, with the same id as in `hub/hub.js`.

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
