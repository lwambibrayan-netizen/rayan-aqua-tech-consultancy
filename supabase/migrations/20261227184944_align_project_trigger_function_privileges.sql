-- Match the Production function ACLs for the RLS event hook and project alias trigger.
-- These are privilege-only changes; no rows or trigger definitions are modified.

REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rls_auto_enable() TO service_role;

GRANT EXECUTE ON FUNCTION public.sync_rayanaqua_project_legacy_fields() TO anon, authenticated;
