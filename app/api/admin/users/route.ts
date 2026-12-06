import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import User from "@/models/User";
import bcrypt from "bcryptjs";
import { getAdminFromSession } from "@/lib/adminAuth";
import { escapeRegex } from "@/lib/security";

export async function GET(request: Request) {
  try {
    const admin = await getAdminFromSession();
    if (!admin) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search") || "";
    const role = searchParams.get("role") || "all";
    const status = searchParams.get("status") || "all";
    const plan = searchParams.get("plan") || "all";
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "10", 10) || 10));

    await connectToDatabase();

    const query: any = {};

    if (search) {
      const safeSearch = escapeRegex(search);
      query.$or = [
        { fullName: { $regex: safeSearch, $options: "i" } },
        { email: { $regex: safeSearch, $options: "i" } },
        { university: { $regex: safeSearch, $options: "i" } },
      ];
    }

    if (role !== "all") {
      query.role = role;
    }

    if (status === "onboarded") {
      query.isOnboarded = true;
    } else if (status === "pending") {
      query.isOnboarded = false;
    } else if (status === "suspended") {
      query.isSuspended = true;
    }

    const now = new Date();
    if (plan === "pro") {
      query.subscriptionPlan = "pro";
    } else if (plan === "active_pro") {
      query.subscriptionPlan = "pro";
      query.$or = [
        ...(query.$or || []),
      ];
      // If search wasn't applied, handle active expiration date check
      query.$and = [
        {
          $or: [
            { subscriptionExpiresAt: { $gt: now } },
            { subscriptionExpiresAt: null },
            { subscriptionExpiresAt: { $exists: false } },
          ],
        },
      ];
    } else if (plan === "expired_pro") {
      query.subscriptionPlan = "pro";
      query.subscriptionExpiresAt = { $lte: now };
    } else if (plan === "free") {
      query.subscriptionPlan = { $ne: "pro" };
    }

    const skip = (page - 1) * limit;

    const [users, total] = await Promise.all([
      User.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit),
      User.countDocuments(query),
    ]);

    return NextResponse.json({
      success: true,
      users,
      pagination: {
        total,
        page,
        limit,
        pages: Math.ceil(total / limit),
      },
    });
  } catch (error: any) {
    console.error("Error fetching users:", error);
    return NextResponse.json({ error: error?.message || "Failed to fetch users." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const admin = await getAdminFromSession();
    if (!admin) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { fullName, email, role, password, studentType, university, gradYear } = body;

    if (!fullName || !email) {
      return NextResponse.json({ error: "Name and Email are required." }, { status: 400 });
    }

    await connectToDatabase();

    const normalizedEmail = email.toLowerCase().trim();
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return NextResponse.json({ error: "User with this email already exists." }, { status: 400 });
    }

    let passwordHash = undefined;
    if (password && String(password).trim().length >= 6) {
      passwordHash = await bcrypt.hash(String(password), 10);
    } else if (role === "admin") {
      return NextResponse.json({ error: "A password of at least 6 characters is required for admin accounts." }, { status: 400 });
    }

    const newUser = await User.create({
      fullName,
      email: normalizedEmail,
      role: role || "student",
      passwordHash,
      studentType,
      university,
      gradYear,
      isOnboarded: true,
    });

    return NextResponse.json({
      success: true,
      message: "User created successfully.",
      user: newUser,
    });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Failed to create user." }, { status: 500 });
  }
}
