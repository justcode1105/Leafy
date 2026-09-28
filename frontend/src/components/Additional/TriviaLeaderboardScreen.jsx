import { useCallback, useEffect, useState } from 'react';
import '../styles/TriviaScreen.css';
import { TriviaLeaderboardAPI } from '../../services/api.service';
import { readGoogleAuthState } from '../../services/googleAuthService';
import {
  cacheTriviaLeaderboard,
  readCachedTriviaLeaderboard,
  readTriviaProgress,
  removePendingTriviaAnswer,
} from '../../services/triviaProgress';

const LEAGUES = [
  { id: 'seedling', name: 'Seedling', mark: '🌱' },
  { id: 'sprout', name: 'Sprout', mark: '🌿' },
  { id: 'bloom', name: 'Bloom', mark: '🌼' },
  { id: 'canopy', name: 'Canopy', mark: '🌳' },
  { id: 'evergreen', name: 'Evergreen', mark: '🌟' },
];

function getNextMondayUTC() {
  const nextMonday = new Date();
  nextMonday.setUTCHours(0, 0, 0, 0);
  const daysUntilMonday = ((8 - nextMonday.getUTCDay()) % 7) || 7;
  nextMonday.setUTCDate(nextMonday.getUTCDate() + daysUntilMonday);
  return nextMonday;
}

export default function TriviaLeaderboardScreen({ setCurrentScreen }) {
  const auth = readGoogleAuthState();
  const canSync = Boolean(auth.user && (auth.accessToken || auth.refreshToken));
  const accountId = auth.user?.email?.toLowerCase() || '';
  const localProgress = readTriviaProgress();
  const [leaderboard, setLeaderboard] = useState(readCachedTriviaLeaderboard);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [online, setOnline] = useState(typeof navigator === 'undefined' || navigator.onLine);
  const [countdown, setCountdown] = useState('');

  const refresh = useCallback(async () => {
    if (!canSync || !navigator.onLine) return;
    setLoading(true);
    try {
      const result = await TriviaLeaderboardAPI.get();
      cacheTriviaLeaderboard(result);
      setLeaderboard(result);
      setError('');
    } catch (requestError) {
      setLeaderboard((saved) => saved || readCachedTriviaLeaderboard());
      setError(requestError.message || 'Could not load the weekly league standings.');
    } finally {
      setLoading(false);
    }
  }, [canSync]);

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
        await TriviaLeaderboardAPI.submitAnswer({
          questionId: answer.questionId,
          selectedOption: answer.selectedOption,
        });
        removePendingTriviaAnswer(answer.questionId, answer.weekId);
      } catch (requestError) {
        setError(requestError.message || 'Some answers are waiting to sync.');
        break;
      }
    }
    await refresh();
  }, [accountId, canSync, refresh]);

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

  useEffect(() => {
    const updateCountdown = () => {
      const remaining = Math.max(0, getNextMondayUTC().getTime() - Date.now());
      const days = Math.floor(remaining / 86400000);
      const hours = Math.floor((remaining % 86400000) / 3600000);
      const minutes = Math.floor((remaining % 3600000) / 60000);
      setCountdown(`${days}d ${hours}h ${minutes}m`);
    };
    updateCountdown();
    const timer = window.setInterval(updateCountdown, 60000);
    return () => window.clearInterval(timer);
  }, []);

  const currentLeague = leaderboard?.league || LEAGUES[0];
  const entries = canSync
    ? leaderboard?.entries || []
    : [{ rank: 1, name: auth.username || 'Leafy Explorer', points: localProgress.points, isCurrentUser: true }];
  const daysRemaining = Number.parseInt(countdown, 10) || 0;
  const shareLeaderboard = async () => {
    const shareData = {
      title: `${currentLeague.name} League ranking`,
      text: `I'm competing in the Leafy ${currentLeague.name} League this week. Join the trivia challenge!`,
      url: window.location.origin,
    };
    try {
      if (navigator.share) await navigator.share(shareData);
      else if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(`${shareData.text} ${shareData.url}`);
    } catch (shareError) {
      if (shareError.name !== 'AbortError') setError('Could not share the leaderboard.');
    }
  };

  return (
    <main className="league-page">
      <section className="ranking-card">
        <header className="ranking-header">
          <div>
            <h1>Ranking</h1>
            <p>{currentLeague.name} League · {daysRemaining} {daysRemaining === 1 ? 'day' : 'days'} left</p>
          </div>
          <button type="button" className="ranking-share" onClick={() => void shareLeaderboard()} aria-label="Share leaderboard" title="Share leaderboard">
            <span aria-hidden="true">↗</span>
          </button>
        </header>

        {error && <p className="league-message" role="status">{online ? error : 'Offline · showing saved standings.'}</p>}
        <div className="ranking-board" aria-label={`${currentLeague.name} League standings`} aria-live="polite">
          <div className="ranking-ribbon" aria-hidden="true" />
          <div className="ranking-table-head" aria-hidden="true">
            <span>Rank</span><span>Explorer</span><span>Points</span>
          </div>
          {entries.length ? entries.map((entry) => {
            const rank = Number(entry.rank) || 0;
            const avatarPalette = ['#16a7dc', '#c979e8', '#ffb938', '#69bd45', '#f27873', '#7b8de0'];
            const colorIndex = (entry.name || 'Leafy').split('').reduce((sum, char) => sum + char.charCodeAt(0), 0) % avatarPalette.length;
            const initial = (entry.name || 'L').trim().charAt(0).toUpperCase() || 'L';
            return (
              <div className={`ranking-row${rank === 1 ? ' is-leader' : ''}${entry.isCurrentUser ? ' is-you' : ''}`} key={`${entry.rank}-${entry.name}`}>
                <span className={`ranking-number${rank <= 3 ? ` rank-${rank}` : ''}`} aria-label={`Rank ${rank}`}>
                  {rank <= 3 ? ['🥇', '🥈', '🥉'][rank - 1] : rank}
                </span>
                <span className="ranking-name">{entry.name}{entry.isCurrentUser && <small>YOU</small>}</span>
                <strong className="ranking-points">{Number(entry.points || 0).toLocaleString()} <small>XP</small>{rank === 1 && <span className="ranking-gold-medal" aria-label="Top rank">🏅</span>}</strong>
              </div>
            );
          }) : (
            <div className="ranking-empty">
              {loading ? 'Loading your league…' : error ? 'Standings unavailable. Try refreshing.' : 'No scores yet. Play trivia to join this league!'}
            </div>
          )}
        </div>
        {!canSync && <p className="ranking-sync-note">Your score is saved here. Sign in with Google to sync rankings across devices.</p>}

        <footer className="ranking-actions">
          <button type="button" className="ranking-exit" onClick={() => setCurrentScreen('trivia')}>Exit</button>
          <button type="button" className="ranking-continue" onClick={() => setCurrentScreen('trivia')}>Continue</button>
        </footer>
        <p className="ranking-footer-note">Top 10 promote · Bottom 5 demote · {leaderboard?.weekId || 'Weekly league'}</p>
      </section>
    </main>
  );
}