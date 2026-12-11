import React, { useEffect, useState } from 'react';
import { requestJson } from './api.js';
import { MathText } from './MathPreview.jsx';

const dateFormat = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium', timeStyle: 'short' });

function HistoryCard({ problem, onOpen, disabled }) {
  const description = problem.confirmed_text?.trim() || problem.ocr_text?.trim() || 'Chưa có nội dung đề bài';
  const timestamp = problem.created_at;
  const date = new Date(timestamp?.includes(' ') ? timestamp.replace(' ', 'T') + 'Z' : timestamp);

  return (
    <li className="history-card">
      <button type="button" className="history-open" onClick={() => onOpen(problem.id)} disabled={disabled}>
        {problem.image_url && <img src={problem.image_url} alt="" loading="lazy" onError={(event) => { event.currentTarget.hidden = true; }} />}
        <span className="history-summary">
          <span className="history-details">
            Bài #{problem.id}
            {!Number.isNaN(date.getTime()) && <time dateTime={date.toISOString()}>{dateFormat.format(date)}</time>}
          </span>
          <MathText text={description} className="history-description" inline />
          <span className="history-badges">
            <span className={`badge${problem.is_solved ? ' badge-solved' : ''}`}>
              {problem.is_solved ? 'Đã giải' : 'Chưa giải'}
            </span>
            {!problem.confirmed_text && <span className="badge">Bản nháp</span>}
            {problem.needs_review && <span className="badge badge-review">Cần ôn lại</span>}
          </span>
        </span>
        <span className="history-open-label" aria-hidden="true">Mở bài</span>
      </button>
      {problem.mistake_note && <p className="history-note">{problem.mistake_note}</p>}
    </li>
  );
}

export function ProblemHistory({ active, onOpen, disabled }) {
  const [problems, setProblems] = useState([]);
  const [reviewOnly, setReviewOnly] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    setLoading(true);
    setError('');

    requestJson('/api/problems', { signal: controller.signal })
      .then((results) => {
        if (!Array.isArray(results)) throw new Error('Danh sách bài học sai định dạng. Hãy tải lại lịch sử.');
        if (!controller.signal.aborted) setProblems(results);
      })
      .catch((requestError) => {
        if (!controller.signal.aborted) setError(requestError.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [active, attempt]);

  const visible = reviewOnly ? problems.filter((problem) => problem.needs_review) : problems;

  return (
    <section id="history-view" className="panel history-panel" aria-labelledby="history-title" hidden={!active}>
      <div className="panel-section history-header">
        <h2 id="history-title">Lịch sử học tập</h2>
        <div className="history-filters" role="group" aria-label="Lọc lịch sử học tập">
          <button type="button" className="secondary" aria-pressed={!reviewOnly} onClick={() => setReviewOnly(false)}>Tất cả</button>
          <button type="button" className="secondary" aria-pressed={reviewOnly} onClick={() => setReviewOnly(true)}>Cần ôn lại</button>
        </div>
      </div>
      <div className="panel-section" aria-busy={loading}>
        {loading && <p className="muted" role="status">Đang tải lịch sử…</p>}
        {error && (
          <div>
            <p className="feedback error" role="alert">{error}</p>
            <button type="button" className="secondary" onClick={() => setAttempt((previous) => previous + 1)}>Tải lại lịch sử</button>
          </div>
        )}
        {!loading && !error && !visible.length && (
          <p className="muted" role="status">
            {reviewOnly ? 'Chưa có bài nào được đánh dấu cần ôn lại.' : 'Bài đã quét sẽ xuất hiện ở đây.'}
          </p>
        )}
        {!loading && visible.length > 0 && (
          <ul className="history-list">
            {visible.map((problem) => <HistoryCard key={problem.id} problem={problem} onOpen={onOpen} disabled={disabled} />)}
          </ul>
        )}
      </div>
    </section>
  );
}
