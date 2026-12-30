import { createClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
if (!url || !serviceKey) throw new Error("Desktop device service is not configured.");
const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
const hex = (bytes: Uint8Array) => Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
async function digest(value: string): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
}
function randomToken(bytes = 32): string {
  const data = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...data)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function validUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
async function authenticatedUser(request: Request) {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  return error ? null : data.user;
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "POST") return reply({ error: "Method not allowed." }, 405);
  let input: Record<string, unknown>;
  try {
    const value = await request.json();
    input = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  } catch {
    return reply({ error: "A valid JSON body is required." }, 400);
  }

  const action = String(input.action ?? "");
  if (action === "issue-ticket") {
    const user = await authenticatedUser(request);
    if (!user) return reply({ error: "Authentication required." }, 401);
    const rateWindow = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const { count: recentTickets, error: rateError } = await admin.from("desktop_activation_tickets")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .gt("created_at", rateWindow);
    if (rateError) return reply({ error: "Could not verify activation request limits. Retry shortly." }, 503);
    if ((recentTickets ?? 0) >= 5) return reply({ error: "Too many activation requests. Wait a few minutes and try again." }, 429);

    const ticket = randomToken();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    const { error } = await admin.from("desktop_activation_tickets").insert({
      user_id: user.id,
      ticket_hash: await digest(ticket),
      expires_at: expiresAt,
    });
    if (error) return reply({ error: "Could not issue a desktop activation ticket." }, 500);
    return reply({ ticket, expiresAt });
  }

  if (action === "activate") {
    const ticket = String(input.ticket ?? "");
    const deviceId = String(input.deviceId ?? "");
    const deviceSecret = String(input.deviceSecret ?? "");
    if (ticket.length < 32 || ticket.length > 256 || !validUuid(deviceId) || deviceSecret.length < 32 || deviceSecret.length > 256) {
      return reply({ error: "The activation request is invalid." }, 400);
    }
    const now = new Date().toISOString();
    const { data: activation, error: ticketError } = await admin.from("desktop_activation_tickets")
      .update({ consumed_at: now })
      .eq("ticket_hash", await digest(ticket))
      .is("consumed_at", null)
      .gt("expires_at", now)
      .select("id,user_id")
      .maybeSingle();
    if (ticketError) return reply({ error: "Could not validate the activation ticket." }, 500);
    if (!activation) return reply({ error: "This activation link has expired or has already been used. Sign in on the website to create a new one." }, 401);
    const { error: deviceError } = await admin.from("desktop_devices").insert({
      id: deviceId,
      user_id: activation.user_id,
      device_secret_hash: await digest(deviceSecret),
      status: "active",
      last_seen_at: now,
    });
    if (deviceError) return reply({ error: "This device could not be registered. Request a fresh activation link." }, 409);
    return reply({ activated: true, deviceId, checkedAt: now });
  }

  if (action === "check") {
    const deviceId = String(input.deviceId ?? "");
    const deviceSecret = String(input.deviceSecret ?? "");
    if (!validUuid(deviceId) || deviceSecret.length < 32 || deviceSecret.length > 256) {
      return reply({ error: "The device credentials are invalid." }, 400);
    }
    const { data: device, error } = await admin.from("desktop_devices")
      .select("id,user_id,device_secret_hash,status,revoked_at,revoke_reason")
      .eq("id", deviceId).maybeSingle();
    if (error || !device) return reply({ allowed: false, revoked: true, reason: "device_not_registered" }, 200);
    if (device.device_secret_hash !== await digest(deviceSecret)) {
      return reply({ error: "Device authentication failed." }, 401);
    }
    const reversibleRevocation = device.status === "revoked"
      && ["no_active_project_memberships", "all_project_memberships_disabled", "member_removed"].includes(String(device.revoke_reason ?? ""));
    if (device.status !== "active" && !reversibleRevocation) {
      return reply({ allowed: false, revoked: true, reason: device.revoke_reason ?? "access_revoked" });
    }

    const { data: authUser, error: authError } = await admin.auth.admin.getUserById(device.user_id);
    if (authError || !authUser.user) {
      await admin.from("desktop_devices").update({ status: "revoked", revoked_at: new Date().toISOString(), revoke_reason: "account_deleted" }).eq("id", deviceId);
      return reply({ allowed: false, revoked: true, reason: "account_deleted" });
    }

    const [{ count: membershipCount, error: membershipError }, { count: activeCount, error: activeError }, { count: ownedCount, error: ownedError }] = await Promise.all([
      admin.from("project_members").select("id", { count: "exact", head: true }).eq("user_id", device.user_id),
      admin.from("project_members").select("id", { count: "exact", head: true }).eq("user_id", device.user_id).eq("status", "active"),
      admin.from("projects").select("id", { count: "exact", head: true }).eq("user_id", device.user_id),
    ]);
    if (membershipError || activeError || ownedError) return reply({ error: "Could not verify account access. Retry when the service is available." }, 503);

    if ((activeCount ?? 0) === 0 && (ownedCount ?? 0) === 0
      && ((membershipCount ?? 0) > 0 || reversibleRevocation)) {
      if (device.status === "active") {
        await admin.from("desktop_devices").update({
          status: "revoked",
          revoked_at: new Date().toISOString(),
          revoke_reason: "no_active_project_memberships",
        }).eq("id", deviceId).eq("status", "active");
      }
      return reply({ allowed: false, revoked: true, reason: "no_active_project_memberships" });
    }

    if (reversibleRevocation) {
      const { error: restoreError } = await admin.from("desktop_devices").update({
        status: "active", revoked_at: null, revoke_reason: null,
      }).eq("id", deviceId).eq("status", "revoked");
      if (restoreError) return reply({ error: "Could not restore this device's project access. Retry shortly." }, 503);
    }
    const checkedAt = new Date().toISOString();
    await admin.from("desktop_devices").update({ last_seen_at: checkedAt }).eq("id", deviceId).eq("status", "active");
    return reply({ allowed: true, revoked: false, userId: device.user_id, checkedAt });
  }

  return reply({ error: "Unsupported desktop device action." }, 400);
});
