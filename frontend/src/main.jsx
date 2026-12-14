import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { requestJson, jsonRequest } from './api.js';
import { MathPreview } from './MathPreview.jsx';
import { ProblemHistory } from './ProblemHistory.jsx';
import { ProblemPhoto } from './ProblemPhoto.jsx';
import { ReviewForm } from './ReviewForm.jsx';
import { RobotSimulator } from './RobotSimulator.jsx';
import { StudyDraftCheck } from './DraftDiagnosis.jsx';
import { TutorPanel } from './TutorPanel.jsx';
import './styles.css';

const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];
const maxImageSize = 8 * 1024 * 1024;

function rememberProblem(id) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set('problem', id);
  else url.searchParams.delete('problem');
  window.history.replaceState(null, '', url);
}

function App() {
  const fileInput = useRef(null);
  const [file, setFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [dragging, setDragging] = useState(false);
  const [draft, setDraft] = useState(null);
  const [text, setText] = useState('');
  const [saved, setSaved] = useState(null);
  const [pending, setPending] = useState(null);
  const [error, setError] = useState(null);
  const [view, setView] = useState('study');
  const [openedSession, setOpenedSession] = useState(0);
  const [requestedId, setRequestedId] = useState(() => new URLSearchParams(window.location.search).get('problem') || null);
  const isBusy = Boolean(pending || requestedId);

  useEffect(() => {
    if (!requestedId) return;
    const controller = new AbortController();
    setError(null);

    async function loadProblem() {
      try {
        const result = await requestJson(`/api/problems/${encodeURIComponent(requestedId)}`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setFile(null);
        setDraft(result);
        setText(result.confirmed_text ?? result.ocr_text ?? '');
        setSaved(result.confirmed_text ? result : null);
        setOpenedSession((previous) => previous + 1);
        setView((current) => current === 'history' ? 'study' : current);
        rememberProblem(result.id);
      } catch (requestError) {
        if (!controller.signal.aborted) setError({ area: 'restore', message: requestError.message });
      } finally {
        if (!controller.signal.aborted) setRequestedId(null);
      }
    }

    loadProblem();
    return () => controller.abort();
  }, [requestedId]);

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function selectFile(selectedFile) {
    if (isBusy || !selectedFile) return;
    const supported = selectedFile.type
      ? imageTypes.includes(selectedFile.type)
      : /\.(jpe?g|png|webp)$/i.test(selectedFile.name);
    if (!supported || selectedFile.size === 0 || selectedFile.size > maxImageSize) {
      setError({ area: 'upload', message: 'Hãy chọn ảnh JPG, PNG hoặc WebP hợp lệ, tối đa 8 MB.' });
      return;
    }

    setFile(selectedFile);
    setDraft(null);
    setText('');
    setSaved(null);
    setError(null);
    rememberProblem(null);
  }

  function dropFile(event) {
    event.preventDefault();
    setDragging(false);
    if (isBusy) return;
    const { files } = event.dataTransfer;
    if (files.length > 1) {
      setError({ area: 'upload', message: 'Mỗi lần chỉ tải một ảnh đề bài.' });
      return;
    }
    selectFile(files[0]);
  }

  async function scanImage() {
    if (!file || isBusy) return;
    setPending('scan');
    setError(null);
    const form = new FormData();
    form.append('image', file);

    try {
      const result = await requestJson('/api/problems/scan', { method: 'POST', body: form });
      setDraft(result);
      setText(result.ocr_text);
      rememberProblem(result.id);
    } catch (requestError) {
      setError({ area: 'upload', message: requestError.message });
    } finally {
      setPending(null);
    }
  }

  async function confirmProblem(event) {
    event.preventDefault();
    if (!draft || !text.trim() || isBusy) return;
    setPending('confirm');
    setError(null);

    try {
      const result = await requestJson(`/api/problems/${draft.id}/confirm`, jsonRequest('PATCH', { confirmed_text: text }));
      setDraft(result);
      setSaved(result);
      setText(result.confirmed_text);
    } catch (requestError) {
      setError({ area: 'confirm', message: requestError.message });
    } finally {
      setPending(null);
    }
  }

  function applyReview(review) {
    setDraft((current) => current?.id === review.id ? { ...current, ...review } : current);
  }

  async function rotateImage(angle) {
    if (!draft?.id || pending || requestedId) throw new Error('Hãy đợi thao tác hiện tại hoàn tất rồi thử lại.');
    setPending('rotate');
    try {
      const result = await requestJson(`/api/problems/${draft.id}/rotate`, jsonRequest('POST', { angle }));
      setDraft((current) => ({ ...current, ...result }));
      if (!saved) setText((current) => current === (draft.ocr_text ?? '') ? result.ocr_text : current);
    } finally {
      setPending(null);
    }
  }

  const imageUrl = draft?.image_url ?? (file ? previewUrl : '');
  const photo = imageUrl ? {
    imageUrl, processedUrl: draft?.processed_image_url, detectedAngle: draft?.detected_angle, manualAngle: draft?.manual_angle,
    caption: file?.name ?? 'Ảnh đã lưu', onRotate: draft?.id ? rotateImage : undefined, disabled: isBusy, processing: pending === 'rotate',
  } : null;
  const hasUnsavedEdits = saved && saved.confirmed_text !== text.trim();

  return (
    <main className="workspace">
      <header className="page-header">
        <h1>Bộ não Gia sư Toán AI</h1>
        <p>Đọc đề từ ảnh và học cùng gia sư từng bước</p>
        <nav className="view-nav" aria-label="Khu vực học tập">
          <button type="button" className="secondary" aria-current={view === 'study' ? 'page' : undefined}
            aria-controls="study-view" onClick={() => setView('study')}>Học bài</button>
          <button type="button" className="secondary" aria-current={view === 'history' ? 'page' : undefined}
            aria-controls="history-view" onClick={() => setView('history')}>Lịch sử học tập</button>
          <button type="button" className="secondary" aria-current={view === 'robot' ? 'page' : undefined}
            aria-controls="robot-view" onClick={() => setView('robot')}>Giả lập Robot bàn học</button>
        </nav>
        {requestedId && <p className="muted" role="status">Đang mở bài đã lưu…</p>}
        {error?.area === 'restore' && <p className="feedback error" role="alert">{error.message}</p>}
      </header>

      <ProblemHistory active={view === 'history'} onOpen={setRequestedId} disabled={isBusy} />

      {view === 'robot' && <RobotSimulator problemId={saved?.id} photo={draft?.id ? photo : null} onOpenHistory={() => setView('history')}
        onOpenScan={(id) => { setView('study'); setRequestedId(id); }} />}

      <div id="study-view" className="columns" hidden={view !== 'study'}>
        <div className="panel">
          <section className="panel-section" aria-labelledby="upload-title">
            <h2 id="upload-title">Ảnh đề bài</h2>
            <input
              ref={fileInput}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              hidden
              onChange={(event) => {
                selectFile(event.target.files[0]);
                event.target.value = '';
              }}
            />
            <div
              className={`drop-zone${dragging ? ' dragging' : ''}`}
              onDragOver={(event) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = isBusy ? 'none' : 'copy';
                if (!isBusy) setDragging(true);
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false);
              }}
              onDrop={dropFile}
            >
              {photo && <ProblemPhoto key={draft?.id ?? imageUrl} {...photo} />}
              {!file && !imageUrl && <p>Kéo thả ảnh đề bài vào đây</p>}
              <button type="button" className="secondary" disabled={isBusy} onClick={() => fileInput.current.click()}>
                {file || imageUrl ? 'Chọn ảnh khác' : 'Chọn ảnh'}
              </button>
              {!file && !imageUrl && <small>JPG, PNG hoặc WebP · Tối đa 8 MB</small>}
            </div>
            {file && !draft && (
              <div className="action-row">
                <button type="button" disabled={isBusy} onClick={scanImage}>
                  {pending === 'scan' ? 'Đang đọc ảnh…' : 'Đọc ảnh bằng Gemini'}
                </button>
                {pending === 'scan' && <span role="status" className="muted">Ảnh đang được xử lý.</span>}
              </div>
            )}
            {error?.area === 'upload' && <p className="feedback error" role="alert">{error.message}</p>}
          </section>

          <form className="panel-section editor" onSubmit={confirmProblem} aria-labelledby="editor-title">
            <h2 id="editor-title"><label htmlFor="problem-text">Nội dung đề bài</label></h2>
            {draft?.confidence_note && <p className="feedback warning" role="status">{draft.confidence_note}</p>}
            {saved && draft?.manual_angle !== undefined && draft?.processed_image_url && draft.ocr_text && draft.ocr_text !== text && (
              <button type="button" className="secondary" disabled={isBusy} onClick={() => setText(draft.ocr_text)}>Đưa bản OCR vào ô chỉnh sửa</button>
            )}
            <textarea
              id="problem-text"
              rows="5"
              value={text}
              onChange={(event) => setText(event.target.value)}
              disabled={!draft || pending === 'confirm' || Boolean(requestedId)}
              placeholder={draft && !draft.ocr_text ? 'Nhập đề bài bạn đọc được từ ảnh.' : 'Nội dung Gemini đọc được sẽ hiển thị ở đây.'}
              aria-describedby="math-hint"
            />
            <small id="math-hint">Dùng <code>$…$</code> cho công thức trong dòng và <code>$$…$$</code> cho công thức đứng riêng.</small>

            <h3>Xem trước công thức</h3>
            <MathPreview text={text} placeholder="Bản xem trước sẽ hiển thị khi có nội dung." />
            {error?.area === 'confirm' && <p className="feedback error" role="alert">{error.message}</p>}
            <div className="action-row">
              <button type="submit" disabled={!draft || isBusy || !text.trim() || saved?.confirmed_text === text.trim()}>
                {pending === 'confirm' ? 'Đang lưu…' : 'Xác nhận đề bài'}
              </button>
            </div>
          </form>
        </div>

        <div className="study-sidebar">
          {draft && <ReviewForm key={`${draft.id}:${openedSession}`} problem={draft} onSaved={applyReview} disabled={isBusy} />}
          {saved && <StudyDraftCheck key={`draft-check-${saved.id}:${saved.confirmed_revision}`} problemId={saved.id} />}
          {saved ? (
            <TutorPanel key={`${saved.id}:${saved.confirmed_revision}:${openedSession}`}
              problem={saved} hasUnsavedEdits={hasUnsavedEdits} />
          ) : (
            <aside className="panel tutor" aria-labelledby="tutor-title">
              <div className="panel-section">
                <h2 id="tutor-title">Gia sư từng bước</h2>
                <p className="muted">Xác nhận đề bài để xem các bước và hỏi gia sư.</p>
              </div>
            </aside>
          )}
        </div>
      </div>
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
