-- Hardens per-engineer access to project and calculation records.
-- Applied to Supabase project crqvhmcnsktxlpteiryk as migration
-- 20261201201836_harden_engineer_project_rls.

DROP POLICY IF EXISTS "Users can view own projects" ON public.projects;
DROP POLICY IF EXISTS "Users can create own projects" ON public.projects;
DROP POLICY IF EXISTS "Users can update own projects" ON public.projects;
DROP POLICY IF EXISTS "Users can delete own projects" ON public.projects;
CREATE POLICY "engineers manage own projects" ON public.projects
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Users can view own calculations" ON public.calculations;
DROP POLICY IF EXISTS "Users can create own calculations" ON public.calculations;
DROP POLICY IF EXISTS "Users can delete own calculations" ON public.calculations;
CREATE POLICY "engineers manage own calculations" ON public.calculations
  FOR ALL TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    AND (
      project_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.projects p
        WHERE p.id = public.calculations.project_id
          AND p.user_id = (SELECT auth.uid())
      )
    )
  )
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND (
      project_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.projects p
        WHERE p.id = public.calculations.project_id
          AND p.user_id = (SELECT auth.uid())
      )
    )
  );

REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;

ALTER FUNCTION public.sync_rayanaqua_project_legacy_fields()
  SET search_path = pg_catalog;
