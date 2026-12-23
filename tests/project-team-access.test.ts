import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('project team access controls', () => {
  const api = () => readFileSync(resolve(process.cwd(), 'api/[...path].ts'), 'utf8');
  const migration = () => readFileSync(resolve(process.cwd(), 'supabase/migrations/202612210001_project_team_access.sql'), 'utf8');
  const panel = () => readFileSync(resolve(process.cwd(), 'ProjectTeamPanel.tsx'), 'utf8');

  it('caps each project at five people including its owner, including pending and disabled seats', () => {
    const sql = migration();
    expect(sql).toContain('project_member_limit_before_insert');
    expect(sql).toContain('v_count >= 4');
    expect(sql).toContain("status text not null default 'invited'");
    const edge = readFileSync(resolve(process.cwd(), 'supabase/functions/project-team-admin/index.ts'), 'utf8');
    expect(edge).toContain('(count ?? 0) >= 4');
  });

  it('requires a verified owner and delegates privileged invitation operations to the authenticated Edge Function', () => {
    const source = api();
    const edge = readFileSync(resolve(process.cwd(), 'supabase/functions/project-team-admin/index.ts'), 'utf8');
    expect(source).toContain("accessRole !== 'owner'");
    expect(source).toContain('callProjectTeamAdmin');
    expect(source).not.toContain('SUPABASE_SERVICE_ROLE_KEY');
    expect(edge).toContain('inviteUserByEmail');
    expect(edge).toContain('Only the project owner can manage team members.');
    expect(source).not.toContain('password: input.password');
  });

  it('enforces viewer and editor permissions in the database, not only in the interface', () => {
    const sql = migration();
    expect(sql).toContain('public.project_can_edit(project_id)');
    expect(sql).toContain('project members read documents');
    expect(sql).toContain('editors update documents');
    expect(sql).toContain('editors insert GIS drafts');
    expect(sql).toContain('editors update projects');
    expect(api()).toContain('View-only members cannot modify project documents.');
    expect(api()).toContain('View-only members cannot run GIS processing jobs.');
  });

  it('removes unused Auth accounts only after their last project membership and owned project are gone', () => {
    const source = api();
    const edge = readFileSync(resolve(process.cwd(), 'supabase/functions/project-team-admin/index.ts'), 'utf8');
    expect(source).toContain("input.status === 'disabled'");
    expect(source).toContain("input.status === 'active'");
    expect(edge).toContain('admin.from("project_members")');
    expect(edge).toContain('admin.auth.admin.deleteUser(target.user_id)');
    expect(edge).toContain('.eq("user_id", target.user_id)');
    expect(edge).toContain('authAccountDeleted');
    expect(panel()).toContain("their Supabase account will also be permanently deleted");
    expect(panel()).toContain("r.data.authAccountDeleted");
    expect(panel()).toContain("member.status==='disabled'?'active':'disabled'");
  });

  it('keeps project invitations and membership changes on the project team screen', () => {
    const app = readFileSync(resolve(process.cwd(), 'App.tsx'), 'utf8');
    expect(app).toContain("section === 'Team & access'");
    expect(app).toContain('ProjectTeamPanel');
    expect(panel()).toContain('View only');
    expect(panel()).toContain('Editor');
    expect(panel()).toContain('Maximum five people');
  });

  it('routes invite links to the configured preview password setup screen and opens the invited project after acceptance', () => {
    const edge = readFileSync(resolve(process.cwd(), 'supabase/functions/project-team-admin/index.ts'), 'utf8');
    const app = readFileSync(resolve(process.cwd(), 'App.tsx'), 'utf8');
    const client = readFileSync(resolve(process.cwd(), 'client.ts'), 'utf8');
    const landing = readFileSync(resolve(process.cwd(), 'LandingPage.tsx'), 'utf8');
    expect(edge).toContain('new URL("/?auth=invite", invitationPortalUrl)');
    expect(edge).toContain('redirectTo,');
    expect(app).toContain("query.get('auth') === 'invite'");
    expect(app).toContain("fragment.get('type') === 'invite'");
    expect(app).toContain('await auth.setPassword(authPassword)');
    const activation = app.indexOf('await api.get(`/api/projects/${encodeURIComponent(current.invitedProjectId)}/members`)');
    const projectLoad = app.indexOf('loadProjects(current.invitedProjectId)');
    expect(activation).toBeGreaterThan(-1);
    expect(projectLoad).toBeGreaterThan(activation);
    expect(app).toContain('Keep the user on the password setup screen');
    expect(client).toContain('supabase.auth.updateUser({ password })');
    expect(client).toContain('metadata.invited_to_project');
    expect(landing).toContain('Accept invitation & open project');
    expect(landing).toContain('Create password');
  });

  it('exposes Team & Access in workspace navigation and registers both member API routes with Vercel', () => {
    const app = readFileSync(resolve(process.cwd(), 'App.tsx'), 'utf8');
    const vercel = readFileSync(resolve(process.cwd(), 'vercel.json'), 'utf8');
    const collectionRoute = readFileSync(resolve(process.cwd(), 'api/projects/[projectId]/members.ts'), 'utf8');
    const memberRoute = readFileSync(resolve(process.cwd(), 'api/projects/[projectId]/members/[memberId].ts'), 'utf8');
    expect(app).toContain("{ name: 'Team & access' as Section, icon: ShieldCheck }");
    expect(vercel).toContain('api/projects/[projectId]/members.ts');
    expect(vercel).toContain('api/projects/[projectId]/members/[memberId].ts');
    expect(collectionRoute).toContain("../../[...path].js");
    expect(memberRoute).toContain("../../../[...path].js");
  });

  it('keeps privileged team administration in the authenticated preview Edge Function, not in Vercel secrets', () => {
    const source = api();
    const edge = readFileSync(resolve(process.cwd(), 'supabase/functions/project-team-admin/index.ts'), 'utf8');
    expect(source).toContain('callProjectTeamAdmin');
    expect(source).toContain('/functions/v1/project-team-admin');
    expect(source).not.toContain('SUPABASE_SERVICE_ROLE_KEY');
    expect(source).not.toContain('requireAdmin');
    expect(edge).toContain('context.userClaims');
    expect(edge).toContain('.eq("user_id", userId)');
    expect(edge).toContain('withSupabase({ auth: "user" }');
    expect(edge).toContain('context.supabaseAdmin');
    expect(edge).not.toContain('SUPABASE_SERVICE_ROLE_KEY');
    expect(edge).toContain('inviteUserByEmail');
    expect(edge).toContain("action === \"activate\"");
    expect(edge).toContain("action === \"remove\"");
  });
});

describe('invitation activation isolation migration', () => {
  it('keeps pending invitees out of project data until activation and keeps RLS helpers private', () => {
    const migration = readFileSync(resolve(process.cwd(), 'supabase/migrations/20261223090023_require_invitation_activation.sql'), 'utf8');
    const privateHelpers = readFileSync(resolve(process.cwd(), 'supabase/migrations/20261223090101_move_project_rls_helpers_private.sql'), 'utf8');
    expect(migration).toContain("pm.status = 'active'");
    expect(migration).toContain("status = 'invited'");
    expect(migration).toContain('user_id = (select auth.uid())');
    expect(privateHelpers).toContain('create schema if not exists private');
    expect(privateHelpers).toContain('alter function public.project_access_role(uuid) set schema private');
    expect(privateHelpers).toContain('grant execute on function private.project_access_role(uuid) to authenticated');
    expect(privateHelpers).toContain("set search_path = ''");
  });

  it('keeps the authenticated GIS chunk RPCs bound to the private project permission helper', () => {
    const chunkRpc = readFileSync(resolve(process.cwd(), 'supabase/migrations/20261223090249_fix_chunk_rpc_private_helper.sql'), 'utf8');
    expect(chunkRpc).toContain('private.project_can_edit(v_project_id)');
    expect(chunkRpc).not.toContain('public.project_can_edit(v_project_id)');
    expect(chunkRpc).toContain('auth.uid()');
    expect(chunkRpc).toContain('private.project_can_edit(v_project_id)');
    const rlsMigration = readFileSync(resolve(process.cwd(), 'supabase/migrations/20261223090907_run_gis_chunk_rpcs_as_invoker.sql'), 'utf8');
    expect(rlsMigration.toLowerCase()).toContain('security invoker');
  });
});
