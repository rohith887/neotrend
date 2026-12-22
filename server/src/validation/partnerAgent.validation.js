const { body, param, query } = require('express-validator');
const { STATUSES, AGREEMENT_TYPES, AGREEMENT_STATUSES, DOCUMENT_CATEGORIES, DOCUMENT_STATUSES } = require('../models/PartnerAgent');

const idParam = param('id').isMongoId().withMessage('Invalid agent id');
const linkParam = param('linkId').isMongoId().withMessage('Invalid association id');
const agreementParam = param('agreementId').isMongoId().withMessage('Invalid agreement id');
const documentParam = param('documentId').isMongoId().withMessage('Invalid document id');
const consultancyParam = param('consultancyId').isMongoId().withMessage('Invalid consultancy id');
const importParam = param('importId').isMongoId().withMessage('Invalid import id');

const text = (field, max) => body(field).optional({ values: 'null' }).isString().withMessage(`${field} must be text`).bail().trim().isLength({ max }).withMessage(`${field} is too long`);

const profileFields = [
  text('companyName', 150), text('phone', 30), text('alternatePhone', 30), text('notes', 2000),
  body('address').optional({ values: 'null' }).isObject().withMessage('address must be an object'),
  ...['line1', 'line2', 'city', 'state', 'country', 'postalCode'].map((k) => text(`address.${k}`, k === 'postalCode' ? 20 : 200)),
  body('onboardedAt').optional({ values: 'falsy' }).isISO8601().withMessage('Onboarding date is not valid'),
];

const listRules = [
  query('status').optional({ values: 'falsy' }).isIn(STATUSES),
  query('university').optional({ values: 'falsy' }).isMongoId(),
  query('consultancy').optional({ values: 'falsy' }).isMongoId(),
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
];
const idRules = [idParam];
const createRules = [
  body('name').isString().trim().notEmpty().withMessage('Name is required').isLength({ max: 150 }),
  body('email').isString().trim().isEmail().withMessage('A valid email is required').isLength({ max: 200 }),
  ...profileFields,
];
const updateRules = [
  idParam,
  body('name').optional().isString().trim().notEmpty().withMessage('Name cannot be empty').isLength({ max: 150 }),
  body('email').optional().isString().trim().isEmail().withMessage('A valid email is required').isLength({ max: 200 }),
  ...profileFields,
];
const statusRules = [idParam, body('status').isIn(STATUSES).withMessage(`Status must be one of: ${STATUSES.join(', ')}`)];
// Informational records only: nothing here is a credential.
const loginRecordRules = [
  idParam,
  body('loginId').optional({ values: 'null' }).isString().trim().isLength({ max: 120 }).withMessage('Login ID is too long'),
  body('username').optional({ values: 'null' }).isString().trim().isLength({ max: 60 }).withMessage('Username is too long'),
];
const commissionRules = [
  idParam,
  body('commissionRules').optional().isArray({ max: 50 }).withMessage('commissionRules must be a list of at most 50 rules'),
  body('commissionRules.*.university').optional({ values: 'null' }).isMongoId().withMessage('Invalid university in a commission rule'),
  body('commissionTerms').optional().isObject(),
];
const addUniversityRules = [idParam, body('universityId').isMongoId().withMessage('Choose a university'), body('isDirect').optional().isBoolean().withMessage('isDirect must be true or false'), text('notes', 500)];
const updateUniversityRules = [idParam, linkParam, body('status').optional().isIn(STATUSES), body('isDirect').optional().isBoolean().withMessage('isDirect must be true or false'), text('notes', 500)];
const linkRules = [idParam, linkParam];

const createConsultancyRules = [
  body('name').isString().trim().notEmpty().withMessage('Consultancy name is required').isLength({ max: 120 }),
  body('code').optional({ values: 'falsy' }).isString().trim().isLength({ min: 2, max: 30 }).matches(/^[A-Za-z0-9][A-Za-z0-9 _-]*$/).withMessage('Code must be 2 to 30 letters, numbers, spaces, - or _'),
  text('description', 500),
];
const updateConsultancyRules = [
  consultancyParam,
  body('name').optional().isString().trim().notEmpty().isLength({ max: 120 }).withMessage('Consultancy name is required (max 120 characters)'),
  body('isActive').optional().isBoolean().withMessage('isActive must be true or false'),
  text('description', 500),
];
const addConsultancyRules = [idParam, body('consultancyId').isMongoId().withMessage('Choose a consultancy'), text('referenceNo', 100), text('notes', 500)];
const updateConsultancyLinkRules = [idParam, linkParam, body('status').optional().isIn(STATUSES), text('referenceNo', 100), text('notes', 500)];

const agreementBody = [
  body('title').optional().isString().trim().isLength({ min: 1, max: 200 }).withMessage('Title is required (max 200 characters)'),
  body('type').optional().isIn(AGREEMENT_TYPES),
  body('status').optional().isIn(AGREEMENT_STATUSES),
  text('referenceNo', 100), text('documentUrl', 500), text('notes', 1000),
  ...['signedDate', 'startDate', 'endDate'].map((k) => body(k).optional({ values: 'falsy' }).isISO8601().withMessage(`${k} is not a valid date`)),
];
const addAgreementRules = [idParam, body('title').isString().trim().notEmpty().withMessage('Title is required'), ...agreementBody];
const updateAgreementRules = [idParam, agreementParam, ...agreementBody];
const agreementIdRules = [idParam, agreementParam];

// Document routes accept multipart (with a file) or JSON, so these run after the upload middleware.
const documentBody = [
  body('category').optional().isIn(DOCUMENT_CATEGORIES).withMessage(`Category must be one of: ${DOCUMENT_CATEGORIES.join(', ')}`),
  body('title').optional().isString().trim().isLength({ min: 1, max: 200 }).withMessage('Title is required (max 200 characters)'),
  body('status').optional().isIn(DOCUMENT_STATUSES),
  text('referenceNo', 100), text('documentUrl', 500), text('notes', 1000),
  ...['issuedDate', 'expiryDate'].map((k) => body(k).optional({ values: 'falsy' }).isISO8601().withMessage(`${k} is not a valid date`)),
];
const addDocumentRules = [idParam, body('category').isIn(DOCUMENT_CATEGORIES).withMessage('Choose a document category'), body('title').isString().trim().notEmpty().withMessage('Title is required'), ...documentBody.slice(2)];
const updateDocumentRules = [idParam, documentParam, ...documentBody];
const documentIdRules = [idParam, documentParam];

const importRowsRules = [importParam, query('filter').optional().isIn(['all', 'issues', 'errors', 'warnings', 'failed', 'skipped', 'create', 'update']), query('page').optional().isInt({ min: 1 }).toInt(), query('limit').optional().isInt({ min: 1, max: 200 }).toInt()];
const importIdRules = [importParam];
const importStartRules = [importParam, body('skipInvalid').optional().isBoolean().withMessage('skipInvalid must be true or false')];
const importHistoryRules = [query('page').optional().isInt({ min: 1 }).toInt(), query('limit').optional().isInt({ min: 1, max: 100 }).toInt()];

module.exports = {
  listRules, idRules, createRules, updateRules, statusRules, loginRecordRules, commissionRules,
  addUniversityRules, updateUniversityRules, linkRules,
  createConsultancyRules, updateConsultancyRules, addConsultancyRules, updateConsultancyLinkRules,
  addAgreementRules, updateAgreementRules, agreementIdRules,
  addDocumentRules, updateDocumentRules, documentIdRules,
  importRowsRules, importIdRules, importStartRules, importHistoryRules,
};
