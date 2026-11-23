const ApiError = require('../utils/ApiError');

/**
 * Rejects any request whose body or query has a key starting with `$` at any depth (objects and arrays),
 * so a value like `{ "$ne": null }` or `?status[$ne]=x` can never reach a MongoDB filter as an operator.
 * Keys containing dots are left alone. The walk is iterative (no recursion) and stops at MAX_DEPTH, so a
 * deeply nested body is rejected instead of exhausting the stack. Mount after the body parsers.
 */
const MAX_DEPTH = 20;

const inspect = (root) => {
  if (root === null || typeof root !== 'object') return null;
  const stack = [[root, 1]];
  while (stack.length) {
    const [value, depth] = stack.pop();
    if (depth > MAX_DEPTH) return 'depth';
    const keys = Array.isArray(value) ? null : Object.keys(value);
    if (keys) {
      for (const key of keys) {
        if (key.startsWith('$')) return 'operator';
        const child = value[key];
        if (child !== null && typeof child === 'object') stack.push([child, depth + 1]);
      }
    } else {
      for (const child of value) {
        if (child !== null && typeof child === 'object') stack.push([child, depth + 1]);
      }
    }
  }
  return null;
};

const rejectOperatorKeys = (req, res, next) => {
  if (inspect(req.body) || inspect(req.query)) return next(new ApiError(400, 'Invalid request'));
  return next();
};

module.exports = { rejectOperatorKeys, MAX_DEPTH };
