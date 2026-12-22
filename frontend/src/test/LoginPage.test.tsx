import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../lib/api';
import { RouterProvider } from '../lib/router';
import { SessionProvider } from '../lib/session';
import { LoginPage } from '../pages/LoginPage';

vi.mock('../lib/api', async () => {
  const actual = await vi.importActual<typeof import('../lib/api')>('../lib/api');
  return {
    ...actual,
    api: {
      ...actual.api,
      getSession: vi.fn(),
      login: vi.fn(),
      logout: vi.fn(),
    },
  };
});

function renderLogin() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <RouterProvider initialPath="/login">
        <SessionProvider>
          <LoginPage />
        </SessionProvider>
      </RouterProvider>
    </QueryClientProvider>
  );
}

describe('LoginPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.getSession).mockResolvedValue({ authenticated: false, user: null });
  });

  it('initializes CSRF cookie via GET /api/v1/session/ on mount', async () => {
    renderLogin();
    await waitFor(() => {
      expect(api.getSession).toHaveBeenCalled();
    });
    expect(screen.getByRole('heading', { name: /Sign in to AlloyFlow/i })).toBeInTheDocument();
    expect(screen.getByText(/synthetic sample data only/i)).toBeInTheDocument();
  });

  it('shows generic error on invalid credentials', async () => {
    const user = userEvent.setup();
    vi.mocked(api.login).mockRejectedValueOnce(
      new ApiError({
        status: 401,
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid credentials.',
        requestId: 'req_auth_1',
      })
    );

    renderLogin();
    await user.type(screen.getByLabelText(/username/i), 'east.buyer1');
    await user.type(screen.getByLabelText(/^password$/i), 'wrong-pass');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /The email or password you entered is incorrect\./i
    );
    expect(screen.getByText(/req_auth_1/i)).toBeInTheDocument();
  });

  it('shows retry guidance on 429 RATE_LIMITED', async () => {
    const user = userEvent.setup();
    vi.mocked(api.login).mockRejectedValueOnce(
      new ApiError({
        status: 429,
        code: 'RATE_LIMITED',
        message: 'Too many requests',
        retryAfter: '60',
      })
    );

    renderLogin();
    await user.type(screen.getByLabelText(/username/i), 'east.buyer1');
    await user.type(screen.getByLabelText(/^password$/i), 'attempt');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/wait 60 seconds/i);
  });
});
