'use strict';

const { randomBytes, createHash } = require('node:crypto');
const User = require('../models/User');
const asyncHandler = require('../utils/asyncHandler');

const digest = (password) => createHash('sha256').update(password).digest('hex');
const approvedHost = { role: 'host', status: 'approved', deletedAt: null };

const status = asyncHandler(async (req, res) => {
  const connected = await User.exists({ ...approvedHost, _id: req.user.id, excelFeedHash: { $exists: true } });
  res.set('Cache-Control', 'no-store').json({ connected: Boolean(connected) });
});

const connect = asyncHandler(async (req, res) => {
  const password = randomBytes(32).toString('hex');
  const result = await User.updateOne({ ...approvedHost, _id: req.user.id }, { $set: { excelFeedHash: digest(password) } });
  if (!result.matchedCount) return res.status(403).json({ message: 'The host account must be approved.' });
  res.set('Cache-Control', 'no-store').json({ username: 'rsvp', password });
});

const disconnect = asyncHandler(async (req, res) => {
  await User.updateOne({ _id: req.user.id }, { $unset: { excelFeedHash: 1 } });
  res.set('Cache-Control', 'no-store').json({ connected: false });
});

const authorizeFeed = asyncHandler(async (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  const authorization = req.get('Authorization') || '';
  const basic = /^Basic ([a-z\d+/=]{1,120})$/i.exec(authorization);
  const credential = basic && /^rsvp:([a-f0-9]{64})$/.exec(Buffer.from(basic[1], 'base64').toString('utf8'));
  const host = credential && await User.findOne({ ...approvedHost, excelFeedHash: digest(credential[1]) }).select('_id').lean();
  if (!host) {
    return res.set('WWW-Authenticate', 'Basic realm="Wedding RSVP Excel feed", charset="UTF-8"')
      .status(401).json({ message: 'Enter your Excel connection credentials.' });
  }
  req.user = { id: host._id };
  return next();
});

module.exports = { status, connect, disconnect, authorizeFeed };
