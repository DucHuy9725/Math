import React, { useEffect, useRef, useState } from 'react';
import { jsonRequest, requestJson } from './api.js';
import { MathPreview } from './MathPreview.jsx';
import { ProblemPhoto } from './ProblemPhoto.jsx';
import { captureNotebookRegion, notebookRegion, regionInset, useNotebookWatch } from './useNotebookWatch.js';

const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
const stopTracks = (stream) => stream?.getTracks().forEach((track) => track.stop());

const watchMessages = {
  waiting: 'Đang lấy mốc hình ảnh', writing: 'Phát hiện đang viết bài', idle: 'Chưa thấy chuyển động',
  cooldown: 'Đang trong thời gian chờ giữa hai gợi ý', waitingForWriting: 'Đã gợi ý, đang chờ bạn viết tiếp',
  unavailable: 'Trình duyệt chưa đọc được vùng vở',
};

export function NotebookScanner({ scan, onScan, onEvent, onOpenScan, onCheckDraft, checkingDraft, watch }) {
  const video = useRef(null);
  const sampleCanvas = useRef(null);
  const input = useRef(null);
  const cameraRequest = useRef(null);
  const liveStream = useRef(null);
  const uploadRequest = useRef(null);
  const [camera, setCamera] = useState('closed');
  const [videoReady, setVideoReady] = useState(false);
  const [threshold, setThreshold] = useState(60);
  const [file, setFile] = useState(null);
  const [source, setSource] = useState('file');
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const reading = useNotebookWatch(video, sampleCanvas, watch.enabled && camera === 'open' && Boolean(videoReady), {
    ...watch, threshold,
  });
  const canCheckDraft = watch.hasProblem && (camera === 'open' ? videoReady : file);

  useEffect(() => () => {
    cameraRequest.current = null;
    stopTracks(liveStream.current);
    uploadRequest.current?.abort();
  }, []);

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    if (camera === 'open' && video.current) video.current.srcObject = liveStream.current;
  }, [camera]);

  function closeCamera() {
    cameraRequest.current = null;
    stopTracks(liveStream.current);
    liveStream.current = null;
    setVideoReady(false);
    setCamera('closed');
    watch.onToggle(false);
  }

  async function openCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      watch.onToggle(false);
      setError('Trình duyệt chưa hỗ trợ webcam tại địa chỉ này. Hãy mở ứng dụng trên localhost hoặc chọn ảnh có sẵn.');
      return;
    }
    const attempt = Symbol();
    cameraRequest.current = attempt;
    setError('');
    setCamera('opening');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      if (cameraRequest.current !== attempt) { stopTracks(stream); return; }
      liveStream.current = stream;
      setCamera('open');
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        if (cameraRequest.current !== attempt) return;
        closeCamera();
        setError('Webcam đã ngắt kết nối. Hãy mở lại hoặc chọn ảnh có sẵn.');
      }, { once: true });
    } catch (failure) {
      if (cameraRequest.current !== attempt) return;
      closeCamera();
      setError(failure.name === 'NotAllowedError'
        ? 'Webcam chưa được cấp quyền. Hãy bật quyền camera cho trang hoặc chọn ảnh có sẵn.'
        : 'Không mở được webcam. Hãy kiểm tra camera hoặc chọn ảnh có sẵn.');
    }
  }

  function chooseFile(selected) {
    if (!selected) return;
    if (!(allowedTypes.includes(selected.type) || (!selected.type && /\.(jpe?g|png|webp)$/i.test(selected.name)))
        || selected.size > 8 * 1024 * 1024 || !selected.size) {
      setError('Hãy chọn ảnh JPG, PNG hoặc WebP hợp lệ, tối đa 8 MB.');
      return;
    }
    closeCamera();
    setError('');
    onScan(null);
    setSource('file');
    setFile(selected);
  }

  async function upload(image, imageSource) {
    const controller = new AbortController();
    uploadRequest.current = controller;
    setBusy('scan');
    setError('');
    const detail = imageSource === 'webcam' ? 'Webcam' : 'Ảnh có sẵn';
    onEvent('scan_started', detail);
    try {
      const form = new FormData();
      form.append('image', image);
      const result = await requestJson('/api/problems/scan', { method: 'POST', body: form, signal: controller.signal });
      if (controller.signal.aborted) return;
      onScan(result);
      onEvent('scan_completed', `${detail} · Bản quét #${result.id}`);
    } catch (failure) {
      if (controller.signal.aborted) return;
      setError(failure.message);
      onEvent('scan_failed', detail);
    } finally {
      if (!controller.signal.aborted) setBusy(null);
      uploadRequest.current = null;
    }
  }

  function capture() {
    const frame = video.current;
    const attempt = cameraRequest.current;
    if (!frame?.videoWidth || !frame?.videoHeight || busy) return;
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1900 / Math.max(frame.videoWidth, frame.videoHeight));
    canvas.width = Math.round(frame.videoWidth * scale);
    canvas.height = Math.round(frame.videoHeight * scale);
    const context = canvas.getContext('2d');
    if (!context) { setError('Không chụp được ảnh từ webcam. Bạn có thể chọn ảnh có sẵn.'); return; }
    setBusy('capture');
    context.drawImage(frame, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => {
      if (attempt !== cameraRequest.current) return;
      closeCamera();
      if (!blob) { setBusy(null); setError('Không lưu được ảnh webcam. Hãy chụp lại.'); return; }
      const image = new File([blob], 'vo-webcam.jpg', { type: 'image/jpeg' });
      setFile(image);
      setSource('webcam');
      onScan(null);
      upload(image, 'webcam');
    }, 'image/jpeg', 0.92);
  }

  async function rotate(angle) {
    const controller = new AbortController();
    uploadRequest.current = controller;
    setBusy('rotate');
    try {
      const result = await requestJson(`/api/problems/${scan.id}/rotate`, {
        ...jsonRequest('POST', { angle }), signal: controller.signal,
      });
      if (!controller.signal.aborted) {
        onScan(result);
        onEvent('scan_rotated', `Bản quét #${result.id}`);
      }
    } finally {
      if (!controller.signal.aborted) setBusy(null);
      uploadRequest.current = null;
    }
  }

  return (
    <section className="panel panel-section notebook-scanner" aria-labelledby="notebook-scanner-title">
      <h2 id="notebook-scanner-title">Vùng quét vở</h2>
      <label className="robot-check">
        <input type="checkbox" checked={watch.enabled} disabled={Boolean(busy)} onChange={(event) => {
          if (!event.target.checked) { closeCamera(); return; }
          watch.onToggle(true);
          if (camera === 'closed') openCamera();
        }} />
        Theo dõi tự động qua Webcam (Auto-Watch)
      </label>
      <label className="robot-check">
        <input type="checkbox" checked={watch.autoCheck} onChange={(event) => watch.onToggleAutoCheck(event.target.checked)} />
        Tự soi nháp khi đứng bút
      </label>
      <div className="robot-range-label">
        <label htmlFor="notebook-watch-threshold">Ngưỡng đứng bút</label>
        <output htmlFor="notebook-watch-threshold">{threshold} giây</output>
      </div>
      <input id="notebook-watch-threshold" type="range" min="10" max="120" step="1" value={threshold}
        onChange={(event) => setThreshold(event.target.valueAsNumber)} />
      <button type="button" className="secondary" onClick={() => setThreshold(10)}>Test nhanh 10s</button>
      {watch.enabled && (
        <div className="notebook-watch-progress">
          <p>{watchMessages[reading.status]} · {reading.seconds} / {threshold} giây</p>
          <progress aria-label="Tiến trình đứng bút" max={threshold} value={Math.min(reading.seconds, threshold)} />
          {!watch.hasProblem && <small>Mở một đề đã xác nhận để nhận gợi ý tự động.</small>}
        </div>
      )}
      <canvas ref={sampleCanvas} hidden />
      <div className="robot-actions notebook-actions">
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(event) => {
          chooseFile(event.target.files[0]);
          event.target.value = '';
        }} />
        {camera === 'closed' ? (
          <button type="button" className="secondary" disabled={Boolean(busy)} onClick={openCamera}>Mở webcam</button>
        ) : (
          <button type="button" className="secondary" disabled={Boolean(busy)} onClick={closeCamera}>Tắt webcam</button>
        )}
        <button type="button" className="secondary" disabled={Boolean(busy)} onClick={() => input.current.click()}>Chọn ảnh vở</button>
        {camera === 'open' && <button type="button" disabled={!videoReady || Boolean(busy)} onClick={capture}>Chụp và quét vở</button>}
        {file && !scan && camera === 'closed' && (
          <button type="button" disabled={Boolean(busy)} onClick={() => upload(file, source)}>Quét ảnh vở</button>
        )}
        <button type="button" disabled={!canCheckDraft || Boolean(busy) || checkingDraft} onClick={() => {
          if (camera !== 'open') { onCheckDraft(file); return; }
          const frame = video.current;
          onCheckDraft(() => captureNotebookRegion(frame, notebookRegion(frame)));
        }}>Kiểm tra bài nháp</button>
      </div>
      {!watch.hasProblem && <small>Mở một đề đã xác nhận để đối chiếu bài nháp.</small>}
      {camera === 'opening' && <p className="muted" role="status">Đang chờ quyền webcam…</p>}
      {camera === 'open' && (
        <div className="notebook-video" style={{ '--camera-ratio': videoReady || 1.33, '--roi-inset': `${regionInset * 100}%` }}>
          <video ref={video} muted autoPlay playsInline aria-label="Hình xem trước webcam"
            onLoadedData={(event) => setVideoReady(event.target.videoWidth / event.target.videoHeight)} />
          <span className="notebook-roi" aria-hidden="true" />
        </div>
      )}
      {busy === 'scan' && <p className="muted" role="status">Đang quét ảnh vở…</p>}
      {error && <p className="feedback error" role="alert">{error}</p>}
      {(scan || (file && preview && camera === 'closed')) && (
        <ProblemPhoto key={scan?.id ?? preview} imageUrl={scan?.image_url ?? preview} processedUrl={scan?.processed_image_url}
          detectedAngle={scan?.detected_angle} manualAngle={scan?.manual_angle} caption={file?.name ?? 'Ảnh vở gốc'}
          onRotate={scan ? rotate : undefined} disabled={Boolean(busy)} processing={busy === 'rotate'} />
      )}
      {scan && (
        <details className="notebook-result">
          <summary>Bản đọc từ vở #{scan.id}</summary>
          {scan.confidence_note && <p className="feedback warning">{scan.confidence_note}</p>}
          <MathPreview text={scan.ocr_text ?? ''} placeholder="Chưa đọc được chữ từ ảnh này." />
          <button type="button" className="secondary" disabled={Boolean(busy)} onClick={() => onOpenScan(scan.id)}>Mở bản quét trong Học bài</button>
        </details>
      )}
    </section>
  );
}
