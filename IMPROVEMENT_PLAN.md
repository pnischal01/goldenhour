# GoldenHour — Improvement Plan (`improvements` branch)

## Real Baseline (Recorded Before Feature Additions)

### 1. Initial Test, Build & E2E Baseline (from `main` @ `4074b94`)
- `npm test`: **PASSED** — 23/23 server tests (`auth.test.js`, `dispatch.test.js`, `realtime.test.js`, `hospitals.test.js`, `admin.test.js`), 1/1 client test (`App.test.jsx`).
- `npm run build`: **PASSED** — Vite production build succeeded with Rollup manual chunks.
- `npm run test:e2e`: **PASSED** — Headless Chrome E2E flow passed end-to-end (landing page + light/dark toggle + Vizag SOS &rarr; Driver Accept &rarr; GPS Simulator &rarr; Hospital ICU Reserve &rarr; Handover &rarr; Admin Analytics).

### 2. Security Audit (`npm audit`) Baseline & Remediation
- **Initial `npm audit`**: **10 vulnerabilities** (2 moderate, 2 high, 6 critical) across `mongodb` (via `mongoose` & `mongodb-memory-server`), `react-router-dom`/`react-router`, `tinypool`/`@vitest/mocker` (via `vitest`), and `zod`.
- **Remediation (without `--force`)**: Updated `package.json` dependency ranges to patched stable releases (`mongoose@^9.13.6`, `mongodb-memory-server@^12.0.0`, `zod@^4.6.7`, `react-router-dom@^7.18.8`, `vitest@^5.1.2`), added Zod v4 `.issues` compatibility in [errorHandler.js](file:///c:/Users/potla/Desktop/emergency_ambulance%20dispatch/server/src/middleware/errorHandler.js), and replaced deprecated Mongoose `{ new: true }` with `{ returnDocument: 'after' }`.
- **Post-update `npm audit`**: **0 vulnerabilities**.
- **Post-update Baseline Verification**: `npm test`, `npm run build`, and `npm run test:e2e` all **PASSED**.

---

## Improvement Phases

### Phase 1: Hospital Pre-Alert & Automatic Reassignment
- On ambulance assignment (`acceptOffer`), automatically rank suitable hospitals and request the best-ranked ready hospital (`hospitalStatus: 'REQUESTED'`, `hospitalOfferExpiresAt = now + hospitalOfferTimeoutMs`) stored in MongoDB.
- Sweeper (`processExpiredHospitalRequests`) runs on startup and every second; on hospital decline or timeout, add to `declinedHospitalIds` and try the next best suitable hospital.
- Prevent duplicate pending requests or duplicate bed reservations (`hospitalStatus !== 'ACCEPTED'` and atomic `$gt: 0` bed locks); release reserved beds on incident cancellation (`CANCELLED`).
- Allow driver override (`POST /api/incidents/:id/hospital-request` with explicit hospital choice, cancelling any pending pre-alert if needed) and handle `"NO_HOSPITAL"` (`hospitalStatus: 'NO_HOSPITAL'`) cleanly.
- Tests: auto pre-alert on assignment, hospital timeout & decline reassignment, driver override, bed release on cancel, no duplicate bed locks, no-hospital handling.

### Phase 2: Explainable Hospital Ranking
- Return structured `scoreBreakdown` (`distanceScore`, `bedsScore`, `icuScore`, `specialtyScore`, `readinessScore`, `totalScore`, `reasons[]`) from `rankHospitals` / `GET /api/hospitals/ranked`.
- Render the score breakdown clearly in Driver UI when ranking hospitals.
- Tests: verify score breakdown fields sum accurately and match ranking order.

### Phase 3: Server-Side OSRM Road Routing with Caching, Throttling & Fallback
- Create `server/src/services/routingService.js` supporting configurable `OSRM_URL`, request timeout (`OSRM_TIMEOUT_MS`), coordinate-rounded LRU/TTL cache, and token-bucket/rate throttling respecting public OSRM usage policy.
- Fall back gracefully to the labelled distance-based Haversine estimate whenever OSRM is disabled, throttled, times out, or errors.
- Expose route polyline geometry + road ETA on incident sync / location updates (labelled clearly as road route vs distance-based fallback estimate).
- Tests: mock `fetch` for OSRM success, caching hit, throttling fallback, timeout/error fallback.

### Phase 4: `NO_AMBULANCE` Retry Queue
- Add retry fields on `Incident` (`retryCount`, `nextRetryAt`, `maxRetries`) and track retry state without weakening state transitions (`NO_AMBULANCE -> OFFERED | CANCELLED` or retry helper).
- Trigger retry queue (`processNoAmbulanceQueue`) atomically when an ambulance becomes `AVAILABLE` (on handover, cancel, or driver toggling `OFFLINE -> AVAILABLE`, plus sweeper), prioritizing `CRITICAL` > `HIGH` > `MODERATE` then oldest `createdAt`, up to configurable `MAX_DISPATCH_RETRIES`.
- Update `VALID_TRANSITIONS`, state machine documentation, and tests (priority order, retry limit, restart safety, atomic claim).

### Phase 5: Patient Pre-Arrival Details (Restricted Access)
- Add optional `patientDetails` (`ageGroup`: `'INFANT' | 'CHILD' | 'ADULT' | 'SENIOR'`, `consciousness`: `'ALERT' | 'VERBAL' | 'PAIN' | 'UNRESPONSIVE'`, `breathing`: `'NORMAL' | 'LABORED' | 'ABSENT'`) on SOS creation (`Incident` schema + Zod).
- Enforce field-level visibility: only requester, assigned driver (NOT merely offered drivers before acceptance, nor unassigned drivers/hospitals), requested/assigned hospital, and admin receive `patientDetails`; strip it for unauthorized viewers/states.
- Add UI inputs on Requester/Guest SOS form and display card on Driver (once assigned) & Hospital views.
- Tests: verify field persistence and strict role/assignment visibility gating.

### Phase 6: Guest SOS (Short-Lived Single-Incident Token)
- Add `POST /api/guest/sos` (public, strict dedicated rate limit, IP/fingerprint duplicate active incident protection, browser geolocation with map-click fallback in UI, no account registration).
- Issue a short-lived signed guest JWT (`purpose: 'guest_sos'`, `incidentId`, short TTL e.g. 2h) via `httpOnly` cookie or scoped token header, granting access ONLY to that single incident (`GET /api/incidents/:id`, `PATCH /api/incidents/:id/status` for `CANCELLED`, and Socket.IO `incident:<id>`).
- Add Guest SOS UI flow accessible from Landing Page without registration.
- Tests: guest SOS creation, single-incident scope enforcement (403 on other incidents & sockets), duplicate protection, strict rate limit, cancellation.

### Phase 7: Admin-Only Demo Mode
- Disabled in production (`NODE_ENV === 'production'` returns `403`/`404`).
- Admin-only endpoint (`POST /api/admin/demo/run`) + one-click button in Admin Console that runs a tagged (`isDemo: true`) scripted simulation showing SOS creation, an ignored/timed-out offer, automatic reassignment, hospital pre-alert/acceptance, transport, and handover using only tagged demo entities—without polluting real non-demo dispatch queues or requiring manual multi-tab setup.
- Tests: non-admin rejected (403), production disabled, demo scenario completes lifecycle with `isDemo: true` tags.

### Phase 8: UI Polish & Production Hardening
- Prominent SOS CTA button, mobile-first Driver console layout, Web Audio API offer alert sound with mute toggle & SVG circular countdown ring, severity badges with explicit text + icon + color (not color-only), full keyboard accessibility, consistent loading/empty/error states in both light and dark themes.
- Disable demo quick-fill login presets on `LoginPage` when running in production (`import.meta.env.PROD` / server `/api/health` config flag).
- Finalize `README.md`, `TEST_REPORT.md` (with real command outputs), and `AI_USAGE.md`.
