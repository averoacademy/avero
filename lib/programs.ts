import { Types } from "mongoose";
import Program, { IProgram } from "@/models/Program";
import Category from "@/models/Category";

let migrationPromise: Promise<void> | null = null;

/**
 * Idempotently ensures default programs ("Nursing" and "Midwifery") exist,
 * drops the legacy global `slug_1` unique index on `categories` (replacing it
 * with the compound `{ programId: 1, slug: 1 }` index), and assigns any
 * existing categories without a `programId` to "Nursing".
 */
export async function ensureProgramsAndMigration(): Promise<void> {
  if (!migrationPromise) {
    migrationPromise = runProgramsMigration().catch((err) => {
      migrationPromise = null;
      throw err;
    });
  }
  return migrationPromise;
}

async function runProgramsMigration(): Promise<void> {
  // 1. Ensure Nursing & Midwifery exist
  let nursing = await Program.findOne({ slug: "nursing" });
  if (!nursing) {
    nursing = await Program.create({
      name: "Nursing",
      slug: "nursing",
      description: "General Nursing (RN) council exam subjects, past questions, and OSCE practicals.",
      icon: "Stethoscope",
      order: 10,
      isActive: true,
    });
  }

  const midwifery = await Program.findOne({ slug: "midwifery" });
  if (!midwifery) {
    await Program.create({
      name: "Midwifery",
      slug: "midwifery",
      description: "Midwifery (RM) council exam subjects, maternal & neonatal care, and OSCE practicals.",
      icon: "HeartPulse",
      order: 20,
      isActive: true,
    });
  }

  // 2. Drop legacy global unique slug index on categories if it exists
  try {
    const indexes = await Category.collection.indexes();
    const legacySlugIndex = indexes.find(
      (idx) => idx.name === "slug_1" && idx.unique === true
    );
    if (legacySlugIndex) {
      await Category.collection.dropIndex("slug_1");
    }
  } catch (err) {
    // Collection may not exist yet or index already dropped
    console.warn("Note checking legacy category slug index:", err);
  }

  // 3. Backfill any existing categories missing programId -> Nursing
  await Category.updateMany(
    {
      $or: [{ programId: { $exists: false } }, { programId: null }],
    },
    {
      $set: { programId: nursing._id },
    }
  );

  // 4. Ensure compound unique index exists
  try {
    await Category.collection.createIndex(
      { programId: 1, slug: 1 },
      { unique: true, background: true }
    );
  } catch (err) {
    console.warn("Note ensuring compound category index:", err);
  }
}

export async function getActivePrograms() {
  await ensureProgramsAndMigration();
  return Program.find({ isActive: true }).sort({ order: 1, name: 1 }).lean();
}

export async function getDefaultProgram(): Promise<IProgram | null> {
  await ensureProgramsAndMigration();
  const nursing = await Program.findOne({ slug: "nursing", isActive: true }).lean();
  if (nursing) return nursing as unknown as IProgram;
  const first = await Program.findOne({ isActive: true }).sort({ order: 1, name: 1 }).lean();
  return (first as unknown as IProgram) || null;
}

/**
 * Resolves which programId to use for a student request:
 * 1. Explicit `requestedProgramId` query param (if valid ObjectId and active)
 * 2. User's saved `programId` (if set and active)
 * 3. Default program ("Nursing" or first active program)
 */
export async function resolveProgramForStudent(
  user: { programId?: Types.ObjectId | string | null; studentType?: string } | null,
  requestedProgramId?: string | null
) {
  const programs = await getActivePrograms();

  if (requestedProgramId && Types.ObjectId.isValid(requestedProgramId)) {
    const matched = programs.find((p) => String(p._id) === String(requestedProgramId));
    if (matched) {
      return { programs, activeProgram: matched, activeProgramId: String(matched._id) };
    }
  }

  if (user?.programId) {
    const matched = programs.find((p) => String(p._id) === String(user.programId));
    if (matched) {
      return { programs, activeProgram: matched, activeProgramId: String(matched._id) };
    }
  }

  // If user selected Midwifery in onboarding studentType before programId existed
  if (user?.studentType?.toLowerCase().includes("midwifery")) {
    const midwifery = programs.find((p) => p.slug === "midwifery");
    if (midwifery) {
      return { programs, activeProgram: midwifery, activeProgramId: String(midwifery._id) };
    }
  }

  const fallback = programs.find((p) => p.slug === "nursing") || programs[0] || null;
  return {
    programs,
    activeProgram: fallback,
    activeProgramId: fallback ? String(fallback._id) : "",
  };
}
