# ABJUNA MOBIX — Full-Stack E-Commerce Platform

Official Brand Info:
- **Brand:** ABJUNA MOBIX
- **Instagram:** `@abjunamobix.official`
- **WhatsApp Business:** `+91 9957557127`

## Project Structure

- `public/index.html` — Complete luxury storefront, product gallery with zoom, smart cart, WhatsApp checkout, modular AI customer assistant drawer, and admin dashboard UI.
- `public/images/` — Optimized studio product photography (replace with your own real photography when uploading inventory).
- `server/index.js` — Express production server with API validation, rate limiting, RBAC admin endpoints, modular AI assistant endpoint, and SEO (`/sitemap.xml`, `/robots.txt`).
- `server/db/schema.sql` — Relational database schema (SQLite default, PostgreSQL-portable).
- `server/db/init.js` — Database initializer and clearly labeled demo seed script.
- `server/middleware/auth.js` — HTTP-only cookie JWT authentication and role-based access control.
- `server/middleware/security.js` — Helmet CSP, CORS allowlist, and rate limiters.
- `.env.example` — Environment variable template (never commit `.env`).

## Quick Start

1. **Install dependencies** (requires Node.js 18+):
   ```bash
   npm install
   ```
2. **Configure environment variables:**
   ```bash
   cp .env.example .env
   ```
   Generate a strong `JWT_SECRET` (`openssl rand -hex 64`) and set `ADMIN_BOOTSTRAP_EMAIL` and `ADMIN_BOOTSTRAP_PASSWORD` (minimum 12 characters).
3. **Initialize database:**
   ```bash
   npm run db:init
   ```
   After creating the initial admin account, remove `ADMIN_BOOTSTRAP_PASSWORD` from `.env`.
4. **Run the server:**
   ```bash
   npm run start
   ```
   Visit `http://localhost:4000`.

## Security Checklist & Remaining Risks

Implemented:
- Server-side secrets via `.env` (no keys exposed to frontend JS).
- Password hashing via `bcryptjs` (cost factor 12; you may swap in Argon2id on platforms with native build tools).
- HTTP-only, `SameSite=Strict`, `Secure` (in production) session cookies for admin JWT.
- RBAC guard (`superadmin`, `admin`, `staff`) on all `/api/admin/*` routes.
- Parameterized SQL queries throughout (prevents SQL injection).
- Input validation via `express-validator` on public and admin routes.
- Helmet CSP, CORS origin allowlist, `express-rate-limit` on API/auth/order endpoints.
- Strict MIME whitelist & random UUID filenames for image uploads.

Remaining items to verify before public launch:
- Provision **HTTPS / TLS** via reverse proxy (Nginx, Caddy, Cloudflare, or managed host).
- Configure automated encrypted **database backups**.
- Run `npm run security:audit` regularly and update dependencies.
- Never claim orders are confirmed automatically — business confirms manually on WhatsApp until WhatsApp Business API automation is provisioned.
- Review legal pages (Terms, Privacy Policy, Return/Shipping Policy) before accepting live payments.
- Payment gateway (`Razorpay`/`Stripe`) and external AI provider (`Gemini`/`OpenAI`) require valid server-side API credentials before enabling.
