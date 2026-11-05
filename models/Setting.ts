import mongoose, { Schema } from "mongoose";

/** App-wide settings, one document per `key` (so far only "office"). */
const settingSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    // Office network rule: when `enforced`, employees can punch in/out and take breaks only from `networks`.
    enforced: { type: Boolean, default: false },
    networks: { type: [String], default: [] }, // IPv4 addresses or CIDR ranges, e.g. "203.0.113.5" or "192.168.1.0/24"
  },
  { timestamps: true },
);

export const Setting = mongoose.models.Setting ?? mongoose.model("Setting", settingSchema);
