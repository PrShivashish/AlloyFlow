import { formatVersionHeader, generateIdempotencyKey } from './format';
import type {
  ApiErrorEnvelope,
  AuditEvent,
  CaseItem,
  CatalogResponse,
  ChangePasswordPayload,
  ChangePasswordResponse,
  CloseOrderResponse,
  CreateInspectionPayload,
  CreateInspectionResponse,
  CreateOrderPayload,
  CreateOrderResponse,
  CreateReceiptPayload,
  CreateReceiptResponse,
  ForgotPasswordResponse,
  InviteAcceptPayload,
  InviteAcceptResponse,
  OrderDetail,
  OrdersQueryParams,
  OrderSummary,
  PaginatedResponse,
  ReceiptItem,
  RegisterPayload,
  RegisterResponse,
  ResetPasswordResponse,
  ResolveCasePayload,
  ResolveCaseResponse,
  SessionResponse,
  UserRole,
  VerifyEmailResponse,
} from './types';

export const API_BASE = '/api/v1';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fieldErrors: Record<string, string[]>;
  readonly requestId: string | null;
  readonly details: Record<string, unknown>;
  readonly retryAfter: string | null;
  readonly isNetworkError: boolean;
  readonly isTimeout: boolean;

  constructor(params: {
    status: number;
    code: string;
    message: string;
    fieldErrors?: Record<string, string[]>;
    requestId?: string | null;
    details?: Record<string, unknown>;
    retryAfter?: string | null;
    isNetworkError?: boolean;
    isTimeout?: boolean;
  }) {
    super(params.message);
    this.name = 'ApiError';
    this.status = params.status;
    this.code = params.code;
    this.fieldErrors = params.fieldErrors ?? {};
    this.requestId = params.requestId ?? null;
    this.details = params.details ?? {};
    this.retryAfter = params.retryAfter ?? null;
    this.isNetworkError = params.isNetworkError ?? false;
    this.isTimeout = params.isTimeout ?? false;
  }

  /**
   * True when the client cannot confirm whether a write committed on the server.
   * Safe recovery MUST preserve the exact Idempotency-Key and payload.
   */
  get isLostResponse(): boolean {
    return (
      this.isNetworkError ||
      this.isTimeout ||
      this.status === 502 ||
      this.status === 503 ||
      this.status === 504 ||
      this.code === 'SERVICE_BUSY' ||
      this.code === 'SERVICE_UNAVAILABLE'
    );
  }

  /**
   * True when the backend cannot be reached or is temporarily unavailable.
   */
  get isServiceUnavailable(): boolean {
    return this.isLostResponse;
  }
}

let authRequiredHandler: (() => void) | null = null;

export function setAuthRequiredHandler(handler: (() => void) | null): void {
  authRequiredHandler = handler;
}

let serverCsrfToken: string | null = null;
let serverCsrfCookieName: string | null = null;
let csrfInitPromise: Promise<void> | null = null;

export function setCsrfContext(params: {
  csrfToken?: string | null;
  csrfCookieName?: string | null;
}): void {
  if (params.csrfToken !== undefined) {
    serverCsrfToken = params.csrfToken || null;
  }
  if (params.csrfCookieName !== undefined) {
    serverCsrfCookieName = params.csrfCookieName || null;
  }
}

export function resetCsrfContext(): void {
  serverCsrfToken = null;
  serverCsrfCookieName = null;
}

function captureCsrfFromPayload(payload: unknown): void {
  if (!payload || typeof payload !== 'object') return;
  const obj = payload as Record<string, unknown>;
  if (typeof obj.csrf_token === 'string' && obj.csrf_token.length > 0) {
    serverCsrfToken = obj.csrf_token;
  }
  if (typeof obj.csrf_cookie_name === 'string' && obj.csrf_cookie_name.length > 0) {
    serverCsrfCookieName = obj.csrf_cookie_name;
  }
}

/**
 * Return the exact CSRF token for unsafe requests.
 * Prefers the Django-issued masked token received in session/auth JSON responses.
 * Falls back ONLY to the exact cookie name declared by the server — never suffix-matches
 * or guesses competing cookies from other deployments on the same host.
 */
export function getCsrfToken(
  cookieNameOverride?: string | null,
  cookieHeaderOverride?: string | null
): string | null {
  if (cookieNameOverride === undefined && cookieHeaderOverride === undefined && serverCsrfToken) {
    return serverCsrfToken;
  }

  const exactCookieName = cookieNameOverride ?? serverCsrfCookieName;
  if (!exactCookieName) return null;

  const cookieStr =
    cookieHeaderOverride !== undefined
      ? cookieHeaderOverride
      : typeof document !== 'undefined'
        ? document.cookie
        : null;
  if (!cookieStr) return null;

  const cookies = cookieStr.split(';');
  for (const part of cookies) {
    const trimmed = part.trim();
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const name = trimmed.slice(0, eqIdx);
    if (name === exactCookieName) {
      return decodeURIComponent(trimmed.slice(eqIdx + 1));
    }
  }
  return null;
}

async function ensureCsrfInitialized(): Promise<void> {
  if (getCsrfToken()) return;
  if (!csrfInitPromise) {
    csrfInitPromise = fetch(`${API_BASE}/session/`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
    })
      .then(async (res) => {
        if (res.ok) {
          const data = (await res.json().catch(() => null)) as unknown;
          captureCsrfFromPayload(data);
        }
      })
      .catch(() => {
        // Let the real request surface connectivity errors cleanly.
      })
      .finally(() => {
        csrfInitPromise = null;
      });
  }
  await csrfInitPromise;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  idempotencyKey?: string;
  ifMatchVersion?: number;
  timeoutMs?: number;
  suppressAuthRedirect?: boolean;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const isUnsafe = method !== 'GET';
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Request-ID': `ui_${generateIdempotencyKey()}`,
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (isUnsafe) {
    if (!getCsrfToken()) {
      await ensureCsrfInitialized();
    }
    const csrf = getCsrfToken();
    if (csrf) {
      headers['X-CSRFToken'] = csrf;
    }
  }

  if (options.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey;
  }

  if (options.ifMatchVersion !== undefined) {
    headers['If-Match'] = formatVersionHeader(options.ifMatchVersion);
  }

  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 20_000;
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      credentials: 'same-origin',
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    window.clearTimeout(timer);
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    throw new ApiError({
      status: 0,
      code: isAbort ? 'REQUEST_TIMEOUT' : 'NETWORK_ERROR',
      message: isAbort
        ? 'The request timed out before the server responded.'
        : 'Could not reach the AlloyFlow server. Check your connection.',
      isNetworkError: !isAbort,
      isTimeout: isAbort,
    });
  } finally {
    window.clearTimeout(timer);
  }

  const responseRequestId = response.headers.get('X-Request-ID');
  const retryAfter = response.headers.get('Retry-After');

  if (response.ok) {
    if (response.status === 204) {
      return undefined as T;
    }
    const data = (await response.json()) as T;
    captureCsrfFromPayload(data);
    return data;
  }

  let parsed: ApiErrorEnvelope | null = null;
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    try {
      parsed = (await response.json()) as ApiErrorEnvelope;
    } catch {
      parsed = null;
    }
  }

  const code = parsed?.code ?? `HTTP_${response.status}`;
  const defaultMessage =
    response.status === 429
      ? 'Too many requests. Please wait a moment and try again.'
      : response.status === 502 || response.status === 503 || response.status === 504
        ? "We couldn't reach AlloyFlow. Check your connection and try again."
        : response.status === 401
          ? 'Your session has expired. Please sign in again.'
          : response.status === 403
            ? 'You do not have permission to perform this action.'
            : response.status === 404
              ? 'The requested record could not be found.'
              : 'An unexpected error occurred. Please try again.';

  const apiError = new ApiError({
    status: response.status,
    code,
    message: parsed?.message || defaultMessage,
    fieldErrors: parsed?.field_errors,
    requestId: parsed?.request_id ?? responseRequestId,
    details: parsed?.details,
    retryAfter,
  });

  if (
    response.status === 401 &&
    code === 'AUTH_REQUIRED' &&
    !options.suppressAuthRedirect &&
    authRequiredHandler
  ) {
    authRequiredHandler();
  }

  throw apiError;
}

function buildOrdersQuery(params: OrdersQueryParams): string {
  const sp = new URLSearchParams();
  if (params.q && params.q.trim()) sp.set('q', params.q.trim());
  if (params.supplier) sp.set('supplier', params.supplier);
  if (params.status) sp.set('status', params.status);
  if (params.pending) sp.set('pending', 'true');
  if (params.has_open_cases) sp.set('has_open_cases', 'true');
  sp.set('page', String(params.page ?? 1));
  sp.set('page_size', String(params.page_size ?? 25));
  return sp.toString();
}

export const api = {
  getSession(): Promise<SessionResponse> {
    return request<SessionResponse>('/session/', { suppressAuthRedirect: true });
  },

  login(username: string, password: string): Promise<SessionResponse> {
    return request<SessionResponse>('/session/login/', {
      method: 'POST',
      body: { username, password },
      suppressAuthRedirect: true,
    });
  },

  logout(): Promise<SessionResponse> {
    return request<SessionResponse>('/session/logout/', {
      method: 'POST',
      body: {},
      suppressAuthRedirect: true,
    });
  },

  startDemo(): Promise<SessionResponse> {
    return request<SessionResponse>('/demo/start/', {
      method: 'POST',
      body: {},
      suppressAuthRedirect: true,
    });
  },

  switchDemoPersona(persona: UserRole): Promise<SessionResponse> {
    return request<SessionResponse>('/demo/switch-persona/', {
      method: 'POST',
      body: { persona },
      suppressAuthRedirect: true,
    });
  },

  resetDemo(): Promise<SessionResponse> {
    return request<SessionResponse>('/demo/reset/', {
      method: 'POST',
      body: {},
      suppressAuthRedirect: true,
    });
  },

  endDemo(): Promise<SessionResponse> {
    return request<SessionResponse>('/demo/end/', {
      method: 'POST',
      body: {},
      suppressAuthRedirect: true,
    });
  },

  register(payload: RegisterPayload): Promise<RegisterResponse> {
    return request<RegisterResponse>('/auth/register/', {
      method: 'POST',
      body: payload,
      suppressAuthRedirect: true,
    });
  },

  verifyEmail(token: string): Promise<VerifyEmailResponse> {
    return request<VerifyEmailResponse>('/auth/verify-email/', {
      method: 'POST',
      body: { token },
      suppressAuthRedirect: true,
    });
  },

  forgotPassword(email: string): Promise<ForgotPasswordResponse> {
    return request<ForgotPasswordResponse>('/auth/forgot-password/', {
      method: 'POST',
      body: { email },
      suppressAuthRedirect: true,
    });
  },

  resetPassword(
    token: string,
    newPassword: string,
    passwordConfirm: string
  ): Promise<ResetPasswordResponse> {
    return request<ResetPasswordResponse>('/auth/reset-password/', {
      method: 'POST',
      body: {
        token,
        new_password: newPassword,
        password_confirm: passwordConfirm,
      },
      suppressAuthRedirect: true,
    });
  },

  changePassword(payload: ChangePasswordPayload): Promise<ChangePasswordResponse> {
    return request<ChangePasswordResponse>('/auth/change-password/', {
      method: 'POST',
      body: payload,
    });
  },

  acceptInvitation(payload: InviteAcceptPayload): Promise<InviteAcceptResponse> {
    return request<InviteAcceptResponse>('/invitations/accept/', {
      method: 'POST',
      body: payload,
      suppressAuthRedirect: true,
    });
  },

  createWorkspace(payload: {
    organization_name: string;
    plant_code: string;
    plant_name: string;
    timezone?: string;
  }): Promise<SessionResponse> {
    return request<SessionResponse>('/workspaces/', {
      method: 'POST',
      body: payload,
    });
  },

  getCatalog(): Promise<CatalogResponse> {
    return request<CatalogResponse>('/catalog/');
  },

  createSupplier(payload: { code: string; name: string }): Promise<{ id: string; code: string; name: string }> {
    return request('/catalog/suppliers/', {
      method: 'POST',
      body: payload,
    });
  },

  createMaterial(payload: {
    code: string;
    name: string;
    grade: string;
    spec_ref: string;
    spec_revision: number;
  }): Promise<{
    id: string;
    code: string;
    name: string;
    grade: string;
    spec_ref: string;
    spec_revision: number;
  }> {
    return request('/catalog/materials/', {
      method: 'POST',
      body: payload,
    });
  },

  listOrders(params: OrdersQueryParams): Promise<PaginatedResponse<OrderSummary>> {
    return request<PaginatedResponse<OrderSummary>>(`/orders/?${buildOrdersQuery(params)}`);
  },

  createOrder(
    payload: CreateOrderPayload,
    idempotencyKey: string
  ): Promise<CreateOrderResponse> {
    return request<CreateOrderResponse>('/orders/', {
      method: 'POST',
      body: payload,
      idempotencyKey,
    });
  },

  getOrder(orderId: string): Promise<OrderDetail> {
    return request<OrderDetail>(`/orders/${encodeURIComponent(orderId)}/`);
  },

  getOrderReceipts(
    orderId: string,
    page = 1,
    pageSize = 25
  ): Promise<PaginatedResponse<ReceiptItem>> {
    return request<PaginatedResponse<ReceiptItem>>(
      `/orders/${encodeURIComponent(orderId)}/receipts/?page=${page}&page_size=${pageSize}`
    );
  },

  getOrderCases(
    orderId: string,
    page = 1,
    pageSize = 25
  ): Promise<PaginatedResponse<CaseItem>> {
    return request<PaginatedResponse<CaseItem>>(
      `/orders/${encodeURIComponent(orderId)}/cases/?page=${page}&page_size=${pageSize}`
    );
  },

  getOrderEvents(
    orderId: string,
    page = 1,
    pageSize = 25
  ): Promise<PaginatedResponse<AuditEvent>> {
    return request<PaginatedResponse<AuditEvent>>(
      `/orders/${encodeURIComponent(orderId)}/events/?page=${page}&page_size=${pageSize}`
    );
  },

  createReceipt(
    lineId: string,
    payload: CreateReceiptPayload,
    idempotencyKey: string,
    ifMatchVersion: number
  ): Promise<CreateReceiptResponse> {
    return request<CreateReceiptResponse>(`/lines/${encodeURIComponent(lineId)}/receipts/`, {
      method: 'POST',
      body: payload,
      idempotencyKey,
      ifMatchVersion,
    });
  },

  createInspection(
    receiptId: string,
    payload: CreateInspectionPayload,
    idempotencyKey: string,
    ifMatchVersion: number
  ): Promise<CreateInspectionResponse> {
    return request<CreateInspectionResponse>(
      `/receipts/${encodeURIComponent(receiptId)}/inspection/`,
      {
        method: 'POST',
        body: payload,
        idempotencyKey,
        ifMatchVersion,
      }
    );
  },

  resolveCase(
    caseId: string,
    payload: ResolveCasePayload,
    idempotencyKey: string,
    ifMatchVersion: number
  ): Promise<ResolveCaseResponse> {
    return request<ResolveCaseResponse>(`/cases/${encodeURIComponent(caseId)}/resolve/`, {
      method: 'POST',
      body: payload,
      idempotencyKey,
      ifMatchVersion,
    });
  },

  closeOrder(
    orderId: string,
    idempotencyKey: string,
    ifMatchVersion: number
  ): Promise<CloseOrderResponse> {
    return request<CloseOrderResponse>(`/orders/${encodeURIComponent(orderId)}/close/`, {
      method: 'POST',
      body: {},
      idempotencyKey,
      ifMatchVersion,
    });
  },
};
