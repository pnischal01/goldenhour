import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { apiFetch } from '../lib/api.js';
import { AlertCircle, LogIn } from 'lucide-react';

const ROLE_EMAIL_PRESETS = [
  { label: 'Requester', email: 'requester@goldenhour.demo' },
  { label: 'Driver (AMB-101)', email: 'driver1@goldenhour.demo' },
  { label: 'Hospital Staff', email: 'hospital1@goldenhour.demo' },
  { label: 'Admin', email: 'admin@goldenhour.demo' },
];

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [showDemoQuickFill, setShowDemoQuickFill] = useState(false);

  useEffect(() => {
    if (import.meta.env.PROD) {
      setShowDemoQuickFill(false);
      return;
    }
    apiFetch('/api/health')
      .then((h) => setShowDemoQuickFill(Boolean(h.demoModeEnabled)))
      .catch(() => setShowDemoQuickFill(false));
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const user = await login(email, password);
      navigate(`/${user.role}`, { replace: true });
    } catch (err) {
      setError(err.message || 'Sign in failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-md mx-auto mt-8 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-6 shadow-lg dark:shadow-xl">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-1">Sign in to GoldenHour</h1>
      <p className="text-sm text-gray-600 dark:text-slate-400 mb-6">
        Access your Requester, Driver, Hospital, or Admin console.
      </p>

      {error && (
        <div
          role="alert"
          className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 dark:bg-red-500/10 dark:border-red-500/40 dark:text-red-300 text-sm flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="login-email" className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1">
            Email address
          </label>
          <input
            id="login-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@goldenhour.demo"
            className="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 border border-gray-300 text-gray-900 placeholder-gray-400 dark:bg-slate-950 dark:border-slate-700 dark:text-white dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-red-500"
          />
        </div>

        <div>
          <label htmlFor="login-password" className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1">
            Password
          </label>
          <input
            id="login-password"
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter password"
            className="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 border border-gray-300 text-gray-900 placeholder-gray-400 dark:bg-slate-950 dark:border-slate-700 dark:text-white dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-red-500"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full py-2.5 px-4 rounded-xl bg-red-600 hover:bg-red-700 dark:hover:bg-red-500 disabled:opacity-60 text-white font-semibold flex items-center justify-center gap-2 transition"
        >
          <LogIn className="w-4 h-4" aria-hidden="true" />
          <span>{submitting ? 'Signing in...' : 'Sign in'}</span>
        </button>
      </form>

      {showDemoQuickFill && (
        <div className="mt-6 pt-5 border-t border-gray-200 dark:border-slate-800">
          <p className="text-xs font-medium text-gray-500 dark:text-slate-400 uppercase tracking-wider mb-2">
            Seeded Demo Emails (password printed in server terminal)
          </p>
          <div className="grid grid-cols-2 gap-2">
            {ROLE_EMAIL_PRESETS.map((preset) => (
              <button
                key={preset.email}
                type="button"
                onClick={() => setEmail(preset.email)}
                className="text-left px-2.5 py-2 rounded-lg bg-gray-50 hover:bg-gray-100 border border-gray-200 dark:bg-slate-950 dark:hover:bg-slate-800 dark:border-slate-800 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 transition"
              >
                <div className="font-semibold text-gray-900 dark:text-slate-200">{preset.label}</div>
                <div className="text-gray-500 dark:text-slate-400 truncate">{preset.email}</div>
              </button>
            ))}
          </div>
        </div>
      )}

      <p className="mt-5 text-center text-sm text-gray-600 dark:text-slate-400">
        Need a requester account?{' '}
        <Link to="/register" className="text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300 font-medium">
          Register here
        </Link>
      </p>
    </div>
  );
}
