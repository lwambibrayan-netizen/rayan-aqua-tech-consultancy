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

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return reply({ error: "Method not allowed." }, 405);
  if (!supabaseUrl.startsWith("https://") || serviceKey.length < 32) {
    return reply({ error: "Registration service is not configured." }, 503);
  }

  let body: Record<string, unknown>;
  try {
    const value = await request.json();
    body = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  } catch {
    return reply({ error: "A valid JSON request body is required." }, 400);
  }

  const email = String(body.email ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");
  const fullName = String(body.fullName ?? "").trim();
  const securityQuestionId = String(body.securityQuestionId ?? "").trim();
  const securityAnswer = String(body.securityAnswer ?? "").trim().normalize("NFKC").toLowerCase();
  const company = String(body.company ?? "").trim();
  const phone = String(body.phone ?? "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return reply({ error: "Enter a valid email address." }, 400);
  }
  if (password.length < 8 || password.length > 128) {
    return reply({ error: "Your password must contain between 8 and 128 characters." }, 400);
  }
  if (fullName.length < 2 || fullName.length > 120 || !["first_school", "first_pet", "birth_city", "childhood_friend", "favourite_teacher"].includes(securityQuestionId) || securityAnswer.length < 2 || securityAnswer.length > 120 || company.length > 160 || phone.length > 40) {
    return reply({ error: "Check your name, company and phone details." }, 400);
  }

  const forwarded = request.headers.get("cf-connecting-ip")
    ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    ?? "unknown";
  const ipHash = await sha256(`${serviceKey}:ip:${forwarded}`);
  const emailHash = await sha256(`${serviceKey}:email:${email}`);
  const { data: allowed, error: rateError } = await admin.rpc("reserve_desktop_registration", {
    p_ip_hash: ipHash,
    p_email_hash: emailHash,
  });
  if (rateError) return reply({ error: "Could not verify registration limits. Retry shortly." }, 503);
  if (allowed !== true) return reply({ error: "Registration limit reached. Wait before trying again." }, 429);

  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: {
      full_name: fullName,
      company: company || null,
      phone: phone || null,
      registration_source: "rayanaqua-website",
    },
  });
  if (error || !data.user) {
    return reply({ error: "An account could not be created with those details. If you already registered, sign in instead." }, 409);
  }
  const answerHash = await sha256(`${serviceKey}:security-answer:${securityAnswer}`);
  const { error: factorError } = await admin.from("account_recovery_factors").upsert({
    user_id: data.user.id,
    last_name_hash: null,
    question_id: securityQuestionId,
    answer_hash: answerHash,
    updated_at: new Date().toISOString(),
  });
  if (factorError) {
    await admin.auth.admin.deleteUser(data.user.id).catch(() => undefined);
    return reply({ error: "Account recovery details could not be secured. Please retry registration." }, 503);
  }
  return reply({ created: true, userId: data.user.id, email: data.user.email }, 201);
});
