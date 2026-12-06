import bcrypt from "bcryptjs";
import { connectToDatabase } from "@/lib/mongodb";
import User from "@/models/User";

export async function ensureAdminUserExists() {
  try {
    await connectToDatabase();
    const existingAdmin = await User.findOne({ role: "admin" }).select("_id");
    if (existingAdmin) {
      return existingAdmin;
    }

    const seedPassword = process.env.ADMIN_SEED_PASSWORD;
    if (!seedPassword) {
      console.warn("No admin user exists and ADMIN_SEED_PASSWORD is not set; skipping admin seed.");
      return null;
    }

    const adminEmail = (process.env.ADMIN_SEED_EMAIL || "admin@avero.academy").toLowerCase().trim();
    const hashedPassword = await bcrypt.hash(seedPassword, 12);

    const admin = await User.create({
      fullName: "Avero Superadmin",
      email: adminEmail,
      canonicalEmail: adminEmail,
      role: "admin",
      passwordHash: hashedPassword,
      isOnboarded: true,
      isSuspended: false,
    });
    console.log(`✅ Superadmin seeded successfully: ${adminEmail}`);
    return admin;
  } catch (error) {
    console.error("Error seeding admin user:", error);
    return null;
  }
}
