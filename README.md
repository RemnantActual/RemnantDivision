# Remnant Division

The Outer Heaven [Remnant Division] site: the board, the war, CCN, ORIS, the Detective Board and the
canon in one place, with one bar across the top of every section.

Live (once Pages is on): https://remnantactual.github.io/RemnantDivision/

## What's where

| Folder | What it is | Copied from |
|---|---|---|
| `index.html` | Home: boot screen, the newest notice, the war, links to every section | new |
| `building.html` | Under-construction screen (War Map) | JustFiddlingAround |
| `board/` | Notices, announcements, projects, songs, lore, Null Route and the War tab | MessageBoard |
| `ccn/` | The CCN server site, **built on each publish** from the CCN repo (not kept here) | CCN |
| `oris/` | ORIS studio | ORIS `web/` |
| `detective/` | Detective Board | DetectiveBoard |
| `canon/` | Palingenesis | palingenesis |
| `hub/` | The bar (`hub.js`, `hub.css`). Each page loads `hub.js` at the end of its `<body>` | new |

The old repos are not touched. The copies here won't pick up later changes made there.

## Setup

1. **Settings → Pages → Source: GitHub Actions.**
2. **Settings → Actions → General → Workflow permissions: Read and write** (the hourly job saves board data).

`.github/workflows/site.yml` runs on every push to main, every hour, and by hand. It saves the board's posts
and the war into `board/data/`, builds `ccn/` from the CCN repo, and publishes.

## Moving CCN and the war here

CCN still posts notices, announcements, songs and war moves as issues on **MessageBoard**, so for now that's
where this site reads them from. When CCN is changed to post here, change these three to
`RemnantActual/RemnantDivision`:

- `SOURCE_REPO` in `.github/workflows/site.yml`
- `REPO` in `board/index.html`
- `REPO` in `board/war/front-ui.js`

Until then, the board here updates on the hourly run, and the War tab's clock reads new moves live.
