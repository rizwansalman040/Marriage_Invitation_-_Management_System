'use strict';

const express = require('express');
const { listHosts, setHostStatus, deleteHost } = require('../controllers/adminController');
const { authenticate, requireRole } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { adminListHostsRules, adminHostStatusRules, adminHostIdRules } = require('../middleware/validators');

const router = express.Router();

// Admin only. There is deliberately no link to this area anywhere in the UI.
router.use(authenticate, requireRole('admin'));

router.get('/hosts', validate(adminListHostsRules), listHosts);
router.patch('/hosts/:id/status', validate(adminHostStatusRules), setHostStatus);
router.delete('/hosts/:id', validate(adminHostIdRules), deleteHost);

module.exports = router;
