import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { connectToDatabase } from "@/lib/mongodb";
import User from "@/models/User";
import { sendWelcomeEmail } from "@/lib/email";
import { signUserToken, USER_COOKIE_NAME } from "@/lib/userAuth";
import { canonicalizeEmail, getClientIp } from "@/lib/security";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rateLimit";

const ALLOWED_SIGNUP_ROLES = new Set(["student", "educator"]);

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    const ipLimit = checkRateLimit(ip, { namespace: "signup-ip", limit: 5, windowMs: 60 * 60 * 1000 });
    if (!ipLimit.allowed) {
      return rateLimitExceededResponse(ipLimit.retryAfterSeconds);
    }

    const body = await request.json();
    const { fullName, email, password, role, studentType, university, gradYear } = body;

    if (!fullName || !email) {
      return NextResponse.json(
        { error: "Full Name and Email are required fields." },
        { status: 400 }
      );
    }

    if (!password || typeof password !== "string" || password.trim().length < 6) {
      return NextResponse.json(
        { error: "Password must be at least 6 characters long." },
        { status: 400 }
      );
    }

    // Connect to MongoDB database
    await connectToDatabase();

    // Check if user exists by exact or canonical email (blocks +tag & Gmail dot duplicates)
    const normalizedEmail = email.toLowerCase().trim();
    const canonicalEmail = canonicalizeEmail(normalizedEmail);

    const existingUser = await User.findOne({
      $or: [{ email: normalizedEmail }, { canonicalEmail }],
    }).select("_id");

    if (existingUser) {
      return NextResponse.json(
        { error: "An account with this email already exists. Please log in instead." },
        { status: 409 }
      );
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const safeRole = ALLOWED_SIGNUP_ROLES.has(role) ? role : "student";

    const user = await User.create({
      fullName: String(fullName).trim(),
      email: normalizedEmail,
      canonicalEmail,
      passwordHash: hashedPassword,
      role: safeRole,
      studentType,
      university,
      gradYear,
      isOnboarded: !!(studentType || university),
    });

    // Dispatch real welcome email via Nodemailer
    let emailStatus = null;
    try {
      emailStatus = await sendWelcomeEmail({
        to: normalizedEmail,
        fullName,
        studentType,
        university,
        gradYear,
      });
    } catch (emailErr) {
      console.error("Error sending welcome email via Nodemailer:", emailErr);
    }

    const emailSentPreview = {
      to: normalizedEmail,
      subject: "Welcome to AVERO ACADEMY - Your Account is Ready!",
      sentAt: new Date().toISOString(),
      content: `Dear ${fullName},\n\nWelcome to AVERO ACADEMY! Your account has been saved in our MongoDB database and initialized for ${studentType || "Healthcare Candidate"} at ${university || "School of Nursing"}.\n\nA confirmation email has been dispatched to ${normalizedEmail}.`,
    };

    const sessionId = crypto.randomUUID();
    user.currentSessionId = sessionId;
    await user.save();

    const token = signUserToken({
      userId: (user._id as any).toString(),
      email: user.email,
      role: user.role,
      sessionId,
    });

    const response = NextResponse.json(
      {
        success: true,
        message: "User saved to MongoDB and welcome email sent.",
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
          currentStreakDays: 0,
          isPro: false,
          createdAt: user.createdAt,
        },
        emailSent: emailSentPreview,
        emailStatus,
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

    return response;
  } catch (error: any) {
    console.error("Signup API error:", error);
    return NextResponse.json(
      { error: error?.message || "An unexpected error occurred during registration." },
      { status: 500 }
    );
  }
}
