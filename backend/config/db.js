'use strict';

const mongoose = require('mongoose');
const env = require('./env');

const READY_STATES = ['disconnected', 'connected', 'connecting', 'disconnecting'];

/**
 * Connects Mongoose to MongoDB Atlas (or any MongoDB) using MONGO_URI.
 * The connection string is never logged because it contains credentials.
 *
 * @returns {Promise<typeof mongoose>} Resolves once the connection is open.
 * @throws Rejects if the server cannot be reached within 10 seconds.
 */
async function connectDB() {
  mongoose.set('strictQuery', true);

  mongoose.connection.on('error', (err) => {
    // eslint-disable-next-line no-console
    console.error('[mongodb] connection error:', err.message);
  });
  mongoose.connection.on('disconnected', () => {
    // eslint-disable-next-line no-console
    console.warn('[mongodb] disconnected');
  });

  await mongoose.connect(env.MONGO_URI, {
    serverSelectionTimeoutMS: 10000,
    maxPoolSize: 10,
  });

  // eslint-disable-next-line no-console
  console.log(`[mongodb] connected to ${mongoose.connection.host}/${mongoose.connection.name}`);
  return mongoose;
}

/**
 * Returns the human-readable MongoDB connection state, used by /api/health.
 *
 * @returns {'disconnected'|'connected'|'connecting'|'disconnecting'|'unknown'}
 */
function getDbState() {
  return READY_STATES[mongoose.connection.readyState] || 'unknown';
}

module.exports = { connectDB, getDbState };
