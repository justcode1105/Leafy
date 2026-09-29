import { TriviaLeaderboardAPI } from './api.service';

const PROGRESS_KEY = 'leafy_trivia_progress_v2';
const LEADERBOARD_KEY = 'leafy_trivia_leaderboard_v2';
const DAILY_QUESTIONS_KEY = 'leafy_trivia_questions_v2';
export const DAILY_QUESTION_LIMIT = 20;
let dailyQuestionsRequest;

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

export function getCurrentTriviaDay(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function emptyProgress(weekId = getCurrentTriviaWeek()) {
  return {
    weekId,
    points: 0,
    seenQuestionIds: [],
    answeredQuestionIds: [],
    pendingAnswers: [],
    dayId: getCurrentTriviaDay(),
    servedQuestionIds: [],
    answeredTodayQuestionIds: [],
  };
}

function normalizeDailyProgress(progress, dayId = getCurrentTriviaDay()) {
  if (progress.dayId !== dayId) {
    return { ...progress, dayId, servedQuestionIds: [], answeredTodayQuestionIds: [] };
  }
  return {
    ...progress,
    servedQuestionIds: Array.isArray(progress.servedQuestionIds) ? progress.servedQuestionIds : [],
    answeredTodayQuestionIds: Array.isArray(progress.answeredTodayQuestionIds) ? progress.answeredTodayQuestionIds : [],
  };
}

export function readTriviaProgress() {
  try {
    const saved = JSON.parse(localStorage.getItem(getScopedKey(PROGRESS_KEY)) || 'null');
    const currentWeek = getCurrentTriviaWeek();
    if (!saved || typeof saved !== 'object') return emptyProgress(currentWeek);
    const progress = saved.weekId !== currentWeek ? {
      ...emptyProgress(currentWeek),
      seenQuestionIds: Array.isArray(saved.seenQuestionIds) ? saved.seenQuestionIds : [],
      dayId: saved.dayId,
      servedQuestionIds: saved.servedQuestionIds,
      answeredTodayQuestionIds: saved.answeredTodayQuestionIds,
    } : {
      ...emptyProgress(currentWeek),
      ...saved,
      points: Math.max(0, Number(saved.points) || 0),
      seenQuestionIds: Array.isArray(saved.seenQuestionIds) ? saved.seenQuestionIds : [],
      answeredQuestionIds: Array.isArray(saved.answeredQuestionIds) ? saved.answeredQuestionIds : [],
      pendingAnswers: Array.isArray(saved.pendingAnswers) ? saved.pendingAnswers : [],
    };
    return normalizeDailyProgress(progress);
  } catch (error) {
    return emptyProgress();
  }
}

export function writeTriviaProgress(progress) {
  const normalized = normalizeDailyProgress({ ...emptyProgress(), ...progress });
  try {
    localStorage.setItem(getScopedKey(PROGRESS_KEY), JSON.stringify(normalized));
  } catch (error) {
    console.warn('Could not save local trivia progress:', error);
  }
  return normalized;
}

export function readCachedDailyTriviaQuestions() {
  try {
    const dayId = getCurrentTriviaDay();
    const saved = JSON.parse(localStorage.getItem(`${getScopedKey(DAILY_QUESTIONS_KEY)}:${dayId}`) || 'null');
    return Array.isArray(saved?.questions) && saved.questions.length === DAILY_QUESTION_LIMIT ? saved.questions : null;
  } catch (error) {
    return null;
  }
}

function saveDailyTriviaQuestions(questions) {
  try {
    localStorage.setItem(`${getScopedKey(DAILY_QUESTIONS_KEY)}:${getCurrentTriviaDay()}`, JSON.stringify({ questions }));
  } catch (error) {
    console.warn('Could not cache today’s trivia questions:', error);
  }
}

export function ensureDailyTriviaQuestions() {
  const cached = readCachedDailyTriviaQuestions();
  if (cached) return Promise.resolve(cached);
  if (dailyQuestionsRequest) return dailyQuestionsRequest;

  dailyQuestionsRequest = TriviaLeaderboardAPI.getDailyQuestions()
    .then((result) => {
      if (!Array.isArray(result?.questions) || result.questions.length !== DAILY_QUESTION_LIMIT) {
        throw new Error('The trivia service did not return 20 questions');
      }
      saveDailyTriviaQuestions(result.questions);
      window.dispatchEvent(new CustomEvent('leafy-trivia-daily-available', {
        detail: { dayId: result.dayId || getCurrentTriviaDay() },
      }));
      return result.questions;
    })
    .catch((error) => {
      console.warn('Today’s shared trivia questions are not available yet.', error);
      return null;
    })
    .finally(() => { dailyQuestionsRequest = undefined; });
  return dailyQuestionsRequest;
}

export function getQuestionEnergy(progress = readTriviaProgress()) {
  return Math.max(0, DAILY_QUESTION_LIMIT - progress.servedQuestionIds.length);
}

export function getNextTriviaQuestion(questions = readCachedDailyTriviaQuestions() || []) {
  const progress = readTriviaProgress();
  if (progress.servedQuestionIds.length >= DAILY_QUESTION_LIMIT) return null;
  const unseen = questions.filter((question) => !progress.servedQuestionIds.includes(question.id));
  const question = unseen[Math.floor(Math.random() * unseen.length)];
  if (!question) return null;

  writeTriviaProgress({
    ...progress,
    seenQuestionIds: [...progress.seenQuestionIds, question.id],
    servedQuestionIds: [...progress.servedQuestionIds, question.id],
  });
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
    answeredTodayQuestionIds: [...progress.answeredTodayQuestionIds, questionId],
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