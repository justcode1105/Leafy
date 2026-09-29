import { useCallback, useEffect, useState } from 'react';
import '../styles/TriviaScreen.css';
import { t } from '../../i18n';
import { TriviaLeaderboardAPI } from '../../services/api.service';
import { readGoogleAuthState } from '../../services/googleAuthService';
import {
  DAILY_QUESTION_LIMIT,
  ensureDailyTriviaQuestions,
  getQuestionEnergy,
  getNextTriviaQuestion,
  readCachedDailyTriviaQuestions,
  readTriviaProgress,
  recordTriviaAnswer,
  removePendingTriviaAnswer,
} from '../../services/triviaProgress';

export default function TriviaScreen({ setCurrentScreen, language = 'en' }) {
  const [progress, setProgress] = useState(readTriviaProgress);
  const [questions, setQuestions] = useState(readCachedDailyTriviaQuestions);
  const [currentQuestion, setCurrentQuestion] = useState(null);
  const [questionsLoading, setQuestionsLoading] = useState(true);
  const [questionsUnavailable, setQuestionsUnavailable] = useState(false);
  const [selectedAnswer, setSelectedAnswer] = useState(null);
  const [isCorrect, setIsCorrect] = useState(null);
  const [answerCounted, setAnswerCounted] = useState(false);
  const [syncNotice, setSyncNotice] = useState('');
  const [online, setOnline] = useState(typeof navigator === 'undefined' || navigator.onLine);
  const auth = readGoogleAuthState();
  const canSync = Boolean(auth.user && (auth.accessToken || auth.refreshToken));
  const accountId = auth.user?.email?.toLowerCase() || '';
  const questionEnergy = getQuestionEnergy(progress);
  const energyPercent = (questionEnergy / DAILY_QUESTION_LIMIT) * 100;

  useEffect(() => {
    let cancelled = false;
    ensureDailyTriviaQuestions().then((dailyQuestions) => {
      if (cancelled) return;
      setQuestions(dailyQuestions);
      setQuestionsUnavailable(!dailyQuestions);
      setCurrentQuestion(dailyQuestions ? getNextTriviaQuestion(dailyQuestions) : null);
      setProgress(readTriviaProgress());
      setQuestionsLoading(false);
    });
    return () => { cancelled = true; };
  }, []);

  const handleRetryQuestions = async () => {
    setQuestionsLoading(true);
    setQuestionsUnavailable(false);
    const dailyQuestions = await ensureDailyTriviaQuestions();
    setQuestions(dailyQuestions);
    setQuestionsUnavailable(!dailyQuestions);
    setCurrentQuestion(dailyQuestions ? getNextTriviaQuestion(dailyQuestions) : null);
    setProgress(readTriviaProgress());
    setQuestionsLoading(false);
  };

  const syncPendingAnswers = useCallback(async () => {
    if (!canSync || !navigator.onLine) return;
    const pending = readTriviaProgress().pendingAnswers;
    for (const answer of pending) {
      if (answer.accountId && answer.accountId !== accountId) continue;
      if (answer.weekId !== readTriviaProgress().weekId) {
        removePendingTriviaAnswer(answer.questionId, answer.weekId);
        continue;
      }
      try {
        await TriviaLeaderboardAPI.submitAnswer({ questionId: answer.questionId, selectedOption: answer.selectedOption });
        setProgress(removePendingTriviaAnswer(answer.questionId, answer.weekId));
        setSyncNotice('');
      } catch (error) {
        setSyncNotice('Your points are saved on this device and will sync when you reconnect.');
        break;
      }
    }
  }, [accountId, canSync]);

  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      void syncPendingAnswers();
    };
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    if (canSync) void syncPendingAnswers();
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [canSync, syncPendingAnswers]);

  const handleOptionClick = async (option) => {
    if (selectedAnswer !== null || !currentQuestion) return;
    const correct = option === currentQuestion.answer;
    setSelectedAnswer(option);
    setIsCorrect(correct);

    const result = recordTriviaAnswer(currentQuestion.id, option, correct, canSync, accountId);
    setProgress(result.progress);
    setAnswerCounted(result.awardedPoint);
    if (!canSync || !navigator.onLine) return;

    try {
      await TriviaLeaderboardAPI.submitAnswer({ questionId: currentQuestion.id, selectedOption: option });
      setProgress(removePendingTriviaAnswer(currentQuestion.id, result.progress.weekId));
      setSyncNotice('');
    } catch (error) {
      setSyncNotice('Your points are saved on this device and will sync when you reconnect.');
    }
  };

  const handleNext = () => {
    setCurrentQuestion(getNextTriviaQuestion(questions || undefined));
    setProgress(readTriviaProgress());
    setSelectedAnswer(null);
    setIsCorrect(null);
    setAnswerCounted(false);
  };

  return (
    <main className="trivia-page">
      <button className="trivia-home-button" onClick={() => setCurrentScreen('main')}>
      {t('home', language)}
      </button>

      <header className="trivia-header">
        <div>
          <h1>{t('flora_trivia', language)}</h1>
        </div>
        <div className="trivia-score-card" aria-live="polite">
          <span>This week</span><strong>{progress.points}</strong><small>points</small>
        </div>
        <div className="trivia-energy-panel" aria-live="polite" aria-label={`Question energy: ${questionEnergy} of ${DAILY_QUESTION_LIMIT} remaining`}>
          <div className="trivia-energy-copy"><span>Question energy</span><strong>{questionEnergy}<small> / {DAILY_QUESTION_LIMIT}</small></strong></div>
          <div className={`trivia-battery${energyPercent <= 25 ? ' is-low' : ''}`} role="img" aria-label={`${energyPercent}% battery`}>
            <div className="trivia-battery-fill" style={{ width: `${energyPercent}%` }} />
          </div>
          <small className="trivia-energy-caption">remaining today</small>
        </div>
      </header>

      <section className="trivia-question-card" aria-labelledby="trivia-question">
        <div className="trivia-question-meta">
          <span>Question</span><span>{progress.answeredTodayQuestionIds.length} answered today</span>
        </div>
        {questionsLoading ? (
          <h2 id="trivia-question">Preparing today’s AI trivia…</h2>
        ) : questionsUnavailable ? (
          <div className="trivia-daily-complete" role="status">
            <h2 id="trivia-question">Today’s questions are not available yet.</h2>
            <p>The shared daily questions are published by Leafy’s server. Please try again shortly.</p>
            <button className="trivia-next-button" type="button" onClick={() => void handleRetryQuestions()}>Check again</button>
          </div>
        ) : currentQuestion ? (
          <>
            <h2 id="trivia-question">{currentQuestion.question}</h2>
            <div className="trivia-options">
              {currentQuestion.options.map((option, index) => {
            const isAnswer = option === currentQuestion.answer;
            const resultClass = selectedAnswer === null ? '' : isAnswer ? ' is-correct' : option === selectedAnswer ? ' is-incorrect' : '';
            return (
              <button
                key={option}
                className={`trivia-option${resultClass}`}
                onClick={() => void handleOptionClick(option)}
                disabled={selectedAnswer !== null}
                aria-pressed={option === selectedAnswer}
              >
                <span className="trivia-option-marker" aria-hidden="true">{String.fromCharCode(65 + index)}</span>
                {option}
              </button>
            );
              })}
            </div>

            {selectedAnswer !== null && (
              <div className={`trivia-feedback ${isCorrect ? 'is-correct' : 'is-incorrect'}`} role="status">
                <p>{isCorrect ? t('correct', language) : `${t('incorrect', language)} ${currentQuestion.answer}`}</p>
                {isCorrect && !answerCounted && <small>This question was already scored this week.</small>}
                <button className="trivia-next-button" onClick={handleNext}>{t('next_question', language)}</button>
              </div>
            )}
          </>
        ) : (
          <div className="trivia-daily-complete" role="status">
            <h2 id="trivia-question">You’ve used today’s question energy.</h2>
            <p>Come back tomorrow for 20 new AI-generated questions.</p>
          </div>
        )}
      </section>

      <button className="trivia-league-link" onClick={() => setCurrentScreen('trivia_leaderboard')}>
        <span className="trivia-league-icon" aria-hidden="true">🏆</span>
        <span><strong>Weekly league</strong><small>View league standings and promotion zone</small></span>
      </button>

      {(syncNotice || !online) && <p className="trivia-sync-note" role="status">{syncNotice || 'Offline · your score is saved on this device.'}</p>}
    </main>
  );
}
