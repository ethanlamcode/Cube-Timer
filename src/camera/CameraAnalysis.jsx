import React, { useEffect, useRef, useState } from 'react';
import { Camera, Video, Square, Download, Copy, ChevronLeft, ChevronRight, RotateCcw, Check, AlertCircle } from 'lucide-react';
import { formatTime } from '../timer';
import { FaceNet } from './FaceNet';
import { FACES, COLORS, COLOR_NAMES, FACE_UP, cubeEngine, patternToFacelets, parseMoves, recoverScramble, progressOf, matchObservation, analyzeReconstruction } from './cube-state';
import { gridPoints, scanCorners, sampleColors, classifyColor, validatePalette, readObservation, StableMoveTracker } from './vision';
import './camera.css';

const SCAN_ORDER = ['F', 'R', 'B', 'L', 'U', 'D'];
const VIEW_FACES = ['U', 'F', 'R'];
const CORNER_GUIDES = {
  U: ['back-left', 'back-right', 'front-right', 'front-left'],
  F: ['top-left', 'top-right', 'bottom-right', 'bottom-left'],
  R: ['top-front', 'top-back', 'bottom-back', 'bottom-front'],
};
const FACE_NAMES = { U: 'Top', F: 'Front', R: 'Right' };
const EMPTY_FACELETS = Array(54).fill(null);

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function cameraError(error) {
  if (error.name === 'NotAllowedError') return 'Camera access was denied. Allow camera access in your browser’s site settings, then retry.';
  if (error.name === 'NotFoundError') return 'No camera found. Connect a camera or use manual reconstruction.';
  if (error.name === 'NotReadableError') return 'Camera is busy. Close other apps using it, then retry.';
  return `Camera unavailable: ${error.message || 'please retry.'}`;
}

export default function CameraAnalysis({ onBusyChange = () => {} }) {
  const [stage, setStage] = useState('scan');
  const [stream, setStream] = useState(null);
  const [devices, setDevices] = useState([]);
  const [deviceId, setDeviceId] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [dimensions, setDimensions] = useState({ width: 640, height: 480 });
  const [scanFace, setScanFace] = useState('F');
  const [captures, setCaptures] = useState({});
  const [palette, setPalette] = useState(null);
  const [facelets, setFacelets] = useState(EMPTY_FACELETS);
  const [paint, setPaint] = useState('U');
  const [validating, setValidating] = useState(false);
  const [initial, setInitial] = useState(null);
  const [outlines, setOutlines] = useState({});
  const [outlineFace, setOutlineFace] = useState('U');
  const [draft, setDraft] = useState([]);
  const [sensor, setSensor] = useState({ status: 'waiting', reason: 'Mark the three visible faces.', known: 0 });
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [entries, setEntries] = useState([]);
  const [crossFace, setCrossFace] = useState('U');
  const [liveProgress, setLiveProgress] = useState(null);
  const [gapCount, setGapCount] = useState(0);
  const [movesText, setMovesText] = useState('');
  const [report, setReport] = useState(null);
  const [cursor, setCursor] = useState(0);
  const [recorded, setRecorded] = useState(null);
  const [manualScramble, setManualScramble] = useState('');
  const [manualMoves, setManualMoves] = useState('');
  const video = useRef(null), canvas = useRef(null), streamRef = useRef(null), requestId = useRef(0), mounted = useRef(true);
  const tracker = useRef(null), recorder = useRef(null), recordingRef = useRef(false), started = useRef(0), entriesRef = useRef([]);
  const gaps = useRef([]), uncertainSince = useRef(null), mediaURL = useRef(null), recoveryId = useRef(0), recordEpoch = useRef(0);
  const initialRef = useRef(null), crossRef = useRef(crossFace), busyCallback = useRef(onBusyChange);
  crossRef.current = crossFace; busyCallback.current = onBusyChange;
  const completeScan = Object.keys(captures).length === 6;
  const calibrated = VIEW_FACES.every(face => outlines[face]?.length === 4) && !outlineFace;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false; requestId.current++; recoveryId.current++; recordEpoch.current++;
      recordingRef.current = false;
      if (recorder.current?.state === 'recording') recorder.current.stop();
      streamRef.current?.getTracks().forEach(track => track.stop());
      if (mediaURL.current) URL.revokeObjectURL(mediaURL.current);
      busyCallback.current(false);
    };
  }, []);
  useEffect(() => {
    if (video.current) { video.current.srcObject = stream; if (stream) video.current.play().catch(() => {}); }
  }, [stream, stage]);
  useEffect(() => {
    if (!recording) return;
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [recording]);

  async function enableCamera(selectedDevice = deviceId) {
    if (recordingRef.current) return;
    setError('');
    if (!navigator.mediaDevices?.getUserMedia) { setError('Camera access requires HTTPS or localhost and a browser with camera support.'); return; }
    const request = ++requestId.current;
    setConnecting(true);
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null; setStream(null);
    try {
      const next = await navigator.mediaDevices.getUserMedia({ video: selectedDevice ? { deviceId: { exact: selectedDevice }, width: { ideal: 1280 }, height: { ideal: 720 } } : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      if (!mounted.current || request !== requestId.current) { next.getTracks().forEach(track => track.stop()); return; }
      streamRef.current = next; setStream(next);
      next.getVideoTracks().forEach(track => track.addEventListener('ended', () => {
        if (streamRef.current !== next || !mounted.current) return;
        finishTracking(); streamRef.current = null; setStream(null); setError('Camera disconnected. Review the moves recorded before disconnection.');
      }));
      try { const list = await navigator.mediaDevices.enumerateDevices(); if (mounted.current && request === requestId.current) setDevices(list.filter(d => d.kind === 'videoinput')); } catch {}
    } catch (err) { if (mounted.current && request === requestId.current) setError(cameraError(err)); }
    finally { if (mounted.current && request === requestId.current) setConnecting(false); }
  }
  function disableCamera() {
    requestId.current++; setConnecting(false);
    streamRef.current?.getTracks().forEach(track => track.stop()); streamRef.current = null; setStream(null);
  }
  function readFrame() {
    const element = video.current;
    if (!element || element.readyState < 2 || !element.videoWidth) throw new Error('Wait for the camera image, then retry.');
    const target = canvas.current;
    const width = Math.min(640, element.videoWidth), height = Math.round(element.videoHeight * width / element.videoWidth);
    if (target.width !== width || target.height !== height) { target.width = width; target.height = height; }
    const context = target.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('This browser cannot read camera frames.');
    context.drawImage(element, 0, 0, width, height);
    return context.getImageData(0, 0, width, height);
  }
  function captureFace() {
    setError('');
    try {
      const frame = readFrame();
      const samples = sampleColors(frame, gridPoints(scanCorners(frame.width, frame.height)));
      const next = { ...captures, [scanFace]: samples };
      setCaptures(next);
      const missing = SCAN_ORDER.find(face => !next[face]);
      if (missing) setScanFace(missing);
      if (Object.keys(next).length === 6) {
        const colors = Object.fromEntries(FACES.map(face => [face, next[face][4]]));
        validatePalette(colors); setPalette(colors);
        setFacelets(FACES.flatMap(face => next[face].map((rgb, i) => i === 4 ? face : classifyColor(rgb, colors).color)));
      }
    } catch (err) { setError(err.message); setPalette(null); }
  }
  async function validateScan() {
    const request = ++recoveryId.current;
    setValidating(true); setError('');
    try {
      const recovered = await recoverScramble(facelets);
      if (!mounted.current || request !== recoveryId.current) return;
      const next = { ...recovered, facelets: [...facelets], source: 'camera' };
      initialRef.current = next; setInitial(next);
      tracker.current = new StableMoveTracker(next.pattern);
      setLiveProgress(progressOf(next.pattern, crossFace));
      setOutlines({}); setOutlineFace('U'); setDraft([]); setSensor({ status: 'waiting', reason: 'Mark the three visible faces.', known: 0 });
      setStage('track');
    } catch (err) { if (mounted.current && request === recoveryId.current) setError(err.message); }
    finally { if (mounted.current && request === recoveryId.current) setValidating(false); }
  }
  function selectCorner(event) {
    if (stage !== 'track' || !outlineFace || recording || !stream) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const point = { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height };
    const next = [...draft, point];
    if (next.length < 4) { setDraft(next); return; }
    try {
      gridPoints(next);
      const nextOutlines = { ...outlines, [outlineFace]: next };
      setOutlines(nextOutlines); setDraft([]); setError('');
      setOutlineFace(VIEW_FACES.find(face => !nextOutlines[face]) || null);
    } catch (err) { setError(err.message); setDraft([]); }
  }
  function closeGap(now) {
    if (uncertainSince.current !== null && now - uncertainSince.current >= 1200) {
      gaps.current.push({ start: Math.max(0, uncertainSince.current - started.current), end: now - started.current, reason: 'Uncertain camera observations' });
      setGapCount(gaps.current.length);
    }
    uncertainSince.current = null;
  }
  useEffect(() => {
    if (!stream || stage !== 'track' || !calibrated || !palette || !initial) return;
    let lastError = '';
    const interval = setInterval(() => {
      try {
        const observations = readObservation(readFrame(), outlines, palette);
        const match = matchObservation(tracker.current.pattern, observations);
        const now = performance.now();
        setSensor({ status: match.status, reason: match.reason || (match.status === 'unchanged' ? 'State matches' : recordingRef.current ? `Possible ${match.move}` : 'Cube moved since the scan. Restore it or rescan.'), known: observations.filter(o => o.color).length });
        if (!recordingRef.current) return;
        setElapsed(now - started.current);
        if (match.status === 'uncertain') {
          uncertainSince.current ??= now;
          if (now - uncertainSince.current >= 1200) setGapCount(gaps.current.length + 1);
        } else closeGap(now);
        const detected = tracker.current.accept(match, now);
        if (detected) {
          const entry = { ...detected, time: detected.time - started.current };
          entriesRef.current = [...entriesRef.current, entry]; setEntries(entriesRef.current);
          setLiveProgress(progressOf(tracker.current.pattern, crossRef.current));
          if (entriesRef.current.length >= 1500) { finishTracking(); setNotice('Move limit reached. Review or download this recording.'); }
        }
      } catch (err) {
        if (err.message !== lastError) { lastError = err.message; setSensor({ status: 'uncertain', reason: err.message, known: 0 }); }
        if (recordingRef.current) uncertainSince.current ??= performance.now();
      }
    }, 90);
    return () => clearInterval(interval);
  }, [stream, stage, calibrated, palette, outlines, initial]);

  function startTracking() {
    if (!stream || !calibrated || sensor.status !== 'unchanged' || !initial) return;
    setError(''); setNotice(''); setRecorded(null);
    if (mediaURL.current) { URL.revokeObjectURL(mediaURL.current); mediaURL.current = null; }
    const epoch = ++recordEpoch.current;
    if (typeof MediaRecorder !== 'undefined') {
      try {
        const mimeType = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/mp4', 'video/webm'].find(type => MediaRecorder.isTypeSupported(type));
        const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
        const chunks = [];
        rec.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
        rec.onstop = () => {
          if (!mounted.current || epoch !== recordEpoch.current || !chunks.length) return;
          const blob = new Blob(chunks, { type: rec.mimeType || 'video/webm' });
          const url = URL.createObjectURL(blob); mediaURL.current = url; setRecorded({ blob, url, mime: blob.type });
        };
        rec.onerror = () => { if (mounted.current) setNotice('Video recording failed. Detected moves can still be reviewed.'); };
        rec.start(1000); recorder.current = rec;
      } catch { setNotice('Video recording unavailable. Only move data will be captured.'); }
    } else setNotice('Video recording unavailable in this browser. Only move data will be captured.');
    tracker.current = new StableMoveTracker(initial.pattern);
    entriesRef.current = []; setEntries([]); setReport(null); setMovesText(''); setElapsed(0);
    gaps.current = []; uncertainSince.current = null; setGapCount(0);
    started.current = performance.now(); recordingRef.current = true; setRecording(true); busyCallback.current(true);
  }
  function finishTracking() {
    if (!recordingRef.current) return;
    const now = performance.now(); closeGap(now);
    recordingRef.current = false; setRecording(false); busyCallback.current(false); setElapsed(now - started.current);
    if (recorder.current?.state === 'recording') recorder.current.stop();
    const list = entriesRef.current;
    setMovesText(list.map(e => e.move).join(' ')); setEntries(list);
    const result = analyzeReconstruction(initialRef.current.pattern, list, crossRef.current, gaps.current);
    setReport(result); setCursor(list.length); setStage('review');
    disableCamera();
  }
  function applyCorrections() {
    setError('');
    try {
      const moves = parseMoves(movesText);
      const unchanged = moves.join(' ') === entriesRef.current.map(e => e.move).join(' ');
      const next = unchanged ? entriesRef.current : moves.map(move => ({ move, time: null, source: 'manual' }));
      const result = analyzeReconstruction(initial.pattern, next, crossFace, gaps.current);
      entriesRef.current = next; setEntries(next); setReport(result); setCursor(next.length); setMovesText(moves.join(' '));
      setNotice(unchanged ? 'Reconstruction updated.' : 'Corrections applied. Move timestamps are unavailable for the edited sequence.');
    } catch (err) { setError(err.message); }
  }
  async function analyzeManual() {
    setError(''); setValidating(true);
    const request = ++recoveryId.current;
    try {
      const scrambleMoves = parseMoves(manualScramble), moves = parseMoves(manualMoves);
      const pattern = (await cubeEngine()).defaultPattern().applyAlg(scrambleMoves.join(' '));
      if (!mounted.current || request !== recoveryId.current) return;
      const next = { pattern, facelets: patternToFacelets(pattern), scramble: scrambleMoves.join(' '), solution: null, source: 'manual' };
      initialRef.current = next; setInitial(next);
      const list = moves.map(move => ({ move, time: null, source: 'manual' }));
      entriesRef.current = list; gaps.current = []; setEntries(list); setMovesText(moves.join(' ')); setElapsed(0); setGapCount(0);
      setReport(analyzeReconstruction(pattern, list, crossFace)); setCursor(list.length); setStage('review');
      disableCamera(); setNotice('Manual reconstruction. Camera timings are unavailable.');
    } catch (err) { if (mounted.current && request === recoveryId.current) setError(err.message); }
    finally { if (mounted.current && request === recoveryId.current) setValidating(false); }
  }
  function restart() {
    recoveryId.current++; setValidating(false); recordEpoch.current++;
    setStage('scan'); setCaptures({}); setPalette(null); setFacelets(EMPTY_FACELETS); setInitial(null); initialRef.current = null;
    setScanFace('F'); setEntries([]); entriesRef.current = []; setReport(null); setOutlines({}); setOutlineFace('U'); setDraft([]);
    setError(''); setNotice(''); setMovesText(''); setElapsed(0); setRecorded(null);
    if (mediaURL.current) { URL.revokeObjectURL(mediaURL.current); mediaURL.current = null; }
  }
  function downloadReport() {
    downloadBlob(new Blob([JSON.stringify({ version: 1, created: new Date().toISOString(), source: initial.source, initialFacelets: initial.facelets, scramble: initial.scramble, scrambleType: initial.source === 'camera' ? 'equivalent state, not original moves' : 'user supplied', crossFace, elapsedMs: elapsed || null, moves: entries, gaps: gaps.current, analysis: report }, null, 2)], { type: 'application/json' }), 'lamtimer-analysis.json');
  }
  const scanOutline = scanCorners(dimensions.width, dimensions.height);
  const overlayOutlines = stage === 'scan' ? { [scanFace]: scanOutline } : outlines;
  const currentProgress = liveProgress || (initial && progressOf(initial.pattern, crossFace));
  const replayFacelets = cursor ? report?.timeline[cursor - 1]?.facelets : initial?.facelets;
  const replayProgress = cursor ? report?.timeline[cursor - 1]?.progress : initial && progressOf(initial.pattern, crossFace);
  const dirty = movesText.trim().replace(/\s+/g, ' ') !== entries.map(e => e.move).join(' ');

  return <section className="camera-analysis" aria-label="3 by 3 camera analysis">
    <div className="analysis-title"><div><h1>Camera analysis <span>3×3</span></h1><p>On-device · guided tracking</p></div>{stage !== 'scan' && <button className="secondary-button" onClick={restart} disabled={recording}><RotateCcw size={14}/>New scan</button>}</div>
    <div className="analysis-steps" aria-label="Analysis stages">{['scan', 'track', 'review'].map((step, i) => <span key={step} className={stage === step ? 'current' : ''}><b>{i + 1}</b>{step === 'scan' ? 'Scan cube' : step === 'track' ? 'Track solve' : 'Review'}</span>)}</div>
    {error && <div className="analysis-message error" role="alert"><AlertCircle size={16}/>{error}</div>}
    {notice && <div className="analysis-message" role="status">{notice}</div>}

    {stage !== 'review' && <div className="analysis-layout">
      <div className="camera-card">
        <div className="camera-toolbar"><span><Camera size={15}/>{recording ? 'Tracking' : 'Camera'}</span><div>{devices.length > 1 && <select aria-label="Camera device" value={deviceId} disabled={recording || connecting || completeScan} onChange={e => { restart(); setDeviceId(e.target.value); enableCamera(e.target.value); }}><option value="">Default camera</option>{devices.map((device, i) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Camera ${i + 1}`}</option>)}</select>}{stream && <button onClick={disableCamera} disabled={recording}>Camera off</button>}</div></div>
        <div className={`camera-feed ${outlineFace && stage === 'track' ? 'marking' : ''}`}>
          <video ref={video} autoPlay playsInline muted aria-label="Live camera feed" onLoadedMetadata={() => setDimensions({ width: video.current.videoWidth || 640, height: video.current.videoHeight || 480 })} style={!stream ? { display: 'none' } : undefined}/>
          {!stream ? <div className="camera-placeholder"><Camera size={40}/><button className="primary-button" disabled={connecting} onClick={() => enableCamera()}>{connecting ? 'Connecting…' : 'Enable camera'}</button><p>Video stays on this device. No audio.</p></div> : <svg className="camera-overlay" viewBox="0 0 1000 1000" preserveAspectRatio="none" onClick={selectCorner} aria-label={stage === 'scan' ? 'Align one face inside the square' : 'Click the face corners to align tracking'}>
            {Object.entries(overlayOutlines).map(([face, corners]) => <g key={face}><polygon points={corners.map(p => `${p.x * 1000},${p.y * 1000}`).join(' ')} fill="none" stroke={COLORS[face]} strokeWidth="4" vectorEffect="non-scaling-stroke"/>{gridPoints(corners).map((p, i) => <circle key={i} cx={p.x * 1000} cy={p.y * 1000} r="5" fill={COLORS[face]} stroke="#163322" strokeWidth="1"/>)}<text x={corners[0].x * 1000 + 8} y={corners[0].y * 1000 + 30} fill={COLORS[face]} stroke="#183222" strokeWidth=".5" fontSize="30">{face}</text></g>)}
            {stage === 'track' && draft.map((p, i) => <circle key={i} cx={p.x * 1000} cy={p.y * 1000} r="7" fill="#f2b75a"/>)}
          </svg>}
        </div>
        <canvas ref={canvas} hidden/>
        <div className="camera-caption">{stage === 'scan' ? `${COLOR_NAMES[scanFace]} center toward camera · ${COLOR_NAMES[FACE_UP[scanFace]]}-center face above` : 'Unmirrored · keep all three faces inside their outlines'}</div>
        {stage === 'scan' ? <div className="camera-actions"><button className="primary-button" disabled={!stream || validating} onClick={captureFace}><Camera size={15}/>{captures[scanFace] ? 'Recapture' : 'Capture'} {COLOR_NAMES[scanFace].toLowerCase()} face</button><span>{Object.keys(captures).length}/6 faces</span></div> : <div className="camera-actions"><button className={`primary-button ${recording ? 'recording-button' : ''}`} disabled={!recording && (!stream || !calibrated || sensor.status !== 'unchanged')} onClick={recording ? finishTracking : startTracking}>{recording ? <Square size={14}/> : <Video size={16}/>} {recording ? 'Stop & review' : 'Start tracking'}</button><strong className="camera-time">{formatTime(elapsed)}</strong></div>}
      </div>

      <aside className="analysis-panel">
        {stage === 'scan' ? <>
          <h2>Scan all six faces</h2>
          <p>Hold one face square to the camera. Fit its outer corners to the box and keep every sticker visible. Rotate the whole cube between captures, without turning layers.</p>
          <div className="scan-faces">{SCAN_ORDER.map(face => <button key={face} className={scanFace === face ? 'selected' : ''} disabled={validating} onClick={() => setScanFace(face)}><i style={{ background: COLORS[face] }}/>{COLOR_NAMES[face]}{captures[face] && <Check size={13}/>}</button>)}</div>
          <div className="scan-cells" aria-label="Last captured face">{(captures[scanFace] || Array(9).fill(null)).map((rgb, i) => <i key={i} style={{ background: rgb ? `rgb(${rgb.join(',')})` : '#dfe5d5' }}/>)}</div>
          <p className="analysis-note">Use even lighting. The six center stickers calibrate the colors for your cube.</p>
          <label className="analysis-select">Cross color<select value={crossFace} onChange={e => setCrossFace(e.target.value)}>{FACES.map(face => <option key={face} value={face}>{COLOR_NAMES[face]}</option>)}</select></label>
        </> : <>
          <h2>{recording ? 'Live reconstruction' : 'Align your view'}</h2>
          {!recording && <><p>Position the camera over your shoulder so it sees the top, front, and right faces from your perspective. Keep the cube in the scanned orientation: white up, green toward you.</p><p>Mark the four outer corners of each face. Then turn slowly, pausing briefly after each move. Fast turns or moving outside the outlines can lose tracking.</p>
            {outlineFace ? <div className="corner-prompt"><strong>{FACE_NAMES[outlineFace]} ({outlineFace})</strong><span>Click {CORNER_GUIDES[outlineFace][draft.length]} corner · {draft.length + 1}/4</span><button className="secondary-button" onClick={() => setDraft(prev => prev.slice(0, -1))} disabled={!draft.length}>Undo point</button></div> : <div className="analysis-message">All three faces marked.</div>}
            <div className="outline-buttons">{VIEW_FACES.map(face => <button className="secondary-button" key={face} onClick={() => { setOutlineFace(face); setDraft([]); setSensor({ status: 'waiting', reason: 'Finish marking face corners.', known: 0 }); }}>Redo {face}</button>)}</div></>}
          <div className={`tracking-status ${sensor.status === 'uncertain' ? 'uncertain' : ''}`} role="status"><span>{sensor.reason}</span><small>{sensor.known}/27 stickers readable</small></div>
          {currentProgress && <div className="live-milestones"><span>Cross <b>{currentProgress.cross}/4</b></span><span>F2L pairs <b>{currentProgress.pairs}/4</b></span><span>Stage <b>{currentProgress.stage}</b></span></div>}
          {currentProgress?.solved && <p className="analysis-note">Model is solved. Check all six physical faces before stopping.</p>}
          {gapCount > 0 && <div className="analysis-message error">{gapCount} tracking gap(s). Review the video and correct missed moves after stopping.</div>}
          <div className="live-moves" aria-label="Detected moves">{entries.length ? entries.slice(-30).map((entry, i) => <span key={entries.length - Math.min(30, entries.length) + i}>{entry.move}</span>) : <span className="muted">No moves detected</span>}</div>
          <p className="analysis-note">U = up · F = toward you · R = your right. Whole-cube rotations are recorded as x / y / z.</p>
        </>}
      </aside>
    </div>}

    {stage === 'scan' && completeScan && palette && <section className="analysis-panel scan-review"><div><h2>Review detected colors</h2><p>Select a color, then correct any stickers below. Centers stay fixed.</p><div className="color-palette" role="group" aria-label="Sticker correction color">{FACES.map(face => <button key={face} aria-pressed={paint === face} className={paint === face ? 'selected' : ''} onClick={() => setPaint(face)}><i style={{ background: COLORS[face] }}/>{COLOR_NAMES[face]}</button>)}</div><button className="primary-button" disabled={validating || facelets.some(c => !c)} onClick={validateScan}>{validating ? 'Validating cube & finding scramble…' : 'Confirm scan'}</button></div><FaceNet facelets={facelets} selectedColor={paint} onChange={(index, color) => { if (!validating) setFacelets(prev => prev.map((c, i) => i === index ? color : c)); }}/></section>}

    {initial && <details className="analysis-panel recovered-scramble" open={stage === 'track'}><summary>{initial.source === 'camera' ? 'Equivalent scramble from scan' : 'Starting scramble'}</summary><div className="recovered-content"><code>{initial.scramble || 'Solved cube'}</code><button className="secondary-button" onClick={async () => { try { await navigator.clipboard.writeText(initial.scramble); setNotice('Scramble copied.'); } catch { setError('Copy failed. Select the scramble text to copy it.'); } }}><Copy size={13}/>Copy</button></div>{initial.source === 'camera' && <p>Recreates the scanned state from solved. The original scramble moves cannot be determined from the state alone.</p>}</details>}

    {stage === 'review' && report && <>
      <p className="analysis-in-memory">Download the video and report to keep them. This analysis is cleared when you leave camera mode.</p>
      <div className="analysis-stats"><div><span>TIME</span><strong>{elapsed ? formatTime(elapsed) : '—'}</strong></div><div><span>MOVES</span><strong>{report.turnCount}</strong></div><div><span>ROTATIONS</span><strong>{report.rotations}</strong></div><div><span>RECONSTRUCTION</span><strong className="text-stat">{report.final.solved ? 'Solved state' : 'Incomplete'}</strong></div></div>
      <div className="analysis-message">{report.final.solved ? 'The reconstructed moves reach a solved state. Check the video to confirm the actual sequence.' : 'These moves do not solve the scanned cube. Review the video and correct missing or mistaken moves.'}{gaps.current.length > 0 && ` ${gaps.current.length} camera gap(s) were recorded.`}</div>
      <div className="review-layout"><section className="analysis-panel"><h2>Move reconstruction</h2><label className="move-editor">Moves from your perspective<textarea aria-label="Reconstructed moves" value={movesText} onChange={e => setMovesText(e.target.value)} rows={4} spellCheck={false}/></label><div className="editor-actions"><button className="primary-button" onClick={applyCorrections}>Apply corrections</button><span>{dirty ? 'Unapplied changes' : entries.some(e => e.source === 'manual') ? 'Manually entered / reviewed' : 'Camera detections'}</span></div><p className="analysis-note">R′ = right face counterclockwise · R2 = half-turn. Regrips use x / y / z. Corrections recalculate progress and findings.</p>
        <div className="replay-controls"><button className="icon-button" aria-label="Previous move" disabled={!cursor} onClick={() => setCursor(n => n - 1)}><ChevronLeft size={19}/></button><span>{cursor === 0 ? 'Starting state' : `Move ${cursor}: ${report.timeline[cursor - 1].move}`}</span><button className="icon-button" aria-label="Next move" disabled={cursor >= report.timeline.length} onClick={() => setCursor(n => n + 1)}><ChevronRight size={19}/></button></div><input className="replay-slider" type="range" min="0" max={report.timeline.length} value={cursor} onChange={e => setCursor(Number(e.target.value))} aria-label="Replay move"/><FaceNet facelets={replayFacelets} label="Reconstructed cube state"/>
        {replayProgress && <div className="live-milestones"><span>Cross <b>{replayProgress.cross}/4</b></span><span>F2L <b>{replayProgress.pairs}/4</b></span><span>Stage <b>{replayProgress.stage}</b></span></div>}
      </section><section className="analysis-panel"><h2>Solve video</h2>{recorded ? <><video className="recorded-video" src={recorded.url} controls playsInline aria-label="Recorded solve"/><button className="secondary-button" onClick={() => downloadBlob(recorded.blob, `lamtimer-solve.${recorded.mime.includes('mp4') ? 'mp4' : 'webm'}`)}><Download size={14}/>Download video</button></> : <p>{initial.source === 'manual' ? 'No video for a manual reconstruction.' : 'No video was captured. Review the detected move sequence above.'}</p>}
        <h3>Move timeline</h3><div className="move-timeline">{report.timeline.map(step => <button key={step.index} className={cursor === step.index ? 'selected' : ''} onClick={() => { setCursor(step.index); const player = document.querySelector('video[aria-label="Recorded solve"]'); if (player && step.time !== null) player.currentTime = step.time / 1000; }}><span>{step.index}</span><strong>{step.move}</strong><span>{step.time == null ? 'manual' : formatTime(step.time)}</span><small>{step.progress.stage}</small></button>)}{!report.timeline.length && <p>No moves recorded.</p>}</div>
      </section></div>
      <section className="analysis-panel inefficiencies"><div className="analysis-section-title"><h2>Efficiency review</h2><button className="secondary-button" onClick={downloadReport} disabled={dirty}><Download size={14}/>Download report</button></div><p>Based on the reconstructed moves. Camera gaps and unobserved moves can change these findings.</p>
        {initial.solution && <div className="reference-solution"><strong>Reference solution: {parseMoves(initial.solution).filter(m => !/^[xyz]/.test(m)).length} moves</strong><code>{initial.solution}</code><small>A solver-generated comparison, not a proven minimum or a CFOP recommendation.</small></div>}
        {report.insights.length ? <div className="insight-list">{report.insights.map((insight, i) => <article key={i}><span className={`insight-type ${insight.type}`}>{insight.type}</span><div><h3>{insight.title}{insight.start && <button onClick={() => setCursor(insight.start)}>Moves {insight.start}–{insight.end}</button>}</h3><p>{insight.detail}</p></div></article>)}</div> : <p>No simple cancellations, repeated states, or rotation findings in this reconstruction. This does not prove the solve was optimal.</p>}
      </section>
    </>}

    {stage === 'scan' && <details className="analysis-panel manual-reconstruction"><summary>Manual reconstruction</summary><p>Use this if you already know the scramble and moves, or to try the analysis without a camera.</p><label>Starting scramble<textarea aria-label="Starting scramble" value={manualScramble} onChange={e => setManualScramble(e.target.value)} placeholder="R U F2… (leave empty for solved)" rows={2} spellCheck={false}/></label><label>Solve moves<textarea aria-label="Solve moves" value={manualMoves} onChange={e => setManualMoves(e.target.value)} placeholder="Your move sequence, including x / y / z rotations" rows={3} spellCheck={false}/></label><button className="primary-button" disabled={validating} onClick={analyzeManual}>{validating ? 'Analyzing…' : 'Analyze moves'}</button></details>}
  </section>;
}
