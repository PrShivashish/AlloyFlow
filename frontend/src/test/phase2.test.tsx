import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../components/AppShell';
import { ReconciliationLedger } from '../components/order/ReconciliationLedger';
import { api } from '../lib/api';
import { RouterProvider } from '../lib/router';
import { SessionProvider } from '../lib/session';
import type { OrderDetail } from '../lib/types';
import { OrderDetailPage } from '../pages/OrderDetailPage';
import { PublicLandingPage } from '../pages/PublicLandingPage';

vi.mock('../lib/api', async () => {
  const actual = await vi.importActual<typeof import('../lib/api')>('../lib/api');
  return {
    ...actual,
    api: {
      ...actual.api,
      getSession: vi.fn(),
      startDemo: vi.fn(),
      switchDemoPersona: vi.fn(),
      resetDemo: vi.fn(),
      endDemo: vi.fn(),
      getOrder: vi.fn(),
      getOrderReceipts: vi.fn(),
      getOrderCases: vi.fn(),
      getOrderEvents: vi.fn(),
    },
  };
});

const baseUser = {
  id: 'u1',
  username: 'east.buyer1',
  display_name: 'Priya Nair (Buyer)',
  role: 'BUYER' as const,
  plant: {
    id: 'p1',
    code: 'EAST',
    name: 'East Foundry',
    organization_name: 'AlloyFlow Demo Org A',
    timezone: 'Asia/Kolkata',
  },
};

const sampleOrder: OrderDetail = {
  id: 'po-1042',
  line_id: 'line-1042',
  number: 'AF-1042',
  supplier: { id: 's1', code: 'ORION', name: 'Orion Recyclers' },
  material: {
    id: 'm1',
    code: 'MS-A',
    name: 'Baled steel scrap',
    grade: 'MS-A',
    spec_ref: 'DEMO-01',
    spec_revision: 3,
  },
  ordered_kg: '10000.000',
  tolerance_pct: '0.50',
  due_date: '2026-12-31',
  status: 'OPEN',
  progress: 'PARTIALLY_ACCEPTED',
  received_kg: '5940.000',
  accepted_kg: '5840.000',
  rejected_kg: '100.000',
  pending_kg: '0.000',
  outstanding_kg: '4160.000',
  receivable_kg: '4160.000',
  open_case_count: 2,
  total_case_count: 51,
  receipt_count: 51,
  inspected_receipt_count: 51,
  out_of_tolerance_count: 1,
  version: 3,
  issuer_id: 'u1',
  issuer_label: 'Priya Nair (Buyer)',
  is_issuer: true,
  closed_at: null,
  created_at: '2026-12-22T07:30:00Z',
  blockers: [],
  allowed_actions: {
    can_post_receipt: false,
    can_inspect_receipt: false,
    can_resolve_case: true,
    can_close_order: false,
  },
  links: {
    receipts: '/api/v1/orders/po-1042/receipts/',
    cases: '/api/v1/orders/po-1042/cases/',
    events: '/api/v1/orders/po-1042/events/',
  },
};

function withProviders(node: React.ReactNode, initialPath = '/') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <RouterProvider initialPath={initialPath}>
        <SessionProvider>{node}</SessionProvider>
      </RouterProvider>
    </QueryClientProvider>
  );
}

describe('Phase 2 Public Entry, Demo Controls, Ledger Label & Pagination', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('PublicLandingPage renders 3 CTAs and Explore Live Demo calls startDemo on click', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getSession).mockResolvedValue({
      authenticated: false,
      is_demo: false,
      features: { demo_enabled: true, registration_enabled: true },
      demo: null,
      user: null,
    });
    vi.mocked(api.startDemo).mockResolvedValue({
      authenticated: true,
      is_demo: true,
      features: { demo_enabled: true, registration_enabled: true },
      demo: { active_persona: 'BUYER' },
      user: baseUser,
    });

    withProviders(<PublicLandingPage />, '/');

    const demoBtn = await screen.findByRole('button', { name: /explore live demo/i });
    expect(screen.getAllByRole('link', { name: /^sign in$/i }).length).toBeGreaterThanOrEqual(1);
    expect(
      screen.getAllByRole('link', { name: /create account/i }).length
    ).toBeGreaterThanOrEqual(1);
    expect(api.startDemo).not.toHaveBeenCalled();

    await user.click(demoBtn);

    await waitFor(() => {
      expect(api.startDemo).toHaveBeenCalledTimes(1);
    });
  });

  it('AppShell hides DemoBanner and persona switcher for real employees', async () => {
    vi.mocked(api.getSession).mockResolvedValue({
      authenticated: true,
      is_demo: false,
      features: { demo_enabled: true, registration_enabled: true },
      demo: null,
      user: baseUser,
    });

    withProviders(
      <AppShell>
        <div>Workspace content</div>
      </AppShell>,
      '/app/orders'
    );

    expect(await screen.findByText('Workspace content')).toBeInTheDocument();
    expect(screen.queryByText(/Interactive Demo Mode/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: /switch demo persona/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /reset demo/i })).not.toBeInTheDocument();
  });

  it('AppShell renders DemoBanner with persona switcher and Reset Demo for demo sessions', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getSession).mockResolvedValue({
      authenticated: true,
      is_demo: true,
      features: { demo_enabled: true, registration_enabled: true },
      demo: { active_persona: 'BUYER' },
      user: baseUser,
    });
    vi.mocked(api.switchDemoPersona).mockResolvedValue({
      authenticated: true,
      is_demo: true,
      features: { demo_enabled: true, registration_enabled: true },
      demo: { active_persona: 'QA' },
      user: { ...baseUser, role: 'QA', display_name: 'Meera Iyer (QA)' },
    });

    withProviders(
      <AppShell>
        <div>Demo workspace content</div>
      </AppShell>,
      '/app/orders'
    );

    expect(
      await screen.findByRole('region', { name: /Interactive Demo Mode/i })
    ).toBeInTheDocument();
    expect(screen.getByText(/Private demo/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /reset demo/i })).toBeInTheDocument();

    const qaBtn = screen.getByRole('button', { name: /^QA$/i });
    await user.click(qaBtn);

    await waitFor(() => {
      expect(api.switchDemoPersona).toHaveBeenCalledWith('QA');
    });
  });

  it('ReconciliationLedger displays "Rejected (not counted toward PO)" instead of "replaced externally"', () => {
    render(<ReconciliationLedger order={sampleOrder} />);
    expect(screen.getByText('Rejected (not counted toward PO)')).toBeInTheDocument();
    expect(screen.queryByText(/replaced externally/i)).not.toBeInTheDocument();
  });

  it('OrderDetailPage paginates receipts, cases, and events with page_size=25', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getSession).mockResolvedValue({
      authenticated: true,
      is_demo: false,
      user: baseUser,
    });
    vi.mocked(api.getOrder).mockResolvedValue(sampleOrder);
    vi.mocked(api.getOrderReceipts).mockResolvedValue({
      count: 51,
      page: 1,
      page_size: 25,
      results: [
        {
          id: 'rcpt-1',
          line_id: 'line-1042',
          challan: 'DC-701',
          ticket: 'WB-501',
          lot: 'L-71',
          declared_kg: '6000.000',
          gross_kg: '23940.000',
          tare_kg: '18000.000',
          net_kg: '5940.000',
          variance_kg: '-60.000',
          allowed_variance_kg: '30.000',
          within_tolerance: false,
          result: 'MIXED',
          recorded_by_label: 'Vikram Singh (Stores)',
          created_at: '2026-12-22T08:00:00Z',
          inspection: null,
          cases: [],
        },
      ],
    });
    vi.mocked(api.getOrderCases).mockResolvedValue({
      count: 51,
      page: 1,
      page_size: 25,
      results: [],
    });
    vi.mocked(api.getOrderEvents).mockResolvedValue({
      count: 101,
      page: 1,
      page_size: 25,
      results: [],
    });

    withProviders(<OrderDetailPage orderId="po-1042" />, '/app/orders/po-1042');

    expect(await screen.findByRole('heading', { name: 'AF-1042' })).toBeInTheDocument();
    await waitFor(() => {
      expect(api.getOrderReceipts).toHaveBeenCalledWith('po-1042', 1, 25);
      expect(api.getOrderCases).toHaveBeenCalledWith('po-1042', 1, 25);
      expect(api.getOrderEvents).toHaveBeenCalledWith('po-1042', 1, 25);
    });

    const nextReceiptsBtn = await screen.findByRole('button', {
      name: /Next page \(Delivery receipts pagination\)/i,
    });
    await user.click(nextReceiptsBtn);

    await waitFor(() => {
      expect(api.getOrderReceipts).toHaveBeenCalledWith('po-1042', 2, 25);
    });

    const nextCasesBtn = await screen.findByRole('button', {
      name: /Next page \(Discrepancy cases pagination\)/i,
    });
    await user.click(nextCasesBtn);

    await waitFor(() => {
      expect(api.getOrderCases).toHaveBeenCalledWith('po-1042', 2, 25);
    });

    const nextEventsBtn = await screen.findByRole('button', {
      name: /Next page \(Audit history pagination\)/i,
    });
    await user.click(nextEventsBtn);

    await waitFor(() => {
      expect(api.getOrderEvents).toHaveBeenCalledWith('po-1042', 2, 25);
    });
  });
});
