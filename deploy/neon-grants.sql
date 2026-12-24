BEGIN;
DO $$ BEGIN
IF current_user <> 'af_migrator' OR current_database() NOT IN ('alloyflow_demo', 'neondb')
   OR pg_has_role('af_runtime', 'af_migrator', 'MEMBER')
   OR has_schema_privilege('af_runtime', 'public', 'CREATE')
THEN RAISE EXCEPTION 'Unexpected target or unsafe runtime role';
END IF;
END $$;
GRANT USAGE ON SCHEMA public TO af_runtime;
GRANT SELECT ON identity_organization, identity_plant, identity_useraccount, identity_demoworkspace, catalog_supplier, catalog_material TO af_runtime;
GRANT SELECT ON identity_membership TO af_runtime;
GRANT UPDATE (created_at) ON identity_membership TO af_runtime;
GRANT SELECT ON auth_user TO af_runtime;
GRANT UPDATE (last_login) ON auth_user TO af_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON django_session TO af_runtime;
GRANT SELECT, INSERT, DELETE ON identity_loginattempt TO af_runtime;
GRANT UPDATE (window_start, attempts) ON identity_loginattempt TO af_runtime;
GRANT SELECT, INSERT ON history_auditevent, receiving_receipt, quality_inspection TO af_runtime;
GRANT SELECT, INSERT ON purchasing_purchaseorder TO af_runtime;
GRANT UPDATE (status, closed_at) ON purchasing_purchaseorder TO af_runtime;
GRANT SELECT, INSERT ON purchasing_purchaseorderline TO af_runtime;
GRANT UPDATE (version) ON purchasing_purchaseorderline TO af_runtime;
GRANT SELECT, INSERT ON reconciliation_discrepancycase TO af_runtime;
GRANT UPDATE (status, outcome, resolution_evidence_ref, resolution_note, resolver_id, resolved_at) ON reconciliation_discrepancycase TO af_runtime;
GRANT SELECT, INSERT ON core_actionkey TO af_runtime;
GRANT UPDATE (outcome_id, order_id, committed_version, response_payload) ON core_actionkey TO af_runtime;
GRANT INSERT ON identity_organization, identity_plant, identity_membership, identity_useraccount, catalog_supplier, catalog_material, auth_user TO af_runtime;
GRANT USAGE, SELECT ON SEQUENCE auth_user_id_seq TO af_runtime;
GRANT UPDATE (is_active) ON catalog_supplier, catalog_material TO af_runtime;
GRANT INSERT ON identity_demoworkspace TO af_runtime;
GRANT SELECT, UPDATE (is_active, last_active_at, idle_expires_at, reset_count) ON identity_demoworkspace TO af_runtime;
GRANT UPDATE (is_active) ON identity_membership TO af_runtime;
GRANT UPDATE (is_active) ON auth_user TO af_runtime;
COMMIT;
