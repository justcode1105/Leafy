# Daily shared trivia publishing

Trivia uses one shared set per UTC calendar day. The `GET /api/trivia/questions` route serves the Firestore-published AI bank when present; otherwise it immediately serves the same deterministic set of 20 verified fallback questions to every user. It also serves that fallback if Firestore is temporarily unreachable, so daily play does not depend on the cron job or Gemini being available. Browser caches are day-scoped; clients do not call Gemini and cannot trigger generation. Fallback answers remain valid if the AI bank is published later that day.

## Deploy the daily job

Create a Render Cron Job from the `backend2` directory/repository root configuration:

- Schedule: `0 0 * * *` (00:00 UTC every day)
- Command: `npm run trivia:daily`
- Environment: copy the backend service's `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY`; add `GEMINI_API_KEY` and `GEMINI_MODEL`.

The job claims a Firestore day document before generating, so retries or overlapping runs do not issue a second AI request for a published day. If Gemini fails, it publishes the existing verified fallback set for continuity. The daily question endpoint remains usable if this job is delayed or unavailable. Once published, Firebase Cloud Messaging sends a push to registered devices. A failed push can be retried by rerunning the job without regenerating the bank.

## Enable browser push

In Firebase Console, enable Cloud Messaging and create a Web Push certificate key. Set `VITE_FIREBASE_VAPID_KEY` in the frontend build environment. Existing Firebase client settings must also be available as `VITE_*` environment variables. Users opt in from the trivia screen; browsers must be allowed to receive notifications. Users who do not opt in still receive the in-app announcement when the app next fetches that day's shared bank.

The daily bank and push-token records use Firestore collections `triviaDailyQuestions` and `triviaPushTokens` respectively. Keep Gemini and Firebase Admin credentials server-side only.
