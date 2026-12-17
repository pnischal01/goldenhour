import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import App from './App.jsx';

describe('GoldenHour Client App', () => {
  beforeEach(() => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({ error: { message: 'Authentication required' } }),
    });
  });

  it('renders simulation disclaimer and login screen when unauthenticated', async () => {
    render(<App />);
    expect(screen.getByText(/SIMULATION PROTOTYPE ONLY/i)).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByText(/Sign in to GoldenHour/i)).toBeTruthy();
    });
  });
});
