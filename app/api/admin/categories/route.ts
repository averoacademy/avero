import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import Category from "@/models/Category";
import Program from "@/models/Program";
import { getAdminFromSession } from "@/lib/adminAuth";
import { ensureProgramsAndMigration } from "@/lib/programs";

export async function GET(request: Request) {
  try {
    const admin = await getAdminFromSession();
    if (!admin) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const programId = searchParams.get("programId") || "";

    await connectToDatabase();
    await ensureProgramsAndMigration();

    const query: any = {};
    if (programId && programId !== "all") {
      query.programId = programId;
    }

    const [categories, programs] = await Promise.all([
      Category.find(query)
        .populate("programId", "name slug icon order")
        .sort({ order: 1, createdAt: -1 }),
      Program.find().sort({ order: 1, name: 1 }).lean(),
    ]);

    return NextResponse.json({ success: true, categories, programs });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Failed to fetch categories." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const admin = await getAdminFromSession();
    if (!admin) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { name, slug, programId, subcategories, description, icon, order, isActive } = body;

    if (!name) {
      return NextResponse.json({ error: "Category name is required." }, { status: 400 });
    }

    await connectToDatabase();
    await ensureProgramsAndMigration();

    let resolvedProgramId = programId;
    if (!resolvedProgramId) {
      const nursing = await Program.findOne({ slug: "nursing" }) || await Program.findOne().sort({ order: 1 });
      resolvedProgramId = nursing?._id;
    }

    if (!resolvedProgramId) {
      return NextResponse.json({ error: "Program is required." }, { status: 400 });
    }

    const formattedSlug = (slug || name)
      .toLowerCase()
      .trim()
      .replace(/[^\w\s-]/g, "")
      .replace(/[\s_-]+/g, "-")
      .replace(/^-+|-+$/g, "");

    const existing = await Category.findOne({
      programId: resolvedProgramId,
      slug: formattedSlug,
    });
    if (existing) {
      return NextResponse.json(
        { error: "A category with this slug already exists in the selected program." },
        { status: 400 }
      );
    }

    const formattedSubcategories = Array.isArray(subcategories)
      ? subcategories
          .filter((sub: any) => typeof sub === "string" ? sub.trim() : sub?.name?.trim())
          .map((sub: any) => {
            const subName = typeof sub === "string" ? sub.trim() : sub.name.trim();
            const subSlug = (typeof sub === "object" && sub.slug)
              ? sub.slug
              : subName.toLowerCase().replace(/[^\w\s-]/g, "").replace(/[\s_-]+/g, "-");
            return { name: subName, slug: subSlug };
          })
      : [];

    const category = await Category.create({
      name,
      slug: formattedSlug,
      programId: resolvedProgramId,
      subcategories: formattedSubcategories,
      description,
      icon: icon || "BookOpen",
      order: order || 0,
      isActive: isActive ?? true,
    });

    return NextResponse.json({
      success: true,
      message: "Category created successfully.",
      category,
    });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Failed to create category." }, { status: 500 });
  }
}
