import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../components/AppShell';
import { ReconciliationLedger } from '../components/order/ReconciliationLedger';
import { api, ApiError, getCsrfToken, resetCsrfContext, setCsrfContext } from '../lib/api';
import { RouterProvider } from '../lib/router';
import { SessionProvider } from '../lib/session';
import type { OrderDetail } from '../lib/types';
import { OrderDetailPage } from '../pages/OrderDetailPage';
import { PublicLandingPage } from '../pages/PublicLandingPage';
import { QueuePage } from '../pages/QueuePage';

vi.mock('../lib/api', async () => {
  const actual = await vi.importActual<typeof import('../lib/api')>('../lib/api');
  return {
    ...actual,
    api: {
      ...actual.api,
      getSession: vi.fn(),
      startDemo: vi.fn(),
      getCatalog: vi.fn(),
      listOrders: vi.fn(),
      getOrder: vi.fn(),
      getOrderReceipts: vi.fn(),
      getOrderCases: vi.fn(),
      getOrderEvents: vi.fn(),
    },
  };
});

const buyerUser = {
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

const baseOrderDetail: OrderDetail = {
  id: 'po-big',
  line_id: 'line-big',
  number: 'AF-9999',
  supplier: {
    id: 's1',
    code: 'NORTHWIND-LONG-01',
    name: 'Aleksandra Wiśniewska-Kowalczyk Ferroalloys & Industrial Supply Holdings Ltd.',
  },
  material: {
    id: 'm1',
    code: 'CPC-98-SPECIAL',
    name: 'Calcined Petroleum Coke Carbon Additive Ultra-Low Sulfur Grade',
    grade: 'CPC-98',
    spec_ref: 'SPEC-IND-2026-REV14',
    spec_revision: 14,
  },
  ordered_kg: '999999.999',
  tolerance_pct: '0.50',
  due_date: '2026-12-31',
  status: 'OPEN',
  progress: 'PARTIALLY_ACCEPTED',
  received_kg: '1000099.999',
  accepted_kg: '999999.999',
  rejected_kg: '100.000',
  pending_kg: '0.000',
  outstanding_kg: '0.000',
  receivable_kg: '0.000',
  open_case_count: 1,
  total_case_count: 1,
  receipt_count: 2,
  inspected_receipt_count: 2,
  out_of_tolerance_count: 0,
  version: 5,
  issuer_id: 'u1',
  issuer_label: 'Priya Nair (Buyer)',
  is_issuer: true,
  closed_at: null,
  created_at: '2026-12-22T07:30:00Z',
  blockers: ['1 discrepancy case remains open.'],
  allowed_actions: {
    can_post_receipt: false,
    can_inspect_receipt: false,
    can_resolve_case: true,
    can_close_order: false,
  },
  links: {
    receipts: '/api/v1/orders/po-big/receipts/',
    cases: '/api/v1/orders/po-big/cases/',
    events: '/api/v1/orders/po-big/events/',
  },
};

function renderWithProviders(node: React.ReactNode, initialPath = '/') {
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

describe('Phase 3 Redesign Regression Suite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
  });

  it('PublicLandingPage shows weighbridge hero and interactive 4-checkpoint AF-1056 replay', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getSession).mockResolvedValue({
      authenticated: false,
      is_demo: false,
      features: { demo_enabled: true, registration_enabled: false },
      demo: null,
      user: null,
    });

    renderWithProviders(<PublicLandingPage />, '/');

    expect(
      await screen.findByRole('heading', {
        name: /The truck arrived\.\s*Can we close the order\?/i,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('img', {
        name: /Technical side view of a bulk material truck on a weighbridge/i,
      })
    ).toBeInTheDocument();

    // Registration disabled hides Create workspace links
    expect(
      screen.queryByRole('link', { name: /create workspace/i })
    ).not.toBeInTheDocument();

    // Checkpoint 1 (default): v3, 4,400.000 accepted, 100.000 outstanding, 1 open case
    const step1 = screen.getByRole('button', { name: /01.*QA decision/i });
    expect(step1).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('4,400.000')).toBeInTheDocument();
    expect(screen.getByText('1 open case')).toBeInTheDocument();

    // Checkpoint 2: v5, 4,600.000 received, 4,500.000 accepted, 0.000 outstanding, 1 open case
    const step2 = screen.getByRole('button', { name: /02.*Replacement accepted/i });
    await user.click(step2);
    expect(step2).toHaveAttribute('aria-pressed', 'true');
    expect(step1).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('4,600.000')).toBeInTheDocument();
    expect(screen.getByText('1 open case')).toBeInTheDocument();

    // Checkpoint 3: v6, Ready to close, 0 open cases
    const step3 = screen.getByRole('button', { name: /03.*Case resolved/i });
    await user.click(step3);
    expect(step3).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Ready to close')).toBeInTheDocument();
    expect(screen.getByText('0 open cases')).toBeInTheDocument();

    // Checkpoint 4: v7, Closed
    const step4 = screen.getByRole('button', { name: /04.*Order closed/i });
    await user.click(step4);
    expect(step4).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/Order closed and read-only/i)).toBeInTheDocument();
  });

  it('PublicLandingPage disables Explore live demo when demo_enabled is false', async () => {
    vi.mocked(api.getSession).mockResolvedValue({
      authenticated: false,
      is_demo: false,
      features: { demo_enabled: false, registration_enabled: true },
      demo: null,
      user: null,
    });

    renderWithProviders(<PublicLandingPage />, '/');

    const demoBtn = await screen.findByRole('button', { name: /explore live demo/i });
    expect(demoBtn).toBeDisabled();
    expect(
      screen.getByText(/interactive demo is currently turned off/i)
    ).toBeInTheDocument();
  });

  it('AppShell renders strictly one exit control per mode (Exit demo vs Sign out)', async () => {
    vi.mocked(api.getSession).mockResolvedValue({
      authenticated: true,
      is_demo: true,
      features: { demo_enabled: true, registration_enabled: true },
      demo: { active_persona: 'BUYER' },
      user: buyerUser,
    });

    const { unmount } = renderWithProviders(
      <AppShell>
        <div>Body</div>
      </AppShell>,
      '/app/orders'
    );

    expect(await screen.findByText('Body')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /exit demo/i })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /sign out/i })).not.toBeInTheDocument();

    unmount();

    vi.mocked(api.getSession).mockResolvedValue({
      authenticated: true,
      is_demo: false,
      features: { demo_enabled: true, registration_enabled: true },
      demo: null,
      user: buyerUser,
    });

    renderWithProviders(
      <AppShell>
        <div>Employee body</div>
      </AppShell>,
      '/app/orders'
    );

    expect(await screen.findByText('Employee body')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /exit demo/i })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /sign out/i }).length).toBeGreaterThanOrEqual(1);
  });

  it('QueuePage renders passive waiting states as plain text, not buttons', async () => {
    vi.mocked(api.getSession).mockResolvedValue({
      authenticated: true,
      is_demo: false,
      user: buyerUser,
    });
    vi.mocked(api.getCatalog).mockResolvedValue({
      suppliers: [{ id: 's1', code: 'KAL', name: 'Kalinga Metals' }],
      materials: [],
    });
    vi.mocked(api.listOrders).mockResolvedValue({
      count: 1,
      page: 1,
      page_size: 25,
      results: [
        {
          id: 'po-wait',
          line_id: 'ln-wait',
          number: 'AF-2001',
          supplier_id: 's1',
          supplier_code: 'KAL',
          supplier_name: 'Kalinga Metals',
          material_name: 'Carbon additive',
          grade: 'CPC-98',
          spec_ref: 'SPEC-01',
          spec_revision: 1,
          ordered_kg: '4500.000',
          tolerance_pct: '0.50',
          due_date: '2026-12-31',
          status: 'OPEN',
          progress: 'AWAITING_RECEIPT',
          received_kg: '0.000',
          accepted_kg: '0.000',
          rejected_kg: '0.000',
          pending_kg: '0.000',
          outstanding_kg: '4500.000',
          receivable_kg: '4500.000',
          open_case_count: 0,
          total_case_count: 0,
          version: 1,
          issuer_label: 'Priya Nair (Buyer)',
          is_issuer: true,
          next_action: 'Waiting for delivery',
          created_at: '2026-12-22T07:30:00Z',
        },
      ],
    });

    renderWithProviders(<QueuePage />, '/app/orders');

    expect(await screen.findAllByText('Waiting for Stores')).not.toHaveLength(0);
    expect(
      screen.queryByRole('button', { name: /waiting for stores/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: /waiting for stores/i })
    ).not.toBeInTheDocument();
  });

  it('ReconciliationLedger handles large decimal replacement over-receipt safely', () => {
    render(<ReconciliationLedger order={baseOrderDetail} />);
    expect(screen.getByText('1,000,099.999 kg')).toBeInTheDocument();
    expect(screen.getAllByText('999,999.999 kg').length).toBeGreaterThanOrEqual(2);
    expect(
      screen.getByText(/exceeds the ordered 999,999\.999 kg because/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Rounded percentages are visual indicators only/i)
    ).toBeInTheDocument();
  });

  it('OrderDetailPage rejects tampered external af_last_queue_url values', async () => {
    sessionStorage.setItem('af_last_queue_url', 'https://evil.example/phish');
    vi.mocked(api.getSession).mockResolvedValue({
      authenticated: true,
      is_demo: false,
      user: buyerUser,
    });
    vi.mocked(api.getOrder).mockResolvedValue(baseOrderDetail);
    vi.mocked(api.getOrderReceipts).mockResolvedValue({
      count: 0,
      page: 1,
      page_size: 25,
      results: [],
    });
    vi.mocked(api.getOrderCases).mockResolvedValue({
      count: 0,
      page: 1,
      page_size: 25,
      results: [],
    });
    vi.mocked(api.getOrderEvents).mockResolvedValue({
      count: 0,
      page: 1,
      page_size: 25,
      results: [],
    });

    renderWithProviders(<OrderDetailPage orderId="po-big" />, '/app/orders/po-big');

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'AF-9999' })).toBeInTheDocument();
    });
    const backLink = screen.getByRole('link', { name: /back to work queue/i });
    expect(backLink).toHaveAttribute('href', '/app/orders');
  });

  it('getCsrfToken ignores competing legacy or suffix-matched cookies and honors exact name', () => {
    resetCsrfContext();
    const cookies =
      'csrftoken=legacy_wrong; other_csrftoken=suffix_wrong; af_hardened_csrftoken=exact_ok';

    // Exact cookie name wins regardless of cookie ordering
    expect(getCsrfToken('af_hardened_csrftoken', cookies)).toBe('exact_ok');
    // Missing exact cookie returns null (never falls back to csrftoken or suffix match)
    expect(getCsrfToken('missing_exact_cookie', cookies)).toBeNull();
    // Server-issued masked token takes precedence when no override is supplied
    setCsrfContext({ csrfToken: 'masked_server_token', csrfCookieName: 'af_hardened_csrftoken' });
    expect(getCsrfToken()).toBe('masked_server_token');
    resetCsrfContext();
  });

  it('QueuePage derives Stores Record delivery from structured state even when next_action says Awaiting', async () => {
    const storesUser = { ...buyerUser, role: 'STORES' as const, display_name: 'Rohan (Stores)' };
    vi.mocked(api.getSession).mockResolvedValue({
      authenticated: true,
      is_demo: false,
      user: storesUser,
    });
    vi.mocked(api.getCatalog).mockResolvedValue({
      suppliers: [{ id: 's1', code: 'KAL', name: 'Kalinga Metals' }],
      materials: [],
    });
    vi.mocked(api.listOrders).mockResolvedValue({
      count: 1,
      page: 1,
      page_size: 25,
      results: [
        {
          id: 'po-1056',
          line_id: 'ln-1056',
          number: 'AF-1056',
          supplier_id: 's1',
          supplier_code: 'KAL',
          supplier_name: 'Kalinga Metals',
          material_name: 'Carbon additive',
          grade: 'CPC-98',
          spec_ref: 'AF-SPEC-05',
          spec_revision: 1,
          ordered_kg: '4500.000',
          tolerance_pct: '0.50',
          due_date: '2027-01-09',
          status: 'OPEN',
          progress: 'AWAITING_RECEIPT',
          received_kg: '0.000',
          accepted_kg: '0.000',
          rejected_kg: '0.000',
          pending_kg: '0.000',
          outstanding_kg: '4500.000',
          receivable_kg: '4500.000',
          open_case_count: 0,
          total_case_count: 0,
          version: 1,
          issuer_label: 'Priya Nair (Buyer)',
          is_issuer: false,
          next_action: 'Awaiting first receipt',
          created_at: '2026-12-22T07:30:00Z',
        },
      ],
    });

    renderWithProviders(<QueuePage />, '/app/orders');

    const links = await screen.findAllByRole('link', { name: /record delivery/i });
    expect(links.length).toBeGreaterThanOrEqual(1);
  });

  it('DemoBanner displays actionable switch failure with support ID, Retry, and Dismiss', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getSession).mockResolvedValue({
      authenticated: true,
      is_demo: true,
      features: { demo_enabled: true, registration_enabled: false },
      demo: { active_persona: 'BUYER' },
      user: buyerUser,
    });
    const switchSpy = vi.spyOn(api, 'switchDemoPersona').mockRejectedValueOnce(
      new ApiError({
        status: 500,
        code: 'INTERNAL_ERROR',
        message: 'Unexpected error',
        requestId: 'req_switch_fail_99',
      })
    );

    renderWithProviders(
      <AppShell>
        <div>Body</div>
      </AppShell>,
      '/app/orders'
    );

    await screen.findByText('Body');
    await user.click(screen.getByRole('button', { name: /^Stores$/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/Couldn’t switch to Stores\. You’re still the Buyer\./i);
    expect(alert).toHaveTextContent(/req_switch_fail_99/i);
    expect(screen.getByRole('button', { name: /^retry$/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /dismiss error/i }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    switchSpy.mockRestore();
  });

  it('OrderDetailPage shows Waiting for Stores at v1 instead of duplicate Closure blockers button', async () => {
    vi.mocked(api.getSession).mockResolvedValue({
      authenticated: true,
      is_demo: false,
      user: buyerUser,
    });
    vi.mocked(api.getOrder).mockResolvedValue({
      ...baseOrderDetail,
      number: 'AF-1056',
      version: 1,
      progress: 'AWAITING_RECEIPT',
      received_kg: '0.000',
      accepted_kg: '0.000',
      rejected_kg: '0.000',
      pending_kg: '0.000',
      outstanding_kg: '4500.000',
      receivable_kg: '4500.000',
      open_case_count: 0,
      total_case_count: 0,
      receipt_count: 0,
      inspected_receipt_count: 0,
      blockers: ['Accepted quantity is 0.000 kg; 4,500.000 kg remains outstanding.'],
    });
    vi.mocked(api.getOrderReceipts).mockResolvedValue({ count: 0, page: 1, page_size: 25, results: [] });
    vi.mocked(api.getOrderCases).mockResolvedValue({ count: 0, page: 1, page_size: 25, results: [] });
    vi.mocked(api.getOrderEvents).mockResolvedValue({ count: 1, page: 1, page_size: 25, results: [] });

    renderWithProviders(<OrderDetailPage orderId="po-big" />, '/app/orders/po-big');

    expect(
      await screen.findByText(/Waiting for Stores to record the first delivery\./i)
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /closure blockers/i })).not.toBeInTheDocument();
  });
});
