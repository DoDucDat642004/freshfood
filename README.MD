# FreshFood (`freshfood`) — Full-Stack Organic Grocery Platform & RAG Assistant

[![CI](https://github.com/DoDucDat642004/freshfood/workflows/CI/badge.svg)](https://github.com/DoDucDat642004/freshfood/blob/main/.github/workflows/ci.yml)

Full-stack e-commerce platform for fresh produce and organic groceries featuring a **NestJS 11 + MongoDB** transactional API (`backend/`), a **Next.js 16 (App Router) + React 19** storefront and admin dashboard (`frontend/`), and a **FastAPI + Gemini + FAISS** product RAG chatbot (`chatbot/`).

## Architecture & Key Capabilities

```text
FreshFood/
├── backend/                  # NestJS 11 REST API (Mongoose 9, JWT, RBAC, SePay, Nodemailer)
│   └── src/
│       ├── auth/             # JWT access/refresh auth, verified Google OAuth, password reset
│       ├── guards/           # Fail-closed AuthenticationGuard & permission-based AuthorizationGuard
│       ├── orders/           # Replica-set transactional checkout, x-idempotency-key, order state machine
│       ├── inventory/        # Transactional stock deduction & return audit logs
│       ├── coupons/          # Transactional usage-limit enforcement & minimum-order validation
│       ├── upload/           # Authenticated raster upload with magic-byte verification (<= 5 MiB)
│       ├── webhook/          # Timing-safe SePay payment webhook with duplicate-key idempotency
│       └── common/           # Recursive secret-redacting AuditInterceptor & regex-safe search helpers
├── frontend/                 # Next.js 16 + React 19 + Tailwind CSS v4 storefront & admin portal
│   ├── app/(shop)/           # Product catalog, rich-HTML sanitized product/blog pages, cart, checkout
│   ├── app/(auth)/           # Login, signup, Google OAuth, password recovery
│   └── app/admin/            # Role-gated inventory, order, coupon, supplier, and analytics management
├── chatbot/                  # FastAPI + Google Gemini + SentenceTransformers/FAISS assistant
│   ├── gemini.py             # RAG indexer & chat API (UTF-8 JSON document cache + FAISS vector index)
│   └── Dockerfile            # Containerized chatbot runtime
└── database(AI_generated)/   # Sample JSON seed collections (categories, products, users, coupons)
```

- **Transactional & Idempotent Checkout**: Executes stock deductions, inventory logs, coupon claims, order creation, and single-transition cancellations inside a multi-document MongoDB transaction (requires a MongoDB replica set or Atlas; standalone deployments fail closed with HTTP `503`), backed by `x-idempotency-key` replay protection.
- **Defense-in-Depth Security**: Permission-checked RBAC across admin endpoints, owner-scoped order lookups (IDOR protection), single-transition cancellation guards, magic-byte validated image uploads, sanitized rich HTML (`frontend/lib/sanitize-html.ts`), and recursive credential redaction in `audit_logs`.

## Environment Configuration

### 1. Backend (`backend/.env` — copy from `backend/.env.example`)

| Variable | Example / Default | Description |
| --- | --- | --- |
| `BACKEND_PORT` | `4000` | NestJS HTTP listen port |
| `BACKEND_URL` | `http://localhost:4000` | Public base URL used for uploaded asset links |
| `FRONTEND_URL` | `http://localhost:3000` | Allowed CORS origin for the Next.js web client |
| `MONGO_URI` | `mongodb://localhost:27017/freshfood?replicaSet=rs0` | MongoDB connection URI (replica set or Atlas required for order & stock writes) |
| `JWT_SECRET` | *(required)* | Strong random signing secret (fail-closed if unset) |
| `GOOGLE_CLIENT_ID` | *(optional)* | Google OAuth 2.0 Web Client ID for verified ID-token sign-in |
| `MAIL_USER` / `MAIL_PASS` | *(optional)* | SMTP sender address and 16-character Gmail App Password |
| `SEPAY_API_KEY` | *(required for webhooks)* | Shared secret verified via `crypto.timingSafeEqual` on `POST /webhook/sepay` |

### 2. Frontend (`frontend/.env.local` — copy from `frontend/.env.example`)

| Variable | Example / Default | Description |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | `http://localhost:4000` | Base URL of the FreshFood NestJS backend |

### 3. Chatbot (`chatbot/.env` — copy from `chatbot/.env.example`)

| Variable | Example / Default | Description |
| --- | --- | --- |
| `GEMINI_API_KEY` | *(required for live LLM)* | Google Gemini API key used by `chatbot/gemini.py` |

## Local Development

1. **Seed Sample Data (Optional)**: Import the JSON collections under `database(AI_generated)/` into your local MongoDB database using `mongoimport` or MongoDB Compass.
2. **Start the Backend API**:
   ```bash
   cd backend
   npm ci
   cp .env.example .env   # set a strong JWT_SECRET and MONGO_URI
   npm run start:dev
   ```
3. **Start the Frontend App**:
   ```bash
   cd frontend
   npm ci
   cp .env.example .env.local
   npm run dev
   ```
4. **Start the RAG Chatbot (Optional)**:
   ```bash
   cd chatbot
   python3 -m venv .venv
   source .venv/bin/activate
   pip install -r requirements.txt
   export GEMINI_API_KEY="your-gemini-api-key"
   uvicorn gemini:app --host 127.0.0.1 --port 8000 --reload
   ```

## Build & Automated Verification

```bash
# Backend: TypeScript check, production build, 59-test Jest suite (16/16 suites, 86.59% stmt / 87.76% line coverage >= 65% gate), and MongoDB 7 replica-set integration checks (2/2)
cd backend && npx tsc --noEmit --noUnusedLocals && npm run build && npm run test:cov -- --runInBand
bash test/run-mongo-integration.sh   # requires local mongod or Docker

# Frontend: TypeScript check and Next.js production build
cd ../frontend && npx tsc --noEmit && npm run build

# Chatbot: Offline security & UTF-8 JSON cache regression test
cd ..
# Use Python 3.11 in a virtual environment
python -m pip install -r chatbot/requirements.txt
python -m unittest discover -s chatbot -v
```

All checks are enforced in [`.github/workflows/ci.yml`](.github/workflows/ci.yml); `npm audit --omit=dev` reports **0** production vulnerabilities across both `backend/` and `frontend/`.
