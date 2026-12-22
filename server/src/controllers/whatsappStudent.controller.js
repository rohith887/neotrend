const asyncHandler = require('../utils/asyncHandler');
const { success } = require('../utils/ApiResponse');
const { submitWhatsappEnquiry } = require('../services/leadIntake.service');

// POST /api/whatsapp-students — public WhatsApp student form (no auth). The enquiry goes straight into
// Lead Management (the leads collection): a new lead, or the existing lead for the same phone/email.
const submitWhatsAppStudent = asyncHandler(async (req, res) => {
  const { studentName, mobile, email, preferredCountry, preferredIntake } = req.body;
  const { lead, created } = await submitWhatsappEnquiry({ studentName, mobile, email, preferredCountry, preferredIntake });
  return success(res, { leadId: String(lead._id), leadReference: lead.referenceId }, 'Student details submitted successfully', created ? 201 : 200);
});

module.exports = { submitWhatsAppStudent };
