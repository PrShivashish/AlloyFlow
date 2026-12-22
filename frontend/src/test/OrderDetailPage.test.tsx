import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReceiptFormModal } from '../components/order/ReceiptFormModal';
import { api, ApiError } from '../lib/api';
import { RouterProvider } from '../lib/router';
import { SessionProvider } from '../lib/session';
import type { OrderDetail } from '../lib/types';
import { OrderDetailPage } from '../pages/OrderDetailPage';

vi.mock('../lib/api', async () => {
  const actual = await vi.importActual<typeof import('../lib/api')>('../lib/api');
  return {
    ...actual,
    api: {
      ...actual.api,
      getSession: vi.fn(),
      getOrder: vi.fn(),
      getOrderReceipts: vi.fn(),
      getOrderCases: vi.fn(),
      getOrderEvents: vi.fn(),
      createReceipt: vi.fn(),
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

const af1042Order: OrderDetail = {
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
  total_case_count: 2,
  receipt_count: 1,
  inspected_receipt_count: 1,
  out_of_tolerance_count: 1,
  version: 3,
  issuer_id: 'u1',
  issuer_label: 'Priya Nair (Buyer)',
  is_issuer: true,
  closed_at: null,
  created_at: '2026-12-22T07:30:00Z',
  blockers: [
    'Accepted quantity is 5,840.000 kg; 4,160.000 kg remains outstanding.',
    '2 discrepancy cases remain open.',
  ],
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

function renderDetail() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <RouterProvider initialPath="/orders/po-1042">
        <SessionProvider>
          <OrderDetailPage orderId="po-1042" />
        </SessionProvider>
      </RouterProvider>
    </QueryClientProvider>
  );
}

describe('OrderDetailPage AF-1042', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.getSession).mockResolvedValue({ authenticated: true, user: buyerUser });
    vi.mocked(api.getOrder).mockResolvedValue(af1042Order);
    vi.mocked(api.getOrderReceipts).mockResolvedValue({
      count: 1,
      page: 1,
      page_size: 50,
      results: [
        {
          id: 'r1',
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
          recorded_by_label: 'Rohan Verma (Stores)',
          created_at: '2026-12-22T07:35:00Z',
          inspection: {
            id: 'i1',
            evidence_ref: 'QC-71',
            accepted_kg: '5840.000',
            rejected_kg: '100.000',
            rejection_code: 'MIXED_MATERIAL',
            rejection_label: 'Segregated mixed material',
            note: 'Segregated mixed material found inside bale.',
            inspector_label: 'Meera Iyer (QA)',
            created_at: '2026-12-22T07:40:00Z',
          },
          cases: [
            {
              id: 'c1',
              kind: 'WEIGHT',
              status: 'OPEN',
              affected_kg: '-60.000',
              label: 'Weight short by 60.000 kg',
            },
            {
              id: 'c2',
              kind: 'QUALITY',
              status: 'OPEN',
              affected_kg: '100.000',
              label: 'Segregated mixed material: 100.000 kg',
            },
          ],
        },
      ],
    });
    vi.mocked(api.getOrderCases).mockResolvedValue({
      count: 2,
      page: 1,
      page_size: 50,
      results: [
        {
          id: 'c1',
          receipt_id: 'r1',
          ticket: 'WB-501',
          challan: 'DC-701',
          lot: 'L-71',
          kind: 'WEIGHT',
          status: 'OPEN',
          affected_kg: '-60.000',
          label: 'Weight short by 60.000 kg',
          owner_id: 'u1',
          owner_label: 'Priya Nair (Buyer)',
          is_owner: true,
          evidence_ref_source: 'DC-701',
          opened_at: '2026-12-22T07:35:00Z',
          outcome: null,
          outcome_label: null,
          resolution_evidence_ref: null,
          resolution_note: null,
          resolver_label: null,
          resolved_at: null,
        },
      ],
    });
    vi.mocked(api.getOrderEvents).mockResolvedValue({
      count: 1,
      page: 1,
      page_size: 100,
      results: [
        {
          id: 'evt-1',
          version: 1,
          action: 'PO_ISSUED',
          reference: 'AF-1042',
          actor_label: 'Priya Nair (Buyer)',
          role: 'BUYER',
          request_id: 'req_issue',
          before_quantities: {},
          after_quantities: {
            received_kg: '0.000',
            accepted_kg: '0.000',
            rejected_kg: '0.000',
            pending_kg: '0.000',
            outstanding_kg: '10000.000',
            receivable_kg: '10000.000',
          },
          related_case_ids: [],
          created_at: '2026-12-22T07:30:00Z',
        },
      ],
    });
  });

  it('renders exact AF-1042 ledger balances and resolve modal notice', async () => {
    const user = userEvent.setup();
    renderDetail();

    expect(await screen.findByRole('heading', { name: 'AF-1042' })).toBeInTheDocument();
    expect(screen.getByText('10,000.000 kg')).toBeInTheDocument();
    expect(screen.getByText('5,840.000 kg')).toBeInTheDocument();
    expect(screen.getByText('100.000 kg')).toBeInTheDocument();
    expect(screen.getAllByText('4,160.000 kg').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('2 open cases')).toBeInTheDocument();

    await user.click(await screen.findByRole('button', { name: /resolve case/i }));
    expect(
      await screen.findByText('Order quantities will stay unchanged.')
    ).toBeInTheDocument();
  });

  it('preserves Idempotency-Key on lost response and retries identical request', async () => {
    const user = userEvent.setup();
    const onRefreshOrder = vi.fn().mockResolvedValue(undefined);
    const onSuccess = vi.fn();

    vi.mocked(api.createReceipt)
      .mockRejectedValueOnce(
        new ApiError({
          status: 503,
          code: 'SERVICE_BUSY',
          message: 'Service busy',
        })
      )
      .mockResolvedValueOnce({
        resource_id: 'r-new',
        order_id: 'po-1042',
        line_id: 'line-1042',
        net_kg: '4160.000',
        variance_kg: '0.000',
        case_ids: [],
        version: 4,
        replayed: false,
        request_id: 'req_ok',
      });

    render(
      <RouterProvider>
        <ReceiptFormModal
          open={true}
          onClose={vi.fn()}
          order={af1042Order}
          onSuccess={onSuccess}
          onRefreshOrder={onRefreshOrder}
        />
      </RouterProvider>
    );

    await user.type(screen.getByLabelText(/challan reference/i), 'DC-702');
    await user.type(screen.getByLabelText(/weighbridge ticket/i), 'WB-502');
    await user.type(screen.getByLabelText(/lot reference/i), 'L-72');
    await user.type(screen.getByLabelText(/declared \(kg\)/i), '4160');
    await user.type(screen.getByLabelText(/loaded gross/i), '22160');
    await user.type(screen.getByLabelText(/empty tare/i), '18000');

    await user.click(screen.getByRole('button', { name: /post delivery receipt/i }));

    expect(
      await screen.findByText(/We could not confirm whether this saved/i)
    ).toBeInTheDocument();

    const firstCallKey = vi.mocked(api.createReceipt).mock.calls[0][2];
    const retryButtons = screen.getAllByRole('button', { name: /retry identical request/i });
    await user.click(retryButtons[0]);

    await waitFor(() => {
      expect(onSuccess).toHaveBeenCalledTimes(1);
    });
    const secondCallKey = vi.mocked(api.createReceipt).mock.calls[1][2];
    expect(secondCallKey).toBe(firstCallKey);
  });

  it('shows stale-version conflict message and refreshes order while preserving inputs', async () => {
    const user = userEvent.setup();
    const onRefreshOrder = vi.fn().mockResolvedValue(undefined);

    vi.mocked(api.createReceipt).mockRejectedValueOnce(
      new ApiError({
        status: 412,
        code: 'STALE_VERSION',
        message: 'Version mismatch',
      })
    );

    render(
      <RouterProvider>
        <ReceiptFormModal
          open={true}
          onClose={vi.fn()}
          order={af1042Order}
          onSuccess={vi.fn()}
          onRefreshOrder={onRefreshOrder}
        />
      </RouterProvider>
    );

    await user.type(screen.getByLabelText(/challan reference/i), 'DC-702');
    await user.type(screen.getByLabelText(/weighbridge ticket/i), 'WB-502');
    await user.type(screen.getByLabelText(/lot reference/i), 'L-72');
    await user.type(screen.getByLabelText(/declared \(kg\)/i), '4160');
    await user.type(screen.getByLabelText(/loaded gross/i), '22160');
    await user.type(screen.getByLabelText(/empty tare/i), '18000');

    await user.click(screen.getByRole('button', { name: /post delivery receipt/i }));

    expect(
      await screen.findByText(/Another user updated this order\. Review the new balance before posting\./i)
    ).toBeInTheDocument();
    expect(onRefreshOrder).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText(/weighbridge ticket/i)).toHaveValue('WB-502');
  });
});
