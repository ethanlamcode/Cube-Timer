# LamTimer

A responsive cube timer with all 17 WCA events official as of December 2026.

## Run locally

```sh
npm install
npm run dev
```

Open the local URL printed by Vite. Use `npm run build` for a production build and `npm run preview` to preview it. Run `npm test` for timing and statistics tests.

## Controls

- Select an event in the scrollable sidebar (or the puzzle selector on mobile).
- Hold Space for 0.3 seconds, then release to start. Press any key to stop.
- On touch screens, tap the timer to start and stop.
- Enable 15s inspection to inspect before each solve. Hold and release Space again, or tap, to begin solving. Starting at 15 seconds adds +2; starting at 17 seconds records DNF. Optional audio alerts sound at 8 and 12 seconds.
- Escape cancels an attempt. Focus mode hides the surrounding dashboard.
- Click a solve to view its scramble, apply a penalty, or delete it. Export the current event's history as CSV, or clear it with confirmation.
- The solve history shows each time alongside its scramble. Click **Edit** to see the full scramble and its diagram, and choose **OK**, **+2 seconds**, or **DNF**. Changes are saved immediately and recalculate the statistics. The recorded time is preserved when adding or removing a penalty.
- The current scramble has an all-faces diagram next to the timer (below it on small screens). Cube diagrams assume a solved cube starting with white up and green front. Previews are hidden during inspection and solving. Square-1 uses an unfolded piece-color diagram.

## Behavior

Scrambles are generated locally by [cubing.js](https://js.cubing.net/). Event selection, inspection preference, and solve history persist in browser local storage. Each event has its own history and statistics. Averages of 5 and 12 exclude the best and worst result; a remaining DNF makes the average DNF. The session mean excludes DNFs.

Blindfolded events have no separate inspection: memorization is included in elapsed time. Fewest moves and multi-blind are **elapsed-time practice modes**, not official result scoring; multi-blind supplies one scramble at a time. Scrambles are for practice, not certified competition scramble sets.

Event availability is based on December 2026. FTO becomes official in January 2027 and Clock remains official through the 2027 World Championship; the event list is not automatically updated.

Inspection rules: [WCA regulations A4d](https://www.worldcubeassociation.org/regulations/#A4d).

The app works without a server backend. Google Fonts requires internet access; system fonts are used when unavailable. All solve data stays in the current browser; clearing browser site data removes it.
