# MidMo Sneakers — Inventory & Sales

Private, internal-only inventory, meetup, prep, sales and reports app for the
MidMo Sneakers owner and partner(s). There is no public storefront.

Built with TanStack Start + Vite (Nitro server) and deployed on Vercel, with a
Neon Postgres database and optional Vercel Blob storage for product photos.

## What's inside

| Area | Files |
| --- | --- |
| Pages (Overview, Prep, Inventory, Sales, Meetups, Reports, Restock, Settings) | `src/routes/_authed/` |
| Screens and dialogs | `src/components/mgmt/`, `src/components/access/` |
| Server functions (all reads and writes, access checked on the server) | `src/lib/server-fns.js`, `src/lib/data-fns.js`, `src/lib/access-fns.js` |
| People, passwords, sessions, lockouts | `src/lib/access-*.js`, `src/lib/security.server.js` |
| Database | `src/lib/db.server.js`, `src/lib/entities.server.js` (one `records` table, created automatically) |
| Photo uploads | `src/lib/upload-fns.js` (Vercel Blob) |

## Access

- Everyone unlocks the app with their own numeric password (6+ numbers). The
  sign-in is kept in a secure HttpOnly cookie for 30 days; **Lock app** ends it.
- The **owner** manages people and settings, sees cost and profit, and can
  reverse or delete sales and delete products. A **partner** can run inventory,
  meetups, prep and sales; reports are shown only if the owner allows it.
- 5 wrong passwords (or setup keys) in 10 minutes locks that device's network
  address out for 15 minutes.
- First launch: the lock screen asks for the **setup key** (`ADMIN_SETUP_KEY`),
  then the owner picks a name and password.
- Forgotten owner password: on the lock screen tap **Owner forgot the
  password?**, enter the setup key and choose a new password. Everyone is signed out.
- **Transfer ownership:** Settings → People with access → tap the crown next to a person.

## Deploy on Vercel

1. Push this repository to GitHub and import it into Vercel. Build command `npm run build`.
2. **Storage → Neon → Create** and connect it to the project. This adds `DATABASE_URL`.
3. Optional: **Storage → Blob → Create** (access: Public) and connect it. This adds `BLOB_READ_WRITE_TOKEN` for product photos.
4. **Settings → Environment Variables:** add `ADMIN_SETUP_KEY` (a long private phrase).
5. Redeploy, open the site, enter the setup key and set up the owner.

See `.env.example` for every variable.

## Run locally

```bash
npm install
DATABASE_URL=postgres://user@localhost:5432/db ADMIN_SETUP_KEY=some-long-phrase npm run dev
```

Any Postgres works locally (it uses the standard `pg` driver); Neon URLs use
Neon's serverless driver. `npm run build && npm start` runs the production
build on port 3000.
