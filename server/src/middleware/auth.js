const jwt = require('jsonwebtoken');
const config = require('../config');
const User = require('../models/User');
const Role = require('../models/Role');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');

const protect = asyncHandler(async (req, res, next) => {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    throw new ApiError(401, 'Not authorized, no token provided');
  }
  const token = header.split(' ')[1];
  let decoded;
  try {
    decoded = jwt.verify(token, config.jwt.secret);
  } catch (err) {
    throw new ApiError(401, 'Not authorized, token invalid or expired');
  }

  const user = await User.findById(decoded.id).select('-password');
  if (!user) throw new ApiError(401, 'Not authorized, user not found');
  if (user.status !== 'active') throw new ApiError(403, 'Account is deactivated');

  const role = await Role.findById(user.role);
  if (!role || !role.isActive) throw new ApiError(403, 'Role is not active');

  // Student identities must never inherit access to endpoints gated only by protect.
  const isStudentRoute = /^\/api\/assessments\/student(?:\/|$)/.test(req.originalUrl.split('?')[0]);
  if (role.code === 'student' || decoded.purpose === 'student-assessment') {
    if (role.code !== 'student' || decoded.purpose !== 'student-assessment' || !isStudentRoute) {
      throw new ApiError(403, 'Student sessions can only access their assessment');
    }
    req.assessmentAssignmentId = decoded.assignmentId;
    req.assessmentSessionVersion = decoded.sessionVersion;
  }
  // Presence heartbeat: any authenticated request (the app polls notifications every 30s while a tab
  // is open) refreshes lastActiveAt, at most once a minute. Fire-and-forget so it never slows a request.
  if (role.code !== 'student' && (!user.lastActiveAt || Date.now() - new Date(user.lastActiveAt).getTime() > 60 * 1000)) {
    User.updateOne({ _id: user._id }, { $set: { lastActiveAt: new Date() } }).catch(() => {});
  }
  req.user = user;
  req.role = role;
  return next();
});

module.exports = { protect };
