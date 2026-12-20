import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { getUserFromSession } from "@/lib/userAuth";
import { isProUser } from "@/lib/subscription";
import Course from "@/models/Course";
import Category from "@/models/Category";
import { resolveProgramForStudent } from "@/lib/programs";

export async function GET(request: Request) {
  try {
    const user = await getUserFromSession();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const isPro = isProUser(user);
    const { searchParams } = new URL(request.url);
    const requestedProgramId = searchParams.get("programId") || "";

    await connectToDatabase();

    const { programs, activeProgramId } = await resolveProgramForStudent(
      user,
      requestedProgramId
    );

    const courseQuery: any = {
      status: "Published",
      "questions.questionType": "practical",
    };

    if (activeProgramId) {
      const programCategoryIds = await Category.find({
        programId: activeProgramId,
        isActive: true,
      }).distinct("_id");
      courseQuery.categoryId = { $in: programCategoryIds };
    }

    // Fetch published courses containing practical questions for this program
    const courses = await Course.find(courseQuery)
      .populate("categoryId", "name slug icon programId")
      .lean();

    // Aggregate practical question modules
    const practicalModules: any[] = [];

    courses.forEach((course: any) => {
      const practicalQuestions = (course.questions || []).filter(
        (q: any) => q.questionType === "practical"
      );

      // Group questions by practicalTitle or flashcardImageUrl
      const grouped: { [key: string]: any } = {};

      practicalQuestions.forEach((q: any) => {
        const titleKey = q.practicalTitle || "General Practical";
        if (!grouped[titleKey]) {
          grouped[titleKey] = {
            id: q._id ? String(q._id) : `${course._id}-${titleKey}`,
            practicalTitle: titleKey,
            courseId: course._id,
            courseTitle: course.title,
            category: course.categoryId?.name || "Nursing Practical",
            flashcardImageUrl: isPro ? (q.flashcardImageUrl || "") : "",
            markingSchemeImageUrl: isPro ? (q.markingSchemeImageUrl || "") : "",
            questions: [],
            questionsCount: 0,
          };
        }
        if (isPro) {
          if (!grouped[titleKey].flashcardImageUrl && q.flashcardImageUrl) {
            grouped[titleKey].flashcardImageUrl = q.flashcardImageUrl;
          }
          if (!grouped[titleKey].markingSchemeImageUrl && q.markingSchemeImageUrl) {
            grouped[titleKey].markingSchemeImageUrl = q.markingSchemeImageUrl;
          }
          grouped[titleKey].questions.push(q);
        }
        grouped[titleKey].questionsCount += 1;
      });

      Object.values(grouped).forEach((mod) => {
        practicalModules.push(mod);
      });
    });

    return NextResponse.json({
      success: true,
      isPro,
      practicalModules,
      programs,
      activeProgramId,
    });
  } catch (error: any) {
    console.error("Error fetching practical modules:", error);
    return NextResponse.json(
      { error: error?.message || "Failed to fetch practical modules." },
      { status: 500 }
    );
  }
}
