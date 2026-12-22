"""AlloyFlow URL configuration (API v1 only; no admin console)."""

from django.urls import path

from apps.catalog.views import CatalogView, MaterialCreateView, SupplierCreateView
from apps.core.errors import json_error_404, json_error_500
from apps.core.views import HealthView
from apps.demo.views import EndDemoView, ResetDemoView, StartDemoView, SwitchPersonaView
from apps.history.views import OrderEventsListView
from apps.identity.views import (
    AcceptInvitationView,
    AccountView,
    ChangePasswordView,
    CreateInvitationView,
    CreateWorkspaceView,
    ForgotPasswordView,
    LoginView,
    LogoutView,
    RegisterView,
    ResendVerificationView,
    ResetPasswordView,
    SessionView,
    VerifyEmailView,
)
from apps.purchasing.views import CloseOrderView, OrderDetailView, OrdersListCreateView
from apps.quality.views import RecordInspectionView
from apps.receiving.views import OrderReceiptsListView, PostReceiptView
from apps.reconciliation.views import OrderCasesListView, ResolveCaseView

handler404 = json_error_404
handler500 = json_error_500

urlpatterns = [
    path("api/v1/health/", HealthView.as_view(), name="api-health"),
    path("api/v1/session/", SessionView.as_view(), name="api-session"),
    path("api/v1/session/login/", LoginView.as_view(), name="api-session-login"),
    path("api/v1/session/logout/", LogoutView.as_view(), name="api-session-logout"),
    path("api/v1/auth/register/", RegisterView.as_view(), name="api-auth-register"),
    path("api/v1/auth/verify-email/", VerifyEmailView.as_view(), name="api-auth-verify-email"),
    path(
        "api/v1/auth/resend-verification/",
        ResendVerificationView.as_view(),
        name="api-auth-resend-verification",
    ),
    path(
        "api/v1/auth/forgot-password/",
        ForgotPasswordView.as_view(),
        name="api-auth-forgot-password",
    ),
    path(
        "api/v1/auth/reset-password/",
        ResetPasswordView.as_view(),
        name="api-auth-reset-password",
    ),
    path(
        "api/v1/auth/change-password/",
        ChangePasswordView.as_view(),
        name="api-auth-change-password",
    ),
    path("api/v1/account/", AccountView.as_view(), name="api-account"),
    path("api/v1/workspaces/", CreateWorkspaceView.as_view(), name="api-workspaces"),
    path("api/v1/invitations/", CreateInvitationView.as_view(), name="api-invitations"),
    path(
        "api/v1/invitations/accept/",
        AcceptInvitationView.as_view(),
        name="api-invitations-accept",
    ),
    path("api/v1/demo/start/", StartDemoView.as_view(), name="api-demo-start"),
    path(
        "api/v1/demo/switch-persona/",
        SwitchPersonaView.as_view(),
        name="api-demo-switch-persona",
    ),
    path("api/v1/demo/reset/", ResetDemoView.as_view(), name="api-demo-reset"),
    path("api/v1/demo/end/", EndDemoView.as_view(), name="api-demo-end"),
    path("api/v1/catalog/", CatalogView.as_view(), name="api-catalog"),
    path("api/v1/catalog/suppliers/", SupplierCreateView.as_view(), name="api-catalog-suppliers"),
    path("api/v1/catalog/materials/", MaterialCreateView.as_view(), name="api-catalog-materials"),
    path("api/v1/orders/", OrdersListCreateView.as_view(), name="api-orders"),
    path("api/v1/orders/<uuid:order_id>/", OrderDetailView.as_view(), name="api-order-detail"),
    path(
        "api/v1/orders/<uuid:order_id>/receipts/",
        OrderReceiptsListView.as_view(),
        name="api-order-receipts",
    ),
    path(
        "api/v1/orders/<uuid:order_id>/cases/",
        OrderCasesListView.as_view(),
        name="api-order-cases",
    ),
    path(
        "api/v1/orders/<uuid:order_id>/events/",
        OrderEventsListView.as_view(),
        name="api-order-events",
    ),
    path(
        "api/v1/orders/<uuid:order_id>/close/",
        CloseOrderView.as_view(),
        name="api-order-close",
    ),
    path(
        "api/v1/lines/<uuid:line_id>/receipts/",
        PostReceiptView.as_view(),
        name="api-line-receipts",
    ),
    path(
        "api/v1/receipts/<uuid:receipt_id>/inspection/",
        RecordInspectionView.as_view(),
        name="api-receipt-inspection",
    ),
    path(
        "api/v1/cases/<uuid:case_id>/resolve/",
        ResolveCaseView.as_view(),
        name="api-case-resolve",
    ),
]
