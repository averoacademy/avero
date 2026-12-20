import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { getActivePrograms } from "@/lib/programs";

export async function GET() {
  try {
    await connectToDatabase();
    const programs = await getActivePrograms();
    return NextResponse.json({ success: true, programs });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Failed to fetch programs." },
      { status: 500 }
    );
  }
}
