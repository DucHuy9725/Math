import React, { useEffect, useReducer, useRef, useState } from 'react';
import { requestJson } from './api.js';
import { robotPhase, robotReducer, initialRobot, pauseThreshold } from './robotState.js';
import { TutorPanel } from './TutorPanel.jsx';
import { ProblemPhoto } from './ProblemPhoto.jsx';
import { NotebookScanner } from './NotebookScanner.jsx';
import { RobotEventLog, useRobotEventLog } from './RobotEventLog.jsx';
import { captureNotebookRegion } from './useNotebookWatch.js';
import './robot.css';

const displays = {
  OBSERVING: { title: 'Đang quan sát', gaze: 'Nhìn xuống vùng vở', description: 'Robot giữ yên để bạn tập trung.' },
  NUDGING: { title: 'Có gợi ý nhẹ', gaze: 'Nhìn xuống vùng vở', description: 'Bạn có muốn một gợi ý nhỏ?' },
  TUTORING: { title: 'Đang tương tác', gaze: 'Nhìn về phía người học', description: 'Robot sẵn sàng nghe câu hỏi.' },
};

function RobotTutor({ problemId, level, command, onOpenHistory, onAnswer }) {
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

  return <TutorPanel problem={problem} assistanceLevel={level} command={command} onAnswer={onAnswer} />;
}

export function RobotSimulator({ problemId, photo, onOpenHistory, onOpenScan }) {
  const [state, dispatch] = useReducer(robotReducer, initialRobot);
  const [scan, setScan] = useState(null);
  const [voice, setVoice] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const [autoHint, setAutoHint] = useState('');
  const nudgeRequest = useRef(null);
  const phase = robotPhase(state);
  const display = displays[phase];
  const previousPhase = useRef(phase);
  const phaseNow = useRef(phase);
  const speechOn = useRef(false);
  const spoken = useRef(null);
  const speechAvailable = Boolean(window.speechSynthesis && window.SpeechSynthesisUtterance);
  const log = useRobotEventLog(problemId);

  function stopReading() {
    if (!spoken.current) return;
    spoken.current = null;
    window.speechSynthesis.cancel();
  }

  useEffect(() => () => stopReading(), []);
  useEffect(() => () => nudgeRequest.current?.abort(), [problemId]);

  useEffect(() => {
    phaseNow.current = phase;
    const previous = previousPhase.current;
    if (previous === phase) return;
    previousPhase.current = phase;
    log.record(phase, 'state_changed', `${previous} → ${phase}`);
    if (phase === 'NUDGING') log.record(phase, 'nudge_shown', `${state.seconds} giây đứng bút`);
    if (phase !== 'TUTORING') stopReading();
  }, [phase, state.seconds]);

  function record(eventType, detail = '') {
    log.record(phaseNow.current, eventType, detail);
  }

  function act(action, eventType, detail) {
    if (eventType) record(eventType, detail);
    if (['ask', 'call', 'quiet', 'write'].includes(action.type)) clearAutoHint();
    if (action.type === 'quiet' || action.type === 'write') {
      phaseNow.current = 'OBSERVING';
      stopReading();
    }
    dispatch(action);
  }

  function clearAutoHint() {
    nudgeRequest.current?.abort();
    nudgeRequest.current = null;
    setAutoHint('');
  }

  async function requestAutoHint(video, region, seconds) {
    if (nudgeRequest.current) return;
    const controller = new AbortController();
    nudgeRequest.current = controller;
    dispatch({ type: 'auto_trigger', seconds });
    log.record('NUDGING', 'AUTO_NUDGE_TRIGGERED', `Đứng bút ${seconds} giây`);
    setAutoHint('Đang chuẩn bị một gợi ý nhỏ…');

    try {
      const image = await captureNotebookRegion(video, region);
      if (controller.signal.aborted) return;
      if (!image) throw new Error('Không chụp được vùng vở.');
      const form = new FormData();
      form.append('image', image, 'vung-vo.jpg');
      const result = await requestJson(`/api/problems/${problemId}/auto-nudge`, {
        method: 'POST', body: form, signal: controller.signal,
      });
      if (!controller.signal.aborted) setAutoHint(result.hint);
    } catch (error) {
      if (!controller.signal.aborted) setAutoHint(error.message);
    } finally {
      if (nudgeRequest.current === controller) nudgeRequest.current = null;
    }
  }

  function changeWatch(enabled) {
    if (!enabled) clearAutoHint();
    dispatch({ type: 'watch', enabled });
  }

  function toggleVoice(enabled) {
    setVoiceError('');
    speechOn.current = enabled;
    setVoice(enabled);
    if (!enabled) stopReading();
    record(enabled ? 'speech_enabled' : 'speech_muted');
  }

  function readAnswer(answer) {
    if (!speechOn.current || phaseNow.current !== 'TUTORING' || !speechAvailable) return;
    const text = answer.replace(/\$\$[\s\S]*?\$\$|\$[^$]+\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]/g, ' công thức trên màn hình ')
      .replace(/[*#`]/g, '').replace(/\s+/g, ' ').trim();
    if (!text) return;
    stopReading();
    const reading = new SpeechSynthesisUtterance(text.length > 230 ? text.slice(0, 230).replace(/\s+\S*$/, '') + '…' : text);
    reading.lang = 'vi-VN';
    reading.rate = 0.95;
    spoken.current = reading;
    reading.onend = () => { if (spoken.current === reading) spoken.current = null; };
    reading.onerror = () => {
      if (spoken.current !== reading) return;
      spoken.current = null;
      setVoiceError('Trình duyệt chưa đọc được phản hồi. Bạn có thể xem trong khung chat.');
    };
    try {
      window.speechSynthesis.speak(reading);
    } catch {
      reading.onerror();
    }
  }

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
          <>
            {state.autoNudge && <p className="robot-auto-hint">{autoHint}</p>}
            <div className="robot-nudge">
              {state.autoNudge ? (
                <button type="button" className="secondary" onClick={() => act({ type: 'call' }, 'tutor_called')}>Mở khung gia sư</button>
              ) : (
                <button type="button" className="secondary" onClick={() => act({ type: 'ask', kind: 'hint' }, 'hint_requested')}>Nhận gợi ý</button>
              )}
              <button type="button" className="secondary" onClick={() => act({ type: 'quiet' }, 'nudge_dismissed')}>Bỏ qua</button>
            </div>
          </>
        )}
      </section>
      <NotebookScanner scan={scan} onScan={setScan} onEvent={record} onOpenScan={onOpenScan} watch={{
        enabled: state.watching, hasProblem: Boolean(problemId),
        canNudge: Boolean(problemId && state.gentle && !state.dismissed && phase === 'OBSERVING'),
        onToggle: changeWatch,
        onMotion: () => { if (state.autoNudge) clearAutoHint(); dispatch({ type: 'auto_motion' }); },
        onSuspend: () => { clearAutoHint(); dispatch({ type: 'auto_suspend' }); },
        onTrigger: requestAutoHint,
      }} />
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
              <button type="button" className="secondary" disabled={state.watching} aria-pressed={state.writing} onClick={() => act({ type: 'write' })}>
                Đang viết bài (Tĩnh)
              </button>
              <button type="button" className="secondary" disabled={state.watching} aria-pressed={!state.writing} onClick={() => dispatch({ type: 'pause' })}>
                Đứng bút lâu / Bế tắc
              </button>
            </div>
            {state.watching ? <p className="muted">Bộ đếm Auto-Watch nằm trong Vùng quét vở.</p> : (
              <>
                <div className="robot-range-label">
                  <label htmlFor="robot-pause-time">Thời gian đứng bút</label>
                  <output htmlFor="robot-pause-time">{state.seconds} giây</output>
                </div>
                <input id="robot-pause-time" type="range" min="0" max="90" step="1" value={state.seconds} disabled={state.writing}
                  aria-describedby="robot-time-description" onChange={(event) => dispatch({ type: 'time', seconds: event.target.valueAsNumber })} />
                <small id="robot-time-description">Gợi ý nhẹ xuất hiện khi đứng bút quá {pauseThreshold} giây và bật chế độ bên dưới.</small>
              </>
            )}
            <label className="robot-check">
              <input type="checkbox" checked={state.gentle} onChange={(event) => {
                if (!event.target.checked) clearAutoHint();
                dispatch({ type: 'gentle', enabled: event.target.checked });
              }} />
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
              <button type="button" onClick={() => act({ type: 'call' }, 'tutor_called')}>Bấm nút gọi gia sư</button>
              <button type="button" className="secondary" onClick={() => act({ type: 'ask', kind: 'hint' }, 'hint_requested')}>Nút gợi ý nhẹ</button>
              <button type="button" className="secondary" onClick={() => act({ type: 'ask', kind: 'next' }, 'next_requested')}>Nút giải tiếp bước này</button>
            </div>
          </fieldset>
          <fieldset>
            <legend>Hỏi nhanh</legend>
            <div className="robot-actions">
              <button type="button" className="secondary" onClick={() => act({ type: 'ask', kind: 'sign' }, 'quick_question', 'Đổi dấu')}>
                Tại sao bước này đổi dấu?
              </button>
              <button type="button" className="secondary" onClick={() => act({ type: 'ask', kind: 'gentle_next' }, 'quick_question', 'Gợi ý bước tiếp theo')}>
                Gợi ý nhẹ bước tiếp theo
              </button>
              <button type="button" className="secondary" disabled={!scan?.ocr_text?.trim()}
                onClick={() => act({ type: 'ask', kind: 'review', workId: scan.id }, 'quick_question', `Kiểm tra bản quét #${scan.id}`)}>
                Xem lại bài nháp em vừa viết
              </button>
            </div>
            {!scan?.ocr_text?.trim() && <small>Quét một ảnh vở có chữ đọc được để hỏi về bài nháp.</small>}
          </fieldset>
          <label className="robot-check">
            <input type="checkbox" checked={voice} disabled={!speechAvailable} onChange={(event) => toggleVoice(event.target.checked)} />
            Đọc ngắn phản hồi gia sư
          </label>
          {!speechAvailable && <small>Trình duyệt này chưa hỗ trợ giọng đọc.</small>}
          {voiceError && voice && phase === 'TUTORING' && <p className="feedback warning" role="status">{voiceError}</p>}
          {voice && <button type="button" className="secondary robot-mute" onClick={() => toggleVoice(false)}>Tắt tiếng ngay</button>}
          <button type="button" className="secondary robot-quiet" onClick={() => act({ type: 'quiet' }, 'quiet_requested')}>
            Chuyển sang trạng thái tĩnh ngay
          </button>
        </section>
        {phase === 'TUTORING' && (
          <RobotTutor key={problemId ?? 'empty'} problemId={problemId} level={state.level} command={state.command}
            onOpenHistory={onOpenHistory} onAnswer={readAnswer} />
        )}
        <RobotEventLog {...log} />
      </div>
    </section>
  );
}
