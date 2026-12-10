'use strict';

const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const env = require('../config/env');

const ROLES = Object.freeze(['admin', 'host']);
const STATUSES = Object.freeze(['pending', 'approved', 'blocked', 'rejected']);

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required.'],
      trim: true,
      minlength: [2, 'Name must be at least 2 characters.'],
      maxlength: [80, 'Name must be at most 80 characters.'],
    },
    email: {
      type: String,
      required: [true, 'Email is required.'],
      unique: true, // creates the unique index
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    // select:false keeps the hash out of every query unless explicitly requested.
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ROLES, default: 'host', required: true },
    status: { type: String, enum: STATUSES, default: 'pending', required: true },
    deletedAt: { type: Date, default: null },
    excelFeedHash: { type: String, select: false, index: true, sparse: true },
  },
  {
    timestamps: true,
    toJSON: {
      transform(doc, ret) {
        delete ret.passwordHash;
        delete ret.__v;
        return ret;
      },
    },
  }
);

// Admin host list: filter by role, newest first.
userSchema.index({ role: 1, createdAt: -1 });

/**
 * Hashes a plain-text password with bcrypt using BCRYPT_ROUNDS (default 10).
 *
 * @param {string} plain - The plain-text password.
 * @returns {Promise<string>} The bcrypt hash.
 */
userSchema.statics.hashPassword = function hashPassword(plain) {
  return bcrypt.hash(plain, env.BCRYPT_ROUNDS);
};

/**
 * Compares a plain-text password with this user's stored hash.
 * The document must have been loaded with .select('+passwordHash').
 *
 * @param {string} plain - The password to check.
 * @returns {Promise<boolean>} True when it matches.
 */
userSchema.methods.verifyPassword = function verifyPassword(plain) {
  if (!this.passwordHash) return Promise.resolve(false);
  return bcrypt.compare(plain, this.passwordHash);
};

const User = mongoose.model('User', userSchema);

User.ROLES = ROLES;
User.STATUSES = STATUSES;

module.exports = User;
