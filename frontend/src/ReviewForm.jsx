import React, { useState } from 'react';
import { requestJson, jsonRequest } from './api.js';

const maxNoteLength = 500;

export function ReviewForm({ problem, onSaved, disabled }) {
  const [editedFlag, setEditedFlag] = useState(null);
  const [editedNote, setEditedNote] = useState(null);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const flagged = editedFlag ?? Boolean(problem.needs_review);
  const note = editedNote ?? problem.mistake_note ?? '';
  const trimmedNote = note.trim() || null;
  const dirty = flagged !== Boolean(problem.needs_review) || trimmedNote !== (problem.mistake_note || null);

  async function saveReview(event) {
    event.preventDefault();
    if (!dirty || pending || disabled) return;
    setPending(true);
    setFeedback(null);

    try {
      const result = await requestJson(`/api/problems/${problem.id}/flag`, jsonRequest('PATCH', {
        ...(flagged !== Boolean(problem.needs_review) ? { needs_review: flagged } : {}),
        ...(trimmedNote !== (problem.mistake_note || null) ? { mistake_note: trimmedNote } : {}),
      }));
      onSaved(result);
      setEditedFlag(null);
      setEditedNote(null);
      setFeedback({ message: 'Đã lưu mục ôn tập.' });
    } catch (error) {
      setFeedback({ message: error.message, failed: true });
    } finally {
      setPending(false);
    }
  }

  return (
    <details className="panel review-panel">
      <summary>
        Đánh dấu và ghi chú lỗi sai
        {problem.needs_review && <span className="badge badge-review">Cần ôn lại</span>}
      </summary>
      <form className="review-form" onSubmit={saveReview}>
        <label className="review-check">
          <input type="checkbox" checked={flagged} disabled={pending || disabled} onChange={(event) => {
            setEditedFlag(event.target.checked);
            setFeedback(null);
          }} />
          Cần ôn lại
        </label>
        <label htmlFor="mistake-note">Ghi chú lỗi sai</label>
        <textarea id="mistake-note" rows="3" maxLength={maxNoteLength} value={note} disabled={pending || disabled}
          placeholder="Nhầm dấu, quên điều kiện…" onChange={(event) => {
            setEditedNote(event.target.value);
            setFeedback(null);
          }} />
        <button type="submit" disabled={!dirty || pending || disabled}>{pending ? 'Đang lưu…' : 'Lưu mục ôn tập'}</button>
        {feedback && (
          <p className={feedback.failed ? 'feedback error' : 'save-status'} role={feedback.failed ? 'alert' : 'status'}>
            {feedback.message}
          </p>
        )}
      </form>
    </details>
  );
}
