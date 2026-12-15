export function seekVideo(video, seconds, signal) {
  if (signal?.aborted) return Promise.reject(new DOMException('Analysis cancelled', 'AbortError'));
  if (Math.abs(video.currentTime - seconds) < 0.0001 && video.readyState >= 2 && !video.seeking) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const finish = error => {
      clearTimeout(timeout);
      video.removeEventListener('seeked', ready);
      video.removeEventListener('error', failed);
      signal?.removeEventListener('abort', aborted);
      error ? reject(error) : resolve();
    };
    const ready = () => video.readyState >= 2 ? finish() : finish(new Error('The video frame could not be decoded.'));
    const failed = () => finish(new Error('This browser cannot decode this clip. Try an MP4 (H.264) or WebM export.'));
    const aborted = () => finish(new DOMException('Analysis cancelled', 'AbortError'));
    const timeout = setTimeout(() => finish(new Error('Video seeking timed out. Try a different video export.')), 10000);
    video.addEventListener('seeked', ready);
    video.addEventListener('error', failed);
    signal?.addEventListener('abort', aborted, { once: true });
    try { video.currentTime = seconds; } catch (error) { finish(error); }
  });
}

export function captureVideoFrame(video, canvas) {
  if (video.readyState < 2 || !video.videoWidth) throw new Error('Wait for a decoded video frame.');
  const width = Math.min(640, video.videoWidth);
  const height = Math.round(video.videoHeight * width / video.videoWidth);
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Video frame reading is unavailable in this browser.');
  context.drawImage(video, 0, 0, width, height);
  return context.getImageData(0, 0, width, height);
}
