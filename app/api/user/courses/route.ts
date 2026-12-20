import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { getUserFromSession } from "@/lib/userAuth";
import Course from "@/models/Course";
import Category from "@/models/Category";
import { escapeRegex } from "@/lib/security";
import { resolveProgramForStudent } from "@/lib/programs";

export async function GET(request: Request) {
  try {
    const user = await getUserFromSession();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search") || "";
    const category = searchParams.get("category") || "";
    const level = searchParams.get("level") || "";
    const requestedProgramId = searchParams.get("programId") || "";

    await connectToDatabase();

    const { programs, activeProgramId } = await resolveProgramForStudent(
      user,
      requestedProgramId
    );

    const categoryQuery: any = { isActive: true };
    if (activeProgramId) {
      categoryQuery.programId = activeProgramId;
    }

    const categories = await Category.find(categoryQuery)
      .sort({ order: 1, name: 1 })
      .lean();

    const programCategoryIds = categories.map((c) => c._id);

    const query: any = { status: "Published" };

    if (search) {
      const safeSearch = escapeRegex(search);
      query.$or = [
        { title: { $regex: safeSearch, $options: "i" } },
        { description: { $regex: safeSearch, $options: "i" } },
      ];
    }

    if (category) {
      // Ensure requested category belongs to the active program
      const belongsToProgram = programCategoryIds.some(
        (id) => String(id) === String(category)
      );
      query.categoryId = belongsToProgram ? category : { $in: [] };
    } else if (activeProgramId) {
      query.categoryId = { $in: programCategoryIds };
    }

    if (level) {
      query.level = level;
    }

    const courses = await Course.find(query)
      .select("title slug description level timeLimitMinutes passingScorePercentage thumbnail categoryId subcategoryName status isFreeAccess freeQuestionLimit createdAt questions._id")
      .populate("categoryId", "name slug icon programId")
      .sort({ createdAt: -1 })
      .lean();

    return NextResponse.json({
      success: true,
      courses,
      categories,
      programs,
      activeProgramId,
    });
  } catch (error: any) {
    console.error("Error in /api/user/courses:", error);
    return NextResponse.json(
      { error: error?.message || "Failed to fetch student courses." },
      { status: 500 }
    );
  }
}
