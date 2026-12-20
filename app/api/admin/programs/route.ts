import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import Program from "@/models/Program";
import Category from "@/models/Category";
import { getAdminFromSession } from "@/lib/adminAuth";
import { ensureProgramsAndMigration } from "@/lib/programs";

export async function GET() {
  try {
    const admin = await getAdminFromSession();
    if (!admin) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    await connectToDatabase();
    await ensureProgramsAndMigration();

    const programs = await Program.find().sort({ order: 1, createdAt: 1 }).lean();

    // Count categories per program
    const counts = await Category.aggregate([
      { $group: { _id: "$programId", count: { $sum: 1 } } },
    ]);
    const countMap = new Map<string, number>();
    for (const c of counts) {
      if (c._id) countMap.set(String(c._id), c.count);
    }

    const enriched = programs.map((p) => ({
      ...p,
      categoryCount: countMap.get(String(p._id)) || 0,
    }));

    return NextResponse.json({ success: true, programs: enriched });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Failed to fetch programs." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const admin = await getAdminFromSession();
    if (!admin) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { name, slug, description, icon, order, isActive } = body;

    if (!name || !name.trim()) {
      return NextResponse.json({ error: "Program name is required." }, { status: 400 });
    }

    await connectToDatabase();
    await ensureProgramsAndMigration();

    const formattedSlug = (slug || name)
      .toLowerCase()
      .trim()
      .replace(/[^\w\s-]/g, "")
      .replace(/[\s_-]+/g, "-")
      .replace(/^-+|-+$/g, "");

    const existing = await Program.findOne({ slug: formattedSlug });
    if (existing) {
      return NextResponse.json(
        { error: "A program with this slug already exists." },
        { status: 400 }
      );
    }

    const program = await Program.create({
      name: name.trim(),
      slug: formattedSlug,
      description: description?.trim() || "",
      icon: icon || "GraduationCap",
      order: typeof order === "number" ? order : 0,
      isActive: isActive ?? true,
    });

    return NextResponse.json({
      success: true,
      message: "Program created successfully.",
      program,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Failed to create program." },
      { status: 500 }
    );
  }
}
