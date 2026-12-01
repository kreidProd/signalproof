import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { DEFAULT_PORTAL_STATE, clearStoredOpsToken } from '../api';
import { PortalPage } from '../components/PortalPage';
import type { PortalState } from '../types';

describe('SignalProof web-ops', () => {
  beforeEach(() => {
    clearStoredOpsToken();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('enforces Founder Auth Gate and unlocks /ops Command Center with Local Dev Mode', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    render(<App initialPath="/ops" />);

    expect(screen.getByText('Founder Access Required')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Use Local Dev Mode' }));

    await waitFor(() => {
      expect(screen.getByText('Founder Command Center')).toBeInTheDocument();
    });
    expect(screen.getByText('Recurring MRR')).toBeInTheDocument();
    expect(screen.getAllByText(/1840 MB \/ 3200 MB/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Grade-A Pipeline Funnel')).toBeInTheDocument();

    const input = screen.getByLabelText('Target domain');
    fireEvent.change(input, { target: { value: 'newhealthstore.com' } });
    fireEvent.submit(input.closest('form')!);

    await waitFor(() => {
      expect(screen.getByText(/Queued newhealthstore\.com/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Sign Out' }));
    expect(screen.getByText('Founder Access Required')).toBeInTheDocument();
  });

  it('filters Build vs Revenue agents, toggles Pause/Resume, and triggers Sync Stripe', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    render(<App initialPath="/ops" />);

    fireEvent.change(screen.getByLabelText('Founder Access Token'), {
      target: { value: 'sp_ops_secret' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Unlock Command Center' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Inspect fast-coder-b' })).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Inspect watchdog' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Build' }));
    expect(screen.getByRole('button', { name: 'Inspect fast-coder-b' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Inspect watchdog' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Revenue' }));
    expect(screen.queryByRole('button', { name: 'Inspect fast-coder-b' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Inspect watchdog' })).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Pause' })[0]);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resume' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Sync Stripe' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Sync Stripe' })).toBeEnabled();
    });
  });

  it('switches to /portal and displays PCI scope badges and artifact links', () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    render(<App initialPath="/portal" />);

    expect(screen.getByText('Agency 15-Site Portal ($499/mo)')).toBeInTheDocument();
    expect(screen.getByText('2 / 15')).toBeInTheDocument();
    expect(screen.getByText('Merchant-Managed PCI')).toBeInTheDocument();
    expect(screen.getByText('Shopify-Managed')).toBeInTheDocument();
    expect(screen.getByText('Fix Pack PDF')).toBeInTheDocument();
    expect(screen.getByText('PCI CSV')).toBeInTheDocument();
    expect(screen.getAllByText('Proof-of-Fix').length).toBeGreaterThanOrEqual(1);
  });

  it('enforces 15-site limit guard on /portal when 15 domains are monitored', () => {
    const fullPortfolio: PortalState = {
      ...DEFAULT_PORTAL_STATE,
      domains: Array.from({ length: 15 }, (_, idx) => ({
        ...DEFAULT_PORTAL_STATE.domains[0],
        id: `dom-${idx}`,
        domain: `client-${idx}.com`,
      })),
    };

    render(<PortalPage initialState={fullPortfolio} />);
    expect(screen.getByText('15 / 15')).toBeInTheDocument();
    expect(screen.getByText(/15-site limit reached/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add Client Domain' })).toBeDisabled();
  });
});
