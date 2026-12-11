'use strict';
// Run from the backend folder:  node diagnose.js
// Tests Cloudinary keys, then tests a real GIF template URL if you pass one:
//   node diagnose.js <templateId>
const mongoose = require('mongoose');
const env = require('./config/env');
const cloudinary = require('./config/cloudinary');
const Template = require('./models/Template');
const { buildCardUrl, buildTemplateGifDownload } = require('./services/cardService');
const r2 = require('./services/r2Storage');

(async () => {
  if (r2.useR2) {
    try {
      await r2.checkBucket();
      console.log('Cloudflare R2 bucket access: OK');
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
    return;
  }
  try {
    const ping = await cloudinary.api.ping();
    console.log('1) Cloudinary keys: OK', ping);
  } catch (e) {
    console.log('1) Cloudinary keys: FAILED ->', e.message || e.error?.message);
    console.log('   Fix CLOUDINARY_* values in backend/.env (and in Render env settings).');
    process.exit(1);
  }
  const id = process.argv[2];
  if (!id) { console.log('Pass a template id to test card generation.'); process.exit(0); }
  await mongoose.connect(env.MONGO_URI);
  const t = await Template.findById(id).lean();
  if (!t) { console.log('Template not found'); process.exit(1); }
  const urls = { card: buildCardUrl(t, 'Test Family', 'https://example.com/i/test'), download: buildTemplateGifDownload(t) };
  for (const [name, url] of Object.entries(urls)) {
    const r = await fetch(url);
    console.log(`2) ${name}: HTTP ${r.status}, type=${r.headers.get('content-type')}, size=${r.headers.get('content-length')}`);
    if (!r.ok) console.log('   Cloudinary says:', r.headers.get('x-cld-error'));
    console.log('   URL:', url);
  }
  process.exit(0);
})();
