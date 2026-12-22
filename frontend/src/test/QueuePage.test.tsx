import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../lib/api';
import { RouterProvider } from '../lib/router';
import { SessionProvider } from '../lib/session';
import { QueuePage } from '../pages/QueuePage';

vi.mock('../lib/api', async () => {
  const actual = await vi.importActual<typeof import('../lib/api')>('../lib/api');
  return {
    ...actual,
    api: {
      ...actual.api,
      getSession: vi.fn(),
      getCatalog: vi.fn(),
      listOrders: vi.fn(),
    },
  };
});

const mockUser = {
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

function renderQueue(initialPath = '/') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <RouterProvider initialPath={initialPath}>
        <SessionProvider>
          <QueuePage />
        </SessionProvider>
      </RouterProvider>
    </QueryClientProvider>
  );
}

describe('QueuePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.getSession).mockResolvedValue({ authenticated: true, user: mockUser });
    vi.mocked(api.getCatalog).mockResolvedValue({
      suppliers: [{ id: 's1', code: 'ORION', name: 'Orion Recyclers' }],
      materials: [],
    });
  });

  it('shows loading skeleton without false empty state while orders load', () => {
    vi.mocked(api.listOrders).mockImplementation(
      () => new Promise(() => {}) // never resolves
    );

    renderQueue();
    expect(screen.getByLabelText(/loading purchase orders/i)).toBeInTheDocument();
    expect(screen.queryByText(/No purchase orders match/i)).not.toBeInTheDocument();
  });

  it('retains filters on empty state and allows Clear filters reset', async () => {
    const user = userEvent.setup();
    vi.mocked(api.listOrders)
      .mockResolvedValueOnce({ count: 0, page: 1, page_size: 25, results: [] })
      .mockResolvedValueOnce({
        count: 1,
        page: 1,
        page_size: 25,
        results: [
          {
            id: 'po-1',
            line_id: 'ln-1',
            number: 'AF-1042',
            supplier_id: 's1',
            supplier_code: 'ORION',
            supplier_name: 'Orion Recyclers',
            material_name: 'Baled steel scrap',
            grade: 'MS-A',
            spec_ref: 'DEMO-01',
            spec_revision: 3,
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
            version: 3,
            issuer_label: 'Priya Nair (Buyer)',
            is_issuer: true,
            next_action: 'Resolve cases',
            created_at: '2026-12-22T07:30:00Z',
          },
        ],
      });

    renderQueue('/?q=MISSING&pending=true');

    expect(await screen.findByText(/No purchase orders match these filters/i)).toBeInTheDocument();
    expect(screen.getByRole('searchbox')).toHaveValue('MISSING');

    const clearButtons = screen.getAllByRole('button', { name: /clear filters/i });
    await user.click(clearButtons[0]);

    await waitFor(() => {
      expect(screen.getAllByText('AF-1042').length).toBeGreaterThan(0);
    });
  });
});
