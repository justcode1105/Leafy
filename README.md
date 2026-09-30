# Leafy

Leafy is a herb identification and gardening application for Southern African
growers. It combines a React progressive web app with two optional API
services:

- **Frontend** (`frontend/`): React and Vite user interface, Firebase client
  authentication, garden management, weather, prices, and offline support.
- **FastAPI service** (`backend/`): herb search and details, garden and weather
  endpoints, AI chat, image identification, and price scraping.
- **Node service** (`backend2/`): authenticated analysis history plus the
  Roboflow and Gemini-powered identification flow.

## Requirements

- Node.js 20 or newer and npm
- Python 3.10 or newer for the FastAPI service
- API credentials for the providers you intend to use
- A Firebase web app for frontend sign-in and a Firebase Admin service account
  for the Node service

## Quick Start

### 1. Configure the services

Copy the templates next to the service that will use them:

```bash
cp frontend/.env.example frontend/.env.local
cp backend/.env.example backend/.env
cp backend2/.env.example backend2/.env
```

Fill in the provider credentials. Never commit `.env`, `.env.local`, or any
other file containing real secrets.

### 2. Start the FastAPI service

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

The API is available at `http://localhost:8000`; interactive documentation is
at `http://localhost:8000/docs`.

### 3. Start the Node service

In a second terminal:

```bash
cd backend2
npm install
npm start
```

The Node API listens on `http://localhost:5000` by default.

### 4. Start the frontend

In a third terminal:

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5174`. The frontend defaults to FastAPI at port 8000
and the Node service at port 5000 during local development. Override those
addresses with `VITE_FASTAPI_API_URL` and `VITE_NODE_API_URL` when needed.

## Environment Files

| File                    | Used by         | Important variables                                                         |
| ----------------------- | --------------- | --------------------------------------------------------------------------- |
| `frontend/.env.example` | Vite frontend   | `VITE_*` Firebase settings and API URLs                                     |
| `backend/.env.example`  | FastAPI service | `GEMINI_API_KEY`, `PLANTNET_API_KEY`, optional plant APIs, price sources, and `GARDEN_DB_PATH` |
| `backend2/.env.example` | Node service    | Roboflow, Gemini, Firebase Admin, and `PORT`                                |

Only variables beginning with `VITE_` are exposed to browser code. Firebase
web configuration values are designed for client use, but Firebase Admin
credentials and provider API keys must remain server-side.

## Useful Commands

```bash
# Frontend production build
cd frontend && npm run build

# Frontend preview of the production build
cd frontend && npm run preview

# Node service
cd backend2 && npm start
```

## API Notes

- **Garden and profile sync require a signed-in user.** The `/garden` and
  `/user/profile` endpoints scope stored data to the caller's Google account.
  Unauthenticated requests are rejected with `401`. Guest and exploration-trial
  users keep their data locally on the device and do not sync.
- Garden and profile data is stored in a SQLite file (`backend/leafy.db` by
  default, override with `GARDEN_DB_PATH`), so it survives a restart or
  redeploy. SQLite is an embedded library, not a service, so this needs no
  database server, no network access, and no credentials. The trade-off is that
  the file is per-host: running several API instances would need a shared
  volume. The data is still partitioned per account, so one user can never read
  or overwrite another's garden.
- Garden search combines curated African and Western herb profiles with the
  global iNaturalist plant taxonomy API; the PWA keeps an offline subset.
  Remote taxonomy records do not claim unverified medicinal or growing
  properties. Open-Meteo weather requests fall back to MET Norway.
- Price results are only returned from configured public retailer pages. Set
  `PRICE_SOURCES_JSON` or the retailer URL variables in `backend/.env`.
- The Node analysis endpoints requiring history or profile data expect a
  Firebase bearer token.
- Both services rate-limit their endpoints. The Node service throttles
  identification and analysis; the FastAPI service applies tighter limits to
  admin login, chat, and identification. Expect `429` with a `Retry-After`
  header when a budget is exhausted.
- Uploads are capped at 10 MB in both services.
- CORS uses a strict allowlist. `FRONTEND_URL` sets the primary frontend, and
  `ALLOWED_ORIGINS` adds staging or preview origins as a comma-separated list.
- Daily trivia is generated once by the backend cron job and shared from
  Firestore. Configure its Render schedule, server-side `GEMINI_API_KEY`, and
  frontend Firebase Web Push key as described in [backend2/DAILY_TRIVIA.md](backend2/DAILY_TRIVIA.md).

## Tests and Checks

```bash
# FastAPI service
cd backend && python -m pytest

# Node service
cd backend2 && npm test

# Frontend
cd frontend && npm test
cd frontend && npm run lint
cd frontend && npm run build
```

GitHub Actions runs all of the above on every push and pull request to `main`
(see `.github/workflows/ci.yml`).

## Project Layout

```text
Leafy/
├── .github/workflows/ci.yml    CI for all three services
├── frontend/                    React/Vite PWA
├── backend/                     FastAPI API
├── backend2/                    Node analysis/history API
├── shared/                      Data shared between services
└── docs/                        Project documentation
```

## Safety

Leafy provides identification and gardening information, not medical
diagnosis. Verify plant identity and consult a qualified professional before
using any herb medicinally.
