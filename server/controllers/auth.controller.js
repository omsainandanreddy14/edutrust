import { User } from '../models/User.js';
import '../models/Institution.js';
import '../models/Department.js';
import { sendTokenResponse } from '../utils/jwt.js';
import { logAudit } from '../utils/auditLogger.js';
import bcrypt from 'bcryptjs';

export const demoLogin = async (req, res, next) => {
  try {
    if (process.env.NODE_ENV === 'production' || process.env.ENABLE_DEMO_MODE !== 'true') return res.status(404).json({ success: false, message: 'Demo mode is unavailable' });
    if (!process.env.DEMO_LOGIN_PASSWORD) return res.status(503).json({ success: false, message: 'Demo mode is not configured' });
    const role = String(req.body?.role || '');
    const accounts = { SUPER_ADMIN: process.env.DEMO_SUPER_ADMIN_EMAIL, INSTITUTION_ADMIN: process.env.DEMO_INSTITUTION_ADMIN_EMAIL, FACULTY: process.env.DEMO_FACULTY_EMAIL, STUDENT: process.env.DEMO_STUDENT_EMAIL };
    const email = accounts[role];
    if (!email) return res.status(400).json({ success: false, message: 'Unsupported demo role' });
    req.body = { email, password: process.env.DEMO_LOGIN_PASSWORD };
    return login(req, res, next);
  } catch (error) { next(error); }
};

// POST /api/auth/login
export const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please provide email and password'
      });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const user = await User.findOne({ email: normalizedEmail })
      .select('+passwordHash +status')
      .populate('institutionId', 'name code logo status')
      .populate('departmentId', 'name code');

    if (!user) {
      await logAudit({
        req,
        action: 'LOGIN_FAILED',
        metadata: { email: normalizedEmail, reason: 'User not found' }
      });
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials'
      });
    }

    // Account status check
    if (user.status !== 'ACTIVE') {
      await logAudit({
        req,
        actorUserId: user._id,
        actorRole: user.role,
        institutionId: user.institutionId,
        action: 'LOGIN_FAILED',
        metadata: { reason: `Account status ${user.status}` }
      });
      return res.status(403).json({
        success: false,
        message: `Account is ${user.status.toLowerCase()}. Please contact administrator.`
      });
    }

    // Password comparison
    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      await logAudit({
        req,
        actorUserId: user._id,
        actorRole: user.role,
        institutionId: user.institutionId,
        action: 'LOGIN_FAILED',
        metadata: { reason: 'Password mismatch' }
      });
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials'
      });
    }

    // Update last login
    user.lastLoginAt = new Date();
    await user.save();

    // Log success
    await logAudit({
      req,
      actorUserId: user._id,
      actorRole: user.role,
      institutionId: user.institutionId,
      action: 'LOGIN_SUCCESS',
      entityType: 'USER',
      entityId: user._id
    });

    return sendTokenResponse(user, 200, res, 'Login successful');
  } catch (error) {
    next(error);
  }
};

// POST /api/auth/logout
export const logout = async (req, res) => {
  if (req.user) {
    await logAudit({
      req,
      action: 'LOGOUT',
      entityType: 'USER',
      entityId: req.user._id
    });
  }

  res.cookie('token', 'none', {
    expires: new Date(Date.now() + 5 * 1000),
    httpOnly: true
  });

  res.status(200).json({
    success: true,
    message: 'Logged out successfully'
  });
};

// GET /api/auth/me
export const getMe = async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id)
      .populate('institutionId', 'name code logo status')
      .populate('departmentId', 'name code');

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User profile not found'
      });
    }

    res.status(200).json({
      success: true,
      data: user
    });
  } catch (error) {
    next(error);
  }
};

// PUT /api/auth/profile
export const updateProfile = async (req, res, next) => {
  try {
    const { fullName, phone, profilePhoto } = req.body;

    // Reject attempt to modify sensitive fields
    if (req.body.role || req.body.institutionId || req.body.email) {
      return res.status(400).json({
        success: false,
        message: 'Role, institution, and email cannot be updated via profile endpoint'
      });
    }

    const fieldsToUpdate = {};
    if (fullName) fieldsToUpdate.fullName = fullName;
    if (phone !== undefined) fieldsToUpdate.phone = phone;
    if (profilePhoto !== undefined) fieldsToUpdate.profilePhoto = profilePhoto;

    const user = await User.findByIdAndUpdate(req.user.id, fieldsToUpdate, {
      new: true,
      runValidators: true
    });

    await logAudit({
      req,
      action: 'USER_UPDATED',
      entityType: 'USER',
      entityId: user._id,
      metadata: { fields: Object.keys(fieldsToUpdate) }
    });

    res.status(200).json({
      success: true,
      message: 'Profile updated successfully',
      data: user
    });
  } catch (error) {
    next(error);
  }
};

// PUT /api/auth/change-password
export const changePassword = async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: 'Please provide current and new password'
      });
    }

    if (newPassword.length < 8) {
      return res.status(400).json({
        success: false,
        message: 'New password must be at least 8 characters long'
      });
    }

    const user = await User.findById(req.user.id).select('+passwordHash');
    const isMatch = await user.comparePassword(currentPassword);

    if (!isMatch) {
      return res.status(400).json({
        success: false,
        message: 'Current password is incorrect'
      });
    }

    user.passwordHash = newPassword;
    await user.save();

    await logAudit({
      req,
      action: 'USER_PASSWORD_CHANGED',
      entityType: 'USER',
      entityId: user._id
    });

    res.status(200).json({
      success: true,
      message: 'Password changed successfully'
    });
  } catch (error) {
    next(error);
  }
};
