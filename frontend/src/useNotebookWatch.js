import { useEffect, useRef, useState } from 'react';

export const regionInset = 0.15;
const cooldownMs = 30_000;
const sampleWidth = 96;
const sampleHeight = 72;
const initialReading = { seconds: 0, status: 'waiting' };

export function notebookRegion(video) {
  const x = Math.round(video.videoWidth * regionInset);
  const y = Math.round(video.videoHeight * regionInset);
  return { x, y, width: video.videoWidth - 2 * x, height: video.videoHeight - 2 * y };
}

export function hasNotebookMotion(previous, current) {
  const difference = new Float32Array(current.length / 4);
  let sum = 0;
  for (let pixel = 0, channel = 0; pixel < difference.length; pixel++, channel += 4) {
    const delta = (current[channel] - previous[channel]) * 0.299
      + (current[channel + 1] - previous[channel + 1]) * 0.587
      + (current[channel + 2] - previous[channel + 2]) * 0.114;
    difference[pixel] = delta;
    sum += delta;
  }
  // Ignore whole-frame brightness drift from webcam auto-exposure.
  const drift = sum / difference.length;
  let changed = 0;
  for (const value of difference) if (Math.abs(value - drift) > 18) changed++;
  return changed / difference.length >= 0.018;
}

export function captureNotebookRegion(video, region) {
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 1400 / Math.max(region.width, region.height));
  canvas.width = Math.max(1, Math.round(region.width * scale));
  canvas.height = Math.max(1, Math.round(region.height * scale));
  const context = canvas.getContext('2d');
  if (!context) return Promise.resolve(null);
  context.drawImage(video, region.x, region.y, region.width, region.height, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
}

export function useNotebookWatch(videoRef, canvasRef, enabled, options) {
  const [reading, setReading] = useState(initialReading);
  const latest = useRef(options);
  const lastNudgeAt = useRef(-Infinity);
  useEffect(() => { latest.current = options; }, [options]);

  useEffect(() => {
    setReading(initialReading);
    if (!enabled) return;
    const canvas = canvasRef.current;
    canvas.width = sampleWidth;
    canvas.height = sampleHeight;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) { setReading({ seconds: 0, status: 'unavailable' }); return; }

    let previous = null;
    let seconds = 0;
    let sentThisPause = false;
    function resetBaseline() {
      previous = null;
      seconds = 0;
      setReading(initialReading);
      latest.current.onSuspend();
    }

    function sample() {
      const video = videoRef.current;
      if (document.hidden || !video || video.paused || video.readyState < 2 || !video.videoWidth) return;
      const region = notebookRegion(video);
      context.drawImage(video, region.x, region.y, region.width, region.height, 0, 0, sampleWidth, sampleHeight);
      const current = context.getImageData(0, 0, sampleWidth, sampleHeight).data;
      const prior = previous;
      previous = current;
      if (!prior) return;
      const settings = latest.current;
      if (hasNotebookMotion(prior, current)) {
        seconds = 0;
        sentThisPause = false;
        setReading({ seconds, status: 'writing' });
        settings.onMotion();
        return;
      }

      seconds++;
      const now = Date.now();
      const cooling = now - lastNudgeAt.current < cooldownMs;
      const status = sentThisPause ? 'waitingForWriting' : cooling ? 'cooldown' : 'idle';
      setReading({ seconds, status });
      if (seconds < settings.threshold || !settings.canNudge || sentThisPause || cooling) return;
      sentThisPause = true;
      lastNudgeAt.current = now;
      setReading({ seconds, status: 'waitingForWriting' });
      settings.onTrigger(video, region, seconds);
    }

    sample();
    const timer = window.setInterval(sample, 1000);
    document.addEventListener('visibilitychange', resetBaseline);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', resetBaseline);
    };
  }, [videoRef, canvasRef, enabled]);

  return reading;
}
