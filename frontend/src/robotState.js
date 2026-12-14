export const pauseThreshold = 60;

export const initialRobot = {
  writing: true,
  seconds: 0,
  gentle: true,
  dismissed: false,
  tutoring: false,
  level: 1,
  command: null,
  watching: false,
  autoNudge: false,
};

export function robotPhase(state) {
  if (state.tutoring) return 'TUTORING';
  if (state.watching) return state.autoNudge && state.gentle ? 'NUDGING' : 'OBSERVING';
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
      return { ...state, gentle: action.enabled, autoNudge: action.enabled && state.autoNudge };
    case 'watch':
      if (state.watching === action.enabled) return state;
      return { ...state, watching: action.enabled, writing: true, seconds: 0, autoNudge: false, dismissed: false };
    case 'auto_trigger':
      return { ...state, autoNudge: true, seconds: action.seconds };
    case 'auto_motion':
      if (!state.autoNudge && !state.dismissed && !state.seconds) return state;
      return { ...state, autoNudge: false, dismissed: false, seconds: 0 };
    case 'auto_suspend':
      return { ...state, autoNudge: false };
    case 'level':
      return { ...state, level: action.level };
    case 'call':
      return { ...state, tutoring: true, autoNudge: false };
    case 'ask': {
      const level = ['hint', 'gentle_next'].includes(action.kind) ? 1 : state.level;
      return { ...state, tutoring: true, autoNudge: false, level, command: { kind: action.kind, level, workId: action.workId } };
    }
    case 'quiet':
      return { ...state, dismissed: true, tutoring: false, autoNudge: false, command: null };
    default:
      return state;
  }
}
