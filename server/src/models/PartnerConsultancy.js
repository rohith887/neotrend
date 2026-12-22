const mongoose = require('mongoose');

/**
 * PartnerConsultancy — a consultancy partner that recruitment agents can be associated with (IDP and
 * PTE today, others later). It is a small master list rather than a hardcoded enum, so a new
 * consultancy is a new record, not a code or schema change. Records are deactivated, never deleted,
 * so an agent's history of associations stays readable.
 */
const partnerConsultancySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    code: { type: String, required: true, trim: true, uppercase: true, maxlength: 30, unique: true },
    description: { type: String, trim: true, default: '', maxlength: 500 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('PartnerConsultancy', partnerConsultancySchema);
