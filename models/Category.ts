import mongoose, { Schema, Document, Model, Types } from "mongoose";
import "./Program";

export interface ISubcategory {
  _id?: Types.ObjectId;
  name: string;
  slug: string;
}

export interface ICategory extends Document {
  name: string;
  slug: string;
  programId?: Types.ObjectId;
  subcategories: ISubcategory[];
  description?: string;
  icon?: string;
  order: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const SubcategorySchema = new Schema<ISubcategory>({
  name: { type: String, required: true, trim: true },
  slug: { type: String, required: true, trim: true },
});

const CategorySchema: Schema<ICategory> = new Schema(
  {
    name: {
      type: String,
      required: [true, "Category name is required"],
      trim: true,
    },
    slug: {
      type: String,
      required: [true, "Slug is required"],
      lowercase: true,
      trim: true,
    },
    programId: {
      type: Schema.Types.ObjectId,
      ref: "Program",
      index: true,
    },
    subcategories: {
      type: [SubcategorySchema],
      default: [],
    },
    description: {
      type: String,
      trim: true,
    },
    icon: {
      type: String,
      default: "BookOpen",
    },
    order: {
      type: Number,
      default: 0,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

// Slugs are unique per program so different programs (e.g. Nursing & Midwifery)
// can each have their own "anatomy-physiology" or "osce" category.
CategorySchema.index({ programId: 1, slug: 1 }, { unique: true });

// Clear model cache in dev to avoid stale schema errors
if (mongoose.models && mongoose.models.Category) {
  delete mongoose.models.Category;
}

const Category: Model<ICategory> =
  mongoose.models.Category || mongoose.model<ICategory>("Category", CategorySchema);

export default Category;
