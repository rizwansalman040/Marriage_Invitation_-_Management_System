'use strict';

const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  publicId: { type: String, required: true, unique: true },
  url: { type: String, required: true, index: true },
  name: { type: String, required: true, maxlength: 120 },
  format: { type: String, required: true, enum: ['gif', 'png', 'jpg', 'jpeg', 'webp'] },
  // Only finished AI templates have this field. Their lettering is already in the JPEG.
  aiMotion: { type: String, enum: ['none', 'sparkle', 'petals'] },
  state: { type: String, enum: ['active', 'deleting', 'deleted'], default: 'active', index: true },
  reservations: [{ _id: false, token: String, expiresAt: Date }],
}, { timestamps: true });

module.exports = mongoose.model('MediaAsset', schema);
