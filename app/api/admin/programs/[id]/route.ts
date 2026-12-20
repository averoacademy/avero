import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import Program from "@/models/Program";
import Category from "@/models/Category";
import { getAdminFromSession } from "@/lib/adminAuth";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await getAdminFromSession();
    if (!admin) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const body = await request.json();
    const { name, slug, description, icon, order, isActive } = body;

    await connectToDatabase();

    const program = await Program.findById(id);
    if (!program) {
      return NextResponse.json({ error: "Program not found." }, { status: 404 });
    }

    if (name && name.trim()) program.name = name.trim();
    if (slug && slug.trim()) {
      const formattedSlug = slug
        .toLowerCase()
        .trim()
        .replace(/[^\w\s-]/g, "")
        .replace(/[\s_-]+/g, "-")
        .replace(/^-+|-+$/g, "");

      const duplicate = await Program.findOne({
        slug: formattedSlug,
        _id: { $ne: program._id },
      });
      if (duplicate) {
        return NextResponse.json(
          { error: "Another program already uses this slug." },
          { status: 400 }
        );
      }
      program.slug = formattedSlug;
    }
    if (typeof description !== "undefined") program.description = description.trim();
    if (icon) program.icon = icon;
    if (typeof order === "number") program.order = order;
    if (typeof isActive === "boolean") program.isActive = isActive;

    await program.save();

    return NextResponse.json({
      success: true,
      message: "Program updated successfully.",
      program,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Failed to update program." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await getAdminFromSession();
    if (!admin) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    await connectToDatabase();

    const categoryCount = await Category.countDocuments({ programId: id });
    if (categoryCount > 0) {
      return NextResponse.json(
        {
          error: `Cannot delete this program while ${categoryCount} categor${
            categoryCount === 1 ? "y is" : "ies are"
          } still assigned to it. Reassign or delete those categories first.`,
        },
        { status: 400 }
      );
    }

    const deleted = await Program.findByIdAndDelete(id);
    if (!deleted) {
      return NextResponse.json({ error: "Program not found." }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      message: "Program deleted successfully.",
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Failed to delete program." },
      { status: 500 }
    );
  }
}
