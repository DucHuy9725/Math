export const pauseThreshold = 60;

export const initialRobot = {
  writing: true,
  seconds: 0,
  gentle: true,
  dismissed: false,
  tutoring: false,
  level: 1,
  command: null,
};

export function robotPhase(state) {
  if (state.tutoring) return 'TUTORING';
  if (!state.writing && state.seconds > pauseThreshold && state.gentle && !state.dismissed) return 'NUDGING';
  return 'OBSERVING';
}

export function robotReducer(state, action) {
  switch (action.type) {
    case 'write':
      return { ...state, writing: true, seconds: 0, dismissed: false, tutoring: false, command: null };
    case 'pause':
      return state.writing ? { ...state, writing: false, seconds: 0, dismissed: false } : state;
    case 'time':
      return { ...state, seconds: action.seconds, dismissed: action.seconds > pauseThreshold && state.dismissed };
    case 'gentle':
      return { ...state, gentle: action.enabled };
    case 'level':
      return { ...state, level: action.level };
    case 'call':
      return { ...state, tutoring: true };
    case 'ask': {
      const level = ['hint', 'gentle_next'].includes(action.kind) ? 1 : state.level;
      return { ...state, tutoring: true, level, command: { kind: action.kind, level, workId: action.workId } };
    }
    case 'quiet':
      return { ...state, dismissed: true, tutoring: false, command: null };
    default:
      return state;
  }
}
