import React, { useEffect, useReducer, useState } from 'react';
import { requestJson } from './api.js';
import { robotPhase, robotReducer, initialRobot, pauseThreshold } from './robotState.js';
import { TutorPanel } from './TutorPanel.jsx';
import { ProblemPhoto } from './ProblemPhoto.jsx';
import './robot.css';

const displays = {
  OBSERVING: { title: 'Đang quan sát', gaze: 'Nhìn xuống vùng vở', description: 'Robot giữ yên để bạn tập trung.' },
  NUDGING: { title: 'Có gợi ý nhẹ', gaze: 'Nhìn xuống vùng vở', description: 'Bạn có muốn một gợi ý nhỏ?' },
  TUTORING: { title: 'Đang tương tác', gaze: 'Nhìn về phía người học', description: 'Robot sẵn sàng nghe câu hỏi.' },
};

function RobotTutor({ problemId, level, command, onOpenHistory }) {
  const [problem, setProblem] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!problemId) return;
    const controller = new AbortController();
    requestJson(`/api/problems/${problemId}`, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setProblem(result); })
      .catch((failure) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [problemId, attempt]);

  if (!problemId || (problem && !problem.confirmed_text)) {
    return (
      <section className="panel panel-section" aria-label="Chuẩn bị đề bài">
        <h2>Chọn đề cho gia sư</h2>
        <p className="muted">Mở một bài đã xác nhận trong lịch sử hoặc xác nhận đề mới ở tab Học bài.</p>
        <button type="button" className="secondary" onClick={onOpenHistory}>Mở lịch sử học tập</button>
      </section>
    );
  }
  if (error) {
    return (
      <section className="panel panel-section" aria-label="Tải đề bài">
        <p className="feedback error" role="alert">{error}</p>
        <button type="button" className="secondary" onClick={() => { setError(''); setAttempt((count) => count + 1); }}>
          Thử tải lại đề
        </button>
      </section>
    );
  }
  if (!problem) return <p className="muted" role="status">Đang mở đề cho gia sư…</p>;

  return <TutorPanel problem={problem} assistanceLevel={level} command={command} />;
}

export function RobotSimulator({ problemId, photo, onOpenHistory }) {
  const [state, dispatch] = useReducer(robotReducer, initialRobot);
  const phase = robotPhase(state);
  const display = displays[phase];

  return (
    <section id="robot-view" className="robot-layout" aria-label="Giả lập Robot bàn học">
      <div className="robot-controls">
      <section className="panel robot-stage" data-phase={phase} aria-labelledby="robot-title">
        <header className="robot-header">
          <h2 id="robot-title">Robot bàn học</h2>
          <span className="robot-phase"><span />{phase}</span>
        </header>
        <div className="robot-scene" aria-hidden="true">
          <div className="robot-desk" />
          <div className="robot-notebook"><span /><span /><span /></div>
          <div className="robot-body" />
          <div className="robot-head">
            <div className="robot-face"><span /><span /><i /></div>
            <div className="robot-light" />
          </div>
        </div>
        <footer className="robot-readout">
          <div><strong>{display.title}</strong><p>{display.description}</p></div>
          <span className="robot-gaze">{display.gaze}</span>
        </footer>
        {phase === 'NUDGING' && (
          <div className="robot-nudge">
            <button type="button" className="secondary" onClick={() => dispatch({ type: 'ask', kind: 'hint' })}>Nhận gợi ý</button>
            <button type="button" className="secondary" onClick={() => dispatch({ type: 'quiet' })}>Bỏ qua</button>
          </div>
        )}
      </section>
      {photo && (
        <section className="panel panel-section" aria-labelledby="robot-photo-title">
          <h2 id="robot-photo-title">Ảnh đề bài của robot</h2>
          <ProblemPhoto {...photo} />
        </section>
      )}
      </div>

      <div className="robot-controls">
        <section className="panel panel-section robot-control-panel" aria-labelledby="robot-controls-title">
          <h2 id="robot-controls-title">Bảng điều khiển giả lập</h2>
          <fieldset>
            <legend>Thao tác học sinh</legend>
            <div className="robot-actions">
              <button type="button" className="secondary" aria-pressed={state.writing} onClick={() => dispatch({ type: 'write' })}>
                Đang viết bài (Tĩnh)
              </button>
              <button type="button" className="secondary" aria-pressed={!state.writing} onClick={() => dispatch({ type: 'pause' })}>
                Đứng bút lâu / Bế tắc
              </button>
            </div>
            <div className="robot-range-label">
              <label htmlFor="robot-pause-time">Thời gian đứng bút</label>
              <output htmlFor="robot-pause-time">{state.seconds} giây</output>
            </div>
            <input id="robot-pause-time" type="range" min="0" max="90" step="1" value={state.seconds} disabled={state.writing}
              aria-describedby="robot-time-description" onChange={(event) => dispatch({ type: 'time', seconds: event.target.valueAsNumber })} />
            <small id="robot-time-description">Gợi ý nhẹ xuất hiện khi đứng bút quá {pauseThreshold} giây và bật chế độ bên dưới.</small>
            <label className="robot-check">
              <input type="checkbox" checked={state.gentle} onChange={(event) => dispatch({ type: 'gentle', enabled: event.target.checked })} />
              Bật chế độ gợi ý nhẹ
            </label>
          </fieldset>
          <fieldset>
            <legend>Nút vật lý</legend>
            <label htmlFor="robot-hint-level">Mức gợi ý</label>
            <select id="robot-hint-level" value={state.level} onChange={(event) => dispatch({ type: 'level', level: Number(event.target.value) })}>
              <option value="1">1 · Gợi ý nhẹ</option>
              <option value="2">2 · Gợi ý vừa</option>
              <option value="3">3 · Giải chi tiết</option>
            </select>
            <div className="robot-actions robot-hardware">
              <button type="button" onClick={() => dispatch({ type: 'call' })}>Bấm nút gọi gia sư</button>
              <button type="button" className="secondary" onClick={() => dispatch({ type: 'ask', kind: 'hint' })}>Nút gợi ý nhẹ</button>
              <button type="button" className="secondary" onClick={() => dispatch({ type: 'ask', kind: 'next' })}>Nút giải tiếp bước này</button>
            </div>
          </fieldset>
          <button type="button" className="secondary robot-quiet" onClick={() => dispatch({ type: 'quiet' })}>
            Chuyển sang trạng thái tĩnh ngay
          </button>
        </section>
        {phase === 'TUTORING' && (
          <RobotTutor key={problemId ?? 'empty'} problemId={problemId} level={state.level} command={state.command} onOpenHistory={onOpenHistory} />
        )}
      </div>
    </section>
  );
}
