const multer = require('multer');
const ApiError = require('../utils/ApiError');
const { MAX_FILE_BYTES } = require('../services/partnerAgentFiles.service');
const sheetUpload = require('./upload');

/**
 * Upload middleware for Manage Agents. Both wrap multer so a rejected upload comes back as a clear
 * 4xx message (file too large, wrong type) instead of a generic server error.
 */
const translate = (middleware, limitMessage) => (req, res, next) => middleware(req, res, (err) => {
  if (!err) return next();
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') return next(new ApiError(413, limitMessage));
    return next(new ApiError(400, 'The upload could not be read. Send a single file in the "file" field.'));
  }
  return next(err);
});

// One in-memory document file per request. The real type is checked from the bytes in the files
// service; this only rejects obviously wrong names early.
const DOC_EXTENSIONS = ['pdf', 'jpg', 'jpeg', 'png', 'webp'];
const documentMulter = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 20 },
  fileFilter: (req, file, cb) => {
    const ext = String(file.originalname || '').split('.').pop()?.toLowerCase();
    if (!DOC_EXTENSIONS.includes(ext)) return cb(new ApiError(415, 'Only PDF, JPEG, PNG and WebP files can be uploaded'));
    return cb(null, true);
  },
}).single('file');

module.exports = {
  documentUpload: translate(documentMulter, `The file is too large (maximum ${MAX_FILE_BYTES / 1024 / 1024} MB)`),
  // The shared spreadsheet uploader (10 MB, .xlsx / .csv) with the same friendly errors.
  importUpload: translate(sheetUpload.single('file'), 'The import file is too large (maximum 10 MB). Split it into smaller files.'),
};
