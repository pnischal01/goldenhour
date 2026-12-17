# GoldenHour — Implementation Plan

> **Disclaimer:** GoldenHour is a technical simulation prototype and is **not** a real emergency medical dispatch service.

## Architecture Overview
- **Monorepo:** npm workspaces (`client`, `server`), pure JavaScript ES Modules (`"type": "module"`).
- **Server:** Node.js LTS, Express, Mongoose (with `mongodb-memory-server` replica set fallback when `MONGODB_URI` is empty), Zod validation, Socket.IO, Helmet, `express-rate-limit`, `cookie-parser`, `bcryptjs`, `jsonwebtoken`.
- **Client:** React 19 / 18, Vite, Tailwind CSS, React Router, Leaflet (`leaflet` + `react-leaflet` / OpenStreetMap tiles), Recharts.
- **Testing:** Vitest, Supertest, `mongodb-memory-server`, Socket.IO client, and Playwright / headless Chromium E2E test.

---

## Phase 0: Workspace & Foundation Setup
- [x] Initialize Git repository on `main` branch with `.gitignore` (ignoring `node_modules`, `.env`, `dist`, coverage, logs).
- [ ] Create root `package.json` with `workspaces: ["client", "server"]` and scripts: `dev`, `test`, `build`, `seed`.
- [ ] Create `.env.example` documenting all environment variables (`PORT`, `CLIENT_URL`, `MONGODB_URI`, `JWT_SECRET`, `COOKIE_SECURE`, `DEMO_PASSWORD`, etc.).
- [ ] Scaffold `server` workspace (`package.json`, `src/config/env.js`, `src/config/db.js` with `MongoMemoryReplSet` auto-fallback, `src/models/*` with 2dsphere indexes, `src/seed/seedData.js`).
- [ ] Scaffold `client` workspace (`package.json`, Vite, Tailwind CSS, React Router, base layout with persistent simulation banner).
- [ ] Commit Phase 0 foundation.

## Phase 1: Authentication, Security & Core API
- [ ] Implement `User` model (`email`, `passwordHash`, `name`, `role`, `phone`, `createdAt`) with roles: `requester`, `driver`, `hospital`, `admin`.
- [ ] Implement `src/middleware/auth.js` (JWT verification from `httpOnly`, `SameSite=Lax` cookie, `requireAuth`, `requireRole(...)`).
- [ ] Implement `src/middleware/errorHandler.js` and `src/middleware/validate.js` (Zod schema validation).
- [ ] Configure `helmet`, CORS with credentials, `cookie-parser`, and `express-rate-limit` on auth and SOS routes.
- [ ] Implement `/api/auth/register` (strictly forces `role: 'requester'`), `/api/auth/login`, `/api/auth/logout`, `/api/auth/me`.
- [ ] Build client Auth Context, `/login`, `/register`, and role-based protected routing.
- [ ] Write Phase 1 Vitest + Supertest tests: register, login, logout, me, role restriction, invalid inputs, unauthenticated access.
- [ ] Run tests & build; commit Phase 1.

## Phase 2: Atomic Dispatch & Expiry Engine
- [ ] Define `Ambulance`, `Hospital`, `Incident`, and `IncidentEvent` Mongoose schemas with `2dsphere` geospatial indexes.
- [ ] Implement strict state machine (`REQUESTED` -> `OFFERED` -> `ASSIGNED` -> `ARRIVED` -> `TRANSPORTING` -> `HANDED_OVER`, plus `CANCELLED` and `NO_AMBULANCE`) rejecting invalid transitions with `400`/`409`.
- [ ] Implement SOS creation (`POST /api/incidents`) with Zod validation, enforcing max 1 active incident per requester.
- [ ] Implement nearest-available ambulance search (`$nearSphere`) and atomic offer/lock inside Mongoose transactions / atomic `findOneAndUpdate` so one ambulance can never accept or hold two active incidents.
- [ ] Persist `offerExpiresAt` (`+20s`) in `incidents` + track `declinedAmbulanceIds` so offers survive server restarts; run a resilient expiry sweeper + startup recovery check that reassigns to the next nearest ambulance or marks `NO_AMBULANCE`.
- [ ] Implement driver actions: accept offer, decline offer (auto-reassign), update status (`ARRIVED`, `TRANSPORTING`, `HANDED_OVER`), and requester cancel.
- [ ] Build Requester SOS page & Driver Dispatch Console UI.
- [ ] Write Phase 2 tests: concurrent SOS requests racing for one ambulance, accept after 20s expiry, decline & timeout reassignment, no ambulance available, invalid transitions, duplicate active requester SOS.
- [ ] Run tests & build; commit Phase 2.

## Phase 3: Live Tracking & Driver Simulator
- [ ] Configure Socket.IO with cookie JWT authentication middleware on handshake.
- [ ] Implement room authorization (`incident:<id>`, `driver:<ambulanceId>`, `hospital:<hospitalId>`, `admin:dashboard`) denying unauthorized users/sockets.
- [ ] Implement state resync on socket connect/reconnect (`incident:sync` / `GET /api/incidents/:id`).
- [ ] Implement driver location update endpoint/socket event (`PATCH /api/ambulances/location` & `driver:location`) updating 2dsphere coordinates and broadcasting live ambulance marker + distance-based ETA estimate (labelled as an estimate) to authorized incident room.
- [ ] Build Driver Location Simulator (client/server smooth interpolation along route or stepped simulator with start/pause/speed controls) and Live Leaflet OpenStreetMap view for Requester & Driver.
- [ ] Write Phase 3 tests: unauthorized socket connection, unauthorized room join/incident access, location broadcast & reconnect resync.
- [ ] Run tests & build; commit Phase 3.

## Phase 4: Hospital Readiness, Ranking & Capacity Locking
- [ ] Implement hospital ranking endpoint (`GET /api/hospitals/ranked?lng=...&lat=...&emergencyType=...`) scoring by distance (`$geoNear`), free regular beds, free ICU beds, and matching specialty.
- [ ] Implement hospital request / assignment flow: driver/dispatch requests hospital, hospital accepts or declines (`POST /api/incidents/:id/hospital-request`, `POST /api/incidents/:id/hospital-respond`).
- [ ] Implement atomic bed reservation (`findOneAndUpdate` with `$gt: 0` guard / transaction) on accept and bed release/update (`PATCH /api/hospitals/:id/capacity`) preventing overbooking and negative counts.
- [ ] Build Hospital Readiness Dashboard (incoming requests, accept/decline, live bed & ICU capacity controls) and Hospital Selector in Driver/Requester view.
- [ ] Write Phase 4 tests: hospital ranking logic, accept/decline flow, concurrent hospital capacity race preventing overbooking.
- [ ] Run tests & build; commit Phase 4.

## Phase 5: Admin Analytics Dashboard
- [ ] Implement MongoDB aggregation pipelines (`GET /api/admin/analytics`) for:
  - Status distribution counts
  - Average & percentile dispatch/arrival/handover response times
  - Incident hotspot coordinates (`$geoNear` / binned coordinates)
  - All incidents paginated & filterable table
- [ ] Build Admin Dashboard UI with Recharts (status bar/pie chart, response time breakdown), Leaflet hotspot map, and incident audit log / event timeline.
- [ ] Write Phase 5 tests: admin-only access enforcement, aggregation accuracy on seeded & test incidents.
- [ ] Run tests & build; commit Phase 5.

## Phase 6: Polish, Security/Performance Review & Final Verification
- [ ] UI/UX polish: responsive layout, accessible ARIA labels, keyboard navigation, clear loading/empty/error states, prominent simulation disclaimer.
- [ ] Security & performance review: verify helmet headers, cookie flags, input validation, rate limiters, index coverage, N+1 avoidance, and socket cleanup. Fix any findings.
- [ ] Run full automated test suite (backend unit/integration + browser E2E test of the full flow: requester SOS -> driver accept -> simulate arrival -> hospital rank & accept -> transporting -> handed over -> admin dashboard check).
- [ ] Populate `README.md`, `TEST_REPORT.md` (with real command output), and `AI_USAGE.md` (with blank Code0 review section).
- [ ] Final build, test run, and Git commit.
