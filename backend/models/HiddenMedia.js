'use strict';

const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, required: true },
  asset: { type: mongoose.Schema.Types.ObjectId, ref: 'MediaAsset', required: true, index: true },
});
schema.index({ user: 1, asset: 1 }, { unique: true });

module.exports = mongoose.model('HiddenMedia', schema);
