import React, { useEffect, useRef, useState } from 'react';
import { requestJson, jsonRequest } from './api.js';
import { MathPreview } from './MathPreview.jsx';

const modes = [
  { id: 'hint', label: 'Gợi ý từng bước' },
  { id: 'full', label: 'Giải chi tiết' },
];

function initialMode(steps) {
  return steps.some((step) => step.mode === 'hint') || !steps.length ? 'hint' : 'full';
}

function ChatMessages({ messages }) {
  return messages.map((message) => (
    <div key={message.id} className={`chat-message ${message.role}`}>
      <p className="message-author">{message.role === 'assistant' ? 'Gia sư' : 'Bạn'}</p>
      <div className="chat-bubble"><MathPreview text={message.content} /></div>
    </div>
  ));
}

function ArchivedSessions({ sessions }) {
  if (!sessions?.length) return null;

  return (
    <details className="panel-section archived-sessions">
      <summary>Phiên học trước ({sessions.length})</summary>
      {sessions.map((session) => (
        <details className="archived-session" key={session.revision}>
          <summary>Phiên bản {session.revision}</summary>
          {session.solution_steps.length > 0 && (
            <ol className="steps">
              {session.solution_steps.map((step) => (
                <li key={step.id} className="step-body">
                  <h3>{step.mode === 'hint' ? 'Gợi ý' : 'Giải chi tiết'} · Bước {step.step_number}</h3>
                  <MathPreview text={step.content} />
                  {step.explanation && <div className="step-explanation"><MathPreview text={step.explanation} /></div>}
                </li>
              ))}
            </ol>
          )}
          <ChatMessages messages={session.chat_messages} />
        </details>
      ))}
    </details>
  );
}

export function TutorPanel({ problem, hasUnsavedEdits }) {
  const initialSteps = problem.solution_steps ?? [];
  const [mode, setMode] = useState(() => initialMode(initialSteps));
  const [steps, setSteps] = useState(initialSteps);
  const [openStep, setOpenStep] = useState(() => initialSteps.find((step) => step.mode === initialMode(initialSteps))?.step_number ?? null);
  const [chat, setChat] = useState(problem.chat_messages ?? []);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const transcript = useRef(null);
  const api = `/api/problems/${problem.id}`;
  const revision = problem.confirmed_revision;
  const visibleSteps = steps.filter((step) => step.mode === mode);

  useEffect(() => {
    if (transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight;
  }, [chat, busy]);

  async function changeMode(nextMode) {
    if (busy) return;
    setMode(nextMode);
    setError(null);
    const existing = steps.filter((step) => step.mode === nextMode);
    setOpenStep(existing[0]?.step_number ?? null);

    setBusy('solve');
    try {
      const result = await requestJson(`${api}/solve`, jsonRequest('POST', { mode: nextMode, revision }));
      setSteps((previous) => [...previous.filter((step) => step.mode !== nextMode), ...result.steps]);
      setOpenStep(result.steps[0]?.step_number ?? null);
    } catch (requestError) {
      setError({ area: 'solve', message: requestError.message });
    } finally {
      setBusy(null);
    }
  }

  async function sendQuestion(message, stepNumber, clearInput = false) {
    if (!message.trim() || busy) return;
    setBusy('chat');
    setError(null);
    try {
      const result = await requestJson(`${api}/chat`, jsonRequest('POST', {
        message, mode, revision, step_number: stepNumber,
      }));
      setChat((previous) => [...previous, result.user_message, result.assistant_message]);
      if (clearInput) setQuestion('');
    } catch (requestError) {
      setError({ area: 'chat', message: requestError.message });
    } finally {
      setBusy(null);
    }
  }

  function askForNextHint() {
    const message = openStep
      ? `Cho mình gợi ý tiếp theo sau bước ${openStep}, để mình tự làm.`
      : 'Cho mình một gợi ý nhỏ tiếp theo để tự làm bài.';
    sendQuestion(message, openStep);
  }

  return (
    <aside className="panel tutor" aria-labelledby="tutor-title">
      <section className="panel-section" aria-labelledby="tutor-title">
        <h2 id="tutor-title">Gia sư từng bước</h2>
        <p className="save-status" role="status">
          {hasUnsavedEdits ? 'Có chỉnh sửa chưa lưu. Gia sư đang dùng đề đã xác nhận.' : `Đã lưu bài #${problem.id}`}
        </p>
        <details className="confirmed-problem">
          <summary>Đề bài đã xác nhận</summary>
          <MathPreview text={problem.confirmed_text} />
        </details>

        <div className="tutor-modes" role="group" aria-label="Chế độ gia sư">
          {modes.map(({ id, label }) => (
            <button key={id} type="button" className="secondary" aria-pressed={mode === id} disabled={Boolean(busy)}
              onClick={() => changeMode(id)}>
              {label}
            </button>
          ))}
        </div>

        {busy === 'solve' && <p className="muted" role="status">Đang tạo các bước…</p>}
        {error?.area === 'solve' && <p className="feedback error" role="alert">{error.message}</p>}
        {!visibleSteps.length && !busy && !error && <p className="muted">Chọn chế độ để tạo các bước cho bài này.</p>}
        {visibleSteps.length > 0 && (
          <ol className="steps" aria-label={modes.find(({ id }) => id === mode).label}>
            {visibleSteps.map((step) => {
              const expanded = openStep === step.step_number;
              return (
                <li key={step.id}>
                  <button
                    type="button"
                    className="step-toggle"
                    aria-expanded={expanded}
                    aria-controls={`step-body-${step.id}`}
                    onClick={() => setOpenStep(expanded ? null : step.step_number)}
                  >
                    {step.status === 'conclusion' ? `Bước ${step.step_number} · Kết luận` : `Bước ${step.step_number}`}
                    <span aria-hidden="true">{expanded ? '−' : '+'}</span>
                  </button>
                  <div id={`step-body-${step.id}`} className="step-body" hidden={!expanded}>
                    <MathPreview text={step.content} />
                    <div className="step-explanation"><MathPreview text={step.explanation} /></div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <section className="panel-section" aria-labelledby="chat-title">
        <h2 id="chat-title">Hỏi đáp với gia sư</h2>
        <div className="transcript" ref={transcript} role="log" aria-label="Lịch sử hỏi đáp">
          {!chat.length && <p className="muted">Bạn có thể hỏi về một bước hoặc gửi bước bạn tự làm.</p>}
          <ChatMessages messages={chat} />
          {busy === 'chat' && <p className="muted" role="status">Gia sư đang trả lời…</p>}
        </div>

        <div className="quick-questions" role="group" aria-label="Câu hỏi nhanh">
          <button type="button" className="secondary" disabled={Boolean(busy) || !openStep}
            onClick={() => sendQuestion(`Giải thích giúp mình bước ${openStep}.`, openStep)}>
            Giải thích bước này
          </button>
          <button type="button" className="secondary" disabled={Boolean(busy)} onClick={askForNextHint}>
            Cho gợi ý tiếp theo
          </button>
          <button type="button" className="secondary" disabled={Boolean(busy)}
            onClick={() => sendQuestion('Tạo cho mình một bài tương tự để tự làm.', null)}>
            Tạo 1 bài tương tự
          </button>
        </div>
        <form className="chat-form" onSubmit={(event) => {
          event.preventDefault();
          sendQuestion(question, openStep, true);
        }}>
          <label htmlFor="student-question">Câu hỏi hoặc bước bạn đã làm</label>
          <textarea id="student-question" rows="2" value={question} disabled={Boolean(busy)}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="Ví dụ: Tại sao bước 2 lại đổi dấu?" />
          {error?.area === 'chat' && <p className="feedback error" role="alert">{error.message}</p>}
          <button type="submit" disabled={Boolean(busy) || !question.trim()}>Gửi câu hỏi</button>
        </form>
      </section>
      <ArchivedSessions sessions={problem.archived_sessions} />
    </aside>
  );
}
