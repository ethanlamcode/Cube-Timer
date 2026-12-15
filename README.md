# LamTimer

A responsive cube timer with all 17 WCA events official as of December 2026.

## Run locally

```sh
npm install
npm run dev
```

Open the local URL printed by Vite. Use `npm run build` for a production build and `npm run preview` to preview it. Run `npm test` for timer, statistics, scramble preview, cube-state, vision, and UI tests.

## Publish on GitHub Pages

The Pages build is configured for `https://ethanlamcode.github.io/Cube-Timer/`.

1. In `ethanlamcode/Cube-Timer`, open **Settings → Pages → Build and deployment** and set **Source** to **GitHub Actions**.
2. Commit and push the project, including `.github/workflows/deploy.yml`, `vite.config.js`, and `package.json`, to `main`.
3. Open the repository's **Actions** tab and wait for **Deploy to GitHub Pages** to finish. The workflow installs dependencies, runs tests, builds the site, and publishes `dist`.
4. Visit `https://ethanlamcode.github.io/Cube-Timer/`. Future pushes to `main` update the site automatically.

Run `npm run build:pages` followed by `npm run test:worker` to build and check the deployed scramble worker locally, then `npm run preview -- --mode github-pages` to preview it under `/Cube-Timer/`. Normal `npm run dev` keeps the root URL. If the repository is renamed, update the Pages base path in `vite.config.js`.

The deployed site uses browser-local storage: solve history from localhost does not automatically transfer to the GitHub Pages address. Camera access is requested separately on the HTTPS site.

See [Vite's GitHub Pages guide](https://vite.dev/guide/static-deploy.html#github-pages) for the deployment structure.

## Camera analysis (3×3, experimental guided mode)

Open **Camera** in the header or **Camera analysis** in the sidebar. This mode is separate from the timer and does not add camera attempts to the timer's solve history. No API key, cloud model, or server is used. Camera access is requested only when you click **Enable camera**; audio is never requested.

1. **Scan:** Use a standard-color 3×3 in even light. Align each face with the square, following the center-color orientation instructions. Rotate the entire cube, without turning layers, between the six captures. The six centers calibrate the color classifier. Review the color net and correct any mistaken or unknown stickers. Confirming the scan checks color counts, piece uniqueness, edge flips, corner twists, and permutation parity.
2. **Equivalent scramble:** The local cubing.js solver finds a solution and reverses it to recreate the scanned state. The app verifies that the resulting scramble matches the scan. This is **not** a recovery of the original scramble moves; a final state does not uniquely identify its move history.
3. **Align:** Return to white up and green toward you. Mount the camera over your shoulder so it sees your top, front, and right faces. Click the four outer corners of each face in the order shown. The camera preview is unmirrored. The app must match the visible stickers to the initial state before tracking can start.
4. **Track:** Turn slowly and hold briefly after each move (at least about 0.2–0.3 seconds). Keep the cube within the calibrated outlines. The app samples all 27 visible stickers, compares the observations with possible moves and rotations, and commits only distinct, stable matches. It tracks outer turns, wide turns, slice moves, and x/y/z rotations. It shows the reconstructed CFOP cross, F2L pairs, OLL, and PLL stage for the chosen cross color. Uncertain intervals are flagged, not filled with a solver's guessed moves.
5. **Review:** Stop to release the camera and review the local video, detected moves, and per-move cube net. Edit the move sequence to correct missed turns; all progress and findings recalculate. Edited sequences are marked manual and lose their per-move timestamps. A sequence that reaches a solved state is not proof that every physical move was captured. Check the recording and physical cube.
6. **Efficiency:** Findings include consecutive turns that combine or cancel, sequences returning to the same state, rotations worth reviewing, and time gaps between detections. Timing gaps are not automatically classified as look-ahead mistakes. The reference solver solution is neither a proven optimum nor a CFOP recommendation.

**Limits:** This is a controlled-view, slow-turn tracker, not a free-moving or speedsolve-grade computer vision system. Hands, glare, similar red/orange shades, fast turns, cube translation, occlusion, or multiple moves between stable observations can cause gaps or incorrect matches. The corner outlines do not follow a moving cube. A manually reviewed reconstruction is needed before relying on efficiency findings. Real-camera accuracy has not been benchmarked. Browser camera/video hardware still needs a manual smoke test; automated tests use synthetic images and mocked media devices.

Video and analysis remain in memory in camera mode. Download the video and JSON report before leaving the mode or refreshing. Leaving the mode releases camera tracks and object URLs. The regular timer's locally saved history is unaffected. **Manual reconstruction** is available for known scrambles and move sequences without camera access.

Camera access requires a secure context: HTTPS or localhost. An HTTP LAN address such as `http://192.168...` usually cannot request camera access; use HTTPS for a phone accessing the app remotely. Video recording depends on browser MediaRecorder support; when unavailable, move tracking still works with an explicit notice. See [MDN camera access requirements](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia).

## Recorded solve reconstruction (3×3, experimental)

Open **Camera → Upload video**. The file stays on your device; the app uses a local object URL and browser video decoding. It does not request camera permission or send frames to a server.

1. Choose a clip the browser can decode (for example MP4/H.264 or WebM). Find a sharp frame before the first move and click **Use current frame as start**. Trim the end if needed; each pass supports up to 10 minutes. Frame buttons step by the selected sampling interval.
2. Enter the **known scramble**, applied white up and green front, plus any x/y/z rotations that put the cube in the orientation seen in the clip. If the scramble is unavailable, the six-face state editor accepts all 54 initial stickers and validates the physical state; hidden faces are not guessed from a single view.
3. Mark the top (U), front (F), and right (R) face corners in the displayed order at the start frame. The video must show those three faces. Click **Sample colors from starting state**. Inspect the six swatches; click any swatch and a clear sticker in the video to correct it or supply a missing color. Return to the start frame afterward.
4. Click **Reconstruct solve**. Processing seeks through the clip at 15, 30, or 60 samples per second and reads 27 sticker regions. The tracker accepts unique legal next states supported by two consecutive observations, tolerates some unclassified stickers, and caches candidate states. Small cube translations are estimated from multiple center patches with forward/backward consistency. Sampling faster than the source video's frame rate does not recover missing detail. Large perspective changes are not tracked.
5. Review the detected moves, cube replay, CFOP stages, video timestamps, and flagged intervals. Clicking a move or interval seeks the clip. Edit moves and apply corrections to recalculate progress and inefficiency findings. Changed sequences are marked manual and lose their detection timestamps. Download the reconstruction as JSON, including the initial state, moves, timestamps, uncertain intervals, and findings.
6. For a missed section, select a later clear frame, use it as the new start, and enter the corrected move prefix under **Resume after missed moves**. Redraw the faces and resample colors for that frame, then reconstruct the remainder. The resulting sequence combines that manual prefix with subsequent video detections. **Stop analysis** preserves the partial result.

**Limits:** This is guided, experimental reconstruction for clear, controlled views, not guaranteed automatic reconstruction of arbitrary speedsolve footage. It does not invent an unseen move sequence using a solver. Turns between sampled stable states, occlusions, motion blur, mirrored footage, similar colors, and large regrips can leave gaps or cause errors. A solved final state does not establish that all physical moves were recovered. Accuracy on real solve clips has not been benchmarked. Automated tests cover synthetic pixel-frame reconstruction, cube motion, occlusion, ambiguity, time offsets, cancellation, correction, export, and media lifecycle; actual browser decoding and real footage still require manual validation.

Uploaded clips and reconstruction results are not persisted. Download the report before switching modes or reloading. This mode does not add attempts to timer history.

## Controls

- Select an event in the scrollable sidebar (or the puzzle selector on mobile).
- Hold Space for 0.3 seconds, then release to start. Press any key to stop.
- On touch screens, tap the timer to start and stop.
- Enable 15s inspection to inspect before each solve. Hold and release Space again, or tap, to begin solving. Starting at 15 seconds adds +2; starting at 17 seconds records DNF. Optional audio alerts sound at 8 and 12 seconds.
- Escape cancels an attempt. Focus mode hides the surrounding dashboard.
- Click a solve to view its scramble, apply a penalty, or delete it. Export the current event's history as CSV, or clear it with confirmation.
- The solve history shows each time alongside its scramble. Click **Edit** to see the full scramble and its diagram, and choose **OK**, **+2 seconds**, or **DNF**. Changes are saved immediately and recalculate the statistics. The recorded time is preserved when adding or removing a penalty.
- **Best AO5** and **Best AO12** show the best consecutive averages in the current puzzle's session. Click either value (or the latest average) to list every solve and full scramble, with the fastest and slowest excluded results in parentheses. Copy the complete list or open a solve to edit it. Penalties and deletions recalculate the best averages; tied averages keep the earliest window.
- The current scramble has an all-faces diagram next to the timer (below it on small screens). Cube diagrams assume a solved cube starting with white up and green front. Previews are hidden during inspection and solving. Square-1 uses an unfolded piece-color diagram.

## Behavior

Vite builds the cubing.js search worker separately from the page via `build/cubing-worker-plugin.js`, preserving the GitHub Pages base path. Deployment checks the actual built worker for all events and the camera solver in a DOM-free worker harness. If generation fails or takes longer than 30 seconds, choose **Retry** or **Continue without scramble**. Timing without a scramble saves an empty scramble field and displays “No scramble recorded” in history.

Scrambles are generated locally by [cubing.js](https://js.cubing.net/). Event selection, inspection preference, and solve history persist in browser local storage. Each event has its own history and statistics. Averages of 5 and 12 exclude the best and worst result; a remaining DNF makes the average DNF. The session mean excludes DNFs.

Blindfolded events have no separate inspection: memorization is included in elapsed time. Fewest moves and multi-blind are **elapsed-time practice modes**, not official result scoring; multi-blind supplies one scramble at a time. Scrambles are for practice, not certified competition scramble sets.

Event availability is based on December 2026. FTO becomes official in January 2027 and Clock remains official through the 2027 World Championship; the event list is not automatically updated.

Inspection rules: [WCA regulations A4d](https://www.worldcubeassociation.org/regulations/#A4d).

The app works without a server backend. Google Fonts requires internet access; system fonts are used when unavailable. All solve data stays in the current browser; clearing browser site data removes it.
