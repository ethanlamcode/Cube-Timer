import React, { useState } from 'react';
import CameraAnalysis from './CameraAnalysis';
import VideoReconstruction from './VideoReconstruction';

export default function AnalysisWorkspace({ onBusyChange }) {
  const [mode, setMode] = useState('camera');
  const [busy, setBusy] = useState(false);
  function changeBusy(value) { setBusy(value); onBusyChange?.(value); }
  return <>
    <div className="analysis-source" role="group" aria-label="Analysis source">
      <button className={mode === 'camera' ? 'selected' : ''} disabled={busy} aria-pressed={mode === 'camera'} onClick={() => setMode('camera')}>Live camera</button>
      <button className={mode === 'video' ? 'selected' : ''} disabled={busy} aria-pressed={mode === 'video'} onClick={() => setMode('video')}>Upload video</button>
    </div>
    {mode === 'camera' ? <CameraAnalysis onBusyChange={changeBusy}/> : <VideoReconstruction onBusyChange={changeBusy}/>}
  </>;
}
