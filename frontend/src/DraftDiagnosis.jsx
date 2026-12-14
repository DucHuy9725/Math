import React, { useEffect, useId, useRef, useState } from 'react';
import { jsonRequest, requestJson } from './api.js';
import { MathPreview } from './MathPreview.jsx';

const idle = { pending: false, source: null, result: null, error: '' };
const errorLabels = {
  sign_error: 'Sai dấu', domain_condition: 'Điều kiện xác định', integration_bounds: 'Cận tích phân',
  algebra_step: 'Biến đổi đại số', stuck_point: 'Điểm kẹt', other_error: 'Lỗi khác',
};
const statusLabels = {
  correct_so_far: 'Các bước đã đọc đang đúng', mistake_found: 'Tìm thấy bước cần sửa',
  unclear_handwriting: 'Chữ viết chưa đủ rõ',
};

export function useDraftDiagnosis(problemId) {
  const [diagnosis, setDiagnosis] = useState(idle);
  const request = useRef(null);

  useEffect(() => {
    setDiagnosis(idle);
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [problemId]);

  function clear() {
    request.current?.abort();
    request.current = null;
    setDiagnosis(idle);
  }

  async function check(input, source = 'manual') {
    if (!problemId || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setDiagnosis({ ...idle, pending: true, source });

    try {
      const draft = typeof input === 'function' ? await input() : input;
      if (controller.signal.aborted) return;
      if (!draft) throw new Error('Không lấy được ảnh vùng vở. Hãy kiểm tra webcam rồi thử lại.');
      let options;
      if (typeof draft === 'string') {
        options = jsonRequest('POST', { draftText: draft, triggerSource: source });
      } else {
        const form = new FormData();
        form.append('image', draft, draft.name ?? 'vung-vo.jpg');
        form.append('triggerSource', source);
        options = { method: 'POST', body: form };
      }
      const result = await requestJson(`/api/problems/${problemId}/check-draft`, { ...options, signal: controller.signal });
      if (!controller.signal.aborted) setDiagnosis({ ...idle, source, result });
    } catch (error) {
      if (!controller.signal.aborted) setDiagnosis({ ...idle, source, error: error.message });
    } finally {
      if (request.current === controller) request.current = null;
    }
  }

  return { ...diagnosis, check, clear };
}

export function DraftDiagnosis({ diagnosis, onAcknowledge }) {
  const title = useId();
  const { pending, error, result } = diagnosis;
  if (!pending && !error && !result) return null;
  const status = result?.error_type === 'stuck_point' ? 'Điểm kẹt sau bước đang đúng' : statusLabels[result?.status];
  return (
    <section className="panel panel-section draft-diagnosis" aria-labelledby={title}>
      <h2 id={title}>Chẩn đoán bài nháp</h2>
      {pending && <p className="muted" role="status">Đang đối chiếu bài nháp…</p>}
      {error && <p className="feedback error" role="alert">{error}</p>}
      {result && (
        <>
          <p role="status"><strong>{status}</strong>{result.error_type && <span className="badge">{errorLabels[result.error_type]}</span>}</p>
          {result.error_step && (
            <div><h3>Dòng hoặc bước cần xem</h3><MathPreview text={result.error_step} /></div>
          )}
          <h3>Vì sao</h3>
          <MathPreview text={result.explanation} />
          <h3>Gợi ý tự sửa</h3>
          <MathPreview text={result.hint} />
        </>
      )}
      {!pending && <button type="button" className="secondary" onClick={onAcknowledge}>Đã hiểu, em tự sửa bước này</button>}
    </section>
  );
}

export function MistakeSummary({ refreshKey }) {
  const id = useId();
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    requestJson('/api/mistakes?limit=5', { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setSummary(result); })
      .catch((failure) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [refreshKey, attempt]);

  return (
    <section className="panel panel-section draft-summary" aria-labelledby={id}>
      <div className="robot-log-header">
        <h2 id={id}>Dạng lỗi hay gặp</h2>
        <button type="button" className="secondary" onClick={() => setAttempt((value) => value + 1)}>Làm mới thống kê</button>
      </div>
      {error && <p className="feedback warning" role="status">{error}</p>}
      {!summary && !error && <p className="muted">Đang tải thống kê…</p>}
      {summary && (summary.most_common.length ? (
        <ul>{summary.most_common.slice(0, 5).map(({ error_type: type, count }) => (
          <li key={type}><span>{errorLabels[type]}</span><strong>{count} lượt</strong></li>
        ))}</ul>
      ) : <p className="muted">Chưa có lỗi hoặc điểm kẹt được ghi nhận.</p>)}
    </section>
  );
}

export function StudyDraftCheck({ problemId }) {
  const id = useId();
  const photo = useRef(null);
  const [draft, setDraft] = useState('');
  const [file, setFile] = useState(null);
  const diagnosis = useDraftDiagnosis(problemId);

  return (
    <>
      <details className="panel panel-section study-draft">
        <summary>Kiểm tra bài nháp</summary>
        <form onSubmit={(event) => { event.preventDefault(); diagnosis.check(file ?? draft.trim()); }}>
          <label htmlFor={`${id}-text`}>Bài làm của em</label>
          <textarea id={`${id}-text`} maxLength={12000} rows={3} value={draft} disabled={diagnosis.pending || Boolean(file)}
            onChange={(event) => setDraft(event.target.value)} />
          <label htmlFor={`${id}-image`}>Hoặc chọn ảnh bài nháp</label>
          <input id={`${id}-image`} ref={photo} type="file" accept="image/jpeg,image/png,image/webp" disabled={diagnosis.pending}
            onChange={(event) => setFile(event.target.files[0] ?? null)} />
          <div className="action-row">
            <button type="submit" disabled={diagnosis.pending || !(file || draft.trim())}>Kiểm tra bài nháp</button>
            {file && <button type="button" className="secondary" disabled={diagnosis.pending} onClick={() => {
              photo.current.value = '';
              setFile(null);
            }}>Bỏ chọn ảnh</button>}
          </div>
        </form>
      </details>
      <DraftDiagnosis diagnosis={diagnosis} onAcknowledge={diagnosis.clear} />
    </>
  );
}
