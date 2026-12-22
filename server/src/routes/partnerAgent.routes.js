/**
 * Partner agent management: external recruitment/partner agents (NOT the internal call-centre AGENT
 * role). Supervisor only, and every route also requires the existing user:manage permission, exactly
 * like user and counselor management. Partner agents have no login and no access to TASA.
 *
 * Bulk import (background job)
 * GET    /api/partner-agents/import/template                    download the import template (xlsx)
 * POST   /api/partner-agents/import/preview                     validate an uploaded file and stage it, writes no agents
 * GET    /api/partner-agents/import                             import history (counts per job)
 * GET    /api/partner-agents/import/:importId                   job status and progress
 * GET    /api/partner-agents/import/:importId/rows              staged / processed rows (filter, page)
 * POST   /api/partner-agents/import/:importId/start             confirm and run in batches (also resumes an interrupted job)
 *
 * Consultancies (IDP, PTE, others later)
 * GET    /api/partner-agents/consultancies                      master list
 * POST   /api/partner-agents/consultancies                      add a consultancy
 * PATCH  /api/partner-agents/consultancies/:consultancyId       rename / activate / deactivate
 *
 * Agents
 * GET    /api/partner-agents                                    list (search, status, university, consultancy, page, limit)
 * POST   /api/partner-agents                                    create
 * GET    /api/partner-agents/:id                                full profile
 * PATCH  /api/partner-agents/:id                                profile / contact details
 * PATCH  /api/partner-agents/:id/status                         active | inactive (administrative record state)
 * PATCH  /api/partner-agents/:id/login-record                   username / login ID (informational record)
 * PUT    /api/partner-agents/:id/commission                     agreed commission reference terms
 * POST|PATCH|DELETE /api/partner-agents/:id/universities[/:linkId]
 * POST|PATCH|DELETE /api/partner-agents/:id/consultancies[/:linkId]
 * POST|PATCH|DELETE /api/partner-agents/:id/documents[/:documentId]   multipart (optional file) or JSON
 * GET    /api/partner-agents/:id/documents/:documentId/file     authenticated download (?inline=1 to view)
 * POST|PATCH|DELETE /api/partner-agents/:id/agreements[/:agreementId]
 */
const router = require('express').Router();
const controller = require('../controllers/partnerAgent.controller');
const { protect } = require('../middleware/auth');
const { allowRoles, allowPermissions } = require('../middleware/rbac');
const { validate } = require('../middleware/validate');
const { documentUpload, importUpload } = require('../middleware/partnerDocumentUpload');
const v = require('../validation/partnerAgent.validation');

router.use(protect, allowRoles('SUPERVISOR'), allowPermissions('user:manage'));

// Fixed paths must come before /:id so they are not captured as an agent id.
router.get('/import/template', controller.importTemplate);
router.post('/import/preview', importUpload, controller.importPreview);
router.get('/import', v.importHistoryRules, validate, controller.importHistory);
router.get('/import/:importId', v.importIdRules, validate, controller.importGet);
router.get('/import/:importId/rows', v.importRowsRules, validate, controller.importRows);
router.post('/import/:importId/start', v.importStartRules, validate, controller.importStart);

router.get('/consultancies', controller.listConsultancies);
router.post('/consultancies', v.createConsultancyRules, validate, controller.createConsultancy);
router.patch('/consultancies/:consultancyId', v.updateConsultancyRules, validate, controller.updateConsultancy);

router.get('/', v.listRules, validate, controller.list);
router.post('/', v.createRules, validate, controller.create);
router.get('/:id', v.idRules, validate, controller.get);
router.patch('/:id', v.updateRules, validate, controller.updateProfile);
router.patch('/:id/status', v.statusRules, validate, controller.setStatus);
router.patch('/:id/login-record', v.loginRecordRules, validate, controller.updateLoginRecord);
router.put('/:id/commission', v.commissionRules, validate, controller.setCommission);

router.post('/:id/universities', v.addUniversityRules, validate, controller.addUniversity);
router.patch('/:id/universities/:linkId', v.updateUniversityRules, validate, controller.updateUniversity);
router.delete('/:id/universities/:linkId', v.linkRules, validate, controller.removeUniversity);

router.post('/:id/consultancies', v.addConsultancyRules, validate, controller.addConsultancy);
router.patch('/:id/consultancies/:linkId', v.updateConsultancyLinkRules, validate, controller.updateConsultancyLink);
router.delete('/:id/consultancies/:linkId', v.linkRules, validate, controller.removeConsultancyLink);

router.post('/:id/documents', documentUpload, v.addDocumentRules, validate, controller.addDocument);
router.get('/:id/documents/:documentId/file', v.documentIdRules, validate, controller.downloadDocument);
router.patch('/:id/documents/:documentId', documentUpload, v.updateDocumentRules, validate, controller.updateDocument);
router.delete('/:id/documents/:documentId', v.documentIdRules, validate, controller.removeDocument);

router.post('/:id/agreements', v.addAgreementRules, validate, controller.addAgreement);
router.patch('/:id/agreements/:agreementId', v.updateAgreementRules, validate, controller.updateAgreement);
router.delete('/:id/agreements/:agreementId', v.agreementIdRules, validate, controller.removeAgreement);

module.exports = router;
