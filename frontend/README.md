# FreshFood Web Storefront & Admin Portal

Next.js 16 (App Router) and React 19 frontend for **FreshFood**, providing the customer shopping experience (`app/(shop)/`), authentication flows (`app/(auth)/`), and role-gated administrative back office (`app/admin/`).

## Setup & Commands

```bash
npm ci
cp .env.example .env.local   # set NEXT_PUBLIC_API_URL=http://localhost:4000
npm run dev                  # start development server on http://localhost:3000
```

## Production Build & Type Verification

```bash
npx tsc --noEmit --noUnusedLocals
npm run build
```

Rich HTML rendered on product and blog detail pages is sanitized through [`lib/sanitize-html.ts`](lib/sanitize-html.ts). See the [root README](../README.MD) for full-stack architecture and backend configuration.
