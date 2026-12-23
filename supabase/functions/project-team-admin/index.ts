import { createClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const invitationPortalUrl = Deno.env.get("INVITATION_PORTAL_URL")
  ?? "https://rayan-aqua-tech-consultancy-git-feature-epa-e17488-mshahara-now.vercel.app";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

const respond = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders });

const cleanEmail = (value: unknown) => String(value ?? "").trim().toLowerCase();
const validEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return respond({ error: "Method not allowed." }, 405);
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return respond({ error: "Preview project-team administration is not configured." }, 503);
  }

  const authorization = request.headers.get("Authorization") ?? "";
  const token = authorization.replace(/^Bearer\s+/i, "");
  if (!token || token === authorization) return respond({ error: "Authentication required." }, 401);

  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser(token);
  if (authError || !authData.user) return respond({ error: "Authentication required." }, 401);
  const user = authData.user;

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let input: Record<string, unknown>;
  try {
    const value = await request.json();
    input = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  } catch {
    return respond({ error: "A valid JSON request body is required." }, 400);
  }

  const action = String(input.action ?? "");
  const projectId = String(input.projectId ?? "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(projectId)) {
    return respond({ error: "A valid project ID is required." }, 400);
  }

  if (action === "activate") {
    const { data: member, error } = await admin.from("project_members")
      .select("id,invited_email,user_id,role,status,created_at")
      .eq("project_id", projectId).eq("user_id", user.id).maybeSingle();
    if (error) return respond({ error: error.message }, 500);
    if (!member || member.status === "disabled") return respond({ error: "Project invitation not found or disabled." }, 404);
    if (member.status === "invited") {
      const { data: activated, error: updateError } = await admin.from("project_members")
        .update({ status: "active", updated_at: new Date().toISOString() })
        .eq("id", member.id).eq("user_id", user.id).eq("status", "invited")
        .select("id,invited_email,user_id,role,status,created_at").single();
      if (updateError) return respond({ error: updateError.message }, 500);
      return respond({ member: activated, activated: true });
    }
    return respond({ member, activated: false });
  }

  const { data: ownedProject, error: ownerError } = await admin.from("projects")
    .select("id,user_id").eq("id", projectId).eq("user_id", user.id).maybeSingle();
  if (ownerError) return respond({ error: ownerError.message }, 500);
  if (!ownedProject) return respond({ error: "Only the project owner can manage team members." }, 403);

  if (action === "invite") {
    const email = cleanEmail(input.email);
    const role = input.role === "editor" ? "editor" : input.role === "viewer" ? "viewer" : "";
    if (!validEmail(email)) return respond({ error: "Enter a valid invitation email address." }, 400);
    if (email === String(user.email ?? "").toLowerCase()) return respond({ error: "The project owner already has full access." }, 400);
    if (!role) return respond({ error: "Choose either View only or Editor access." }, 400);

    const { data: existing, error: existingError } = await admin.from("project_members")
      .select("id,status").eq("project_id", projectId).eq("invited_email", email).maybeSingle();
    if (existingError) return respond({ error: existingError.message }, 500);
    if (existing) return respond({ error: existing.status === "disabled"
      ? "This email already has a disabled membership. Enable it or delete it first."
      : "This email is already on the project team." }, 409);

    const { count, error: countError } = await admin.from("project_members")
      .select("id", { count: "exact", head: true }).eq("project_id", projectId);
    if (countError) return respond({ error: countError.message }, 500);
    if ((count ?? 0) >= 4) return respond({ error: "This project has reached its five-person limit, including the owner. Delete a membership to free a seat." }, 409);

    const redirectTo = new URL("/?auth=invite", invitationPortalUrl).toString();
    const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
      data: { invited_to_project: projectId, project_role: role },
      redirectTo,
    });

    let invitedUser = invited?.user ?? null;
    if (inviteError) {
      const { data: users, error: usersError } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
      if (usersError) return respond({ error: inviteError.message }, 400);
      invitedUser = users.users.find((candidate) => String(candidate.email ?? "").toLowerCase() === email) ?? null;
      if (!invitedUser) return respond({ error: inviteError.message }, 400);
    }
    if (!invitedUser?.id) return respond({ error: "Supabase did not return an invited account." }, 502);

    const { data: member, error: insertError } = await admin.from("project_members").insert({
      project_id: projectId,
      invited_email: email,
      user_id: invitedUser.id,
      role,
      status: inviteError ? "active" : "invited",
      invited_by: user.id,
    }).select("id,invited_email,user_id,role,status,created_at").single();
    if (insertError) return respond({ error: insertError.message }, 500);
    return respond({ member, limit: 5, invitationSent: !inviteError }, 201);
  }

  const memberId = String(input.memberId ?? "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(memberId)) {
    return respond({ error: "A valid project member ID is required." }, 400);
  }

  if (action === "update") {
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (input.role === "editor" || input.role === "viewer") patch.role = input.role;
    if (input.status === "active" || input.status === "disabled") patch.status = input.status;
    if (Object.keys(patch).length === 1) return respond({ error: "No valid membership change was supplied." }, 400);
    const { data, error } = await admin.from("project_members").update(patch)
      .eq("id", memberId).eq("project_id", projectId)
      .select("id,invited_email,user_id,role,status,created_at").maybeSingle();
    if (error) return respond({ error: error.message }, 500);
    if (!data) return respond({ error: "Project member not found." }, 404);
    return respond({ member: data });
  }

  if (action === "remove") {
    const { data: target, error: targetError } = await admin.from("project_members")
      .select("id,user_id,invited_email").eq("id", memberId).eq("project_id", projectId).maybeSingle();
    if (targetError) return respond({ error: targetError.message }, 500);
    if (!target) return respond({ error: "Project member not found." }, 404);

    const { error: deleteError } = await admin.from("project_members")
      .delete().eq("id", memberId).eq("project_id", projectId);
    if (deleteError) return respond({ error: deleteError.message }, 500);

    let authAccountDeleted = false;
    let accountRetainedReason: string | null = null;
    if (target.user_id) {
      const [{ count: otherMemberships, error: membershipsError }, { count: ownedProjects, error: projectsError }] = await Promise.all([
        admin.from("project_members").select("id", { count: "exact", head: true }).eq("user_id", target.user_id),
        admin.from("projects").select("id", { count: "exact", head: true }).eq("user_id", target.user_id),
      ]);
      if (membershipsError) return respond({ error: membershipsError.message }, 500);
      if (projectsError) return respond({ error: projectsError.message }, 500);
      if ((otherMemberships ?? 0) === 0 && (ownedProjects ?? 0) === 0) {
        const { error: authDeleteError } = await admin.auth.admin.deleteUser(target.user_id);
        if (authDeleteError) accountRetainedReason = authDeleteError.message;
        else authAccountDeleted = true;
      } else {
        accountRetainedReason = (ownedProjects ?? 0) > 0
          ? "The account still owns another project."
          : "The account is still a member of another project.";
      }
    } else {
      accountRetainedReason = "No linked Supabase Auth user was found; only the pending invitation record was removed.";
    }
    return respond({ deleted: true, memberId, authAccountDeleted, accountRetainedReason });
  }

  return respond({ error: "Unsupported project-team action." }, 400);
});
