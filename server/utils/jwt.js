import jwt from 'jsonwebtoken';

const getTokenLifetimeMs = () => {
  const configuredLifetime = process.env.JWT_EXPIRES_IN || '1d';
  if (typeof configuredLifetime === 'number') return configuredLifetime * 1000;

  const match = String(configuredLifetime).trim().match(/^(\d+(?:\.\d+)?)\s*(s|m|h|d|w)$/i);
  if (!match) return 24 * 60 * 60 * 1000;

  const multipliers = { s: 1000, m: 60 * 1000, h: 60 * 60 * 1000, d: 24 * 60 * 60 * 1000, w: 7 * 24 * 60 * 60 * 1000 };
  return Number(match[1]) * multipliers[match[2].toLowerCase()];
};

const getJwtSecret = () => {
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET must be configured before issuing or verifying tokens.');
  }
  return process.env.JWT_SECRET;
};

export const generateToken = (payload) => {
  const secret = getJwtSecret();
  const expiresIn = process.env.JWT_EXPIRES_IN || '1d';
  return jwt.sign(payload, secret, { expiresIn });
};

export const verifyToken = (token) => {
  return jwt.verify(token, getJwtSecret());
};

export const sendTokenResponse = (user, statusCode, res, message = 'Authentication successful') => {
  const rawInstId = user.institutionId;
  const institutionId = rawInstId
    ? (rawInstId._id ? rawInstId._id.toString() : rawInstId.toString())
    : null;

  const payload = {
    userId: user._id.toString(),
    role: user.role,
    institutionId
  };

  const token = generateToken(payload);

  const cookieOptions = {
    expires: new Date(Date.now() + getTokenLifetimeMs()),
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: process.env.NODE_ENV === 'production' ? 'strict' : 'lax'
  };

  const safeUser = {
    _id: user._id,
    fullName: user.fullName,
    email: user.email,
    role: user.role,
    institutionId: user.institutionId,
    departmentId: user.departmentId,
    phone: user.phone,
    profilePhoto: user.profilePhoto,
    status: user.status,
    lastLoginAt: user.lastLoginAt
  };

  res.cookie('token', token, cookieOptions);

  return res.status(statusCode).json({
    success: true,
    message,
    token,
    data: {
      user: safeUser
    }
  });
};
