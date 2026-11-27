import { verifyToken } from '../utils/jwt.js';
import { User } from '../models/User.js';

export const requireAuth = async (req, res, next) => {
  try {
    let token = null;

    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
      token = req.headers.authorization.split(' ')[1];
    } else if (req.cookies && req.cookies.token) {
      token = req.cookies.token;
    }

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required. No token provided.'
      });
    }

    let decoded;
    try {
      decoded = verifyToken(token);
    } catch (err) {
      return res.status(401).json({
        success: false,
        message: 'Invalid or expired token.'
      });
    }

    const user = await User.findById(decoded.userId).select('+status');
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'User account no longer exists.'
      });
    }

    if (user.status !== 'ACTIVE') {
      return res.status(403).json({
        success: false,
        message: `Account is currently ${user.status.toLowerCase()}. Access denied.`
      });
    }

    req.user = {
      id: user._id.toString(),
      _id: user._id,
      fullName: user.fullName,
      email: user.email,
      role: user.role,
      institutionId: user.institutionId ? user.institutionId.toString() : null,
      departmentId: user.departmentId ? user.departmentId.toString() : null,
      status: user.status
    };

    next();
  } catch (error) {
    return next(error);
  }
};
