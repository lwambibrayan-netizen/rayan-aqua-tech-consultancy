import { createClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const admin = createClient(supabaseUrl, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders });
const sha256 = async (value: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
};
const generic = { accepted: true, message: "If the details match an eligible account, a secure recovery link is ready. Otherwise use email recovery or contact support." };

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return reply({ error: "Method not allowed." }, 405);
  if (!supabaseUrl.startsWith("https://") || serviceKey.length < 32) {
    return reply({ error: "Password recovery is not configured." }, 503);
  }
  let body: Record<string, unknown>;
  try {
    const value = await request.json();
    body = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  } catch {
    return reply({ error: "A valid JSON request body is required." }, 400);
  }
  const email = String(body.email ?? "").trim().toLowerCase();
  const lastName = String(body.lastName ?? "").trim().normalize("NFKC").toLowerCase();
  const origin = request.headers.get("origin") ?? "";
  let redirectTo = "";
  try {
    const parsed = new URL(origin);
    const allowedHost = parsed.hostname === "rayan-aqua-tech-consultancy.vercel.app"
      || parsed.hostname === "rayan-aqua-tech-consultancy-git-feature-win-77fd15-mshahara-now.vercel.app"
      || /^rayan-aqua-tech-consultancy-git-[a-z0-9-]+-mshahara-now\.vercel\.app$/.test(parsed.hostname);
    if (parsed.protocol !== "https:" || !allowedHost) return reply({ error: "Recovery must be started from the official RayanAqua website." }, 403);
    redirectTo = `${parsed.origin}/?recovery=1`;
  } catch {
    return reply({ error: "A valid recovery website origin is required." }, 400);
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || lastName.length < 2 || lastName.length > 80) {
    return reply(generic);
  }
  const forwarded = request.headers.get("cf-connecting-ip")
    ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    ?? "unknown";
  const ipHash = await sha256(`${serviceKey}:ip:${forwarded}`);
  const emailHash = await sha256(`${serviceKey}:email:${email}`);
  const { data: allowed, error: rateError } = await admin.rpc("reserve_password_recovery_attempt", {
    p_ip_hash: ipHash, p_email_hash: emailHash,
  });
  if (rateError) return reply({ error: "Could not verify recovery limits. Retry shortly." }, 503);
  if (allowed !== true) return reply({ error: "Too many recovery attempts. Wait before trying again." }, 429);

  const { data: factorRows, error: factorError } = await admin.rpc("get_account_recovery_factor", { p_email: email });
  if (factorError) return reply({ error: "Could not verify recovery details. Retry shortly." }, 503);
  const factor = Array.isArray(factorRows) ? factorRows[0] : null;
  const candidateHash = await sha256(`${serviceKey}:last-name:${lastName}`);
  if (!factor?.last_name_hash || factor.last_name_hash !== candidateHash) return reply(generic);

  const { data, error } = await admin.auth.admin.generateLink({
    type: "recovery",
    email,
    options: { redirectTo },
  });
  const actionLink = data?.properties?.action_link;
  if (error || !actionLink) return reply({ error: "A secure recovery link could not be generated. Use email recovery instead." }, 503);
  return reply({ ...generic, actionLink });
});
