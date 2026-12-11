import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";

const SUPER_ADMIN_EMAIL = "atwoodparkerimc@gmail.com";

function parseCookies(cookieHeader: string | null) {
  if (!cookieHeader) return [];
  return cookieHeader.split(";").map((part) => {
    const [name, ...rest] = part.trim().split("=");
    return { name, value: rest.join("=") };
  });
}

export async function verifyAuthorizedCaller(
  req: Request,
  allowedRoles: string[] = ["admin", "manager", "superadmin"]
) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !anonKey) {
    return { error: "Missing Supabase configuration.", status: 500 };
  }

  let user = null;
  let clientForProfile = createClient(supabaseUrl, anonKey);

  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();

  if (token) {
    const { data, error } = await clientForProfile.auth.getUser(token);
    if (!error && data.user) {
      user = data.user;
      clientForProfile = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: `Bearer ${token}` } },
      });
    }
  }

  if (!user) {
    const cookies = parseCookies(req.headers.get("cookie"));
    const ssrClient = createServerClient(supabaseUrl, anonKey, {
      cookies: {
        getAll() {
          return cookies;
        },
        setAll() {},
      },
    });
    const { data, error } = await ssrClient.auth.getUser();
    if (!error && data.user) {
      user = data.user;
      clientForProfile = ssrClient;
    }
  }

  if (!user) {
    return { error: "Unauthorized: Active session required.", status: 401 };
  }

  if (user.email?.toLowerCase() === SUPER_ADMIN_EMAIL) {
    return { user, role: "super_admin" };
  }

  const { data: profile } = await clientForProfile
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (!profile || !allowedRoles.includes(profile.role)) {
    return { error: "Forbidden: Insufficient permissions.", status: 403 };
  }

  return { user, role: profile.role };
}
