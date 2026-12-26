# tmuxxx

A web page that shows tmuxxx, a Windows app I built for running many Claude Code sessions at once on top of tmux. At the top is the app's real interface, live, running on invented sessions; below it, every feature has a short clip and a button that opens the live app right there.

**The app itself isn't here.** The Windows program, the connection to tmux and the sidebar's scripts are private, so this repo holds the page, the interface code and made-up content. Nothing you click talks to a tmux, a Claude or a server.

## See it

```
python3 serve.py          # then open http://localhost:8765
```

A plain local server is enough, but it has to serve `.mjs` files as JavaScript, which is what `serve.py` is for. The live app needs a window at least 1100 pixels wide; in a narrower one (or on a phone) you get the clips alone.

## What is where

- `web/index.html`, `web/page/`: the page. `site.js` has its words, the name included, `clip.js` plays a clip, `live.js` runs the frame with the app, `menu.js` marks the section you are in and `taskbar.js` draws the taskbar under it.
- `web/features/`: a file per feature, with its text, where its demo starts and what its clip does. `index.js` is their order and explains the fields, `more.js` is the list at the end.
- `web/clips/`: the recorded clips and pictures. `voice-real` was filmed in the real app, so no tool here makes it again.
- `web/live.html`: the app's page. The update command writes it from the app's own and `web/demo/shell.html`.
- `web/demo/`: what stands behind the interface. `scene.js` holds every invented session, tab and answer, so it's the file to edit to change what the demo says; `session.js` stands in for tmux, `jobs.js` answers the diff, merge and report panels, `screen.js` draws the terminals' text, `bubble.js` says what the app would do where the demo can't, `files/` holds what a session's file link opens, and `reports/` holds the two orchestrators' reports.
- `web/src/`, `web/viewers/`, `web/themes/`, `web/icons/`, `web/vendor/`, `web/app.css`, `web/strings.json`, `web/panel.json`: copied from the app and never edited here.
- `build/`: the tools below, plus `make_data.py`, which records the diff and the merge conflict from two public repos (ootb-openstreetmap and obsidian-sentinel), and `compare/`, which puts the same invented sessions into the real app and compares screenshots. That last one needs the app.

`Architecture.md` shows how the pieces fit together.

Want something like this for yourself? [`GUIDE.md`](GUIDE.md) is written for you and your own AI.

## The tools

They need Node 22, Python 3 and, for the clips, `ffmpeg` with `libx264`.

```
cd build
npm install                                       # Playwright, the only dependency
npx playwright install --only-shell chromium      # the browser it drives
npm run check                                     # clicks through the demo, every feature and the page
node record.mjs                                   # records every clip and picture again
node record.mjs diffs panes                       # or only these
node update.mjs <the app's folder>                # copies the interface code over, then checks it
node update.mjs <the app's folder> --clips        # and records the clips too
```

A clip is taken one frame at a time with the page's clock stopped, so it takes a few minutes and moves evenly however busy the computer is.

`BROWSER=firefox` or `BROWSER=webkit` runs the checks in another browser. A single file of them runs with `node check.mjs features.mjs`.

The update command reads the app's last commit and copies only over files that are already here. When the app needs a new one, the checks fail with its name and you add it by hand, so nothing slips in unseen. It commits and publishes nothing.

## Add, change or retire a feature

To add one, write its file in `web/features/`, add its line to `index.js` and record its clip. To change one, edit its file, and record it again if its clip changes too.

A feature the app drops stays on the page, still playable, from a copy of the app as it was. Do this **before** the update that drops it:

1. Copy `web/`, without `clips/` and `retired/`, to `web/retired/<id>/`.
2. In the feature's file, set `retired: true` and `live: 'retired/<id>/live.html'`.
3. Run the update and the checks. They play the feature from its own copy.

## Licence

The code is [MIT](../LICENSE), apart from what `LICENSES/` lists:

- `web/vendor/`: xterm.js and its addons, diff2html (with diff and hogan inside it), highlight.js, marked and DOMPurify.
- `web/clips/voice-real.mp4`: its voice is AI, made with [Supertonic 3](https://huggingface.co/Supertone/supertonic-3) (OpenRAIL-M).
- `web/demo/fonts/`: Cascadia Code, patched by Nerd Fonts.
- `web/demo/reports/` and `web/page/website.svg`: Lucide's icons, in the reports drawn inside their scripts.
- `web/demo/data/`: code from ootb-openstreetmap (GPL-2.0-or-later) and obsidian-sentinel (MIT).

The licences of the icons in `web/icons/` are in its own `README.md`. Logos belong to their owners.
