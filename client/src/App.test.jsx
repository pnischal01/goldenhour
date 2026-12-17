import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import App from './App.jsx';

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

describe('GoldenHour Client App', () => {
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
      expect(screen.getByText(/How It Works/i)).toBeTruthy();
      expect(screen.getByText(/Four Coordinated User Roles/i)).toBeTruthy();
    });

    const toggleBtn = screen.getByRole('button', { name: /Switch to dark theme/i });
    fireEvent.click(toggleBtn);
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    const toggleBackBtn = screen.getByRole('button', { name: /Switch to light theme/i });
    fireEvent.click(toggleBackBtn);
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });
});
