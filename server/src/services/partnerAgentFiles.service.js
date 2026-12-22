/**
 * Private storage for partner-agent documents (KYC and similar). There was no file storage in the
 * project, so files go into a GridFS bucket in the existing MongoDB: no new package, no public URL,
 * and nothing is served statically. A file can only be read through an authenticated supervisor
 * endpoint that streams it.
 *
 * The file type is decided from the file's own bytes, never from the name or the browser's claim.
 */
const crypto = require('crypto');
const { Readable } = require('stream');
const mongoose = require('mongoose');
const ApiError = require('../utils/ApiError');

const BUCKET = 'partnerAgentDocuments';
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const TYPES = [
  { contentType: 'application/pdf', ext: 'pdf', test: (b) => b.slice(0, 5).toString('latin1') === '%PDF-' },
  { contentType: 'image/jpeg', ext: 'jpg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { contentType: 'image/png', ext: 'png', test: (b) => b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { contentType: 'image/webp', ext: 'webp', test: (b) => b.slice(0, 4).toString('latin1') === 'RIFF' && b.slice(8, 12).toString('latin1') === 'WEBP' },
];

const bucket = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: BUCKET });
const safeName = (name, ext) => {
  const base = String(name || 'document').split(/[\\/]/).pop().replace(/[^\w.\- ()]/g, '_').replace(/\.+/g, '.').trim().slice(0, 120) || 'document';
  return /\.[A-Za-z0-9]{2,5}$/.test(base) ? base : `${base}.${ext}`;
};

/** Checks size and content; returns the stored name and the content type found in the bytes. */
const inspect = (file) => {
  if (!file || !Buffer.isBuffer(file.buffer) || !file.buffer.length) throw new ApiError(400, 'The uploaded file is empty');
  if (file.buffer.length > MAX_FILE_BYTES) throw new ApiError(413, `The file is too large (maximum ${MAX_FILE_BYTES / 1024 / 1024} MB)`);
  const type = TYPES.find((t) => t.test(file.buffer));
  if (!type) throw new ApiError(415, 'Only PDF, JPEG, PNG and WebP files can be uploaded');
  return { contentType: type.contentType, filename: safeName(file.originalname, type.ext) };
};

const store = async (file, uploadedBy) => {
  const { contentType, filename } = inspect(file);
  const sha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');
  const id = await new Promise((resolve, reject) => {
    const upload = bucket().openUploadStream(filename, { contentType, metadata: { sha256 } });
    upload.once('error', reject);
    upload.once('finish', () => resolve(upload.id));
    Readable.from([file.buffer]).pipe(upload);
  });
  return { fileId: id, filename, contentType, size: file.buffer.length, sha256, uploadedAt: new Date(), uploadedBy };
};

const remove = async (fileId) => {
  if (!fileId) return;
  try { await bucket().delete(new mongoose.Types.ObjectId(String(fileId))); } catch (err) { if (!/FileNotFound/i.test(String(err.message))) throw err; }
};

/** Returns a read stream for a stored file. */
const open = (fileId) => bucket().openDownloadStream(new mongoose.Types.ObjectId(String(fileId)));

module.exports = { store, remove, open, inspect, MAX_FILE_BYTES, BUCKET };
