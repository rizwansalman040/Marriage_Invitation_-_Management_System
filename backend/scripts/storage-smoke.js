'use strict';

// Live check of Cloudflare R2 using a temporary object.  Run from the backend folder:
//   npm run storage:smoke
const storage = require('../services/r2Storage');
const { runStorageSmokeTest } = require('../services/storageSmoke');

runStorageSmokeTest({ storage }).then(({ ok, steps }) => {
  steps.forEach((step) => console.log(`${step.ok ? 'PASS' : 'FAIL'}  ${step.name}: ${step.detail}`));
  console.log(ok ? '\nStorage is working: uploads, reads and guest delivery all pass.' : '\nStorage check FAILED. Fix the first FAIL line above and run it again.');
  process.exit(ok ? 0 : 1);
}).catch((error) => {
  console.error('Storage check could not run:', error.message);
  process.exit(1);
});
