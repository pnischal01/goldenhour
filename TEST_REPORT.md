# GoldenHour Test Report

> **Simulation Notice:** All tests were executed against the GoldenHour simulation prototype using an in-memory MongoDB replica set (`mongodb-memory-server`), Express/Supertest, Socket.IO, Vitest, React Testing Library, and headless Google Chrome via `playwright-core`.

## Summary

| Suite / Command | Result | Details |
|---|---|---|
| `npm --workspace=server test` | **PASSED** | 5 test files, 23 integration/unit tests passed |
| `npm --workspace=client test` | **PASSED** | 1 test file, 1 component test passed |
| `npm run build` | **PASSED** | Vite production bundle built cleanly with route code-splitting |
| `npm run test:e2e` | **PASSED** | Full multi-role headless Chrome E2E flow passed with 0 page errors |
| `npm run seed` | **PASSED** | Seed script exited `0` and generated local demo credentials |

---

## Minimum Required Test Coverage Matrix

| Requirement | Test File / Verification | Status |
|---|---|---|
| Auth & role access (register forces `requester`, login, logout, `/me`, role guards) | `server/tests/auth.test.js`, `server/tests/dispatch.test.js`, `server/tests/admin.test.js` | Verified |
| Invalid input rejection (Zod validation, invalid IDs, capacity > total) | `server/tests/auth.test.js`, `server/tests/hospitals.test.js` | Verified |
| Invalid state transitions rejected (`409 INVALID_TRANSITION`) | `server/tests/dispatch.test.js` | Verified |
| Concurrent SOS requests for one ambulance | `server/tests/dispatch.test.js` | Verified |
| Accept after 20s expiry rejected & reassigned | `server/tests/dispatch.test.js` | Verified |
| Decline and timeout reassignment (including `NO_AMBULANCE` & restart recovery) | `server/tests/dispatch.test.js` | Verified |
| Unauthorised socket connection & incident/room access | `server/tests/realtime.test.js`, `server/tests/dispatch.test.js` | Verified |
| Live location broadcast & reconnect state resync | `server/tests/realtime.test.js` | Verified |
| Hospital ranking & capacity race preventing overbooking | `server/tests/hospitals.test.js` | Verified |
| Admin aggregation pipelines (status counts, response times, hotspots) | `server/tests/admin.test.js` | Verified |
| Full browser end-to-end flow (Requester &rarr; Driver &rarr; Hospital &rarr; Handover &rarr; Admin) | `tests/e2e/run-e2e.mjs` | Verified |

---

## Verbatim Command Output

### 1. `npm test` (Server & Client Vitest Suites)
```text
> goldenhour@1.0.0 test
> npm --workspace=server test && npm --workspace=client test


> goldenhour-server@1.0.0 test
> vitest run


 RUN  v3.2.7 C:/Users/potla/Desktop/emergency_ambulance dispatch/server

 ✓ tests/dispatch.test.js (8 tests) 4609ms
   ✓ Phase 2: Atomic Dispatch, Concurrency, Expiry & State Transitions > enforces role access on SOS creation and driver actions  431ms
   ✓ Phase 2: Atomic Dispatch, Concurrency, Expiry & State Transitions > enforces one active incident per requester  303ms
   ✓ Phase 2: Atomic Dispatch, Concurrency, Expiry & State Transitions > offers the nearest available ambulance with a ~20s DB expiry and prevents unauthorized viewing  365ms
   ✓ Phase 2: Atomic Dispatch, Concurrency, Expiry & State Transitions > prevents two concurrent SOS requests from claiming the single available ambulance  345ms
   ✓ Phase 2: Atomic Dispatch, Concurrency, Expiry & State Transitions > rejects driver accept after 20s expiry and reassigns to next nearest ambulance  393ms
   ✓ Phase 2: Atomic Dispatch, Concurrency, Expiry & State Transitions > recovers expired offers stored in DB on startup sweep  311ms
   ✓ Phase 2: Atomic Dispatch, Concurrency, Expiry & State Transitions > reassigns on decline and transitions to NO_AMBULANCE when all ambulances decline  694ms
   ✓ Phase 2: Atomic Dispatch, Concurrency, Expiry & State Transitions > rejects invalid state transitions and supports full valid dispatch lifecycle  438ms
 ✓ tests/hospitals.test.js (4 tests) 3593ms
   ✓ Phase 4: Hospital Ranking, Readiness & Capacity Race Protection > ranks hospitals by distance, free beds, ICU and specialty  333ms
   ✓ Phase 4: Hospital Ranking, Readiness & Capacity Race Protection > handles hospital request, decline, and accept with bed reservation  1010ms
   ✓ Phase 4: Hospital Ranking, Readiness & Capacity Race Protection > prevents hospital bed overbooking under concurrent accepts for the last free bed  775ms
 ✓ tests/admin.test.js (2 tests) 3093ms
   ✓ Phase 5: Admin Dashboard & Aggregation Pipelines > denies non-admin roles access to /api/admin endpoints  413ms
   ✓ Phase 5: Admin Dashboard & Aggregation Pipelines > returns aggregated status counts, response times, hotspots, and filtered incidents  325ms
 ✓ tests/realtime.test.js (3 tests) 2624ms
   ✓ Phase 3: Authenticated Socket.IO, Live Tracking & Reconnect Resync > blocks unauthorized user from joining an incident room and receiving broadcasts  563ms
   ✓ Phase 3: Authenticated Socket.IO, Live Tracking & Reconnect Resync > broadcasts live ambulance location and ETA to authorized room and resyncs on reconnect  585ms
 ✓ tests/auth.test.js (6 tests) 2595ms
   ✓ Phase 1: Auth, Security & Role Access > registers a new user and forces role=requester even if role=admin is supplied  303ms

 Test Files  5 passed (5)
      Tests  23 passed (23)
   Start at  16:38:30
   Duration  29.13s (transform 220ms, setup 0ms, collect 10.37s, tests 16.51s, environment 1ms, prepare 1.05s)


> goldenhour-client@1.0.0 test
> vitest run


 RUN  v3.2.7 C:/Users/potla/Desktop/emergency_ambulance dispatch/client

 ✓ src/App.test.jsx (1 test) 80ms

 Test Files  1 passed (1)
      Tests  1 passed (1)
   Start at  16:39:00
   Duration  6.13s (transform 107ms, setup 0ms, collect 3.16s, tests 80ms, environment 1.56s, prepare 865ms)
```

### 2. `npm run build`
```text
> goldenhour@1.0.0 build
> npm --workspace=client run build


> goldenhour-client@1.0.0 build
> vite build

vite v7.3.8 building client environment for production...
transforming...
✓ 2054 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                             0.57 kB │ gzip:   0.37 kB
dist/assets/index-iqTsLywS.css             33.25 kB │ gzip:  10.39 kB
dist/assets/x-781xHTOX.js                   0.28 kB │ gzip:   0.22 kB
dist/assets/refresh-cw-BjVjEc4h.js          0.32 kB │ gzip:   0.23 kB
dist/assets/StatusBadge-Dr4mmRmX.js         0.79 kB │ gzip:   0.43 kB
dist/assets/IncidentTimeline-BQKIF4-P.js    0.89 kB │ gzip:   0.52 kB
dist/assets/LiveMap-C4O4WbS8.js             2.45 kB │ gzip:   1.32 kB
dist/assets/HospitalPage-BtoHZqr0.js        6.26 kB │ gzip:   2.14 kB
dist/assets/AdminPage-CS7R7oLS.js           8.60 kB │ gzip:   2.45 kB
dist/assets/DriverPage-DkoPZ687.js         11.31 kB │ gzip:   3.60 kB
dist/assets/RequesterPage-CniiwIWb.js      11.38 kB │ gzip:   3.68 kB
dist/assets/index-CFJ_Z-xc.js              62.09 kB │ gzip:  19.76 kB
dist/assets/vendor-leaflet-B7rZ0Bz1.js    149.43 kB │ gzip:  43.24 kB
dist/assets/vendor-react-BeADJjhW.js      161.76 kB │ gzip:  53.05 kB
dist/assets/vendor-recharts-Dl9zQmlC.js   395.41 kB │ gzip: 108.66 kB
✓ built in 6.38s
```

### 3. `npm run test:e2e`
```text
> goldenhour@1.0.0 test:e2e
> node tests/e2e/run-e2e.mjs

[e2e] Using browser: C:\Program Files\Google\Chrome\Application\chrome.exe
[CLIENT] 
  VITE v7.3.8  ready in 818 ms

[CLIENT]   ➜  Local:   http://localhost:5174/
  ➜  Network: use --host to expose
[SERVER] [db] Connected to in-memory MongoDB replica set
[SERVER] 
=== GoldenHour Seeded Demo Accounts (Simulation Only) ===
[SERVER] Password for all demo accounts: E2eTestPassword123!
  [admin    ] admin@goldenhour.demo
  [requester] requester@goldenhour.demo
  [requester] requester2@goldenhour.demo
  [driver   ] driver1@goldenhour.demo
  [driver   ] driver2@goldenhour.demo
[SERVER]   [driver   ] driver3@goldenhour.demo
[SERVER]   [driver   ] driver4@goldenhour.demo
[SERVER]   [hospital ] hospital1@goldenhour.demo
  [hospital ] hospital2@goldenhour.demo
[SERVER]   [hospital ] hospital3@goldenhour.demo
[SERVER]   [hospital ] hospital4@goldenhour.demo
==========================================================

[SERVER] [server] GoldenHour API listening on http://localhost:4100
[e2e] SOS offered to AMB-101 (driver1@goldenhour.demo)
[e2e] Requester tab received real-time ASSIGNED update
[e2e] Hospital accepted ICU bed (5 -> 4)
[e2e] Completed transport and handover; requester received HANDED_OVER
[e2e] Admin dashboard & audit timeline verified

[e2e] FULL BROWSER E2E FLOW PASSED SUCCESSFULLY!
```

### 4. `npm run seed`
```text
> goldenhour@1.0.0 seed
> npm --workspace=server run seed


> goldenhour-server@1.0.0 seed
> node src/seed/runSeed.js

[seed] MONGODB_URI is empty; seeded ephemeral in-memory replica set. Note: in-memory DB stops when this script exits; start `npm run dev` to auto-seed the live dev instance.

=== GoldenHour Seeded Demo Accounts (Simulation Only) ===
Password for all demo accounts: 0E2dMGwBaa4f
  [admin    ] admin@goldenhour.demo
  [requester] requester@goldenhour.demo
  [requester] requester2@goldenhour.demo
  [driver   ] driver1@goldenhour.demo
  [driver   ] driver2@goldenhour.demo
  [driver   ] driver3@goldenhour.demo
  [driver   ] driver4@goldenhour.demo
  [hospital ] hospital1@goldenhour.demo
  [hospital ] hospital2@goldenhour.demo
  [hospital ] hospital3@goldenhour.demo
  [hospital ] hospital4@goldenhour.demo
==========================================================
```

---

## Unverified Items
1. **External MongoDB URI (`MONGODB_URI`)**: Connecting to an external MongoDB Atlas or self-hosted replica set was not tested; all automated tests and dev verification ran against the built-in `MongoMemoryReplSet`.
2. **External OpenStreetMap Raster Tile Rendering**: The headless E2E test ran inside a network-isolated sandbox where Leaflet map containers, pins, and polylines rendered cleanly, while external `tile.openstreetmap.org` image downloads require client internet access.
3. **Production HTTPS `COOKIE_SECURE=true` Behind Reverse Proxy**: Verified `httpOnly` and `SameSite=Lax` cookies over HTTP localhost; `Secure` cookie delivery over TLS was not tested in this local environment.
4. **Wall-Clock 20s Sleep Test**: The 20s expiry behavior was verified by persisting `offerExpiresAt` in MongoDB (`+20s` checked in assertions) and testing expired `offerExpiresAt` rejection + startup sweeper recovery without waiting 20 real wall-clock seconds in CI.
