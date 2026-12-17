# GoldenHour — Emergency Ambulance Dispatch & Hospital Readiness Prototype

> **SIMULATION DISCLAIMER:** GoldenHour is a technical simulation prototype and is **not** a real emergency medical dispatch service. Do not use this application for real medical emergencies—always call your local emergency number (e.g., 911, 112, 999).

GoldenHour demonstrates an end-to-end real-time emergency dispatch platform connecting **Requesters**, **Ambulance Drivers**, **Hospital Readiness Coordinators**, and **Dispatch Admins** using Node.js, Express, MongoDB (`2dsphere` geospatial queries + atomic concurrency locks), Socket.IO, React, Leaflet/OpenStreetMap, and Recharts.

---

## Features

- **Role-Based Auth & Security**: `bcrypt` password hashing, JWT in `httpOnly` `SameSite=Lax` cookies, public registration locked to `requester` role, Helmet security headers, Zod input validation, rate limiting on auth & SOS endpoints, centralized error handling.
- **Zero-Config Dev Mode**: When `MONGODB_URI` is empty, the server automatically starts a single-node `MongoMemoryReplSet` and seeds demo hospitals, ambulances, users, and historical incidents—printing the generated demo password locally.
- **Atomic Nearest-Ambulance Dispatch**: `$geoNear` (`2dsphere`) search combined with atomic `findOneAndUpdate` locking prevents two concurrent SOS calls from claiming the same ambulance. Enforces one active incident per requester via partial unique index.
- **Durable 20s Offer Expiry**: `offerExpiresAt` is persisted in MongoDB; an expiry sweeper runs on startup and every second to reassign expired offers or mark `NO_AMBULANCE` even across server restarts.
- **Strict State Machine & Retry Queue**: `REQUESTED -> OFFERED -> ASSIGNED -> ARRIVED -> TRANSPORTING -> HANDED_OVER` (plus `CANCELLED` and `NO_AMBULANCE`, where queued `NO_AMBULANCE` incidents retry `CRITICAL` first then oldest up to `MAX_DISPATCH_RETRIES` when a unit becomes available), rejecting invalid transitions with `409`.
- **Authenticated Real-Time Tracking**: Socket.IO handshake cookie authentication, room authorization (`incident:<id>`, `driver:<ambulanceId>`, `hospital:<hospitalId>`, `admin:dashboard`), automatic reconnect resync (`sync:active`), driver GPS simulator, and labelled distance-based ETA estimates.
- **Hospital Readiness & Overbooking Prevention**: Ranks hospitals by distance, free regular/ICU beds, and emergency specialty. Atomic `$gt: 0` bed reservation prevents concurrent overbooking.
- **Admin Analytics Dashboard**: MongoDB aggregation pipelines (`$facet`) for status distribution, stage-by-stage response times, coordinate-binned hotspot map, fleet overview, and per-incident audit event timelines.

---

## Setup & Running Locally

### Prerequisites
- Node.js LTS (tested on v22.19.0) & npm 10+
- Optional: external MongoDB replica set URI (if omitted, `mongodb-memory-server` runs automatically)

### Installation
```bash
npm install
cp .env.example .env   # optional; defaults work out of the box
```

### Environment Variables (`.env.example`)
| Variable | Default | Description |
|---|---|---|
| `PORT` | `4000` | Express / Socket.IO server port |
| `CLIENT_URL` | `http://localhost:5173` | Allowed CORS origin for client |
| `MONGODB_URI` | *(empty)* | MongoDB URI; leave empty for in-memory replica set |
| `JWT_SECRET` | *(ephemeral dev secret)* | Signing secret for JWT cookies (required in production) |
| `COOKIE_SECURE` | `false` | Set `true` behind HTTPS |
| `DEMO_PASSWORD` | *(random local password)* | Optional fixed password for seeded demo accounts |
| `VITE_API_URL` | `http://localhost:4000` | Optional API base URL for Vite client |

### Commands
```bash
# Start server (with in-memory MongoDB + auto-seed) and Vite client concurrently
npm run dev

# Run all server and client unit/integration tests
npm test

# Run full multi-role headless Chrome/Edge browser E2E test
npm run test:e2e

# Build client production bundle
npm run build

# Run standalone seed script (with external MONGODB_URI or ephemeral check)
npm run seed
```

---

## Architecture

```mermaid
flowchart LR
  subgraph Client["React + Vite Client (localhost:5173)"]
    ReqUI["Requester SOS UI"]
    DrvUI["Driver Console + GPS Sim"]
    HospUI["Hospital Readiness UI"]
    AdmUI["Admin Analytics (Recharts + Map)"]
  end

  subgraph Server["Node + Express + Socket.IO Server (localhost:4000)"]
    AuthMW["Cookie JWT + Role Middleware"]
    RestAPI["REST API (/api/*)"]
    DispSvc["Atomic Dispatch & 20s Expiry Sweeper"]
    HospSvc["Hospital Ranking & Bed Lock"]
    SockIO["Authenticated Socket.IO Rooms"]
  end

  subgraph DB["MongoDB (2dsphere + Partial Indexes)"]
    Users[(users)]
    Ambs[(ambulances)]
    Hosps[(hospitals)]
    Incs[(incidents)]
    Events[(incidentEvents)]
  end

  Client <-->|"HTTP Cookies + REST"| AuthMW
  AuthMW --> RestAPI
  Client <-->|"WebSocket (Cookie Auth)"| SockIO
  RestAPI --> DispSvc
  RestAPI --> HospSvc
  DispSvc --> DB
  HospSvc --> DB
  DispSvc --> SockIO
  HospSvc --> SockIO
```

---

## API Reference

### REST Endpoints
| Method | Endpoint | Auth / Role | Description |
|---|---|---|---|
| `GET` | `/api/health` | Public | Health check & simulation notice |
| `POST` | `/api/auth/register` | Public | Register citizen (`requester` role forced) |
| `POST` | `/api/auth/login` | Public | Authenticate & set `httpOnly` cookie |
| `POST` | `/api/auth/logout` | Public | Clear auth cookie |
| `GET` | `/api/auth/me` | Authenticated | Return current user profile |
| `POST` | `/api/incidents` | `requester` | Create SOS & offer nearest available ambulance |
| `GET` | `/api/incidents/active` | Authenticated | Fetch active incident(s) for current role |
| `GET` | `/api/incidents/:id` | Authorized | Fetch incident, ETA estimate & event timeline |
| `POST` | `/api/incidents/:id/accept` | `driver` | Accept unexpired offer (`OFFERED -> ASSIGNED`) |
| `POST` | `/api/incidents/:id/decline` | `driver` | Decline offer & reassign to next ambulance |
| `PATCH` | `/api/incidents/:id/status` | `driver`/`requester`/`admin` | Transition status (`ARRIVED`, `TRANSPORTING`, `HANDED_OVER`, `CANCELLED`) |
| `POST` | `/api/incidents/:id/hospital-request` | `driver`/`admin` | Request regular or ICU bed at chosen hospital |
| `POST` | `/api/incidents/:id/hospital-respond` | `hospital` | Accept (atomic bed decrement) or decline request |
| `GET` | `/api/ambulances/me` | `driver` | Get driver's assigned ambulance |
| `PATCH` | `/api/ambulances/location` | `driver` | Update GPS coordinates & broadcast ETA |
| `PATCH` | `/api/ambulances/status` | `driver` | Toggle `AVAILABLE` / `OFFLINE` when idle |
| `GET` | `/api/hospitals` | Authenticated | List all hospitals |
| `GET` | `/api/hospitals/ranked` | Authenticated | Rank hospitals by distance, beds, ICU & specialty |
| `GET` | `/api/hospitals/me` | `hospital` | Get coordinator's hospital & inbound requests |
| `PATCH` | `/api/hospitals/:id/capacity` | `hospital`/`admin` | Update free/total beds, ICU beds & accepting status |
| `GET` | `/api/admin/analytics` | `admin` | Aggregation metrics: status counts, response times, hotspots |
| `GET` | `/api/admin/incidents` | `admin` | Paginated & filterable list of all incidents |
| `GET` | `/api/admin/fleet` | `admin` | List all ambulances & hospitals |

### Socket.IO Events
- Client &rarr; Server: `incident:join`, `incident:leave`, `sync:active`, `driver:location`
- Server &rarr; Client: `incident:sync`, `incident:updated`, `incident:location`, `driver:offer`, `hospital:request`, `admin:update`

---

## Demo Script

1. Run `npm run dev` and note the seeded demo password printed in the server terminal (or set `DEMO_PASSWORD` in `.env`).
2. Open `http://localhost:5173` in four browser windows/incognito profiles:
   - **Requester**: Sign in as `requester@goldenhour.demo`. Pin a location on the map, choose `CARDIAC` / `CRITICAL`, and click **REQUEST AMBULANCE (SIMULATION)**.
   - **Driver**: Sign in as the offered unit's driver (e.g. `driver1@goldenhour.demo` for `AMB-101`). Observe the 20s countdown and click **Accept** (or click **Decline** / wait 20s to watch automatic reassignment).
   - **Live Tracking**: Click **Start GPS Simulator** on the Driver console and watch the ambulance marker and distance-based ETA update live on the Requester's Leaflet map. Click **Mark Arrived at Scene**.
   - **Hospital**: On the Driver console, select **ICU Bed**, click **Rank Hospitals**, and request **Metro Cardiac & Trauma Center**. Sign in as `hospital1@goldenhour.demo` and click **Accept & Reserve Bed**, verifying the free ICU bed count decrements atomically.
   - **Handover**: On the Driver console, click **Start Transport to Hospital** and then **Complete Hospital Handover**.
   - **Admin**: Sign in as `admin@goldenhour.demo` to inspect updated KPI cards, Recharts graphs, the Leaflet hotspot map, and the incident's full audit timeline.

---

## Limitations

- **Simulation Only**: No real telephony, SMS, CAD integration, or emergency services dispatch.
- **ETA Calculation**: Uses straight-line Haversine distance divided by a fixed 35 km/h urban speed assumption, labelled explicitly in the UI as a distance-based estimate rather than live traffic routing.
- **Map Tiles**: Uses public OpenStreetMap raster tiles, which require client internet access to render base map imagery (API, dispatch, and tests work offline).
- **Single-Node Sweeper**: The 20s expiry sweeper runs inside the Node process; multi-instance production deployments would add a distributed lock or single worker process for the sweeper (though DB atomic updates prevent duplicate mutations even if multiple sweepers run).
- **In-Memory Dev Database**: When `MONGODB_URI` is empty, data lives in `MongoMemoryReplSet` and resets on process restart.
