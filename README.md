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

The repository also contains the original model projects under
`backend/Herbalist/`, `backend/Herbify/`, and
`backend/Herbify-Application-Server/`. They are useful model and dataset
resources, but are not required for the main Leafy development workflow.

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
pip install fastapi uvicorn python-dotenv google-generativeai httpx requests pillow python-multipart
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
| `backend/.env.example`  | FastAPI service | `GEMINI_API_KEY`, `PLANTNET_API_KEY`, optional plant APIs and price sources |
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

- FastAPI stores garden and profile data in memory, so those values reset when
  the process restarts.
- The FastAPI service uses the bundled `backend/Herbalist/medicinal.csv` data
  by default.
- Live plant enrichment is optional through `TREFLE_API_KEY` and
  `PERENUAL_API_KEY`.
- Price results are only returned from configured public retailer pages. Set
  `PRICE_SOURCES_JSON` or the retailer URL variables in `backend/.env`.
- The Node analysis endpoints requiring history or profile data expect a
  Firebase bearer token.

## Project Layout

```text
Leafy/
├── frontend/                         React/Vite PWA
├── backend/                          FastAPI API and bundled herb data
├── backend2/                         Node analysis/history API
├── docs/                             Project documentation
└── backend/Herbify*/                 Model and legacy application resources
```

## Safety

Leafy provides identification and gardening information, not medical
diagnosis. Verify plant identity and consult a qualified professional before
using any herb medicinally.
