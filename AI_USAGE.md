# AI Usage Disclosure

## Antigravity Generation Summary
This GoldenHour prototype and its subsequent `improvements` branch enhancements were planned, implemented, tested, and verified using **Antigravity** (Google DeepMind agentic coding assistant). Specifically, Antigravity generated:
- Project planning ([PLAN.md](./PLAN.md), [IMPROVEMENT_PLAN.md](./IMPROVEMENT_PLAN.md)) and npm workspace scaffolding (`client`, `server`, `.env.example`, `.gitignore`).
- Dependency security remediation (`npm audit` upgrades without `--force` across `mongoose`, `mongodb-memory-server`, `zod`, `react-router-dom`, `vitest`).
- Backend Express + Mongoose + Socket.IO services and routes: auth/RBAC, atomic ambulance dispatch & 20s DB expiry sweeper, automatic hospital pre-alert with DB expiry/reassignment/override/bed-release, explainable hospital ranking breakdown, server-side OSRM routing with caching/throttling/fallback, priority `NO_AMBULANCE` retry queue, field-restricted patient pre-arrival details, scoped Guest SOS tokens/rate limits, and admin-only tagged demo mode.
- Frontend React + Vite + Tailwind + Leaflet/OpenStreetMap + Recharts UI: light/dark theme toggle, common landing page, Guest SOS page, Requester/Driver/Hospital/Admin consoles, SVG countdown ring, Web Audio offer alert with mute toggle, and icon+text+color severity badges.
- Automated Vitest + Supertest integration tests, React Testing Library UI tests, and headless Chrome `playwright-core` E2E verification.
- Documentation ([README.md](./README.md), [TEST_REPORT.md](./TEST_REPORT.md), and this `AI_USAGE.md`).

---

## Code0 Review
Author-reported Code0 review scope across backend modules:
- Reviewed atomic ambulance locking and timeout recovery in `server/src/services/dispatchService.js`.
- Audited hospital pre-alert cascades and atomic bed reservations in `server/src/services/hospitalService.js`.
- Checked role and field visibility controls (`sanitizeIncidentForUser`) in `server/src/utils/authorization.js`.
- Reviewed Guest SOS token scoping and rate limits in `server/src/routes/guest.js`.
- Reviewed OSRM caching, throttling, and distance fallback in `server/src/services/routingService.js`.
