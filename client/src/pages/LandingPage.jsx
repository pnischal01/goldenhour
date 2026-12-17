import { Link } from 'react-router-dom';
import {
  Siren,
  Truck,
  Building2,
  Shield,
  Clock,
  MapPin,
  BedDouble,
  Radio,
  Activity,
  ArrowRight,
  CheckCircle2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { LiveMap } from '../components/LiveMap.jsx';

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'SOS Request',
    description:
      'A citizen requester pins their coordinates, selects emergency type and severity, and triggers an SOS dispatch request.',
  },
  {
    step: '02',
    title: 'Atomic Ambulance Dispatch',
    description:
      'GoldenHour locates the nearest available ambulance via 2dsphere geospatial search and sends an exclusive 20-second offer.',
  },
  {
    step: '03',
    title: 'Hospital Coordination',
    description:
      'Hospitals are ranked by distance, specialty match, and live regular/ICU bed capacity—reserving a bed atomically on acceptance.',
  },
  {
    step: '04',
    title: 'Live Tracking & Handover',
    description:
      'Authenticated Socket.IO rooms stream ambulance GPS movement and distance-based ETA estimates through arrival and patient handover.',
  },
];

const USER_ROLES = [
  {
    name: 'Requester',
    icon: Siren,
    accent: 'text-red-600 dark:text-red-400',
    description:
      'Trigger simulated SOS dispatches, watch live ambulance arrival and ETA on the map, and follow every dispatch status milestone.',
  },
  {
    name: 'Driver',
    icon: Truck,
    accent: 'text-cyan-600 dark:text-cyan-400',
    description:
      'Accept or decline 20-second offers, run the built-in GPS route simulator, rank ready hospitals, and advance field status.',
  },
  {
    name: 'Hospital',
    icon: Building2,
    accent: 'text-emerald-600 dark:text-emerald-400',
    description:
      'Receive inbound transfer requests, atomically reserve regular or ICU beds without overbooking, and manage live bed capacity.',
  },
  {
    name: 'Admin',
    icon: Shield,
    accent: 'text-amber-600 dark:text-amber-400',
    description:
      'Monitor all active dispatches, MongoDB-aggregated response times, status breakdowns, hotspot maps, and audit event logs.',
  },
];

const KEY_FEATURES = [
  {
    title: 'Real-Time Socket.IO Tracking',
    description:
      'Authenticated incident rooms push live coordinates and resync state automatically on reconnect.',
    icon: Radio,
  },
  {
    title: 'Atomic Dispatch & 20s Expiry',
    description:
      'Prevents double-booking one ambulance and automatically reassigns timed-out or declined offers.',
    icon: Clock,
  },
  {
    title: 'Hospital Bed Locking',
    description:
      'Ranks facilities by distance, ICU/regular beds, and specialty while preventing capacity races.',
    icon: BedDouble,
  },
  {
    title: 'Distance-Based Live ETA',
    description:
      'Displays labelled Haversine distance and estimated travel time during dispatch and transport.',
    icon: MapPin,
  },
  {
    title: 'End-to-End Audit Timeline',
    description:
      'Every status transition, offer, decline, and hospital reservation is recorded in incidentEvents.',
    icon: CheckCircle2,
  },
  {
    title: 'Aggregated Command Analytics',
    description:
      'Stage-by-stage response time charts and coordinate-binned incident hotspots for dispatch admins.',
    icon: Activity,
  },
];

const PLATFORM_METRICS = [
  { label: 'Offer Response Window', value: '20s', detail: 'DB-persisted & restart-safe auto-reassignment' },
  { label: 'Coordinated Roles', value: '4', detail: 'Requester, Driver, Hospital & Admin consoles' },
  { label: 'Concurrency Safety', value: '100%', detail: 'Atomic ambulance claims & bed reservations' },
  { label: 'Zero-Config Mode', value: 'Built-in', detail: 'In-memory MongoDB replica set & auto-seed' },
];

export function LandingPage() {
  const { user } = useAuth();

  return (
    <div className="space-y-16 pb-8">
      {/* Hero Section */}
      <section className="relative overflow-hidden rounded-3xl border border-gray-200 bg-gradient-to-br from-white via-red-50/50 to-gray-100 dark:border-slate-800 dark:from-slate-900 dark:via-slate-950 dark:to-red-950/30 px-6 py-16 sm:py-20 text-center shadow-lg dark:shadow-2xl animate-fadeIn">
        <img
          src="https://images.unsplash.com/photo-1522199550521-72d69614c702?auto=format&fit=crop&w=1500&q=80"
          alt="Ambulance on the road"
          className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-15 dark:opacity-20"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-b from-white/70 via-white/60 to-gray-50/85 dark:from-slate-950/70 dark:via-slate-950/65 dark:to-slate-950/85"
        />

        <div className="relative z-10 max-w-3xl mx-auto">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-red-50 border border-red-200 text-red-700 dark:bg-red-500/10 dark:border-red-500/30 dark:text-red-300 text-xs font-semibold mb-6">
            <Activity className="w-3.5 h-3.5" aria-hidden="true" />
            <span>GoldenHour Emergency Dispatch &amp; Hospital Readiness Simulation</span>
          </div>

          <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-gray-900 dark:text-white mb-6">
            Every Second Matters.{' '}
            <span className="text-red-600 dark:text-red-500">Every Life Counts.</span>
          </h1>

          <p className="text-base sm:text-lg text-gray-700 dark:text-slate-300 mb-8 max-w-2xl mx-auto leading-relaxed">
            GoldenHour connects citizen requesters, ambulance drivers, and hospital readiness
            teams in real time—giving hospitals visibility to prepare beds before the ambulance
            even arrives.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-4 animate-fadeIn">
            {user ? (
              <Link
                to={`/${user.role}`}
                className="inline-flex items-center gap-2 bg-red-600 hover:bg-red-700 dark:hover:bg-red-500 text-white px-6 py-3 rounded-xl font-semibold shadow-md shadow-red-600/20 hover:scale-105 hover:shadow-lg transition duration-300"
              >
                <span>Open {user.role} Console</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            ) : (
              <>
                <Link
                  to="/guest-sos"
                  className="inline-flex items-center gap-2 bg-red-600 hover:bg-red-700 dark:hover:bg-red-500 text-white px-6 py-3 rounded-xl font-bold shadow-md shadow-red-600/25 hover:scale-105 hover:shadow-lg transition duration-300"
                >
                  <Siren className="w-4 h-4" aria-hidden="true" />
                  <span>Emergency Guest SOS</span>
                </Link>
                <Link
                  to="/register"
                  className="inline-flex items-center gap-2 border-2 border-red-600 text-red-600 hover:bg-red-600 hover:text-white dark:border-red-500/70 dark:text-white dark:hover:bg-red-600/20 px-6 py-3 rounded-xl font-semibold hover:scale-105 hover:shadow-lg transition duration-300"
                >
                  <span>Sign Up</span>
                </Link>
                <Link
                  to="/login"
                  className="inline-flex items-center gap-2 border border-gray-300 dark:border-slate-700 text-gray-800 dark:text-slate-200 hover:bg-gray-100 dark:hover:bg-slate-800 px-5 py-3 rounded-xl font-semibold transition duration-300"
                >
                  <span>Sign In</span>
                </Link>
                <a
                  href="#workflow"
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-700 hover:text-red-600 dark:text-slate-300 dark:hover:text-white px-4 py-3 transition"
                >
                  <span>Explore Platform</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </a>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Live Map Preview */}
      <section aria-labelledby="map-preview-heading" className="space-y-4 animate-fadeIn">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="map-preview-heading" className="text-2xl font-bold text-gray-900 dark:text-white">
              Live Dispatch Topology Preview
            </h2>
            <p className="text-sm text-gray-600 dark:text-slate-400">
              Sample geospatial view in Visakhapatnam linking an SOS pin, active ambulance unit, and receiving hospital.
            </p>
          </div>
          <span className="text-xs px-2.5 py-1 rounded-full bg-white border border-gray-200 text-gray-600 dark:bg-slate-900 dark:border-slate-800 dark:text-slate-400">
            Powered by Leaflet &amp; OpenStreetMap
          </span>
        </div>

        <LiveMap
          center={[83.308, 17.719]}
          incidentCoords={[83.3065, 17.7265]}
          ambulanceCoords={[83.311, 17.721]}
          ambulanceLabel="AMB-101 (Sim)"
          hospitalCoords={[83.3046, 17.7072]}
          hospitalLabel="King George Hospital (KGH)"
          heightClass="h-80 sm:h-96"
        />
      </section>

      {/* Workflow ("How It Works") */}
      <section id="workflow" aria-labelledby="workflow-heading" className="space-y-6 animate-fadeIn">
        <div className="text-center max-w-xl mx-auto">
          <h2 id="workflow-heading" className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white">
            How It Works
          </h2>
          <p className="text-sm text-gray-600 dark:text-slate-400 mt-1">
            A deterministic dispatch state machine from SOS creation to hospital handover.
          </p>
        </div>

        <div className="grid md:grid-cols-2 gap-6">
          {WORKFLOW_STEPS.map((item) => (
            <div
              key={item.step}
              className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-gray-200 dark:border-slate-800 border-l-4 border-l-red-600 shadow-sm hover:shadow-md hover:scale-[1.02] transition duration-300"
            >
              <div className="text-xs font-bold uppercase tracking-wider text-red-600 dark:text-red-400 mb-1">
                Step {item.step}
              </div>
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">{item.title}</h3>
              <p className="text-sm text-gray-600 dark:text-slate-300 leading-relaxed">{item.description}</p>
            </div>
          ))}
        </div>
      </section>

      {/* User Roles */}
      <section aria-labelledby="roles-heading" className="space-y-6 animate-fadeIn">
        <div className="text-center max-w-xl mx-auto">
          <h2 id="roles-heading" className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white">
            Four Coordinated User Roles
          </h2>
          <p className="text-sm text-gray-600 dark:text-slate-400 mt-1">
            Public registration creates Citizen Requester accounts; demo Driver, Hospital, and Admin accounts are seeded locally.
          </p>
        </div>

        <div className="grid md:grid-cols-2 gap-6">
          {USER_ROLES.map((role) => {
            const Icon = role.icon;
            return (
              <div
                key={role.name}
                className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-gray-200 dark:border-slate-800 border-l-4 border-l-red-600 shadow-sm hover:shadow-md hover:scale-[1.02] transition duration-300 flex items-start gap-4"
              >
                <div className="p-2.5 rounded-xl bg-gray-50 border border-gray-200 dark:bg-slate-950 dark:border-slate-800 shrink-0">
                  <Icon className={`w-5 h-5 ${role.accent}`} aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-1">{role.name}</h3>
                  <p className="text-sm text-gray-600 dark:text-slate-300 leading-relaxed">{role.description}</p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Key Features */}
      <section aria-labelledby="features-heading" className="space-y-6 animate-fadeIn">
        <div className="text-center max-w-xl mx-auto">
          <h2 id="features-heading" className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white">
            Key Platform Capabilities
          </h2>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {KEY_FEATURES.map((feat) => {
            const Icon = feat.icon;
            return (
              <div
                key={feat.title}
                className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-gray-200 dark:border-slate-800 border-l-4 border-l-red-600 shadow-sm hover:shadow-md hover:scale-[1.02] transition duration-300 space-y-2.5"
              >
                <Icon className="w-6 h-6 text-red-600 dark:text-red-500" aria-hidden="true" />
                <h3 className="font-semibold text-gray-900 dark:text-white">{feat.title}</h3>
                <p className="text-sm text-gray-600 dark:text-slate-400 leading-relaxed">{feat.description}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Architecture & Prototype Metrics */}
      <section
        aria-labelledby="stats-heading"
        className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-3xl p-6 sm:p-10 shadow-sm space-y-8 animate-fadeIn"
      >
        <div className="text-center max-w-xl mx-auto">
          <h2 id="stats-heading" className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white">
            Built for Reliability Under Load
          </h2>
          <p className="text-sm text-gray-600 dark:text-slate-400 mt-1">
            Engineered with MongoDB 2dsphere geospatial queries, atomic locking, and real-time WebSockets.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {PLATFORM_METRICS.map((m) => (
            <div
              key={m.label}
              className="bg-gray-50 dark:bg-slate-950 p-5 rounded-2xl border border-gray-200 dark:border-slate-800 border-l-4 border-l-red-600 shadow-sm hover:shadow-md hover:scale-[1.02] transition duration-300 text-center space-y-1.5"
            >
              <div className="text-3xl font-extrabold text-gray-900 dark:text-white">{m.value}</div>
              <div className="text-sm font-semibold text-red-600 dark:text-red-400">{m.label}</div>
              <p className="text-xs text-gray-600 dark:text-slate-400">{m.detail}</p>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap justify-center gap-4 pt-2">
          <Link
            to={user ? `/${user.role}` : '/register'}
            className="bg-red-600 hover:bg-red-700 dark:hover:bg-red-500 text-white px-6 py-3 rounded-xl font-semibold hover:scale-105 hover:shadow-lg transition duration-300"
          >
            {user ? 'Go to Dashboard' : 'Create Requester Account'}
          </Link>
          {!user && (
            <Link
              to="/login"
              className="border-2 border-red-600 text-red-600 hover:bg-red-600 hover:text-white dark:border-red-500/70 dark:text-white dark:hover:bg-red-600/20 px-6 py-3 rounded-xl font-semibold hover:scale-105 hover:shadow-lg transition duration-300"
            >
              Sign In with Demo Account
            </Link>
          )}
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-gray-200 dark:border-slate-800 pt-8 text-center text-xs sm:text-sm text-gray-600 dark:text-slate-500 space-y-1 animate-fadeIn">
        <p>GoldenHour — Emergency Ambulance Dispatch &amp; Hospital Readiness Prototype.</p>
        <p className="text-amber-700 dark:text-amber-400/80">
          Simulation only — not connected to any real emergency dispatch or hospital system.
        </p>
      </footer>
    </div>
  );
}
