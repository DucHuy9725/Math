import React, { useEffect, useRef, useState } from 'react';
import { jsonRequest, requestJson } from './api.js';
import { MathPreview } from './MathPreview.jsx';
import { ProblemPhoto } from './ProblemPhoto.jsx';

const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
const stopTracks = (stream) => stream?.getTracks().forEach((track) => track.stop());

export function NotebookScanner({ scan, onScan, onEvent, onOpenScan }) {
  const video = useRef(null);
  const input = useRef(null);
  const cameraRequest = useRef(null);
  const liveStream = useRef(null);
  const uploadRequest = useRef(null);
  const [camera, setCamera] = useState('closed');
  const [videoReady, setVideoReady] = useState(false);
  const [file, setFile] = useState(null);
  const [source, setSource] = useState('file');
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');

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
  }

  async function openCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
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
    } catch (failure) {
      if (cameraRequest.current !== attempt) return;
      setCamera('closed');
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
      </div>
      {camera === 'opening' && <p className="muted" role="status">Đang chờ quyền webcam…</p>}
      {camera === 'open' && <video ref={video} muted autoPlay playsInline onLoadedData={() => setVideoReady(true)} aria-label="Hình xem trước webcam" />}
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
