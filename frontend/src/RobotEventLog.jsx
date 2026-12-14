import React, { useEffect, useRef, useState } from 'react';
import { jsonRequest, requestJson } from './api.js';

const api = '/api/robot/events';
const limit = 15;
const eventLabels = {
  AUTO_NUDGE_TRIGGERED: 'Đã kích hoạt gợi ý tự động',
  draft_checked: 'Đã chẩn đoán bài nháp', draft_acknowledged: 'Học sinh đã xem chẩn đoán',
  session_started: 'Mở giả lập', state_changed: 'Chuyển trạng thái', tutor_called: 'Gọi gia sư',
  hint_requested: 'Xin gợi ý nhẹ', next_requested: 'Xin giải tiếp', quick_question: 'Hỏi nhanh',
  nudge_shown: 'Hiện tín hiệu gợi ý', nudge_dismissed: 'Bỏ qua tín hiệu', quiet_requested: 'Về trạng thái tĩnh',
  scan_started: 'Bắt đầu quét vở', scan_completed: 'Đã quét vở', scan_failed: 'Không quét được vở',
  scan_rotated: 'Đọc lại ảnh đã chỉnh', speech_enabled: 'Bật giọng đọc', speech_muted: 'Tắt giọng đọc',
};
const time = new Intl.DateTimeFormat('vi-VN', { timeStyle: 'medium' });

export function useRobotEventLog(problemId) {
  const [events, setEvents] = useState([]);
  const [readError, setReadError] = useState('');
  const [writeError, setWriteError] = useState('');
  const refreshRequest = useRef(null);
  const queue = useRef(Promise.resolve());

  function merge(incoming) {
    setEvents((current) => [...new Map([...current, ...incoming].map((event) => [event.id, event])).values()]
      .sort((a, b) => b.id - a.id).slice(0, limit));
  }

  async function refresh() {
    refreshRequest.current?.abort();
    const controller = new AbortController();
    refreshRequest.current = controller;
    setReadError('');
    try {
      const result = await requestJson(`${api}?limit=${limit}`, { signal: controller.signal });
      if (!controller.signal.aborted) merge(result);
    } catch (error) {
      if (!controller.signal.aborted) setReadError(error.message);
    }
  }

  function record(state, eventType, detail = '', id = problemId ?? null) {
    queue.current = queue.current.then(async () => {
      try {
        const event = await requestJson(api, jsonRequest('POST', { problem_id: id, state, event_type: eventType, detail }));
        merge([event]);
      } catch {
        setWriteError('Có sự kiện chưa lưu được. Hãy kiểm tra kết nối backend.');
      }
    });
  }

  useEffect(() => {
    refresh();
    record('OBSERVING', 'session_started');
    return () => refreshRequest.current?.abort();
  }, []);

  return { events, readError, writeError, refresh, record };
}

export function RobotEventLog({ events, readError, writeError, refresh }) {
  return (
    <section className="panel panel-section" aria-labelledby="robot-events-title">
      <div className="robot-log-header">
        <h2 id="robot-events-title">Nhật ký robot</h2>
        <button type="button" className="secondary" onClick={refresh}>Làm mới nhật ký</button>
      </div>
      {readError && <p className="feedback error" role="alert">{readError}</p>}
      {writeError && <p className="feedback warning" role="status">{writeError}</p>}
      {events.length === 0 ? <p className="muted">Chưa có sự kiện.</p> : (
        <ol className="robot-log-list">
          {events.map((event) => {
            const date = new Date(`${event.created_at.replace(' ', 'T')}Z`);
            return (
              <li key={event.id}>
                <strong>{eventLabels[event.event_type] ?? event.event_type}</strong>
                <span className="badge">{event.state}</span>
                <small>{time.format(date)}{event.problem_id ? ` · Bài #${event.problem_id}` : ''}</small>
                {event.detail && <p>{event.detail}</p>}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
