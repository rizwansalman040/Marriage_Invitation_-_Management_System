'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const userPath = require.resolve('../models/User');
const host = { _id: 'test-host', role: 'host', status: 'approved', deletedAt: null };
const csv = require('../utils/csv');

require.cache[userPath] = { exports: {
  exists: async ({ _id }) => _id === host._id && Boolean(host.excelFeedHash),
  updateOne: async ({ _id }, update) => {
    if (_id !== host._id) return { matchedCount: 0 };
    if (update.$set) Object.assign(host, update.$set);
    if (update.$unset) delete host.excelFeedHash;
    return { matchedCount: 1 };
  },
  findOne: (filter) => ({
    select: () => ({ lean: async () => Object.entries(filter).every(([key, value]) => host[key] === value) ? host : null }),
  }),
} };

const excel = require('../controllers/excelController');

function run(handler, req) {
  return new Promise((resolve, reject) => {
    let statusCode = 200;
    const headers = {};
    const res = {
      set(name, value) { headers[name] = value; return res; },
      status(code) { statusCode = code; return res; },
      json(body) { resolve({ statusCode, headers, body }); },
    };
    handler(req, res, (err) => err ? reject(err) : resolve({ user: req.user }));
  });
}

function authorize(password) {
  return run(excel.authorizeFeed, {
    get: () => password ? `Basic ${Buffer.from(`rsvp:${password}`).toString('base64')}` : '',
  });
}

test('Excel credentials are read-only, host-scoped, revocable, and stored as a digest', async () => {
  const request = { user: { id: host._id } };
  assert.equal((await authorize()).statusCode, 401);
  const { body } = await run(excel.connect, request);
  assert.match(body.password, /^[a-f0-9]{64}$/);
  assert.notEqual(host.excelFeedHash, body.password);
  assert.deepEqual(await authorize(body.password), { user: { id: host._id } });
  const replacement = (await run(excel.connect, request)).body.password;
  assert.equal((await authorize(body.password)).statusCode, 401);
  host.status = 'blocked';
  assert.equal((await authorize(replacement)).statusCode, 401);
  host.status = 'approved';
  await run(excel.disconnect, request);
  assert.equal((await authorize(replacement)).statusCode, 401);
});

test('spreadsheet formula prefixes are escaped even after leading spaces', () => {
  assert.equal(csv.csvCell(' =1+1'), "' =1+1");
  assert.equal(csv.csvCell('Family name'), 'Family name');
});
