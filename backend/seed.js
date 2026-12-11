'use strict';

/**
 * Seeder: npm run seed
 *
 * Creates 1 admin, 2 approved hosts, sample templates and sample family
 * invitations (detailed, quick-count, declined, locked) and prints the login
 * credentials. It is the ONLY way an admin account is created.
 *
 * Safety:
 *  - Refuses to run when NODE_ENV=production unless ALLOW_SEED=true.
 *  - Existing accounts and their data are preserved on subsequent runs.
 *  - In production the passwords are random (printed once); in development
 *    they are fixed, well-known demo passwords.
 *
 * Needs services/cardService.js (delivered in Part 2) to build the sample cards.
 */

const crypto = require('crypto');
const mongoose = require('mongoose');

const env = require('./config/env');
const { connectDB } = require('./config/db');
const User = require('./models/User');
const Template = require('./models/Template');
const FamilyInvite = require('./models/FamilyInvite');

const DAY_MS = 24 * 60 * 60 * 1000;

// Public sample assets from Cloudinary's "demo" cloud, so the seeded cards work
// without uploading anything. basePublicId stays empty so they are never deleted
// from your own Cloudinary account.
const SAMPLE_IMAGE = 'https://res.cloudinary.com/demo/image/upload/sample.jpg';
const SAMPLE_GIF = 'https://res.cloudinary.com/demo/image/upload/kitten_fighting.gif';

/**
 * Returns a password for a seeded account: fixed in development, random in production.
 *
 * @param {string} devPassword - The demo password used outside production.
 * @returns {string} The password to hash and print.
 */
function pickPassword(devPassword) {
  return env.isProd ? crypto.randomBytes(12).toString('base64url') : devPassword;
}

/**
 * Creates a seed account if that email is still unused.
 *
 * @param {{name: string, email: string, role: string, password: string}} spec
 * @returns {Promise<{user: import('mongoose').Document, created: boolean}>}
 */
async function upsertUser({ name, email, role, password }) {
  const result = await User.findOneAndUpdate(
    { email },
    { $setOnInsert: { name, email, role, status: 'approved', passwordHash: await User.hashPassword(password), createdAt: new Date(), updatedAt: new Date() } },
    { upsert: true, new: true, runValidators: true, includeResultMetadata: true, timestamps: false },
  );
  return { user: result.value, created: !result.lastErrorObject.updatedExisting };
}

/**
 * Seeds everything and prints the results.
 *
 * @returns {Promise<void>}
 */
async function main() {
  if (env.isProd && !env.ALLOW_SEED) {
    console.error(
      'Refusing to seed: NODE_ENV=production and ALLOW_SEED is not true.\n' +
        'Set ALLOW_SEED=true for this one run, then set it back to false.'
    );
    process.exit(1);
  }

  let cardService;
  try {
    // eslint-disable-next-line global-require
    cardService = require('./services/cardService');
  } catch (err) {
    console.error('Cannot load services/cardService.js. Add the Part 2 files before seeding.\n', err.message);
    process.exit(1);
  }

  await connectDB();

  const credentials = [
    { name: 'System Admin', email: 'admin@example.com', role: 'admin', password: pickPassword('Admin@12345') },
    { name: 'Ayesha Khan', email: 'host1@example.com', role: 'host', password: pickPassword('Host1@12345') },
    { name: 'Bilal Ahmed', email: 'host2@example.com', role: 'host', password: pickPassword('Host2@12345') },
  ];

  const users = [];
  const newCredentials = [];
  for (const spec of credentials) {
    const result = await upsertUser(spec);
    users.push(result);
    if (result.created) newCredentials.push(spec);
  }
  if (newCredentials.length) {
    console.log('Login credentials for newly created accounts:');
    newCredentials.forEach((c) => console.log(`  ${c.role.padEnd(5)}  ${c.email.padEnd(22)}  ${c.password}`));
  }
  const [, firstHost, secondHost] = users;
  if (!firstHost.created || !secondHost.created) {
    console.log('Existing accounts were preserved. Sample data is created only when both demo hosts are new.');
    await mongoose.disconnect();
    return;
  }
  const { user: host1 } = firstHost;
  const { user: host2 } = secondHost;

  const now = Date.now();

  const templates = await Template.create([
    {
      host: host1._id,
      brideName: 'Ayesha',
      groomName: 'Hamza',
      eventTitle: 'Barat',
      eventDate: new Date(now + 45 * DAY_MS),
      venue: 'Pearl Continental Banquet, Karachi',
      themeColors: { primary: '#7a1f2b', secondary: '#0b6b4f', accent: '#c9a227', text: '#fff8ec', background: '#fdf6e9' },
      fontStyle: 'elegant',
      baseAssetUrl: SAMPLE_IMAGE,
      rsvpDeadline: new Date(now + 30 * DAY_MS),
    },
    {
      host: host1._id,
      brideName: 'Ayesha',
      groomName: 'Hamza',
      eventTitle: 'Mehndi',
      eventDate: new Date(now + 43 * DAY_MS),
      venue: 'Khan Family Residence, DHA Phase 6, Karachi',
      themeColors: { primary: '#0b6b4f', secondary: '#7a1f2b', accent: '#e0a526', text: '#ffffff', background: '#f3fbf6' },
      fontStyle: 'classic',
      baseAssetUrl: SAMPLE_GIF,
      rsvpDeadline: new Date(now + 28 * DAY_MS),
    },
    {
      host: host2._id,
      brideName: 'Sana',
      groomName: 'Bilal',
      eventTitle: 'Walima',
      eventDate: new Date(now + 60 * DAY_MS),
      venue: 'Grand Marquee, Gulshan-e-Iqbal, Karachi',
      themeColors: { primary: '#5b1a2e', secondary: '#0e5a45', accent: '#d4af37', text: '#fffaf0', background: '#fdf8ee' },
      fontStyle: 'modern',
      baseAssetUrl: SAMPLE_IMAGE,
      rsvpDeadline: new Date(now + 50 * DAY_MS),
    },
  ]);
  const [barat, mehndi, walima] = templates;

  const inviteSpecs = [
    {
      host: host1._id,
      template: barat,
      familyHeadName: 'Mr. & Mrs. Tariq Mahmood & Family',
      phone: '+92 300 1111111',
      rsvpMode: 'detailed',
      rsvpStatus: 'confirmed',
      members: [
        { name: 'Hira Tariq', relation: 'daughter', kidsCount: 0 },
        { name: 'Usman Tariq', relation: 'son', kidsCount: 2 },
        { name: 'Maryam Usman', relation: 'spouse', kidsCount: 0 },
      ],
    },
    {
      host: host1._id,
      template: barat,
      familyHeadName: 'Mr. Imran Qureshi & Family',
      phone: '+92 321 2222222',
      rsvpMode: 'quick',
      rsvpStatus: 'confirmed',
      totalCount: 8,
    },
    {
      host: host1._id,
      template: barat,
      familyHeadName: 'Mrs. Nasreen Akhtar & Family',
      rsvpMode: 'detailed',
      rsvpStatus: 'declined',
    },
    {
      host: host1._id,
      template: barat,
      familyHeadName: 'Mr. & Mrs. Farooq Siddiqui & Family',
      rsvpMode: 'detailed',
      rsvpStatus: 'pending',
      isLocked: true,
    },
    {
      host: host1._id,
      template: mehndi,
      familyHeadName: 'Mr. Salman Raza & Family',
      rsvpMode: 'detailed',
      rsvpStatus: 'confirmed',
      members: [{ name: 'Noor Salman', relation: 'spouse', kidsCount: 1 }],
    },
    {
      host: host2._id,
      template: walima,
      familyHeadName: 'Dr. Khalid Hussain & Family',
      rsvpMode: 'quick',
      rsvpStatus: 'confirmed',
      totalCount: 5,
    },
    {
      host: host2._id,
      template: walima,
      familyHeadName: 'Mr. Adnan Sheikh & Family',
      rsvpMode: 'detailed',
      rsvpStatus: 'pending',
    },
  ];

  const invites = [];
  for (const spec of inviteSpecs) {
    const { template, ...fields } = spec;
    const plainTemplate = template.toObject();
    const invite = new FamilyInvite({
      ...fields,
      template: template._id,
      gifUrl: cardService.buildCardUrl(plainTemplate, fields.familyHeadName),
      cardFingerprint: cardService.computeFingerprint(plainTemplate, fields.familyHeadName),
      respondedAt: fields.rsvpStatus === 'pending' ? undefined : new Date(),
    });
    await invite.save();
    invites.push(invite);
  }

  // ---- Report -------------------------------------------------------------
  console.log('\nSeed complete.\n');
  if (env.isProd) {
    console.log('\nProduction run: these random passwords are shown ONCE. Store them now.');
  }
  console.log('\nSample invitations:');
  invites.forEach((invite) => {
    const link = `${env.FRONTEND_PUBLIC_URL}/invite/${invite.inviteToken}`;
    const status = invite.isLocked ? `${invite.rsvpStatus}, locked` : invite.rsvpStatus;
    console.log(`  ${String(invite.attendingCount()).padStart(2)} guests  [${status}]  ${invite.familyHeadName}`);
    console.log(`          ${link}`);
  });
  console.log('');

  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error('Seeding failed:', err);
  try {
    await mongoose.disconnect();
  } catch (e) {
    // ignore
  }
  process.exit(1);
});
