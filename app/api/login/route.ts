import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { connectToDatabase } from "@/lib/mongodb";
import User from "@/models/User";
import { signUserToken, USER_COOKIE_NAME } from "@/lib/userAuth";
import { isProUser } from "@/lib/subscription";
import { getAndUpdateUserStreak } from "@/lib/streak";
import { getClientIp } from "@/lib/security";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rateLimit";

export async function POST(request: Request) {
  const t0 = performance.now();
  try {
    const ip = getClientIp(request);
    const ipLimit = checkRateLimit(ip, { namespace: "login-ip", limit: 20, windowMs: 15 * 60 * 1000 });
    if (!ipLimit.allowed) {
      return rateLimitExceededResponse(ipLimit.retryAfterSeconds);
    }

    const body = await request.json();
    const { email, password } = body;
    console.log(`⏱️ [LOGIN START] POST /api/login for: ${email || "unknown"}`);

    if (!email || !password) {
      return NextResponse.json(
        { error: "Email address and password are required." },
        { status: 400 }
      );
    }

    await connectToDatabase();
    const normalizedEmail = String(email).toLowerCase().trim();

    const accountLimit = checkRateLimit(`${ip}:${normalizedEmail}`, {
      namespace: "login-account",
      limit: 10,
      windowMs: 15 * 60 * 1000,
    });
    if (!accountLimit.allowed) {
      return rateLimitExceededResponse(accountLimit.retryAfterSeconds);
    }

    const user = await User.findOne({ email: normalizedEmail }).select("+passwordHash");

    if (!user || !user.passwordHash) {
      return NextResponse.json(
        { error: "Invalid email or password. Please try again." },
        { status: 401 }
      );
    }

    if (user.isSuspended) {
      return NextResponse.json(
        { error: "This account has been suspended. Please contact support." },
        { status: 403 }
      );
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return NextResponse.json(
        { error: "Invalid email or password. Please try again." },
        { status: 401 }
      );
    }

    const sessionId = crypto.randomUUID();
    user.currentSessionId = sessionId;
    await user.save();

    const streak = user.currentStreakDays || 0;

    const token = signUserToken({
      userId: (user._id as any).toString(),
      email: user.email,
      role: user.role,
      sessionId,
    });

    const response = NextResponse.json(
      {
        success: true,
        message: "Login successful.",
        token,
        user: {
          id: user._id,
          fullName: user.fullName,
          email: user.email,
          role: user.role,
          studentType: user.studentType,
          university: user.university,
          gradYear: user.gradYear,
          isOnboarded: user.isOnboarded,
          avatar: user.avatar || "",
          currentStreakDays: streak,
          isPro: isProUser(user),
          dailyQuestionGoal: user.dailyQuestionGoal ?? 20,
          subscriptionPlan: user.subscriptionPlan || "free",
        },
      },
      { status: 200 }
    );

    response.cookies.set({
      name: USER_COOKIE_NAME,
      value: token,
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      path: "/",
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60,
    });

    console.log(`✅ [LOGIN DONE] POST /api/login finished in ${(performance.now() - t0).toFixed(1)}ms`);
    return response;
  } catch (error: any) {
    console.error("Login API error:", error);
    return NextResponse.json(
      { error: error?.message || "An error occurred during authentication." },
      { status: 500 }
    );
  }
}
