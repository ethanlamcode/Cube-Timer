import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Upload, Download, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { FaceNet } from './FaceNet';
import { FACES, COLORS, COLOR_NAMES, cubeEngine, parseMoves, patternToFacelets, analyzeReconstruction, faceletsToPattern } from './cube-state';
import { gridPoints, sampleColors, validatePalette } from './vision';
import { captureVideoFrame, seekVideo } from './video-media';
import { VIDEO_FACES, CORNER_LABELS, calibrateFromState, reconstructVideo } from './video-reconstruction';

const emptyStickers = () => FACES.flatMap(face => Array.from({ length: 9 }, (_, i) => i === 4 ? face : null));
const secondsLabel = time => `${(time / 1000).toFixed(2)}s`;

export default function VideoReconstruction({ onBusyChange = () => {} }) {
  const [clip, setClip] = useState(null), [duration, setDuration] = useState(0), [time, setTime] = useState(0);
  const [start, setStart] = useState(0), [end, setEnd] = useState(0), [fps, setFps] = useState(30);
  const [scramble, setScramble] = useState(''), [orientation, setOrientation] = useState(''), [stateMode, setStateMode] = useState('scramble');
  const [stickers, setStickers] = useState(emptyStickers), [paint, setPaint] = useState('U');
  const [outlines, setOutlines] = useState({}), [marking, setMarking] = useState(null), [draft, setDraft] = useState([]);
  const [palette, setPalette] = useState({}), [sampling, setSampling] = useState(null), [followMotion, setFollowMotion] = useState(true);
  const [crossFace, setCrossFace] = useState('U'), [busy, setBusy] = useState(false), [progress, setProgress] = useState(null);
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [result, setResult] = useState(null);
  const [movesText, setMovesText] = useState(''), [cursor, setCursor] = useState(0), [prefixText, setPrefixText] = useState('');
  const video = useRef(null), canvas = useRef(null), clipURL = useRef(null), epoch = useRef(0), controller = useRef(null), seekController = useRef(null);
  const callback = useRef(onBusyChange), alive = useRef(true);
  callback.current = onBusyChange;
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; epoch.current++; controller.current?.abort(); seekController.current?.abort(); if (clipURL.current) URL.revokeObjectURL(clipURL.current); callback.current(false); };
  }, []);
  const aligned = VIDEO_FACES.every(face => outlines[face]?.length === 4);
  const dirty = Boolean(result && movesText.trim().replace(/\s+/g, ' ') !== result.entries.map(e => e.move).join(' '));
  const report = useMemo(() => result ? analyzeReconstruction(result.initial, result.entries, crossFace, result.gaps) : null, [result, crossFace]);
  const replay = report && cursor ? report.timeline[cursor - 1]?.facelets : result ? patternToFacelets(result.initial) : null;

  function loadClip(file) {
    if (!file || busy) return;
    if (!file.type.startsWith('video/') && !/\.(mp4|webm|mov|m4v)$/i.test(file.name)) { setError('Choose a video file, such as MP4 or WebM.'); return; }
    epoch.current++; seekController.current?.abort();
    video.current?.pause();
    if (clipURL.current) URL.revokeObjectURL(clipURL.current);
    const url = URL.createObjectURL(file); clipURL.current = url;
    setClip({ name: file.name, size: file.size, url }); setDuration(0); setTime(0); setStart(0); setEnd(0);
    setOutlines({}); setDraft([]); setMarking(null); setSampling(null); setPalette({}); setResult(null); setMovesText(''); setPrefixText(''); setProgress(null); setError(''); setNotice('');
  }
  async function seekTo(seconds) {
    if (!video.current || busy || !duration) return;
    video.current.pause(); seekController.current?.abort();
    const next = new AbortController(); seekController.current = next;
    try { await seekVideo(video.current, Math.max(0, Math.min(duration - 0.001, seconds)), next.signal); }
    catch (err) { if (err.name !== 'AbortError' && alive.current) setError(err.message); }
  }
  function useStartFrame() {
    video.current.pause();
    setStart(video.current.currentTime); setOutlines({}); setMarking('U'); setDraft([]); setSampling(null); setPalette({}); setError('');
  }
  function markFace(face) {
    if (Math.abs(video.current.currentTime - start) > 0.02) { setError('Return to the start frame before marking faces.'); return; }
    video.current.pause(); setMarking(face); setSampling(null); setDraft([]); setError('');
  }
  function selectPoint(event) {
    if (busy || (!marking && !sampling)) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const point = { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height };
    try {
      if (sampling) {
        const [rgb] = sampleColors(captureVideoFrame(video.current, canvas.current), [point]);
        setPalette(old => ({ ...old, [sampling]: rgb })); setSampling(null); return;
      }
      if (Math.abs(video.current.currentTime - start) > 0.02) throw new Error('Return to the start frame before marking faces.');
      const corners = [...draft, point];
      if (corners.length < 4) { setDraft(corners); return; }
      gridPoints(corners);
      const next = { ...outlines, [marking]: corners };
      setOutlines(next); setDraft([]); setMarking(VIDEO_FACES.find(face => !next[face]) || null); setError('');
    } catch (err) { setError(err.message); setDraft([]); }
  }
  async function startingState() {
    const rotations = parseMoves(orientation);
    if (rotations.some(move => !/^[xyz]/.test(move))) throw new Error('Starting orientation accepts only x, y, z rotations.');
    const pattern = stateMode === 'scramble'
      ? (await cubeEngine()).defaultPattern().applyAlg(parseMoves(scramble).join(' '))
      : await faceletsToPattern(stickers);
    return pattern.applyAlg(rotations.join(' '));
  }
  async function autoColors() {
    const request = epoch.current;
    try {
      setError('');
      const pattern = (await startingState()).applyAlg(parseMoves(prefixText).join(' '));
      if (request !== epoch.current || !alive.current) return;
      if (Math.abs(video.current.currentTime - start) > 0.02) throw new Error('Return to the start frame to sample its colors.');
      const colors = calibrateFromState(captureVideoFrame(video.current, canvas.current), outlines, pattern);
      setPalette(colors);
      setNotice(FACES.every(f => colors[f]) ? 'Colors sampled. Check the six swatches before analyzing.' : 'Sample the missing colors from a visible sticker elsewhere in the clip, then return to the start frame.');
    } catch (err) { if (request === epoch.current && alive.current) setError(err.message); }
  }
  async function analyze() {
    if (busy || !duration) return;
    const request = ++epoch.current, abort = new AbortController(); controller.current = abort;
    seekController.current?.abort(); video.current.pause(); setError(''); setNotice(''); setBusy(true); callback.current(true); setProgress({ fraction: 0, moves: 0 }); setMarking(null); setSampling(null);
    try {
      if (end > duration || start >= end) throw new Error('The end must be after the start and inside the clip.');
      validatePalette(palette);
      const initial = await startingState(), prefix = parseMoves(prefixText).map(move => ({ move, time: null, source: 'manual' }));
      const trackedStart = initial.applyAlg(prefix.map(e => e.move).join(' '));
      const data = await reconstructVideo({ initialPattern: trackedStart, outlines, palette, start, end, fps, followMotion, maxMoves: 1500 - prefix.length, signal: abort.signal,
        readFrameAt: async (seconds, signal) => { await seekVideo(video.current, seconds, signal); return captureVideoFrame(video.current, canvas.current); },
        onProgress: value => { if (alive.current && request === epoch.current) setProgress(value); },
      });
      if (!alive.current || request !== epoch.current) return;
      const entries = [...prefix, ...data.entries];
      const next = { ...data, entries, initial, start, end, scramble: stateMode === 'scramble' ? parseMoves(scramble).join(' ') : null, orientation, initialFacelets: patternToFacelets(initial), clipName: clip.name, manual: Boolean(prefix.length) };
      setResult(next); setMovesText(entries.map(e => e.move).join(' ')); setCursor(entries.length);
      setNotice(data.cancelled ? 'Analysis stopped. The partial reconstruction is ready to review.' : 'Reconstruction ready for review. Unseen turns can still be missing even if the final state is solved.');
    } catch (err) { if (alive.current && request === epoch.current && err.name !== 'AbortError') setError(err.message); }
    finally { if (alive.current && request === epoch.current) { setBusy(false); callback.current(false); controller.current = null; } }
  }
  function applyCorrections() {
    try {
      const moves = parseMoves(movesText), unchanged = moves.join(' ') === result.entries.map(e => e.move).join(' ');
      const entries = unchanged ? result.entries : moves.map(move => ({ move, time: null, source: 'manual' }));
      setResult({ ...result, entries, manual: result.manual || !unchanged }); setMovesText(moves.join(' ')); setCursor(entries.length); setError('');
      setNotice(unchanged ? 'Reconstruction unchanged.' : 'Corrections applied. Timestamps were removed from the edited sequence.');
    } catch (err) { setError(err.message); }
  }
  function selectMove(index) {
    setCursor(index);
    const stamp = index ? result.entries[index - 1]?.time : result.start * 1000;
    if (Number.isFinite(stamp)) seekTo(stamp / 1000);
  }
  function exportReport() {
    const { initial, finalPattern, ...data } = result;
    const blob = new Blob([JSON.stringify({ version: 1, source: 'uploaded-video', created: new Date().toISOString(), ...data, crossFace, requiresReview: true, analysis: report }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob), link = document.createElement('a'); link.href = url; link.download = 'lamtimer-video-reconstruction.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <section className="camera-analysis video-analysis" aria-label="Video solve reconstruction">
    <div className="analysis-title"><div><h1>Video reconstruction <span>3×3</span></h1><p>Processed on this device · no upload to a server</p></div></div>
    {error && <p className="analysis-message error" role="alert">{error}</p>}
    {notice && <p className="analysis-message" role="status">{notice}</p>}
    <div className="analysis-layout">
      <div className="camera-card">
        <div className="camera-toolbar"><label className="video-file"><Upload size={15}/><span>{clip ? 'Replace video' : 'Choose video'}</span><input type="file" accept="video/*,.mp4,.webm,.mov,.m4v" aria-label="Solve video file" disabled={busy} onChange={e => { loadClip(e.target.files?.[0]); e.target.value = ''; }}/></label><span className="clip-name">{clip?.name}</span></div>
        {clip ? <>
          <div className={`camera-feed ${marking || sampling ? 'marking' : ''}`}>
            <video key={clip.url} ref={video} src={clip.url} preload="auto" playsInline muted controls={!busy && !marking && !sampling} aria-label="Uploaded solve video"
              onLoadedMetadata={e => { const d = e.currentTarget.duration; if (!Number.isFinite(d) || d <= 0) { setError('This clip has no readable duration. Export it as MP4 or WebM and try again.'); return; } setDuration(d); setEnd(Math.min(d, 600)); }}
              onTimeUpdate={e => setTime(e.currentTarget.currentTime)} onSeeked={e => setTime(e.currentTarget.currentTime)}
              onError={() => { controller.current?.abort(); setError('This video could not be decoded. Try an MP4 (H.264) or WebM export.'); }}/>
            {(marking || sampling || busy || Math.abs(time - start) < 0.02) && <svg className="camera-overlay" style={{ pointerEvents: marking || sampling ? 'auto' : 'none' }} viewBox="0 0 1000 1000" preserveAspectRatio="none" onClick={selectPoint} aria-label="Mark video face corners or sample a color">
              {Object.entries(busy && progress?.outlines ? progress.outlines : outlines).map(([face, corners]) => <g key={face}><polygon points={corners.map(p => `${p.x * 1000},${p.y * 1000}`).join(' ')} fill="none" stroke={COLORS[face]} strokeWidth="3" vectorEffect="non-scaling-stroke"/>{gridPoints(corners).map((p, i) => <circle key={i} cx={p.x * 1000} cy={p.y * 1000} r="4" fill={COLORS[face]}/>)}<text x={corners[0].x * 1000} y={corners[0].y * 1000 - 8} fill="white" fontSize="25">{face}</text></g>)}
              {draft.map((p, i) => <circle key={i} cx={p.x * 1000} cy={p.y * 1000} r="7" fill="#f2b75a"/>)}
            </svg>}
          </div>
          <div className="video-seek">
            <input type="range" min="0" max={duration || 0} step="0.001" value={time} aria-label="Video position" disabled={busy || !duration} onChange={e => seekTo(Number(e.target.value))}/>
            <div><button className="secondary-button" aria-label="Previous video frame" disabled={busy || !duration} onClick={() => seekTo(time - 1 / fps)}><ChevronLeft size={14}/></button><span>{time.toFixed(2)} / {duration.toFixed(2)}s</span><button className="secondary-button" aria-label="Next video frame" disabled={busy || !duration} onClick={() => seekTo(time + 1 / fps)}><ChevronRight size={14}/></button></div>
          </div>
          <div className="camera-caption">{sampling ? `Click a clear ${COLOR_NAMES[sampling].toLowerCase()} sticker.` : marking ? `${marking} face · click ${CORNER_LABELS[marking][draft.length]} (${draft.length + 1}/4)` : 'Choose a clear frame before the first turn. Keep the top, front, and right faces visible.'}{(sampling || marking) && <button className="secondary-button" onClick={() => { setSampling(null); setMarking(null); setDraft([]); }}>Done marking</button>}</div>
          <div className="camera-actions"><button className="secondary-button" disabled={busy || !duration} onClick={useStartFrame}>Use current frame as start</button><button className="secondary-button" disabled={busy || !duration} onClick={() => seekTo(start)}>Go to start</button></div>
        </> : <div className="camera-placeholder"><Upload size={36}/><p>Choose a recorded solve to begin.</p></div>}
        <canvas ref={canvas} hidden/>
      </div>
      <aside className="analysis-panel video-setup">
        <h2>Starting state</h2>
        <fieldset disabled={busy}>
          <label>State source<select aria-label="Starting state source" value={stateMode} onChange={e => setStateMode(e.target.value)}><option value="scramble">Known scramble</option><option value="stickers">Enter all six faces</option></select></label>
          {stateMode === 'scramble' ? <label>Scramble<textarea aria-label="Video starting scramble" value={scramble} onChange={e => setScramble(e.target.value)} rows={2} placeholder="Leave empty only for a solved starting cube" spellCheck={false}/></label> : <>
            <p>Enter the initial state with white U, green F. Hidden faces cannot be inferred reliably from one view.</p>
            <div className="color-palette">{FACES.map(face => <button key={face} className={paint === face ? 'selected' : ''} onClick={() => setPaint(face)} aria-label={`Paint ${COLOR_NAMES[face]}`}><i style={{ background: COLORS[face] }}/>{COLOR_NAMES[face]}</button>)}</div>
            <FaceNet facelets={stickers} selectedColor={paint} onChange={(index, color) => setStickers(old => old.map((c, i) => i === index ? color : c))} label="Video starting stickers"/>
          </>}
          <label>Orientation at start<input aria-label="Video starting orientation" value={orientation} onChange={e => setOrientation(e.target.value)} placeholder="x2 y (optional)"/></label>
          <p className="analysis-note">Apply the scramble white up, green front. Enter x / y / z rotations that place it as seen in the clip. U = top, F = front, R = right in that view.</p>
          <details><summary>Resume after missed moves</summary><p>Enter every move before the selected start frame. Mark the faces again at that frame, then analyze the rest.</p><label>Moves before start<textarea aria-label="Moves before video start" value={prefixText} onChange={e => setPrefixText(e.target.value)} rows={2}/></label></details>
          <h3>Face outlines</h3><div className="outline-buttons">{VIDEO_FACES.map(face => <button className="secondary-button" key={face} disabled={!duration} onClick={() => markFace(face)}>{outlines[face] ? 'Redraw' : 'Mark'} {face}</button>)}</div>
          <h3>Colors</h3><button className="secondary-button" disabled={!aligned || !duration} onClick={autoColors}>Sample colors from starting state</button>
          <div className="video-colors">{FACES.map(face => <button key={face} disabled={!duration} className={sampling === face ? 'selected' : ''} aria-label={`Sample ${COLOR_NAMES[face]}`} onClick={() => { video.current.pause(); setSampling(face); setMarking(null); setDraft([]); }}><i style={{ background: palette[face] ? `rgb(${palette[face].join(',')})` : '#c4c7bd' }}/>{COLOR_NAMES[face]}{!palette[face] && ' · missing'}</button>)}</div>
          <p className="analysis-note">Click a swatch, then a sticker in the video to correct its sampled color.</p>
          <div className="video-range"><label>Start (s)<input type="number" min="0" max={duration} step="0.001" value={Number(start.toFixed(3))} readOnly aria-label="Analysis start"/></label><label>End (s)<input type="number" min="0" max={duration} step="0.001" value={end} onChange={e => setEnd(Number(e.target.value))} aria-label="Analysis end"/></label></div>
          <label>Sampling<select value={fps} onChange={e => setFps(Number(e.target.value))} aria-label="Video sampling rate"><option value="15">15 frames/s</option><option value="30">30 frames/s</option><option value="60">60 frames/s</option></select></label>
          <label className="video-check"><input type="checkbox" checked={followMotion} onChange={e => setFollowMotion(e.target.checked)}/>Follow small cube movements</label>
          <p className="analysis-note">Up to 10 minutes per pass. A fixed view and sharp frames work best. Large regrips, fast turns, or hidden stickers may need manual correction.</p>
        </fieldset>
        {busy ? <div className="video-progress"><progress aria-label="Video analysis progress" max="1" value={progress?.fraction || 0}/><span>{Math.round((progress?.fraction || 0) * 100)}% · {progress?.moves || 0} moves</span><button className="secondary-button" onClick={() => controller.current?.abort()}><X size={14}/>Stop analysis</button></div> : <button className="primary-button" disabled={!aligned || !duration || !FACES.every(f => palette[f])} onClick={analyze}>Reconstruct solve</button>}
      </aside>
    </div>
    {report && <>
      <div className="analysis-stats"><div><span>MOVES</span><strong>{report.turnCount}</strong></div><div><span>ROTATIONS</span><strong>{report.rotations}</strong></div><div><span>STATE</span><strong className="text-stat">{report.final.solved ? 'Solved state' : 'Incomplete'}</strong></div><div><span>REVIEW INTERVALS</span><strong>{result.gaps.length}</strong></div></div>
      <div className="review-layout">
        <section className="analysis-panel"><h2>Reconstruction</h2><label className="move-editor">Moves from your perspective<textarea aria-label="Video reconstructed moves" value={movesText} onChange={e => setMovesText(e.target.value)} rows={4} disabled={busy}/></label><div className="editor-actions"><button className="primary-button" disabled={busy} onClick={applyCorrections}>Apply corrections</button><button className="secondary-button" disabled={dirty || busy} onClick={exportReport}><Download size={14}/>Download reconstruction</button></div><p>{result.cancelled ? 'Partial analysis' : 'Review required'} · {result.manual ? 'Contains manual moves' : 'Video detections'} · analyzed through {secondsLabel(result.analyzedUntil)}{dirty && ' · unapplied edits'}</p>
          <div className="replay-controls"><button aria-label="Previous reconstructed move" disabled={!cursor || busy} onClick={() => selectMove(cursor - 1)}><ChevronLeft size={18}/></button><span>{cursor ? `Move ${cursor}: ${result.entries[cursor - 1]?.move}` : 'Starting state'}</span><button aria-label="Next reconstructed move" disabled={cursor >= result.entries.length || busy} onClick={() => selectMove(cursor + 1)}><ChevronRight size={18}/></button></div><input className="replay-slider" aria-label="Video reconstruction move" type="range" min="0" max={result.entries.length} value={cursor} disabled={busy} onChange={e => selectMove(Number(e.target.value))}/><FaceNet facelets={replay} label="Video reconstructed cube"/>
          <label className="analysis-select">Cross color<select value={crossFace} onChange={e => setCrossFace(e.target.value)}>{FACES.map(f => <option key={f} value={f}>{COLOR_NAMES[f]}</option>)}</select></label>
        </section>
        <section className="analysis-panel"><h2>Video timeline</h2><div className="move-timeline">{report.timeline.map(step => <button key={step.index} disabled={busy} className={cursor === step.index ? 'selected' : ''} onClick={() => selectMove(step.index)}><span>{step.index}</span><strong>{step.move}</strong><span>{step.time == null ? 'manual' : secondsLabel(step.time)}</span><small>{step.progress.stage}</small></button>)}</div>{!report.timeline.length && <p>No moves confidently detected.</p>}<h3>Check these intervals</h3><div className="video-gaps">{result.gaps.map((gap, i) => <button className="secondary-button" key={i} disabled={busy} onClick={() => seekTo(gap.start / 1000)}>{secondsLabel(gap.start)}–{secondsLabel(gap.end)} · {gap.reason}</button>)}</div>{!result.gaps.length && <p>No flagged intervals. Compare with the clip to check for missed or misidentified turns.</p>}</section>
      </div>
      <section className="analysis-panel inefficiencies"><h2>Efficiency review</h2><p>Findings use the reconstruction. Check uncertain intervals and corrections first.</p><div className="insight-list">{report.insights.map((insight, i) => <article key={i}><span className={`insight-type ${insight.type}`}>{insight.type}</span><div><h3>{insight.title}</h3><p>{insight.detail}</p></div></article>)}</div>{!report.insights.length && <p>No simple inefficiencies found in the current sequence.</p>}</section>
    </>}
  </section>;
}
