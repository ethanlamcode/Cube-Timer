import React, { useState, useRef, useEffect, useCallback, useMemo, lazy, Suspense } from 'react';
import { Box, Timer, BarChart3, ChevronRight, ArrowUpRight, ArrowDown, Shuffle, Copy, Check, Volume2, VolumeX, Expand, Minimize, HelpCircle, X, Download, Trash2, RotateCcw, Clock3, Zap, Trophy, Triangle, Pentagon, Hand, EyeOff, Camera } from 'lucide-react';
import { randomScrambleForEvent } from 'cubing/scramble';
import { EVENTS, inspectionPenalty, resultValue, formatTime, average, averageDetails, bestAverage, readSaved } from './timer';
import './styles.css';
import { ScramblePreview } from './ScramblePreview';
const CameraAnalysis = lazy(() => import('./camera/AnalysisWorkspace'));
import './camera/camera.css';

function PuzzleIcon({ event, size = 20 }) {
  if (event.id === 'pyram') return <Triangle size={size} />;
  if (event.id === 'minx') return <Pentagon size={size} />;
  if (event.id === 'clock') return <Clock3 size={size} />;
  if (event.id === '333oh') return <Hand size={size} />;
  if (event.id.includes('bf')) return <EyeOff size={size} />;
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round"><path d="m12 2 9 5v10l-9 5-9-5V7ZM3 7l9 5 9-5M12 12v10"/><path d="m7.5 4.5 9 5v10M16.5 4.5l-9 5v10M3 12l9 5 9-5"/></svg>;
}

function ProgressChart({ solves }) {
  const values = solves.slice(-30).map(resultValue);
  const finite = values.filter(Number.isFinite);
  if (finite.length < 2) return <div className="chart-empty"><div className="empty-chart-lines"><svg viewBox="0 0 300 70"><path d="M0 53 35 40 70 47 105 22 140 31 175 17 210 25 245 9 300 18" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="5 6"/></svg></div><span>2 solves required</span></div>;
  const min = Math.min(...finite), max = Math.max(...finite), range = max - min || 1000;
  const points = values.map((v, i) => Number.isFinite(v) ? `${24 + i / (values.length - 1) * 450},${110 - (v - min) / range * 80}` : null);
  const segments = points.reduce((arr, p) => { if (p) arr[arr.length - 1].push(p); else arr.push([]); return arr; }, [[]]);
  return <div className="chart"><span className="chart-max">{formatTime(max)}</span><svg viewBox="0 0 500 140" role="img" aria-label="Solve times for your last 30 attempts"><path d="M24 30H474M24 70H474M24 110H474" stroke="#e8ece4" strokeDasharray="4 5"/>{segments.map((seg, i) => <polyline key={i} points={seg.join(' ')} fill="none" stroke="#416c4d" strokeWidth="2.5"/>)}{points.map((p, i) => p && <circle key={i} cx={p.split(',')[0]} cy={p.split(',')[1]} r="3.5" fill="#416c4d"><title>#{solves.length - values.length + i + 1}: {formatTime(values[i])}</title></circle>)}</svg><div className="chart-axis"><span>Solve {Math.max(1, solves.length - 29)}</span><span>Solve {solves.length}</span></div></div>;
}

export function App() {
  const [saved] = useState(() => { try { return readSaved(localStorage); } catch { return readSaved({ getItem: () => null }); } });
  const [eventId, setEventId] = useState(saved.event);
  const [inspection, setInspection] = useState(saved.inspection);
  const [solves, setSolves] = useState(saved.solves);
  const [scramble, setScramble] = useState('');
  const [loading, setLoading] = useState(true);
  const [scrambleError, setScrambleError] = useState(false);
  const [withoutScramble, setWithoutScramble] = useState(false);
  const [phase, setPhase] = useState('idle');
  const [elapsed, setElapsed] = useState(0);
  const [displayPenalty, setDisplayPenalty] = useState(null);
  const [armed, setArmed] = useState(false);
  const [holding, setHolding] = useState(false);
  const [sound, setSound] = useState(false);
  const [focus, setFocus] = useState(false);
  const [modal, setModal] = useState(null);
  const [selectedSolve, setSelectedSolve] = useState(null);
  const [selectedAverage, setSelectedAverage] = useState(null);
  const [toast, setToast] = useState('');
  const [storageError, setStorageError] = useState(false);
  const [nav, setNav] = useState('timer');
  const [cameraBusy, setCameraBusy] = useState(false);
  const started = useRef(0), inspectionStarted = useRef(0), pendingPenalty = useRef(null), phaseRef = useRef('idle');
  const held = useRef(false), ready = useRef(false), holdTimeout = useRef(null), generation = useRef(0), beeped = useRef(new Set()), audio = useRef(null);
  const event = EVENTS.find(e => e.id === eventId);
  const currentSolves = useMemo(() => solves.filter(s => s.event === eventId), [solves, eventId]);
  const averages = useMemo(() => ({
    latest5: averageDetails(currentSolves, 5), latest12: averageDetails(currentSolves, 12),
    best5: bestAverage(currentSolves, 5), best12: bestAverage(currentSolves, 12),
  }), [currentSolves]);
  const selectedAverageDetails = averages[selectedAverage?.key];
  const values = currentSolves.map(resultValue).filter(Number.isFinite);
  const best = values.length ? Math.min(...values) : null;
  const mean = values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
  const active = phase === 'running' || phase === 'inspection';
  const inspectionEnabled = inspection && !event.noInspection;
  const timerBlocked = loading || (scrambleError && !withoutScramble);

  const transition = (next) => { phaseRef.current = next; setPhase(next); };
  const generate = useCallback(async (id) => {
    const request = ++generation.current;
    setLoading(true); setScrambleError(false); setWithoutScramble(false); setScramble('');
    let timeout;
    try {
      const alg = await Promise.race([
        randomScrambleForEvent(id === '333mbf' ? '333bf' : id),
        new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('Scramble generation timed out')), 30000); }),
      ]);
      if (request === generation.current) setScramble(alg.toString());
    } catch (error) { if (request === generation.current) { setScrambleError(true); setScramble(''); } console.error('Scramble generation failed', error); }
    finally { clearTimeout(timeout); if (request === generation.current) setLoading(false); }
  }, []);
  useEffect(() => { generate(eventId); setElapsed(0); setDisplayPenalty(null); transition('idle'); }, [eventId, generate]);
  useEffect(() => { try { localStorage.setItem('split-v1', JSON.stringify({ event: eventId, inspection, solves })); setStorageError(false); } catch { setStorageError(true); } }, [eventId, inspection, solves]);
  useEffect(() => { if (!toast) return; const id = setTimeout(() => setToast(''), 2600); return () => clearTimeout(id); }, [toast]);
  const unlockAudio = () => { if (sound) { try { audio.current ||= new (window.AudioContext || window.webkitAudioContext)(); audio.current.resume(); } catch {} } };
  const beep = () => { try { const ctx = audio.current; if (!ctx || !sound) return; const osc = ctx.createOscillator(), gain = ctx.createGain(); osc.connect(gain); gain.connect(ctx.destination); osc.frequency.value = 660; gain.gain.setValueAtTime(0.12, ctx.currentTime); gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2); osc.start(); osc.stop(ctx.currentTime + 0.2); } catch {} };
  useEffect(() => {
    if (!active) return;
    let frame;
    const tick = () => {
      const ms = performance.now() - (phase === 'running' ? started.current : inspectionStarted.current);
      setElapsed(ms);
      if (phase === 'inspection') for (const second of [8, 12]) if (ms >= second * 1000 && !beeped.current.has(second)) { beeped.current.add(second); beep(); }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [phase, sound]);
  function start() {
    unlockAudio();
    if (timerBlocked || modal) return;
    if (phaseRef.current === 'inspection') {
      pendingPenalty.current = inspectionPenalty(performance.now() - inspectionStarted.current);
      started.current = performance.now(); setElapsed(0); transition('running');
    } else if (phaseRef.current !== 'running') {
      setDisplayPenalty(null); pendingPenalty.current = null; setElapsed(0);
      if (inspectionEnabled) { inspectionStarted.current = performance.now(); beeped.current = new Set(); transition('inspection'); }
      else { started.current = performance.now(); transition('running'); }
    }
  }
  function stop() {
    if (phaseRef.current !== 'running') return;
    const time = performance.now() - started.current;
    const solve = { id: crypto.randomUUID(), event: eventId, time, penalty: pendingPenalty.current, scramble, date: new Date().toISOString() };
    setSolves(prev => [...prev, solve]); setElapsed(time); setDisplayPenalty(pendingPenalty.current); transition('stopped'); generate(eventId);
  }
  function resetHold() { clearTimeout(holdTimeout.current); held.current = false; ready.current = false; setArmed(false); setHolding(false); }
  function cancel() { resetHold(); if (active) { transition('idle'); setElapsed(0); setDisplayPenalty(null); setToast('Attempt cancelled'); } }
  useEffect(() => {
    const down = e => {
      if (nav === 'camera') return;
      if (e.target.closest('input, textarea, select, [contenteditable="true"]') || modal || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'Escape') { cancel(); return; }
      if (e.repeat) { if (e.code === 'Space') e.preventDefault(); return; }
      if (phaseRef.current === 'running') { e.preventDefault(); stop(); held.current = false; return; }
      if (e.code !== 'Space' || e.target.closest('button, a')) return;
      e.preventDefault();
      if (timerBlocked || held.current) return;
      unlockAudio(); held.current = true; setHolding(true);
      holdTimeout.current = setTimeout(() => { if (held.current) { ready.current = true; setArmed(true); } }, 300);
    };
    const up = e => {
      if (nav === 'camera' || e.code !== 'Space' || !held.current) return;
      e.preventDefault(); const wasReady = ready.current; resetHold(); if (wasReady) start();
    };
    const blur = () => resetHold();
    window.addEventListener('keydown', down); window.addEventListener('keyup', up); window.addEventListener('blur', blur);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur); };
  });
  useEffect(() => () => clearTimeout(holdTimeout.current), []);
  function switchEvent(id) { if (active || holding) return; setEventId(id); setNav('timer'); }
  function modifyPenalty(id, penalty, toggle = true) {
    const solve = solves.find(s => s.id === id);
    if (!solve) return;
    const nextPenalty = toggle && solve.penalty === penalty ? null : penalty;
    setSolves(prev => prev.map(s => s.id === id ? { ...s, penalty: nextPenalty } : s));
    if (id === currentSolves.at(-1)?.id && phase === 'stopped') setDisplayPenalty(nextPenalty);
  }
  function exportSolves() {
    const data = 'solve,event,time_seconds,penalty,scramble,date\n' + currentSolves.map((s, i) => [i + 1, event.name, (s.time / 1000).toFixed(2), s.penalty || '', s.scramble, s.date].map(v => `"${String(v).replaceAll('"', '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([data], { type: 'text/csv' })); const link = document.createElement('a'); link.href = url; link.download = `lamtimer-${eventId}-solves.csv`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); setToast('Session exported');
  }
  const countdown = Math.max(0, Math.ceil((15000 - elapsed) / 1000));
  const timerText = phase === 'inspection' ? (elapsed >= 17000 ? 'DNF' : elapsed >= 15000 ? '+2' : String(countdown)) : formatTime(displayPenalty === 'DNF' ? Infinity : elapsed + (displayPenalty === '+2' ? 2000 : 0));
  const [whole, decimals] = timerText.split('.');
  const status = armed ? 'Release to start' : holding ? 'Keep holding…' : phase === 'running' ? 'Running' : phase === 'inspection' ? 'Inspection' : phase === 'stopped' ? 'Solve complete' : loading ? 'Loading scramble…' : timerBlocked ? 'Scramble unavailable' : 'Ready';
  const selected = solves.find(s => s.id === selectedSolve);

  return <div className={`app ${nav === 'camera' ? 'camera-mode' : ''} ${focus ? 'focus-mode' : ''} ${active ? 'is-active' : ''}`} onClick={e => { if (e.detail > 0) e.target.closest('button, input[type="checkbox"]')?.blur(); }}>
    <aside className="sidebar">
      <a className="brand" href="#" onClick={e => { e.preventDefault(); if (cameraBusy) return; setNav('timer'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}><span className="brand-mark"><Box size={24}/></span>LamTimer</a>
      <nav className="primary-nav" aria-label="Main navigation">
        <button disabled={cameraBusy} className={nav === 'timer' ? 'selected' : ''} onClick={() => { setNav('timer'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}><Timer size={18}/>Timer</button>
        <button disabled={active || holding} className={nav === 'camera' ? 'selected' : ''} onClick={() => { setFocus(false); setNav('camera'); }}><Camera size={18}/>Camera analysis</button>
        <button disabled={cameraBusy} className={nav === 'stats' ? 'selected' : ''} onClick={() => { setNav('stats'); requestAnimationFrame(() => document.getElementById('statistics')?.scrollIntoView({ behavior: 'smooth' })); }}><BarChart3 size={18}/>Statistics</button>
      </nav>
      {nav !== 'camera' && <>
      <div className="event-heading"><span>PUZZLES</span><span className="count-badge">17</span></div>
      <div className="events-scroll" aria-label="WCA puzzle modes">
        {['Cubes', 'More puzzles', 'Specialty'].map(group => <div className="event-group" key={group}><p>{group}</p>{EVENTS.filter(e => e.group === group).map(e => <button key={e.id} disabled={active || holding} className={`event-button ${eventId === e.id ? 'active' : ''}`} onClick={() => switchEvent(e.id)} aria-pressed={eventId === e.id}><PuzzleIcon event={e}/><span>{e.name}</span>{eventId === e.id && <span className="selected-dot"/>}</button>)}</div>)}
      </div>
      </>}
    </aside>

    <main>
      <header className="topbar"><div className="breadcrumb">Workspace<ChevronRight size={14}/><strong>{nav === 'camera' ? 'Camera analysis' : 'Timer'}</strong></div><div className="topbar-right"><div className="mode-tabs" aria-label="App mode"><button disabled={cameraBusy} className={nav !== 'camera' ? 'selected' : ''} onClick={() => setNav('timer')}>Timer</button><button disabled={active || holding} className={nav === 'camera' ? 'selected' : ''} onClick={() => { setFocus(false); setNav('camera'); }}><Camera size={13}/>Camera</button></div><span className="local-indicator"><i/>{storageError ? 'Storage unavailable' : 'Saved on this device'}</span><button className="icon-button" aria-label="Help and keyboard shortcuts" onClick={() => setModal('help')} disabled={active}><HelpCircle size={19}/></button></div></header>
      <div className="main-content">
        {nav === 'camera' ? <Suspense fallback={<p>Loading camera analysis…</p>}><CameraAnalysis onBusyChange={setCameraBusy}/></Suspense> : <>

        <div className="mobile-select"><label htmlFor="event-select">Puzzle</label><select id="event-select" value={eventId} onChange={e => switchEvent(e.target.value)} disabled={active || holding}>{EVENTS.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}</select></div>

        <section className="timer-card" aria-label="Cube timer">
          <div className="timer-toolbar"><div className="current-event"><span className="event-icon"><PuzzleIcon event={event} size={22}/></span><strong>{event.name}</strong><span className="wca-badge">{event.practice ? 'PRACTICE' : 'WCA'}</span></div><div className="timer-options"><label className={`inspection-control ${event.noInspection ? 'unavailable' : ''}`} title={event.noInspection ? 'No separate inspection for this event' : '15-second inspection'}><Clock3 size={15}/><span>15s inspection</span><input type="checkbox" checked={inspectionEnabled} onChange={e => setInspection(e.target.checked)} disabled={active || holding || event.noInspection}/><span className="toggle"/></label><span className="toolbar-divider"/><button className="icon-button" aria-label={sound ? 'Mute inspection alerts' : 'Enable inspection alerts'} title="Sound alerts at 8 and 12 seconds" onClick={() => setSound(!sound)}>{sound ? <Volume2 size={18}/> : <VolumeX size={18}/>}</button><button className="icon-button" aria-label={focus ? 'Exit focus mode' : 'Enter focus mode'} title="Focus mode" onClick={() => setFocus(!focus)}>{focus ? <Minimize size={18}/> : <Expand size={18}/>}</button></div></div>
          <div className="scramble-box"><div className="scramble-label"><span>SCRAMBLE</span><div><button className="icon-button" title="Copy scramble" aria-label="Copy scramble" disabled={loading || !scramble || active} onClick={async () => { try { await navigator.clipboard.writeText(scramble); setToast('Scramble copied'); } catch { setToast('Could not copy. Select the scramble to copy it.'); } }}><Copy size={14}/></button><button className={`icon-button ${loading ? 'spinning' : ''}`} title="New scramble" aria-label="New scramble" disabled={loading || active || holding} onClick={() => generate(eventId)}><Shuffle size={16}/></button></div></div><div className={`scramble-text ${loading ? 'loading' : ''}`} aria-live="polite">{loading ? 'Loading scramble…' : scrambleError ? <div className="scramble-recovery"><span>{withoutScramble ? 'No scramble recorded' : 'Couldn’t load a scramble'}</span><button className="retry-button" disabled={active || holding} onClick={() => generate(eventId)}>Retry <RotateCcw size={13}/></button>{!withoutScramble && <button className="secondary-button" onClick={e => { e.currentTarget.blur(); setWithoutScramble(true); }}>Continue without scramble</button>}</div> : scramble}</div></div>
          <div className={`timer-workspace ${!active && !loading && scramble ? 'with-preview' : ''}`}>
          <div className={`timer-stage ${armed ? 'armed' : ''} ${holding && !armed ? 'holding' : ''} ${phase === 'inspection' ? 'inspecting' : ''}`}>
            <div className="timer-status" role="status"><span/>{status}</div>
            <button className="timer-display" onClick={e => { e.currentTarget.blur(); phase === 'running' ? stop() : start(); }} disabled={timerBlocked} aria-label={phase === 'running' ? 'Stop timer' : phase === 'inspection' ? 'Start solve' : 'Start timer'}><span>{whole}</span>{decimals !== undefined && <span className="timer-decimals">.{decimals}</span>}</button>
            <p className="timer-instruction">{phase === 'running' ? 'Press any key or tap the timer to stop' : armed ? 'Release space to start' : phase === 'inspection' ? <>Hold <kbd>space</kbd>, release to start</> : <>Hold <kbd>space</kbd>, release to start</>}</p>
            <span className="touch-hint">{active ? 'Esc to cancel' : 'or tap to start'}</span>
            {phase === 'stopped' && <div className="quick-penalties"><button className={displayPenalty === '+2' ? 'chosen' : ''} onClick={() => modifyPenalty(currentSolves.at(-1)?.id, '+2')}>+2</button><button className={displayPenalty === 'DNF' ? 'chosen' : ''} onClick={() => modifyPenalty(currentSolves.at(-1)?.id, 'DNF')}>DNF</button></div>}
          </div>
          {!active && !loading && scramble && <ScramblePreview eventId={eventId} scramble={scramble}/>}
          </div>
          {(active || event.practice || event.noInspection || inspectionEnabled) && <div className="timer-footer"><span>{event.practice ? 'Elapsed-time practice' : event.noInspection ? 'Includes memorization' : inspectionEnabled ? '+2 at 15s · DNF at 17s' : ''}</span>{active && <button className="cancel-attempt" onClick={cancel}>Cancel attempt</button>}</div>}
        </section>

        <section className="stats-grid" id="statistics" aria-label="Session statistics">
          {[
            { label: 'SESSION BEST', value: best, icon: Trophy, special: true },
            { label: 'AVERAGE OF 5', value: averages.latest5?.value, icon: Timer, averageKey: 'latest5', title: 'Average of 5' },
            { label: 'AVERAGE OF 12', value: averages.latest12?.value, icon: Zap, averageKey: 'latest12', title: 'Average of 12' },
            { label: 'SESSION MEAN', value: mean, icon: BarChart3 },
            { label: 'BEST AO5', value: averages.best5?.value, icon: Trophy, special: true, averageKey: 'best5', title: 'Session best average of 5' },
            { label: 'BEST AO12', value: averages.best12?.value, icon: Trophy, special: true, averageKey: 'best12', title: 'Session best average of 12' },
          ].map(({ label, value, icon: Icon, special, averageKey, title }) => <article className={`stat-card ${special ? 'best-card' : ''}`} key={label}>
            <div className="stat-label">{label}<Icon size={16}/></div>
            {averageKey ? <button className="stat-value" disabled={value == null || active || holding} aria-label={`View ${title.toLowerCase()} and scrambles`} onClick={() => { setSelectedAverage({ key: averageKey, title }); setModal('average'); }}>{formatTime(value)}{value != null && Number.isFinite(value) && <span>s</span>}<ChevronRight size={15}/></button> : <strong>{formatTime(value)}{value != null && Number.isFinite(value) && <span>s</span>}</strong>}
          </article>)}
        </section>

        <section className="lower-grid">
          <article className="history-card"><div className="card-heading"><h2>Solve history <span>{currentSolves.length}</span></h2><div><button className="icon-button" title="Export session as CSV" aria-label="Export session" disabled={!currentSolves.length || active} onClick={exportSolves}><Download size={16}/></button><button className="icon-button" title="Clear session" aria-label="Clear session" disabled={!currentSolves.length || active} onClick={() => setModal('clear')}><Trash2 size={15}/></button></div></div><div className="table-scroll"><table><thead><tr><th>#</th><th>TIME <ArrowDown size={11}/></th><th>SCRAMBLE</th><th>AO5</th><th aria-label="Details"/></tr></thead><tbody>{[...currentSolves].reverse().map((s, index) => { const number = currentSolves.length - index; return <tr key={s.id}><td>{String(number).padStart(2, '0')}</td><td><button className={resultValue(s) === best ? 'best-time' : ''} disabled={active} onClick={() => { setSelectedSolve(s.id); setModal('solve'); }}>{formatTime(resultValue(s))}{s.penalty === '+2' && <sup>+</sup>}{resultValue(s) === best && <span className="best-spark">✧</span>}</button></td><td className="history-scramble"><button title={s.scramble} disabled={active} onClick={() => { setSelectedSolve(s.id); setModal('solve'); }}>{s.scramble || 'No scramble recorded'}</button></td><td>{formatTime(average(currentSolves.slice(0, number), 5))}</td><td><button className="edit-solve" aria-label={`Details for solve ${number}`} disabled={active} onClick={() => { setSelectedSolve(s.id); setModal('solve'); }}>Edit</button></td></tr>; })}</tbody></table>{!currentSolves.length && <div className="history-empty"><span className="empty-icon"><Timer size={23}/></span><strong>No solves yet</strong></div>}</div></article>
          <div className="right-column"><article className="progress-card"><div className="card-heading"><h2>Solve times</h2><span className="small-label">LAST 30 SOLVES</span></div><ProgressChart solves={currentSolves}/></article></div>
        </section>

        </>}
      </div>
    </main>
    {toast && <div className="toast" role="status"><Check size={16}/>{toast}</div>}
    {modal && <div className="modal-backdrop" onClick={() => setModal(null)}><section className={`modal ${modal === 'solve' ? 'solve-modal' : modal === 'average' ? 'average-modal' : ''}`} role="dialog" aria-modal="true" aria-labelledby="modal-title" onClick={e => e.stopPropagation()} onKeyDown={e => { if (e.key === 'Escape') setModal(null); if (e.key === 'Tab') { const items = [...e.currentTarget.querySelectorAll('button:not(:disabled), a[href]')]; if (e.shiftKey && document.activeElement === items[0]) { e.preventDefault(); items.at(-1).focus(); } else if (!e.shiftKey && document.activeElement === items.at(-1)) { e.preventDefault(); items[0].focus(); } } }}><button autoFocus className="modal-close icon-button" aria-label="Close dialog" onClick={() => setModal(null)}><X size={20}/></button>
      {modal === 'help' && <><h2 id="modal-title">Controls</h2><div className="help-row"><kbd>space</kbd><span>Hold for 0.3 seconds until the timer turns green. Release to start.</span></div><div className="help-row"><kbd>any key</kbd><span>Stop a running timer. On mobile, tap the timer to start and stop.</span></div><div className="help-row"><kbd>esc</kbd><span>Cancel the current attempt without saving.</span></div><h3>Inspection</h3><p>Turn on 15s inspection to inspect before solving. Hold and release space again (or tap) to start your solve. Starting at 15 seconds adds +2; at 17 seconds the result is DNF. Sound alerts, when enabled, play at 8 and 12 seconds.</p><p>Blindfolded events include memorization in the timer. Fewest moves and multi-blind are elapsed-time practice modes; move-count and multi-blind scoring are not included. Multi-blind provides one scramble at a time.</p><a href="https://www.worldcubeassociation.org/regulations/" target="_blank" rel="noreferrer">Read the WCA regulations <ArrowUpRight size={14}/></a></>}
      {modal === 'clear' && <><h2 id="modal-title">Clear your {event.name} session?</h2><p>This removes {currentSolves.length} saved solves for this puzzle. Export first to keep a copy.</p><div className="modal-actions"><button className="secondary-button" onClick={exportSolves}><Download size={15}/>Export first</button><button className="primary-button danger" onClick={() => { setSolves(prev => prev.filter(s => s.event !== eventId)); setElapsed(0); setDisplayPenalty(null); transition('idle'); setModal(null); setToast('Session cleared'); }}>Clear session</button></div></>}
      {modal === 'average' && selectedAverageDetails && <>
        <span className="eyebrow">{event.name} · SOLVES {selectedAverageDetails.start + 1}–{selectedAverageDetails.end}</span>
        <h2 id="modal-title">{selectedAverage.title}</h2>
        <strong className="average-result">{formatTime(selectedAverageDetails.value)}</strong>
        <p>Parentheses mark the fastest and slowest results excluded from the average.</p>
        <ol className="average-solves" start={selectedAverageDetails.start + 1}>
          {selectedAverageDetails.entries.map(({ solve, number, excluded }) => <li key={solve.id}>
            <div className="average-solve-heading"><button aria-label={`Open solve ${number}`} onClick={() => { setSelectedSolve(solve.id); setModal('solve'); }}>{excluded && '('}{formatTime(resultValue(solve))}{solve.penalty === '+2' && ' +2'}{excluded && ')'}</button>{excluded && <span>Excluded</span>}</div>
            <div className="average-scramble">{solve.scramble || 'No scramble recorded'}</div>
          </li>)}
        </ol>
        <button className="secondary-button" onClick={async () => {
          const text = `${selectedAverage.title}: ${formatTime(selectedAverageDetails.value)}\n` + selectedAverageDetails.entries.map(({ solve, number, excluded }) => `${number}. ${excluded ? '(' : ''}${formatTime(resultValue(solve))}${solve.penalty === '+2' ? ' +2' : ''}${excluded ? ')' : ''} — ${solve.scramble || 'No scramble recorded'}`).join('\n');
          try { await navigator.clipboard.writeText(text); setToast('Average and scrambles copied'); } catch { setToast('Could not copy. Select the list to copy it.'); }
        }}><Copy size={14}/>Copy times and scrambles</button>
      </>}
      {modal === 'solve' && selected && <>
        <span className="eyebrow">SOLVE #{currentSolves.findIndex(s => s.id === selected.id) + 1} · {EVENTS.find(e => e.id === selected.event)?.name}</span>
        <h2 id="modal-title" className="solve-detail-time">{formatTime(resultValue(selected))}<span className="result-penalty">{selected.penalty || 'OK'}</span></h2>
        <p className="solve-time-breakdown">Recorded time: <strong>{formatTime(selected.time)}</strong>{selected.penalty === '+2' ? ' + 2.00 seconds' : selected.penalty === 'DNF' ? ' · marked did not finish' : ' · no penalty'}</p>
        <p>{new Date(selected.date).toLocaleString()}</p>
        <div className="penalty-editor" role="group" aria-label="Solve result">
          {[{ value: null, label: 'OK — no penalty' }, { value: '+2', label: '+2 seconds' }, { value: 'DNF', label: 'DNF' }].map(option => <button key={option.label} className={`secondary-button ${selected.penalty === option.value ? 'chosen' : ''}`} aria-pressed={selected.penalty === option.value} onClick={() => modifyPenalty(selected.id, option.value, false)}>{option.label}</button>)}
        </div>
        <div className="saved-scramble-heading"><h3>Scramble used</h3><button className="secondary-button" disabled={!selected.scramble} onClick={async () => { try { await navigator.clipboard.writeText(selected.scramble); setToast('Scramble copied'); } catch { setToast('Could not copy. Select the scramble to copy it.'); } }}><Copy size={13}/>Copy</button></div>
        <div className="detail-scramble">{selected.scramble || 'No scramble recorded'}</div>
        {selected.scramble && <ScramblePreview eventId={selected.event} scramble={selected.scramble}/>}
        <div className="modal-actions solve-detail-footer"><span>{storageError ? 'Not saved' : 'Saved'}</span><button className="secondary-button delete-button" onClick={() => { setSolves(prev => prev.filter(s => s.id !== selected.id)); if (selected.id === currentSolves.at(-1)?.id) { setElapsed(0); setDisplayPenalty(null); transition('idle'); } setModal(null); setToast('Solve deleted'); }}><Trash2 size={15}/>Delete</button></div>
      </>}
    </section></div>}
  </div>;
}

