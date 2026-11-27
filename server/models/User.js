import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';

const userSchema = new mongoose.Schema(
  {
    fullName: {
      type: String,
      required: [true, 'Full name is required'],
      trim: true
    },
    email: {
      type: String,
      required: [true, 'Email address is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Please enter a valid email address']
    },
    passwordHash: {
      type: String,
      required: [true, 'Password hash is required'],
      select: false
    },
    role: {
      type: String,
      enum: ['SUPER_ADMIN', 'INSTITUTION_ADMIN', 'FACULTY', 'STUDENT'],
      required: [true, 'Role is required']
    },
    institutionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Institution',
      default: null,
      validate: {
        validator: function (val) {
          if (this.role === 'SUPER_ADMIN') {
            return val === null;
          }
          return val !== null && val !== undefined;
        },
        message: 'Institution ID is required for non-Super Admin users, and must be null for Super Admin.'
      }
    },
    departmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      default: null
    },
    registrationNumber: {
      type: String,
      trim: true,
      default: ''
    },
    studentPublicId: {
      type: String,
      trim: true,
      default: null
    },
    phone: {
      type: String,
      default: ''
    },
    profilePhoto: {
      type: String,
      default: ''
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'INACTIVE', 'SUSPENDED'],
      default: 'ACTIVE'
    },
    lastLoginAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true
  }
);

// Indexes
userSchema.index({ institutionId: 1, role: 1 });
userSchema.index({ institutionId: 1, status: 1 });
userSchema.index({ institutionId: 1, registrationNumber: 1 });
userSchema.index({ studentPublicId: 1 }, { unique: true, partialFilterExpression: { studentPublicId: { $type: 'string' } } });

// Pre-save password hashing and student public ID generation
userSchema.pre('save', async function (next) {
  if (this.email) {
    this.email = this.email.toLowerCase().trim();
  }
  if (this.role === 'STUDENT' && !this.studentPublicId) {
    this.studentPublicId = crypto.randomBytes(16).toString('hex');
  }
  if (!this.isModified('passwordHash')) return next();
  try {
    const salt = await bcrypt.genSalt(10);
    this.passwordHash = await bcrypt.hash(this.passwordHash, salt);
    next();
  } catch (error) {
    next(error);
  }
});

// Compare password method
userSchema.methods.comparePassword = async function (candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.passwordHash);
};

// Transform to JSON - exclude passwordHash and internal versioning
userSchema.set('toJSON', {
  transform: (doc, ret) => {
    delete ret.passwordHash;
    delete ret.__v;
    return ret;
  }
});

export const User = mongoose.model('User', userSchema);
export default User;
