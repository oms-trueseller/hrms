import mongoose, { Schema } from "mongoose";

/** A company holiday: one document per calendar day. */
const holidaySchema = new Schema(
  {
    date: { type: String, required: true, unique: true }, // YYYY-MM-DD (IST calendar day)
    name: { type: String, required: true, trim: true, maxlength: 80 }, // e.g. "Diwali"
    // The note employees see on that day (dashboard banner, attendance tables).
    message: { type: String, default: "", trim: true, maxlength: 300 },
    // Paid holiday: when true, a weekday holiday adds 8 hours to that day's and the month's total time.
    countHours: { type: Boolean, default: false },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

export const Holiday = mongoose.models.Holiday ?? mongoose.model("Holiday", holidaySchema);
