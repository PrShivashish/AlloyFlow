export type UserRole = 'BUYER' | 'STORES' | 'QA';
export type PoStatus = 'OPEN' | 'CLOSED';
export type ProgressState =
  | 'AWAITING_RECEIPT'
  | 'INSPECTION_PENDING'
  | 'PARTIALLY_ACCEPTED'
  | 'FULFILLED'
  | 'CLOSED';
export type ReceiptResult = 'PENDING' | 'ACCEPTED' | 'MIXED' | 'REJECTED';
export type CaseKind = 'WEIGHT' | 'QUALITY';
export type CaseStatus = 'OPEN' | 'RESOLVED';
export type ResolutionOutcome =
  | 'EXPLAINED'
  | 'REPLACED'
  | 'SUPPLIER_CORRECTION';
export type RejectionCode =
  | 'MIXED_MATERIAL'
  | 'OFF_GRADE'
  | 'CONTAMINATION'
  | 'SPEC_MISMATCH'
  | 'DAMAGED'
  | 'OTHER';
export type AuditAction =
  | 'PO_ISSUED'
  | 'RECEIPT_POSTED'
  | 'INSPECTION_RECORDED'
  | 'CASE_RESOLVED'
  | 'PO_CLOSED';

export interface Plant {
  id: string;
  code: string;
  name: string;
  organization_name: string;
  timezone: string;
}

export interface FeatureFlags {
  demo_enabled: boolean;
  registration_enabled: boolean;
  email_verification_required?: boolean;
  password_reset_enabled?: boolean;
  invitations_enabled?: boolean;
}

export interface DemoContextInfo {
  workspace_id?: string;
  label?: string;
  active_persona?: UserRole;
  available_personas?: UserRole[];
  expires_at?: string | null;
}

export interface SessionUser {
  id: string;
  username: string;
  display_name: string;
  email?: string;
  is_email_verified?: boolean;
  role: UserRole;
  plant: Plant;
}

export interface SessionResponse {
  authenticated: boolean;
  is_demo?: boolean;
  features?: FeatureFlags;
  demo?: DemoContextInfo | null;
  user: SessionUser | null;
  csrf_token?: string;
  csrf_cookie_name?: string;
}

export interface RegisterPayload {
  full_name: string;
  email: string;
  password: string;
  password_confirm: string;
}

export interface RegisterResponse {
  message?: string;
  verification_required?: boolean;
  authenticated?: boolean;
  is_demo?: boolean;
  features?: FeatureFlags;
  demo?: DemoContextInfo | null;
  user?: SessionUser | null;
}

export interface VerifyEmailResponse {
  verified?: boolean;
  message?: string;
}

export interface ForgotPasswordResponse {
  message?: string;
}

export interface ResetPasswordResponse {
  message?: string;
}

export interface ChangePasswordPayload {
  current_password: string;
  new_password: string;
  password_confirm: string;
}

export interface ChangePasswordResponse {
  message?: string;
}

export interface InviteAcceptPayload {
  token: string;
  full_name: string;
  password: string;
  password_confirm: string;
}

export interface InviteAcceptResponse {
  message?: string;
  email?: string;
  authenticated?: boolean;
  is_demo?: boolean;
  features?: FeatureFlags;
  demo?: DemoContextInfo | null;
  user?: SessionUser | null;
}

export interface Supplier {
  id: string;
  code: string;
  name: string;
}

export interface Material {
  id: string;
  code: string;
  name: string;
  grade: string;
  spec_ref: string;
  spec_revision: number;
}

export interface CatalogResponse {
  suppliers: Supplier[];
  materials: Material[];
}

export interface PaginatedResponse<T> {
  count: number;
  page: number;
  page_size: number;
  results: T[];
}

export interface OrderSummary {
  id: string;
  line_id: string;
  number: string;
  supplier_id: string;
  supplier_code: string;
  supplier_name: string;
  material_name: string;
  grade: string;
  spec_ref: string;
  spec_revision: number;
  ordered_kg: string;
  tolerance_pct: string;
  due_date: string;
  status: PoStatus;
  progress: ProgressState;
  received_kg: string;
  accepted_kg: string;
  rejected_kg: string;
  pending_kg: string;
  outstanding_kg: string;
  receivable_kg: string;
  open_case_count: number;
  total_case_count: number;
  version: number;
  issuer_label: string;
  is_issuer: boolean;
  next_action: string;
  created_at: string;
}

export interface AllowedActions {
  can_post_receipt: boolean;
  can_inspect_receipt: boolean;
  can_resolve_case: boolean;
  can_close_order: boolean;
}

export interface OrderDetail {
  id: string;
  line_id: string;
  number: string;
  supplier: Supplier;
  material: Material;
  ordered_kg: string;
  tolerance_pct: string;
  due_date: string;
  status: PoStatus;
  progress: ProgressState;
  received_kg: string;
  accepted_kg: string;
  rejected_kg: string;
  pending_kg: string;
  outstanding_kg: string;
  receivable_kg: string;
  open_case_count: number;
  total_case_count: number;
  receipt_count: number;
  inspected_receipt_count: number;
  out_of_tolerance_count: number;
  version: number;
  issuer_id: string;
  issuer_label: string;
  is_issuer: boolean;
  closed_at: string | null;
  created_at: string;
  blockers: string[];
  allowed_actions: AllowedActions;
  links: {
    receipts: string;
    cases: string;
    events: string;
  };
}

export interface InspectionDetail {
  id: string;
  evidence_ref: string;
  accepted_kg: string;
  rejected_kg: string;
  rejection_code: RejectionCode | null;
  rejection_label: string | null;
  note: string;
  inspector_label: string;
  created_at: string;
}

export interface ReceiptCaseSummary {
  id: string;
  kind: CaseKind;
  status: CaseStatus;
  affected_kg: string;
  label: string;
}

export interface ReceiptItem {
  id: string;
  line_id: string;
  challan: string;
  ticket: string;
  lot: string;
  declared_kg: string;
  gross_kg: string;
  tare_kg: string;
  net_kg: string;
  variance_kg: string;
  allowed_variance_kg: string;
  within_tolerance: boolean;
  result: ReceiptResult;
  recorded_by_label: string;
  created_at: string;
  inspection: InspectionDetail | null;
  cases: ReceiptCaseSummary[];
}

export interface CaseItem {
  id: string;
  receipt_id: string;
  ticket: string;
  challan: string;
  lot: string;
  kind: CaseKind;
  status: CaseStatus;
  affected_kg: string;
  label: string;
  owner_id: string;
  owner_label: string;
  is_owner: boolean;
  evidence_ref_source: string;
  opened_at: string;
  outcome: ResolutionOutcome | null;
  outcome_label: string | null;
  resolution_evidence_ref: string | null;
  resolution_note: string | null;
  resolver_label: string | null;
  resolved_at: string | null;
}

export interface QuantitySnapshot {
  received_kg: string;
  accepted_kg: string;
  rejected_kg: string;
  pending_kg: string;
  outstanding_kg: string;
  receivable_kg: string;
}

export interface AuditEvent {
  id: string;
  version: number;
  action: AuditAction;
  reference: string;
  actor_label: string;
  role: UserRole;
  request_id: string;
  before_quantities: Partial<QuantitySnapshot>;
  after_quantities: Partial<QuantitySnapshot>;
  related_case_ids: string[];
  created_at: string;
}

export interface ApiErrorEnvelope {
  code: string;
  message: string;
  field_errors?: Record<string, string[]>;
  request_id?: string;
  details?: Record<string, unknown>;
}

export interface CreateOrderPayload {
  number: string;
  supplier_id: string;
  material_id: string;
  ordered_kg: string;
  due_date: string;
  tolerance_pct: string;
}

export interface CreateOrderResponse {
  resource_id: string;
  order_id: string;
  line_id: string;
  version: number;
  replayed: boolean;
  request_id: string;
}

export interface CreateReceiptPayload {
  challan: string;
  ticket: string;
  lot: string;
  declared_kg: string;
  gross_kg: string;
  tare_kg: string;
}

export interface CreateReceiptResponse {
  resource_id: string;
  order_id: string;
  line_id: string;
  net_kg: string;
  variance_kg: string;
  case_ids: string[];
  version: number;
  replayed: boolean;
  request_id: string;
}

export interface CreateInspectionPayload {
  evidence_ref: string;
  accepted_kg: string;
  rejection_code?: RejectionCode | null;
  note: string;
}

export interface CreateInspectionResponse {
  resource_id: string;
  order_id: string;
  receipt_id: string;
  result: ReceiptResult;
  accepted_kg: string;
  rejected_kg: string;
  case_ids: string[];
  version: number;
  replayed: boolean;
  request_id: string;
}

export interface ResolveCasePayload {
  outcome: ResolutionOutcome;
  evidence_ref: string;
  note: string;
}

export interface ResolveCaseResponse {
  resource_id: string;
  order_id: string;
  status: CaseStatus;
  version: number;
  replayed: boolean;
  request_id: string;
}

export interface CloseOrderResponse {
  resource_id: string;
  order_id: string;
  status: PoStatus;
  version: number;
  replayed: boolean;
  request_id: string;
}

export interface OrdersQueryParams {
  q?: string;
  supplier?: string;
  status?: PoStatus | '';
  pending?: boolean;
  has_open_cases?: boolean;
  page?: number;
  page_size?: number;
}
