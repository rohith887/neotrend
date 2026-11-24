const ApiError = require('./ApiError');

// Imports run inside the request, so a very large sheet can outlast the browser and proxy timeouts while
// the server is still writing rows. Cap the size; bigger sheets must be split.
const MAX_IMPORT_ROWS = 5000;

const assertImportRowLimit = (count) => {
  if (count > MAX_IMPORT_ROWS) {
    throw new ApiError(422, `This file has ${count.toLocaleString('en-US')} rows. The limit is ${MAX_IMPORT_ROWS.toLocaleString('en-US')} rows per import; split the file and import the parts one at a time.`);
  }
};

module.exports = { MAX_IMPORT_ROWS, assertImportRowLimit };
