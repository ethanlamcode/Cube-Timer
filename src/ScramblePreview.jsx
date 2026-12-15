import React, { memo, useEffect, useRef, useState } from 'react';
import { createScrambleSVG } from './scramble-preview';

export const ScramblePreview = memo(function ScramblePreview({ eventId, scramble }) {
  const container = useRef(null);
  const [status, setStatus] = useState('loading');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const target = container.current;
    target.replaceChildren();
    setStatus('loading');
    createScrambleSVG(eventId, scramble).then(svg => {
      if (cancelled) return;
      target.replaceChildren(svg);
      setStatus('ready');
    }).catch(error => {
      if (cancelled) return;
      console.error('Scramble preview failed', error);
      setStatus('error');
    });
    return () => { cancelled = true; target.replaceChildren(); };
  }, [eventId, scramble, retry]);
  return <figure className="scramble-preview" aria-label="Scramble preview">
    <figcaption>SCRAMBLE PREVIEW <span>All faces</span></figcaption>
    <div className="preview-picture" ref={container} aria-busy={status === 'loading'}/>
    {status === 'loading' && <p className="preview-status" role="status">Loading preview…</p>}
    {status === 'error' && <div className="preview-status" role="status">Preview couldn’t load. <button onClick={() => setRetry(n => n + 1)}>Try again</button></div>}
    <p className="preview-caption">{/^[2-7]/.test(eventId) ? 'Start: white up · green front' : eventId === 'sq1' ? 'Unfolded piece colors' : ''}</p>
  </figure>;
});
