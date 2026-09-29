import { getMessaging, getToken, isSupported, onMessage } from 'firebase/messaging';
import { firebaseApp } from '../firebase';
import { TriviaLeaderboardAPI } from './api.service';
import { ensureDailyTriviaQuestions } from './triviaProgress';

const TOKEN_KEY = 'leafy_trivia_push_token';
let messageSubscription;

function getPublicFirebaseConfig() {
  return {
    apiKey: import.meta.env.VITE_API_KEY,
    authDomain: import.meta.env.VITE_AUTH_DOMAIN,
    projectId: import.meta.env.VITE_PROJECT_ID,
    storageBucket: import.meta.env.VITE_STORAGE_BUCKET,
    messagingSenderId: import.meta.env.VITE_MESSAGING_SENDER_ID,
    appId: import.meta.env.VITE_APP_ID,
  };
}

async function getTriviaMessagingRegistration() {
  if (!firebaseApp || !('serviceWorker' in navigator) || !(await isSupported())) return null;
  const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY;
  const firebaseConfig = getPublicFirebaseConfig();
  if (!vapidKey || Object.values(firebaseConfig).some((value) => !value)) return null;

  const workerUrl = new URL('/trivia-push/firebase-messaging-sw.js', window.location.origin);
  for (const [key, value] of Object.entries(firebaseConfig)) workerUrl.searchParams.set(key, value);
  const registration = await navigator.serviceWorker.register(workerUrl, { scope: '/trivia-push/' });
  const messaging = getMessaging(firebaseApp);
  return { messaging, registration, vapidKey };
}

async function registerBrowserForTriviaPush() {
  const setup = await getTriviaMessagingRegistration();
  if (!setup) return null;
  const token = await getToken(setup.messaging, {
    vapidKey: setup.vapidKey,
    serviceWorkerRegistration: setup.registration,
  });
  if (!token) return null;
  await TriviaLeaderboardAPI.registerPushToken(token);
  localStorage.setItem(TOKEN_KEY, token);
  return token;
}

export async function enableDailyTriviaNotifications() {
  if (!('Notification' in window)) throw new Error('This browser does not support notifications.');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Notification permission was not granted.');
  const token = await registerBrowserForTriviaPush();
  if (!token) throw new Error('Push notifications are not configured for this app yet.');
  return true;
}

export async function syncDailyTriviaNotificationRegistration() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    await registerBrowserForTriviaPush();
  } catch (error) {
    console.warn('Could not sync daily trivia notification registration:', error);
  }
}

export function listenForDailyTriviaNotifications() {
  if (messageSubscription) return messageSubscription;
  let stopped = false;
  const unsubscribe = { current: null };

  getTriviaMessagingRegistration().then((setup) => {
    if (stopped || !setup) return;
    syncDailyTriviaNotificationRegistration();
    unsubscribe.current = onMessage(setup.messaging, async (payload) => {
      if (payload.data?.type !== 'daily-trivia') return;
      const questions = await ensureDailyTriviaQuestions();
      if (!questions) return;
      if (Notification.permission === 'granted') {
        new Notification(payload.notification?.title || 'New Leafy trivia questions', {
          body: payload.notification?.body || '20 new questions are ready for today.',
          icon: '/icon-192.png',
          tag: `leafy-trivia-${payload.data.dayId}`,
        });
      }
      window.dispatchEvent(new CustomEvent('leafy-trivia-daily-available', {
        detail: { dayId: payload.data.dayId },
      }));
    });
  }).catch((error) => console.warn('Could not start trivia push listener:', error));

  messageSubscription = () => {
    stopped = true;
    unsubscribe.current?.();
    messageSubscription = undefined;
  };
  return messageSubscription;
}
