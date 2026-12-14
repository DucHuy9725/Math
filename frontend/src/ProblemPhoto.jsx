import React, { useState } from 'react';

const offsets = [15, -15, 90];
const signAngle = (angle) => `${angle > 0 ? '+' : ''}${angle}°`;

export function ProblemPhoto({ imageUrl, processedUrl, detectedAngle, manualAngle, caption, onRotate, disabled, processing }) {
  const [view, setView] = useState('processed');
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState('');
  const showProcessed = view === 'processed' && processedUrl;
  const canShowAdjustment = view !== 'original' && offset !== 0;
  const previewAngle = canShowAdjustment ? offset : 0;

  async function saveRotation() {
    setError('');
    try {
      await onRotate(offset);
      setOffset(0);
      setView('processed');
    } catch (failure) {
      setError(failure.message);
    }
  }

  return (
    <div className="problem-photo">
      {processedUrl && (
        <div className="photo-actions" role="group" aria-label="So sánh ảnh đề bài">
          <button type="button" className="secondary" aria-pressed={!showProcessed && !canShowAdjustment} onClick={() => setView('original')}>
            Ảnh gốc từ camera
          </button>
          <button type="button" className="secondary" aria-pressed={Boolean(showProcessed || canShowAdjustment)} onClick={() => setView('processed')}>
            Ảnh đã tự xoay thẳng (AI đọc)
          </button>
        </div>
      )}
      <figure className="photo">
        <div className="photo-frame">
          <img src={showProcessed ? processedUrl : imageUrl} alt={previewAngle ? 'Ảnh xem trước sau khi chỉnh góc' : showProcessed ? 'Ảnh đã xử lý đưa vào OCR' : 'Ảnh đề bài gốc'}
            style={previewAngle ? { transform: `rotate(${previewAngle}deg) scale(0.7)` } : undefined} />
        </div>
        <figcaption>{previewAngle ? `Xem trước chỉnh tay ${signAngle(previewAngle)}` : showProcessed ? 'Bản ảnh Gemini đã đọc' : caption}</figcaption>
      </figure>
      {(Number.isFinite(detectedAngle) || manualAngle) && (
        <p className="photo-angles">
          {Number.isFinite(detectedAngle) && <span className="badge">Đã tự xoay {signAngle(detectedAngle)}</span>}
          {manualAngle ? <span className="badge">Đã chỉnh tay {signAngle(manualAngle)}</span> : null}
        </p>
      )}
      {onRotate && (
        <div className="photo-actions" role="group" aria-label="Chỉnh góc ảnh">
          {offsets.map((angle) => (
            <button type="button" className="secondary" key={angle} disabled={disabled} onClick={() => {
              setOffset((current) => (current + angle) % 360);
              setView('processed');
              setError('');
            }}>{signAngle(angle)}</button>
          ))}
          {offset !== 0 && <button type="button" disabled={disabled} onClick={saveRotation}>Đọc lại ảnh đã chỉnh</button>}
        </div>
      )}
      {processing && <p role="status" className="muted">Đang xử lý và đọc lại ảnh…</p>}
      {error && <p className="feedback error" role="alert">{error}</p>}
    </div>
  );
}
