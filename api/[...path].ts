import { createClient, type SupabaseClient } from '@supabase/supabase-js';
const PROJECT_DOCUMENT_MAX_BYTES = 900_000;
function exceedsProjectDocumentLimit(data: unknown): boolean {
  return new TextEncoder().encode(JSON.stringify(data)).byteLength > PROJECT_DOCUMENT_MAX_BYTES;
}

type VercelRequest = Request;
type VercelNodeRequest = {
  method?: string;
  url?: string;
  headers: Record<string, string | string[] | undefined> & { host?: string; 'x-forwarded-proto'?: string };
  body?: unknown;
};
type VercelNodeResponse = {
  statusCode: number;
  setHeader(name: string, value: string): void;
  end(body?: string): void;
};
type Json = Record<string, any>;
const allowedKinds = new Set(['hydraulic', 'boq', 'report', 'drawing', 'gis', 'calculations']);
const allowedStatuses = new Set(['Planning', 'In progress', 'On hold', 'Completed']);
const allowedLayers = new Set(['junctions', 'water_sources', 'reservoirs', 'tanks', 'pipelines', 'pumps', 'valves', 'project_boundary']);
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const fail = (message: string, status = 400) => json({ error: message }, status);
const record = (value: unknown): Json => value && typeof value === 'object' && !Array.isArray(value) ? value as Json : {};
const projectView = (p: any, accessRole: 'owner' | 'editor' | 'viewer' = 'owner') => ({ id: p.id, accessRole, title: String(p.title ?? p.name ?? 'Untitled project'), location: String(p.location ?? ''), projectType: String(p.project_type ?? p.projectType ?? 'Water supply'), client: String(p.client ?? p.client_name ?? ''), status: allowedStatuses.has(p.status) ? p.status : 'Planning', description: String(p.description ?? ''), createdAt: p.created_at ?? null, updatedAt: p.updated_at ?? p.created_at ?? null });
const draftView = (d: any) => ({ ...d.data, id: d.id, draftId: d.id, ownerUserId: d.user_id, projectId: d.project_id, kind: 'gis-draft', name: d.name, version: d.version, createdAt: d.created_at, updatedAt: d.updated_at, data: d.data });

function supabaseFor(token: string, request: Request): SupabaseClient {
  // Server variables are preferred. If they are absent, accept the public
  // Supabase URL and anon key already used by the authenticated browser client.
  // The URL must match the issuer embedded in the signed access token.
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || request.headers.get('x-supabase-url') || '';
  const key = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || request.headers.get('apikey') || '';
  if (!url || !key) throw new Error('Supabase API configuration is unavailable. The public Supabase URL and anon key must be configured.');
  let configuredOrigin: string;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw new Error('Invalid Supabase URL.');
    configuredOrigin = parsed.origin;
  } catch {
    throw new Error('Supabase API configuration contains an invalid URL.');
  }
  let tokenIssuer = '';
  try {
    const payload = token.split('.')[1];
    if (!payload) throw new Error('Invalid access token.');
    tokenIssuer = String(JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(payload.length / 4) * 4, '='))).iss || '');
  } catch {
    throw new Error('The Supabase access token is invalid.');
  }
  if (tokenIssuer !== `${configuredOrigin}/auth/v1`) throw new Error('The Supabase URL does not match the signed-in account.');
  return createClient(configuredOrigin, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
}
async function bodyOf(request: Request): Promise<Json> {
  try { return record(await request.json()); } catch { return {}; }
}
async function upstreamJson(url: URL, init?: RequestInit): Promise<any> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(120000) });
  const text = await response.text();
  let body: any;
  try { body = JSON.parse(text); } catch { body = { error: text.slice(0, 500) }; }
  if (!response.ok) throw new Error(String(body.error || `External engineering service returned HTTP ${response.status}.`));
  return body;
}

async function upstreamFile(url: URL, init?: RequestInit): Promise<Response> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(20000) });
  if (!response.ok) {
    const text = await response.text(); let body: any;
    try { body = JSON.parse(text); } catch { body = { error: text.slice(0, 500) }; }
    throw new Error(String(body.error || `External engineering service returned HTTP ${response.status}.`));
  }
  return response;
}

async function handleRequest(request: VercelRequest): Promise<Response> {
  try {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
    const method = request.method || 'GET';
    if (path.length === 1 && path[0] === 'health' && method === 'GET') return json({ status: 'ok', service: 'RayanAqua API' });

    const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
    if (!token) return fail('Authentication required.', 401);
    const supabase = supabaseFor(token, request);
    const { data: authData, error: authError } = await supabase.auth.getUser(token);
    if (authError || !authData.user) return fail('Authentication required.', 401);
    const userId = authData.user.id;
    const projectRole = async (id: string): Promise<'owner' | 'editor' | 'viewer' | null> => {
      const { data: owned, error: ownerError } = await supabase.from('projects').select('id').eq('id', id).eq('user_id', userId).maybeSingle();
      if (ownerError) throw ownerError;
      if (owned) return 'owner';
      const { data: member, error } = await supabase.from('project_members').select('id,role,status').eq('project_id', id).eq('user_id', userId).maybeSingle();
      if (error) {
        if (error.code === '42P01' || error.code === 'PGRST205') return null;
        throw error;
      }
      if (!member || member.status === 'disabled') return null;
      // A pending invitation becomes active only after this exact invited user
      // has authenticated and made an application request (dashboard access).
      // Use the server-only admin client because members cannot update their
      // own access-control status through the browser-facing Supabase client.
      if (member.status === 'invited') {
        const admin = requireAdmin();
        const { error: activationError } = await admin.from('project_members')
          .update({ status: 'active', updated_at: new Date().toISOString() })
          .eq('id', member.id).eq('user_id', userId).eq('status', 'invited');
        if (activationError) throw activationError;
      }
      return member.role;
    };
    const requireAdmin = () => {
      const adminKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
      const adminUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
      if (!adminKey || !adminUrl) throw new Error('Project invitations are not configured on this preview environment. Add the preview-only Supabase service role secret.');
      return createClient(adminUrl, adminKey, { auth: { persistSession: false, autoRefreshToken: false } });
    };

    if (path[0] === 'projects' && path.length === 1 && method === 'GET') {
      const { data, error } = await supabase.from('projects').select('*').order('updated_at', { ascending: false, nullsFirst: false }).limit(100);
      if (error) throw error;
      const visibleProjects = await Promise.all((data ?? []).map(async (project: any) => projectView(project, (await projectRole(project.id)) ?? 'viewer')));
      return json({ projects: visibleProjects });
    }
    if (path[0] === 'projects' && path.length === 1 && method === 'POST') {
      const input = await bodyOf(request); const title = String(input.title ?? '').trim();
      if (!title || title.length > 120) return fail('Project name is required and must be 120 characters or fewer.');
      // The caller is authenticated above and userId comes from Supabase Auth,
      // not from the request body. Use the server-only admin client for this
      // owner-scoped insert so preview RLS policy drift cannot block creation.
      // The service-role secret is never sent to the browser.
      const admin = requireAdmin();
      const clientId = typeof input.id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.id)
        ? input.id
        : null;
      if (clientId) {
        const { data: existing, error: existingError } = await admin.from('projects')
          .select('*').eq('id', clientId).eq('user_id', userId).maybeSingle();
        if (existingError) throw existingError;
        if (existing) return json({ project: projectView(existing) });
      }
      const { data, error } = await admin.from('projects').insert({
        ...(clientId ? { id: clientId } : {}),
        user_id: userId,
        title,
        location: String(input.location ?? '').trim().slice(0, 160),
        project_type: String(input.projectType ?? 'Water supply').slice(0, 80),
        client: String(input.client ?? '').trim().slice(0, 120),
        status: allowedStatuses.has(input.status) ? input.status : 'Planning',
        description: String(input.description ?? '').trim().slice(0, 2000)
      }).select('*').single();
      if (error) throw error;
      return json({ project: projectView(data) }, 201);
    }

    if (path[0] === 'projects' && path[1]) {
      const projectId = path[1];
      const accessRole = await projectRole(projectId);
      if (!accessRole) return fail('Project not found.', 404);
      if (path[2] === 'members' && path.length === 3) {
        if (method === 'GET') {
          const { data, error } = await supabase.from('project_members').select('id,invited_email,user_id,role,status,created_at').eq('project_id', projectId).order('created_at', { ascending: true });
          if (error) throw error;
          return json({ members: data ?? [], limit: 5, occupied: (data ?? []).length + 1, canManage: accessRole === 'owner' });
        }
        if (method === 'POST') {
          if (accessRole !== 'owner') return fail('Only the project owner can invite team members.', 403);
          const input = await bodyOf(request);
          const email = String(input.email ?? '').trim().toLowerCase();
          const role = input.role === 'editor' ? 'editor' : input.role === 'viewer' ? 'viewer' : '';
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return fail('Enter a valid invitation email address.');
          if (email === String(authData.user.email || '').toLowerCase()) return fail('The project owner already has full access.');
          if (!role) return fail('Choose either View only or Editor access.');
          if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return fail('Invitation email service is not configured on this preview environment. No invitation was sent.', 503);
          const admin = requireAdmin();
          const { data: existing, error: existingError } = await admin.from('project_members').select('id,status').eq('project_id', projectId).eq('invited_email', email).maybeSingle();
          if (existingError) throw existingError;
          if (existing) return fail(existing.status === 'disabled' ? 'This email already has a disabled membership. Enable it or delete it first.' : 'This email is already on the project team.', 409);
          const { count, error: countError } = await admin.from('project_members').select('id', { count: 'exact', head: true }).eq('project_id', projectId);
          if (countError) throw countError;
          if ((count ?? 0) >= 4) return fail('This project has reached its five-person limit, including the owner. Delete a membership to free a seat.', 409);
          let invitedUser: any = null;
          const appUrl = process.env.INVITATION_PORTAL_URL || process.env.APP_URL || process.env.VITE_APP_URL;
          const inviteRedirect = appUrl ? new URL('/?auth=invite', appUrl).toString() : undefined;
          const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
            data: { invited_to_project: projectId, project_role: role },
            ...(inviteRedirect ? { redirectTo: inviteRedirect } : {})
          });
          if (inviteError) {
            const { data: users, error: usersError } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
            if (usersError) throw inviteError;
            invitedUser = users.users.find((u: any) => String(u.email || '').toLowerCase() === email) ?? null;
            if (!invitedUser) throw inviteError;
          } else invitedUser = invited.user;
          if (!invitedUser?.id) return fail('Supabase did not return an invited account.', 502);
          const { data: member, error } = await admin.from('project_members').insert({
            project_id: projectId, invited_email: email, user_id: invitedUser.id,
            role, status: inviteError ? 'active' : 'invited', invited_by: userId
          }).select('id,invited_email,user_id,role,status,created_at').single();
          if (error) throw error;
          return json({ member, limit: 5, invitationSent: !inviteError }, 201);
        }
      }
      if (path[2] === 'members' && path[3] && path.length === 4) {
        if (accessRole !== 'owner') return fail('Only the project owner can manage team members.', 403);
        const memberId = path[3];
        if (method === 'PUT') {
          const input = await bodyOf(request);
          const patch: Json = { updated_at: new Date().toISOString() };
          if (input.role === 'editor' || input.role === 'viewer') patch.role = input.role;
          if (input.status === 'active' || input.status === 'disabled') patch.status = input.status;
          if (Object.keys(patch).length === 1) return fail('No valid membership change was supplied.');
          const admin = requireAdmin();
          const { data, error } = await admin.from('project_members').update(patch).eq('id', memberId).eq('project_id', projectId).select('id,invited_email,user_id,role,status,created_at').maybeSingle();
          if (error) throw error;
          if (!data) return fail('Project member not found.', 404);
          return json({ member: data });
        }
        if (method === 'DELETE') {
          const admin = requireAdmin();
          // Read the linked Auth user before removing this project's membership.
          const { data: target, error: targetError } = await admin.from('project_members')
            .select('id,user_id,invited_email').eq('id', memberId).eq('project_id', projectId).maybeSingle();
          if (targetError) throw targetError;
          if (!target) return fail('Project member not found.', 404);

          const { error: membershipDeleteError } = await admin.from('project_members')
            .delete().eq('id', memberId).eq('project_id', projectId);
          if (membershipDeleteError) throw membershipDeleteError;

          let authAccountDeleted = false;
          let accountRetainedReason: string | null = null;
          if (target.user_id) {
            // Never remove an account that still owns projects or belongs to another project.
            const [{ count: otherMemberships, error: membershipsError }, { count: ownedProjects, error: projectsError }] = await Promise.all([
              admin.from('project_members').select('id', { count: 'exact', head: true }).eq('user_id', target.user_id),
              admin.from('projects').select('id', { count: 'exact', head: true }).eq('user_id', target.user_id)
            ]);
            if (membershipsError) throw membershipsError;
            if (projectsError) throw projectsError;

            if ((otherMemberships ?? 0) === 0 && (ownedProjects ?? 0) === 0) {
              const { error: authDeleteError } = await admin.auth.admin.deleteUser(target.user_id);
              if (authDeleteError) {
                // Membership removal has succeeded; retain the Auth account if Supabase
                // cannot delete it (for example, because it still owns Storage objects).
                accountRetainedReason = authDeleteError.message;
              } else authAccountDeleted = true;
            } else {
              accountRetainedReason = (ownedProjects ?? 0) > 0
                ? 'The account still owns another project.'
                : 'The account is still a member of another project.';
            }
          } else {
            accountRetainedReason = 'No linked Supabase Auth user was found; only the pending invitation record was removed.';
          }
          return json({ deleted: true, memberId, authAccountDeleted, accountRetainedReason });
        }
      }
      if (path.length === 2 && method === 'PUT') {
        if (accessRole === 'viewer') return fail('View-only members cannot change project settings.', 403);
        const input = await bodyOf(request); const patch: Json = { updated_at: new Date().toISOString() };
        for (const [source, target, max] of [['title', 'title', 120], ['location', 'location', 160], ['projectType', 'project_type', 80], ['client', 'client', 120], ['description', 'description', 2000]] as const) {
          if (typeof input[source] === 'string') { const value = input[source].trim(); if (source === 'title' && !value) return fail('Project name is required.'); patch[target] = value.slice(0, max); }
        }
        if (input.status !== undefined) { if (!allowedStatuses.has(input.status)) return fail('Invalid project status.'); patch.status = input.status; }
        const { data, error } = await supabase.from('projects').update(patch).eq('id', projectId).select('*').single();
        if (error) throw error;
        return json({ project: projectView(data, accessRole) });
      }
      if (path.length === 2 && method === 'DELETE') {
        if (accessRole !== 'owner') return fail('Only the project owner can delete this project.', 403);
        const { error } = await supabase.from('projects').delete().eq('id', projectId);
        if (error) throw error;
        return json({ deleted: true, id: projectId });
      }
      if (path[2] === 'docs' && path.length === 4) {
        const kind = path[3]; if (!allowedKinds.has(kind)) return fail('Unknown project document.', 404);
        if (method === 'GET') {
          const { data, error } = await supabase.from('project_documents').select('data, version, updated_at').eq('project_id', projectId).eq('kind', kind).maybeSingle();
          if (error) throw error;
          return json({ document: data ? { data: data.data, version: data.version, updatedAt: data.updated_at } : null });
        }
        if (method === 'PUT' || method === 'POST') {
          if (accessRole === 'viewer') return fail('View-only members cannot modify project documents.', 403);
          const input = await bodyOf(request); if (input.data === undefined) return fail('Document data is required.');
          if (exceedsProjectDocumentLimit(input.data)) return fail('This document exceeds the 900 KB storage limit.', 413);
          const expectedVersion = input.expectedVersion === undefined ? null : Number(input.expectedVersion);
          if (expectedVersion !== null && (!Number.isInteger(expectedVersion) || expectedVersion < 0)) return fail('The document version supplied by this desktop is invalid.');
          const { data: current, error: readError } = await supabase.from('project_documents').select('version').eq('project_id', projectId).eq('kind', kind).maybeSingle();
          if (readError) throw readError;
          const currentVersion = current?.version ?? 0;
          if (expectedVersion !== null && expectedVersion !== currentVersion) return fail('This document changed on another device. Your local edit was kept; refresh the document and reconcile the changes before saving again.', 409);
          const updatedAt = new Date().toISOString();
          let saved: any;
          if (current) {
            const { data, error } = await supabase.from('project_documents')
              .update({ data: input.data, version: currentVersion + 1, updated_at: updatedAt })
              .eq('project_id', projectId).eq('kind', kind).eq('version', currentVersion)
              .select('data, version, updated_at').maybeSingle();
            if (error) throw error;
            if (!data) return fail('This document was updated by another session while you were saving. Your local edit was kept; refresh and reconcile before retrying.', 409);
            saved = data;
          } else {
            const { data, error } = await supabase.from('project_documents')
              .insert({ user_id: userId, project_id: projectId, kind, data: input.data, version: 1, updated_at: updatedAt })
              .select('data, version, updated_at').maybeSingle();
            if (error?.code === '23505') return fail('This document was created by another session. Your local edit was kept; refresh and reconcile before retrying.', 409);
            if (error) throw error;
            if (!data) return fail('The document could not be saved. Your local edit was kept.', 409);
            saved = data;
          }
          return json({ document: { data: saved.data, version: saved.version, updatedAt: saved.updated_at } });
        }
      }
      if (path[2] === 'gis-drafts' && path.length === 3) {
        if (method === 'GET') {
          const { data, error } = await supabase.from('gis_drafts').select('*').eq('project_id', projectId).order('updated_at', { ascending: false }).limit(100);
          if (error) throw error;
          const rows = (data ?? []).filter((draft: any) => !draft.data?.__gisStoragePending);
          const drafts = rows.map((draft: any) => {
            const view = draftView(draft);
            if (draft.data?.__gisStorage === 'chunked-v1') {
              return { ...view, data: null, storageMode: 'chunked', revisionId: draft.data.revisionId, chunkCount: draft.data.chunkCount, totalBytes: draft.data.totalBytes };
            }
            return view;
          });
          return json({ drafts });
        }
        if (method === 'POST') {
          if (accessRole === 'viewer') return fail('View-only members cannot create GIS drafts.', 403);
          const input = await bodyOf(request); const name = String(input.name ?? '').trim().slice(0, 100);
          if (!name) return fail('GIS draft name is required.');
          const clientDraftId = typeof input.id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.id)
            ? input.id
            : null;
          if (clientDraftId) {
            const { data: existing, error: existingError } = await supabase.from('gis_drafts')
              .select('*').eq('id', clientDraftId).eq('project_id', projectId).eq('user_id', userId).maybeSingle();
            if (existingError) throw existingError;
            if (existing) return json({ draft: draftView(existing), chunked: existing.data?.__gisStoragePending === true });
          }
          if (input.chunked === true) {
            const chunkCount = Number(input.chunkCount), totalBytes = Number(input.totalBytes);
            if (!/^[0-9a-f-]{36}$/i.test(String(input.revisionId || '')) || !Number.isInteger(chunkCount) || chunkCount < 1 || chunkCount > 500 || !Number.isInteger(totalBytes) || totalBytes < 1 || totalBytes > 52428800) return fail('Large GIS draft upload manifest is invalid.');
            const { data, error } = await supabase.from('gis_drafts').insert({ ...(clientDraftId ? { id: clientDraftId } : {}), user_id: userId, project_id: projectId, name, data: { __gisStoragePending: true } }).select('*').single();
            if (error) throw error;
            return json({ draft: draftView(data), chunked: true }, 201);
          }
          if (input.data === undefined) return fail('GIS draft data is required.');
          if (JSON.stringify(input.data).length > 900000) return fail('GIS draft exceeds the 900 KB storage limit. Use the chunked draft upload.', 413);
          const { data, error } = await supabase.from('gis_drafts').insert({ ...(clientDraftId ? { id: clientDraftId } : {}), user_id: userId, project_id: projectId, name, data: input.data }).select('*').single();
          if (error) throw error;
          return json({ draft: draftView(data) }, 201);
        }
      }
      if (path[2] === 'gis-drafts' && path[3] && path.length === 5 && path[4] === 'chunks' && method === 'GET') {
        const draftId = path[3];
        const revisionId = String(url.searchParams.get('revisionId') || '');
        const offset = Number(url.searchParams.get('offset') || 0);
        const limit = Number(url.searchParams.get('limit') || 10);
        if (!/^[0-9a-f-]{36}$/i.test(revisionId) || !Number.isInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 4) return fail('GIS chunk download request is invalid.');
        const { data: draft, error: draftError } = await supabase.from('gis_drafts').select('data').eq('id', draftId).eq('project_id', projectId).maybeSingle();
        if (draftError) throw draftError;
        if (!draft || draft.data?.__gisStorage !== 'chunked-v1' || draft.data?.revisionId !== revisionId) return fail('GIS draft revision not found.', 404);
        const { data: chunks, error: chunkError } = await supabase.from('gis_draft_chunks')
          .select('chunk_index, payload').eq('draft_id', draftId).eq('revision_id', revisionId)
          .eq('project_id', projectId)
          .order('chunk_index', { ascending: true }).range(offset, offset + limit - 1);
        if (chunkError) throw chunkError;
        return json({ chunks: chunks ?? [], chunkCount: draft.data.chunkCount, totalBytes: draft.data.totalBytes, revisionId });
      }
      if (path[2] === 'gis-drafts' && path[3] && path.length === 5 && path[4] === 'chunks' && method === 'PUT') {
        if (accessRole === 'viewer') return fail('View-only members cannot upload GIS draft chunks.', 403);
        const draftId = path[3];
        const input = await bodyOf(request);
        const revisionId = String(input.revisionId || '');
        const chunkIndex = Number(input.chunkIndex), chunkCount = Number(input.chunkCount), totalBytes = Number(input.totalBytes);
        const payload = typeof input.payload === 'string' ? input.payload : '';
        if (!/^[0-9a-f-]{36}$/i.test(revisionId) || !Number.isInteger(chunkIndex) || !Number.isInteger(chunkCount) || !Number.isInteger(totalBytes) || chunkCount < 1 || chunkCount > 500 || chunkIndex < 0 || chunkIndex >= chunkCount || totalBytes < 1 || totalBytes > 52428800 || !payload || new TextEncoder().encode(payload).length > 550000) return fail('GIS chunk metadata or payload is invalid.');
        const { error } = await supabase.rpc('store_gis_draft_chunk', {
          p_draft_id: draftId, p_revision_id: revisionId, p_chunk_index: chunkIndex,
          p_chunk_count: chunkCount, p_total_bytes: totalBytes, p_payload: payload
        });
        if (error) throw error;
        return json({ accepted: true, chunkIndex, chunkCount });
      }
      if (path[2] === 'gis-drafts' && path[3] && path.length === 5 && path[4] === 'complete' && method === 'POST') {
        if (accessRole === 'viewer') return fail('View-only members cannot complete GIS draft uploads.', 403);
        const draftId = path[3];
        const input = await bodyOf(request);
        const revisionId = String(input.revisionId || '');
        const chunkCount = Number(input.chunkCount), totalBytes = Number(input.totalBytes);
        if (!/^[0-9a-f-]{36}$/i.test(revisionId) || !Number.isInteger(chunkCount) || chunkCount < 1 || chunkCount > 500 || !Number.isInteger(totalBytes) || totalBytes < 1 || totalBytes > 52428800) return fail('GIS upload completion manifest is invalid.');
        const { data, error } = await supabase.rpc('complete_gis_draft_revision', {
          p_draft_id: draftId, p_revision_id: revisionId, p_chunk_count: chunkCount,
          p_total_bytes: totalBytes, p_name: typeof input.name === 'string' ? input.name : null
        });
        if (error) throw error;
        return json({ completed: true, result: Array.isArray(data) ? data[0] : data });
      }
      if (path[2] === 'gis-drafts' && path[3] && path.length === 4) {
        const draftId = path[3];
        if (method === 'PUT') {
          if (accessRole === 'viewer') return fail('View-only members cannot edit GIS drafts.', 403);
          const input = await bodyOf(request); if (input.data === undefined) return fail('GIS draft data is required.');
          if (JSON.stringify(input.data).length > 900000) return fail('GIS draft exceeds the 900 KB storage limit.', 413);
          const patch: Json = { data: input.data, updated_at: new Date().toISOString() };
          if (typeof input.name === 'string') patch.name = input.name.trim().slice(0, 100);
          const { data: current, error: readError } = await supabase.from('gis_drafts').select('version, data').eq('id', draftId).eq('project_id', projectId).maybeSingle();
          if (readError) throw readError;
          if (!current) return fail('GIS draft not found.', 404);
          const expectedVersion = input.expectedVersion === undefined ? null : Number(input.expectedVersion);
          if (expectedVersion !== null && (!Number.isInteger(expectedVersion) || expectedVersion < 0)) return fail('The GIS draft version supplied by this desktop is invalid.');
          if (expectedVersion !== null && expectedVersion !== current.version) return fail('This GIS draft changed on another device. Your local edit was kept; refresh and reconcile the draft before saving again.', 409);
          const { data, error } = await supabase.from('gis_drafts').update({ ...patch, version: current.version + 1 })
            .eq('id', draftId).eq('project_id', projectId).eq('version', current.version).select('*').maybeSingle();
          if (error) throw error;
          if (!data) return fail('This GIS draft was updated by another session while you were saving. Your local edit was kept; refresh and reconcile before retrying.', 409);
          if (current.data?.__gisStorage === 'chunked-v1') {
            const { error: cleanupError } = await supabase.from('gis_draft_chunks').delete().eq('draft_id', draftId).eq('project_id', projectId);
            if (cleanupError) console.error('GIS chunk cleanup failed after replacing a chunked draft:', cleanupError.message);
          }
          return json({ draft: draftView(data) });
        }
        if (method === 'DELETE') {
          if (accessRole === 'viewer') return fail('View-only members cannot delete GIS drafts.', 403);
          const { data, error } = await supabase.from('gis_drafts').delete().eq('id', draftId).eq('project_id', projectId).select('id').maybeSingle();
          if (error) throw error;
          if (!data) return fail('GIS draft not found.', 404);
          return json({ deleted: true, draftId });
        }
      }
      if (path[2] === 'gis-terrain' && path[3] === 'outputs' && (path.length === 4 || path.length === 5) && method === 'GET') {
        const service = process.env.PYQGIS_API_URL; const key = process.env.PYQGIS_API_KEY;
        if (!service || !key) return fail('PyQGIS terrain service is not configured.', 503);
        if (path.length === 5 && !/^[a-f0-9]{16}$/.test(path[4])) return fail('Invalid terrain output ID.');
        const upstream = new URL(path.length === 4 ? '/terrain/outputs' : '/terrain/outputs/' + path[4], service);
        upstream.searchParams.set('userId', userId); upstream.searchParams.set('projectId', projectId);
        try {
          const response = await upstreamFile(upstream, { headers: { Authorization: `Bearer ${key}` } });
          if (path.length === 4) return json(await response.json());
          const headers = new Headers();
          headers.set('Content-Type', response.headers.get('content-type') || 'application/octet-stream');
          const disposition = response.headers.get('content-disposition');
          if (disposition) headers.set('Content-Disposition', disposition);
          headers.set('Cache-Control', 'private, no-store');
          return new Response(await response.arrayBuffer(), { status: 200, headers });
        } catch (error) { return fail(error instanceof Error ? error.message : 'Terrain output retrieval failed.', 502); }
      }
      if (path[2] === 'gis-terrain' && path.length === 4 && path[3] !== 'status' && method === 'POST') {
        if (accessRole === 'viewer') return fail('View-only members cannot run GIS processing jobs.', 403);
        const service = process.env.PYQGIS_API_URL; const key = process.env.PYQGIS_API_KEY;
        if (!service || !key) return fail('PyQGIS terrain service is not configured. Configure PYQGIS_API_URL and PYQGIS_API_KEY.', 503);
        const operation = path[3]; if (!['profile', 'compare', 'least-cost', 'contours', 'slope', 'analyze', 'grid'].includes(operation)) return fail('Unknown terrain operation.', 404);
        const upstream = new URL(`/terrain/${operation}`, service);
        try { const result = await upstreamJson(upstream, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body: JSON.stringify({ ...(await bodyOf(request)), userId, projectId }) }); return json(result); }
        catch (error) { return fail(error instanceof Error ? error.message : 'PyQGIS service request failed.', 502); }
      }
      if (path[2] === 'gis-terrain' && path[3] === 'status' && method === 'POST') {
        const service = process.env.PYQGIS_API_URL; const key = process.env.PYQGIS_API_KEY;
        if (!service || !key) return fail('PyQGIS terrain service is not configured.', 503);
        const input = await bodyOf(request); const lat = Number(input.lat), lon = Number(input.lon);
        if (!Number.isFinite(lat) || Math.abs(lat) > 85 || !Number.isFinite(lon) || Math.abs(lon) > 180) return fail('Valid project coordinates are required.');
        try { const root = new URL(service); const [health, dem] = await Promise.all([upstreamJson(new URL('/health', root), { headers: { Authorization: `Bearer ${key}` } }), upstreamJson(new URL(`/dem/check?lat=${lat}&lon=${lon}`, root), { headers: { Authorization: `Bearer ${key}` } })]); return json({ service: health, demAvailability: dem }); }
        catch (error) { return fail(error instanceof Error ? error.message : 'PyQGIS service check failed.', 502); }
      }
    }
    if (path[0] === 'gis' && path[1] === 'import' && path.length === 2 && method === 'POST') {
      const service = process.env.PYQGIS_API_URL; const key = process.env.PYQGIS_API_KEY;
      if (!service || !key) return fail('PyQGIS GIS import service is not configured.', 503);
      const input = await bodyOf(request);
      const projectId = String(input.projectId ?? '').trim();
      const gisAccess = projectId ? await projectRole(projectId) : null;
      if (!gisAccess) return fail('Project not found.', 404);
      if (gisAccess === 'viewer') return fail('View-only members cannot import GIS data.', 403);
      const fileName = String(input.fileName ?? '');
      const fileBase64 = String(input.fileBase64 ?? '');
      const uploadId = String(input.uploadId ?? '');
      const chunkIndex = Number(input.chunkIndex ?? 0);
      const totalChunks = Number(input.totalChunks ?? 1);
      if (!fileName || !fileBase64 || fileBase64.length > 2200000) return fail('Choose a GIS file smaller than 50 MB and upload it in 1.5 MB chunks.');
      if (!/^[a-f0-9]{32}$/.test(uploadId) || !Number.isInteger(chunkIndex) || !Number.isInteger(totalChunks) || totalChunks < 1 || totalChunks > 40 || chunkIndex < 0 || chunkIndex >= totalChunks) return fail('GIS upload session metadata is invalid.');
      try {
        const result = await upstreamJson(new URL('/gis/import', service), { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body: JSON.stringify({ fileName, fileBase64, uploadId, chunkIndex, totalChunks, userId, projectId }) });
        return json(result);
      } catch (error) { return fail(error instanceof Error ? error.message : 'GIS file import failed.', 502); }
    }
    if (path[0] === 'gis' && path[1] === 'export' && path.length === 2 && method === 'POST') {
      const service = process.env.PYQGIS_API_URL; const key = process.env.PYQGIS_API_KEY;
      if (!service || !key) return fail('PyQGIS GIS export service is not configured.', 503);
      const input = await bodyOf(request);
      const projectId = String(input.projectId ?? '').trim();
      const gisAccess = projectId ? await projectRole(projectId) : null;
      if (!gisAccess) return fail('Project not found.', 404);
      if (!Array.isArray(input.features) || input.features.length > 10000) return fail('Select up to 10,000 GIS features to export.');
      try {
        const result = await upstreamJson(new URL('/gis/export', service), { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body: JSON.stringify({ format: input.format, features: input.features, userId, projectId }) });
        return json(result);
      } catch (error) { return fail(error instanceof Error ? error.message : 'GIS export failed.', 502); }
    }
    if (path[0] === 'gis' && path[1] === 'crs' && path[2] === 'transform' && path.length === 3 && method === 'POST') {
      const service = process.env.PYQGIS_API_URL; const key = process.env.PYQGIS_API_KEY;
      if (!service || !key) return fail('PyQGIS coordinate transformation service is not configured.', 503);
      const input = await bodyOf(request);
      const projectId = String(input.projectId ?? '').trim();
      const gisAccess = projectId ? await projectRole(projectId) : null;
      if (!gisAccess) return fail('Project not found.', 404);
      const sourceCrs = String(input.sourceCrs ?? '').trim(); const targetCrs = String(input.targetCrs ?? 'EPSG:4326').trim();
      if (!sourceCrs || !targetCrs || !Array.isArray(input.features)) return fail('Source CRS, target CRS and feature coordinates are required.');
      try {
        const result = await upstreamJson(new URL('/crs/transform', service), { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body: JSON.stringify({ sourceCrs, targetCrs, features: input.features, userId, projectId }) });
        return json(result);
      } catch (error) { return fail(error instanceof Error ? error.message : 'Coordinate transformation failed.', 502); }
    }

    if (path[0] === 'gis' && path[1] === 'status' && method === 'GET') {
      const endpoint = process.env.QGIS_SERVER_URL;
      if (!endpoint) return json({ configured: false, connected: false, projectReady: false, service: 'QGIS Server', message: 'QGIS Server endpoint is not configured.' });
      try {
        const projectUrl = new URL('/ogc/rayanaqua/rayanaqua.qgz', endpoint);
        const caps = async (service: string, version: string) => { const target = new URL(projectUrl); target.searchParams.set('SERVICE', service); target.searchParams.set('VERSION', version); target.searchParams.set('REQUEST', 'GetCapabilities'); const response = await fetch(target, { signal: AbortSignal.timeout(10000) }); if (!response.ok) throw new Error(`QGIS ${service} returned HTTP ${response.status}.`); return response.text(); };
        const [wms, wfs] = await Promise.all([caps('WMS', '1.3.0'), caps('WFS', '2.0.0')]);
        const extract = (xml: string, pattern: RegExp) => [...xml.matchAll(pattern)].map(m => m[1].trim()).filter(n => allowedLayers.has(n.split(':').pop() || n));
        const wmsLayers = extract(wms, /<Name>([^<]+)<\/Name>/g); const wfsLayers = extract(wfs, /<FeatureType>\s*<Name>([^<]+)<\/Name>/g);
        return json({ configured: true, connected: true, projectReady: Boolean(wmsLayers.length && wfsLayers.length), projectTitle: 'RayanAqua Engineering Base Layers', projectPath: projectUrl.pathname, wmsUrl: projectUrl.toString(), wmsLayers, wfsLayers, service: 'QGIS Server', message: `QGIS capabilities checked: ${wmsLayers.length} WMS and ${wfsLayers.length} WFS layers.` });
      } catch (error) { return json({ configured: true, connected: false, projectReady: false, service: 'QGIS Server', message: error instanceof Error ? error.message : 'QGIS Server could not be reached.' }); }
    }
    if (path[0] === 'gis' && path[1] === 'ogc' && path[2] === 'features' && method === 'POST') {
      const endpoint = process.env.QGIS_SERVER_URL; if (!endpoint) return fail('QGIS Server endpoint is not configured.', 503);
      const input = await bodyOf(request); const typeName = String(input.typeName ?? '').trim(); const layer = typeName.split(':').pop() || '';
      if (!allowedLayers.has(layer) || !/^(?:[A-Za-z0-9_-]+:)?[A-Za-z0-9_-]+$/.test(typeName)) return fail('Select a published RayanAqua WFS layer.');
      const count = Math.max(1, Math.min(5000, Math.floor(Number(input.limit) || 1000))); const target = new URL('/ogc/rayanaqua/rayanaqua.qgz', endpoint);
      Object.entries({ SERVICE: 'WFS', VERSION: '2.0.0', REQUEST: 'GetFeature', TYPENAMES: typeName, COUNT: String(count), OUTPUTFORMAT: 'application/json' }).forEach(([k, v]) => target.searchParams.set(k, v));
      try { const result = await upstreamJson(target); if (result.type !== 'FeatureCollection' || !Array.isArray(result.features)) return fail('QGIS WFS did not return a GeoJSON FeatureCollection.', 502); return json({ featureCollection: result, count: result.features.length, limit: count }); }
      catch (error) { return fail(error instanceof Error ? error.message : 'QGIS WFS request failed.', 502); }
    }
    return fail('Not found.', 404);
  } catch (error) {
    console.error('API request failed:', error);
    const message = error instanceof Error && !('code' in error) ? error.message : 'The API request could not be completed.';
    return fail(message, 500);
  }
}

const desktopAllowedOrigins = new Set([
  'http://tauri.localhost',
  'https://tauri.localhost',
  'tauri://localhost',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'https://rayan-aqua-tech-consultancy-git-feature-epa-e17488-mshahara-now.vercel.app',
]);

function isInvitationPortalOrigin(origin: string): boolean {
  const configured = process.env.INVITATION_PORTAL_URL;
  if (!configured) return false;
  try { return new URL(configured).origin === origin; } catch { return false; }
}

function applyDesktopCors(response: Response, origin: string): Response {
  const headers = new Headers(response.headers);
  headers.set('Access-Control-Allow-Origin', origin);
  headers.set('Vary', 'Origin');
  headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, apikey, x-supabase-url, x-rayanaqua-mutation-id');
  headers.set('Access-Control-Expose-Headers', 'Content-Disposition');
  headers.set('Access-Control-Max-Age', '600');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export default async function vercelHandler(req: VercelNodeRequest, res: VercelNodeResponse): Promise<void> {
  try {
    const host = req.headers.host || 'localhost';
    const protocol = req.headers['x-forwarded-proto']?.toString().split(',')[0] || 'https';
    const url = new URL(req.url || '/', `${protocol}://${host}`);
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) {
      if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
    }
    const method = req.method || 'GET';
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
    const allowDesktopOrigin = desktopAllowedOrigins.has(origin) || isInvitationPortalOrigin(origin);
    if (method === 'OPTIONS') {
      if (!allowDesktopOrigin) {
        res.statusCode = 403;
        res.end();
        return;
      }
      res.statusCode = 204;
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, apikey, x-supabase-url, x-rayanaqua-mutation-id');
      res.setHeader('Access-Control-Max-Age', '600');
      res.end();
      return;
    }
    const hasBody = method !== 'GET' && method !== 'HEAD';
    const body = hasBody && req.body !== undefined
      ? typeof req.body === 'string' ? req.body : JSON.stringify(req.body)
      : undefined;
    const webRequest = new Request(url, { method, headers, ...(body !== undefined ? { body } : {}) });
    const response = await handleRequest(webRequest);
    const finalResponse = allowDesktopOrigin ? applyDesktopCors(response, origin) : response;
    res.statusCode = finalResponse.status;
    finalResponse.headers.forEach((value, name) => res.setHeader(name, value));
    res.end(await finalResponse.text());
  } catch (error) {
    console.error('Vercel API adapter failed:', error);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'The API request could not be completed.' }));
  }
}
