const asyncHandler = require('../utils/asyncHandler');
const { success } = require('../utils/ApiResponse');
const { createLeadFromWebsiteForm } = require('../services/websiteLead.service');

const FIELDS = ['fullName', 'email', 'phone', 'preferredDestination', 'studyLevel', 'preferredIntake',
  'counsellingMode', 'preferredBranch', 'preferredDate', 'preferredTime', 'notes'];

// POST /api/leads/website — public website enquiry form (no auth).
const submitWebsiteLead = asyncHandler(async (req, res) => {
  const input = Object.fromEntries(FIELDS.map((field) => [field, req.body[field]]));
  const { lead, created } = await createLeadFromWebsiteForm(input);
  return success(res, { leadId: String(lead._id), leadReference: lead.referenceId }, 'Website lead submitted successfully', created ? 201 : 200);
});

module.exports = { submitWebsiteLead };
