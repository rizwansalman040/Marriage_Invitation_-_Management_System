'use strict';

// Copies images from the previous image service into Cloudflare R2 and repoints saved records.
//   npm run storage:migrate            dry run: shows what would change
//   npm run storage:migrate -- --apply copies the files and updates the database
// Originals are never deleted. Run `npm run storage:smoke` first.
const mongoose = require('mongoose');
const env = require('../config/env');
const Template = require('../models/Template');
const FamilyInvite = require('../models/FamilyInvite');
const storage = require('../services/r2Storage');
const { storeImage } = require('../services/uploadService');
const { registerMedia } = require('../services/mediaLibrary');
const { migrateLegacyMedia } = require('../services/legacyMigration');

(async () => {
  const problems = storage.configProblems();
  if (problems.length) throw new Error(`R2 is not ready: ${problems.join(' ')}`);
  const apply = process.argv.includes('--apply');
  await mongoose.connect(env.MONGO_URI);
  const report = await migrateLegacyMedia({ Template, FamilyInvite, register: registerMedia, storage, storeImage, apply, log: console.log });
  console.log(`\n${apply ? 'Done' : 'Dry run'}: ${report.templates} template(s), ${report.invites} invitation card(s), ${report.copied} file(s) copied.`);
  report.failed.forEach((item) => console.log(`FAILED ${item.where}: ${item.reason} (${item.url})`));
  if (!apply) console.log('Nothing was changed. Add --apply to migrate.');
  await mongoose.disconnect();
  process.exit(report.failed.length ? 2 : 0);
})().catch((error) => { console.error(error.message); process.exit(1); });
