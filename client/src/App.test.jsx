import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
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
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({ error: { message: 'Authentication required' } }),
    });
  });

  it('renders simulation disclaimer and landing page at root route', async () => {
    render(<App />);
    expect(screen.getByText(/SIMULATION PROTOTYPE ONLY/i)).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByText(/Every Second Matters/i)).toBeTruthy();
      expect(screen.getByText(/How It Works/i)).toBeTruthy();
      expect(screen.getByText(/Four Coordinated User Roles/i)).toBeTruthy();
    });
  });
});
