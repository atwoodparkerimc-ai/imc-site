// app/api/admin/create-client/route.ts
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

const SUPER_ADMIN_EMAIL = "atwoodparkerimc@gmail.com";

export async function POST(req: Request) {
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceRoleKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_SERVICE_KEY ||
      process.env.SUPABASE_SECRET_KEY ||
      process.env.SUPABASE_SERVICE_ROLE;

    if (!supabaseUrl || !serviceRoleKey) {
      return NextResponse.json(
        { error: "Missing SUPABASE_SERVICE_ROLE_KEY in .env.local file." },
        { status: 500 }
      );
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    // 1. Verify caller is Super Admin
    const authHeader = req.headers.get("authorization");
    if (!authHeader) {
      return NextResponse.json({ error: "Unauthorized access." }, { status: 401 });
    }

    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    const {
      data: { user },
      error: authCheckError,
    } = await supabaseAdmin.auth.getUser(token);

    if (
      authCheckError ||
      !user ||
      user.email?.toLowerCase() !== SUPER_ADMIN_EMAIL.toLowerCase()
    ) {
      return NextResponse.json(
        { error: "Forbidden: Only Super Admin can provision client accounts." },
        { status: 403 }
      );
    }

    // 2. Extract client payload
    const { firstName, lastName, titleOrDept, email, tempPassword } = await req.json();

    if (!email || !firstName || !lastName) {
      return NextResponse.json(
        { error: "First Name, Last Name, and Email are required." },
        { status: 400 }
      );
    }

    const initialPassword = (tempPassword || "Nestle123!").trim();
    if (initialPassword.length < 6) {
      return NextResponse.json(
        { error: "Temporary password must be at least 6 characters." },
        { status: 400 }
      );
    }

    // 3. Create pre-confirmed auth account with forced password change on first login
    const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
      email: email.trim().toLowerCase(),
      password: initialPassword,
      email_confirm: true,
      user_metadata: {
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        location: "Nestle Springville",
        role: "client",
        must_change_password: true,
      },
    });

    if (authError || !authData.user) {
      return NextResponse.json(
        { error: authError?.message || "Failed to create client account." },
        { status: 400 }
      );
    }

    const userId = authData.user.id;

    // 4. Upsert profile with role = 'client' and must_change_password = true
    const displayNick = titleOrDept?.trim()
      ? `${firstName.trim()} ${lastName.trim()} (${titleOrDept.trim()})`
      : `${firstName.trim()} ${lastName.trim()}`;

    const { error: profileError } = await supabaseAdmin.from("profiles").upsert({
      id: userId,
      first_name: firstName.trim(),
      last_name: lastName.trim(),
      nickname: displayNick,
      role: "client",
      points_balance: 0,
      location: "Nestle Springville",
      must_change_password: true,
      is_active: true,
    });

    if (profileError) {
      await supabaseAdmin.auth.admin.deleteUser(userId);
      return NextResponse.json({ error: profileError.message }, { status: 400 });
    }

    return NextResponse.json({ success: true, userId });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Internal server error." },
      { status: 500 }
    );
  }
}