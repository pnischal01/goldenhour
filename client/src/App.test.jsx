import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from './App.jsx';
import { SeverityBadge } from './components/SeverityBadge.jsx';
import { CountdownRing } from './components/CountdownRing.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { AuthProvider } from './context/AuthContext.jsx';

vi.mock('leaflet', () => {
  const mapInstance = {
    remove: vi.fn(),
    on: vi.fn(),
    fitBounds: vi.fn(),
    setView: vi.fn(),
  };
  const layerGroupInstance = {
    addTo: vi.fn().mockReturnThis(),
    clearLayers: vi.fn(),
  };
  return {
    default: {
      map: vi.fn(() => mapInstance),
      tileLayer: vi.fn(() => ({ addTo: vi.fn() })),
      layerGroup: vi.fn(() => layerGroupInstance),
      divIcon: vi.fn(() => ({})),
      marker: vi.fn(() => ({ bindPopup: vi.fn().mockReturnThis(), addTo: vi.fn() })),
      polyline: vi.fn(() => ({ addTo: vi.fn() })),
      circleMarker: vi.fn(() => ({ bindPopup: vi.fn().mockReturnThis(), addTo: vi.fn() })),
    },
  };
});

describe('GoldenHour Client UI & Phase 8 Polish', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove('dark');
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({ error: { message: 'Authentication required' } }),
    });
  });

  it('renders light theme by default, landing page at root, and toggles to dark mode', async () => {
    render(<App />);
    expect(screen.getByText(/SIMULATION PROTOTYPE ONLY/i)).toBeTruthy();
    expect(document.documentElement.classList.contains('dark')).toBe(false);

    await waitFor(() => {
      expect(screen.getByText(/Every Second Matters/i)).toBeTruthy();
      expect(screen.getByText(/Emergency Guest SOS/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Switch to dark theme/i }));
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: /Switch to light theme/i }));
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  it('renders SeverityBadge with both text and SVG icon and CountdownRing timer', () => {
    const { container } = render(
      <div>
        <SeverityBadge severity="CRITICAL" />
        <CountdownRing secondsLeft={12} totalSeconds={20} label="Offer countdown" />
      </div>
    );
    expect(screen.getByText('CRITICAL')).toBeTruthy();
    expect(container.querySelectorAll('svg').length).toBe(2);
    expect(screen.getByRole('timer', { name: /12 seconds remaining/i })).toBeTruthy();
  });

  it('hides demo quick-fill login presets when demoModeEnabled is false (production)', async () => {
    global.fetch = vi.fn((url) => {
      if (String(url).includes('/api/health')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({ ok: true, demoModeEnabled: false }),
        });
      }
      return Promise.resolve({
        ok: false,
        status: 401,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({ error: { message: 'Unauthorized' } }),
      });
    });

    render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <AuthProvider>
          <LoginPage />
        </AuthProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Sign in to GoldenHour/i)).toBeTruthy();
    });
    expect(screen.queryByText(/Seeded Demo Emails/i)).toBeNull();
  });
});
