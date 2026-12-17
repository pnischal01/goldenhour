import { Link, useLocation } from 'react-router-dom';
import { AlertTriangle, Activity, LogOut, Shield, Truck, Building2, Siren } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';

const ROLE_HOME = {
  requester: '/requester',
  driver: '/driver',
  hospital: '/hospital',
  admin: '/admin',
};

export function Layout({ children }) {
  const { user, logout } = useAuth();
  const location = useLocation();

  return (
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100">
      <div
        role="banner"
        aria-label="Simulation Notice"
        className="bg-amber-500/15 border-b border-amber-500/40 text-amber-200 px-4 py-2 text-xs sm:text-sm flex items-center justify-center gap-2 text-center"
      >
        <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" aria-hidden="true" />
        <span>
          <strong>SIMULATION PROTOTYPE ONLY:</strong> GoldenHour is not a real emergency service. For real emergencies, dial 911 / 112 / local emergency services.
        </span>
      </div>

      <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link
            to="/"
            className="flex items-center gap-2.5 font-bold text-lg tracking-tight text-white hover:opacity-90"
          >
            <span className="p-1.5 rounded-lg bg-red-600 text-white">
              <Activity className="w-5 h-5" aria-hidden="true" />
            </span>
            <span>GoldenHour</span>
            <span className="hidden sm:inline-block text-xs font-medium px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
              Dispatch Sim
            </span>
          </Link>

          <nav aria-label="Primary navigation" className="flex items-center gap-3">
            {user ? (
              <>
                <Link
                  to={ROLE_HOME[user.role] || '/'}
                  className="px-3 py-1.5 rounded-lg text-sm font-medium bg-red-600/20 hover:bg-red-600/30 text-red-200 border border-red-500/40 transition"
                >
                  Console
                </Link>
                <span className="hidden md:flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full bg-slate-800 border border-slate-700 text-slate-300">
                  {user.role === 'requester' && <Siren className="w-3.5 h-3.5 text-red-400" />}
                  {user.role === 'driver' && <Truck className="w-3.5 h-3.5 text-cyan-400" />}
                  {user.role === 'hospital' && <Building2 className="w-3.5 h-3.5 text-emerald-400" />}
                  {user.role === 'admin' && <Shield className="w-3.5 h-3.5 text-amber-400" />}
                  <span className="capitalize font-medium">{user.role}</span>
                  <span className="text-slate-500">•</span>
                  <span>{user.name}</span>
                </span>
                <button
                  type="button"
                  onClick={logout}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition"
                >
                  <LogOut className="w-4 h-4" aria-hidden="true" />
                  <span>Sign out</span>
                </button>
              </>
            ) : (
              <div className="flex items-center gap-2">
                <Link
                  to="/login"
                  className={`px-3 py-1.5 rounded-lg text-sm font-medium transition ${
                    location.pathname === '/login'
                      ? 'bg-red-600 text-white'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  Sign in
                </Link>
                <Link
                  to="/register"
                  className={`px-3 py-1.5 rounded-lg text-sm font-medium transition ${
                    location.pathname === '/register'
                      ? 'bg-red-600 text-white'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700'
                  }`}
                >
                  Register
                </Link>
              </div>
            )}
          </nav>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
        {children}
      </main>
    </div>
  );
}
