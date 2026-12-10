'use strict';

const express = require('express');
const { listHosts, setHostStatus, trashHost, deleteHost, getSummary, listInvitations, removeInvitation } = require('../controllers/adminController');
const { authenticate, requireRole } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { paginationRules, adminListHostsRules, adminHostStatusRules, adminHostIdRules, inviteIdRules } = require('../middleware/validators');

const router = express.Router();

// Admin only. There is deliberately no link to this area anywhere in the UI.
router.use(authenticate, requireRole('admin'));

router.get('/hosts', validate(adminListHostsRules), listHosts);
router.get('/dashboard', getSummary);
router.get('/invitations', validate(paginationRules), listInvitations);
router.delete('/invitations/:id', validate(inviteIdRules), removeInvitation);
router.patch('/hosts/:id/status', validate(adminHostStatusRules), setHostStatus);
router.delete('/hosts/:id', validate(adminHostIdRules), trashHost);
router.delete('/hosts/:id/permanent', validate(adminHostIdRules), deleteHost);

module.exports = router;
