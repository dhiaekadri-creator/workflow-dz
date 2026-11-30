# WORKFLOW DZ

Mobile-first SaaS starter for organizational workflow management.

## Included in this first build
- Responsive web app shell and PWA manifest/service worker
- Organization registration (pending approval), login and JWT sessions
- PostgreSQL schema with organization-scoped records
- Dashboard counters
- Create/list correspondence
- Create/list tasks and update task status
- Employee directory view
- Mobile navigation and responsive layouts

## Important
This is the first working foundation, not yet a finished production SaaS. Document uploads, meeting workflows, employee invitations, Super Admin approval UI, billing, audit screens, multilingual UI, and production-grade storage/backup still need implementation. Do not use real confidential records until security review and deployment hardening are complete.

## Run locally
1. Create a PostgreSQL database.
2. Run `schema.sql` against it.
3. Copy `.env.example` to `.env`, set `DATABASE_URL` and a long random `JWT_SECRET`.
4. Run `npm install` then `npm start`.
5. Open the app on port 3000.

## Deploy from a phone
1. Create a GitHub repository and upload the contents of this folder.
2. Create a PostgreSQL database on your hosting provider.
3. Create a web service from the GitHub repository.
4. Build command: `npm install`; Start command: `npm start`.
5. Add environment variables `DATABASE_URL` and `JWT_SECRET`.
6. Run `schema.sql` once in your database SQL console.

## First administrator
The first organization registers through the public form and remains pending. A Super Admin provisioning/approval screen is not included in this milestone yet; activate the organization through a secure database/admin operation only after verifying the organization. Never expose a public admin password.
