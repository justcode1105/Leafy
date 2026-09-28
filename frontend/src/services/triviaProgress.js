import triviaQuestions from '../../../shared/triviaQuestions.json';

const PROGRESS_KEY = 'leafy_trivia_progress_v2';
const LEADERBOARD_KEY = 'leafy_trivia_leaderboard_v2';

function getScopedKey(key) {
  try {
    const user = JSON.parse(localStorage.getItem('leafy_google_user') || 'null');
    const account = user?.email?.toLowerCase() || 'guest';
    return `${key}:${account}`;
  } catch (error) {
    return `${key}:guest`;
  }
}

export function getCurrentTriviaWeek(date = new Date()) {
  const monday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  return monday.toISOString().slice(0, 10);
}

function emptyProgress(weekId = getCurrentTriviaWeek()) {
  return { weekId, points: 0, seenQuestionIds: [], answeredQuestionIds: [], pendingAnswers: [] };
}

export function readTriviaProgress() {
  try {
    const saved = JSON.parse(localStorage.getItem(getScopedKey(PROGRESS_KEY)) || 'null');
    const currentWeek = getCurrentTriviaWeek();
    if (!saved || typeof saved !== 'object') return emptyProgress(currentWeek);
    if (saved.weekId !== currentWeek) {
      return {
        ...emptyProgress(currentWeek),
        seenQuestionIds: Array.isArray(saved.seenQuestionIds) ? saved.seenQuestionIds : [],
      };
    }
    return {
      ...emptyProgress(currentWeek),
      ...saved,
      points: Math.max(0, Number(saved.points) || 0),
      seenQuestionIds: Array.isArray(saved.seenQuestionIds) ? saved.seenQuestionIds : [],
      answeredQuestionIds: Array.isArray(saved.answeredQuestionIds) ? saved.answeredQuestionIds : [],
      pendingAnswers: Array.isArray(saved.pendingAnswers) ? saved.pendingAnswers : [],
    };
  } catch (error) {
    return emptyProgress();
  }
}

export function writeTriviaProgress(progress) {
  const normalized = { ...emptyProgress(), ...progress };
  try {
    localStorage.setItem(getScopedKey(PROGRESS_KEY), JSON.stringify(normalized));
  } catch (error) {
    console.warn('Could not save local trivia progress:', error);
  }
  return normalized;
}

export function getNextTriviaQuestion() {
  const progress = readTriviaProgress();
  let seenQuestionIds = progress.seenQuestionIds.filter((id) => triviaQuestions.some((question) => question.id === id));
  if (seenQuestionIds.length >= triviaQuestions.length) seenQuestionIds = [];

  const unseen = triviaQuestions.filter((question) => !seenQuestionIds.includes(question.id));
  const question = unseen[Math.floor(Math.random() * unseen.length)];
  if (!question) return triviaQuestions[0];

  writeTriviaProgress({ ...progress, seenQuestionIds: [...seenQuestionIds, question.id] });
  return question;
}

export function recordTriviaAnswer(questionId, selectedOption, isCorrect, shouldSync, accountId) {
  const progress = readTriviaProgress();
  if (progress.answeredQuestionIds.includes(questionId)) {
    return { progress, alreadyAnswered: true, awardedPoint: false };
  }

  const pendingAnswers = shouldSync
    ? [...progress.pendingAnswers, { questionId, selectedOption, weekId: progress.weekId, accountId }]
    : progress.pendingAnswers;
  const nextProgress = writeTriviaProgress({
    ...progress,
    points: progress.points + (isCorrect ? 1 : 0),
    answeredQuestionIds: [...progress.answeredQuestionIds, questionId],
    pendingAnswers,
  });
  return { progress: nextProgress, alreadyAnswered: false, awardedPoint: isCorrect };
}

export function removePendingTriviaAnswer(questionId, weekId) {
  const progress = readTriviaProgress();
  return writeTriviaProgress({
    ...progress,
    pendingAnswers: progress.pendingAnswers.filter((answer) => answer.questionId !== questionId || answer.weekId !== weekId),
  });
}

export function readCachedTriviaLeaderboard() {
  try {
    const saved = JSON.parse(localStorage.getItem(getScopedKey(LEADERBOARD_KEY)) || 'null');
    return saved && typeof saved === 'object' ? saved : null;
  } catch (error) {
    return null;
  }
}

export function cacheTriviaLeaderboard(leaderboard) {
  try {
    localStorage.setItem(getScopedKey(LEADERBOARD_KEY), JSON.stringify(leaderboard));
  } catch (error) {
    console.warn('Could not cache trivia leaderboard:', error);
  }
}