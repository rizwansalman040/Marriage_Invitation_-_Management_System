'use strict';

const express = require('express');
const templates = require('../controllers/templateController');
const invites = require('../controllers/inviteController');
const dashboard = require('../controllers/dashboardController');
const media = require('../controllers/mediaController');
const excel = require('../controllers/excelController');
const { authenticate, requireRole } = require('../middleware/auth');
const { uploadBaseImage, uploadReferenceImage } = require('../middleware/upload');
const { validate } = require('../middleware/validate');
const { aiHostLimiter } = require('../middleware/rateLimiters');
const {
  paginationRules,
  aiBackgroundRules,
  templateRules,
  templateIdRules,
  inviteCreateRules,
  inviteUpdateRules,
  inviteListRules,
  inviteIdRules,
  inviteLockRules,
} = require('../middleware/validators');

const router = express.Router();

router.get('/excel/guest-list.csv', excel.authorizeFeed, dashboard.exportCsv);

// Approved hosts only. Every controller below also filters by req.user.id.
router.use(authenticate, requireRole('host'));

// Templates (multipart routes parse the upload first, then validate the fields)
router.get('/templates', validate(paginationRules), templates.listTemplates);
router.get('/templates/shared', validate(paginationRules), templates.listShared);
router.post('/templates/download', uploadBaseImage, validate(templateRules(false)), templates.downloadDraft);
router.post('/templates', uploadBaseImage, validate(templateRules(false)), templates.createTemplate);
router.get('/ai/models', templates.listAiModels);
router.post('/ai/card', aiHostLimiter, templates.generateCard);
router.post('/ai/card.gif', uploadBaseImage, templates.animateCard);
router.post('/ai/templates', uploadBaseImage, media.shareAiTemplate);
router.get('/ai/templates/:id', validate(templateIdRules), media.downloadAiTemplate);
router.post('/templates/ai-background', aiHostLimiter, uploadReferenceImage, validate(aiBackgroundRules), templates.generateBackground);
router.post('/layer-media', uploadBaseImage, templates.uploadLayer);
router.get('/media', validate(paginationRules), media.list);
router.put('/media/:id/hidden', validate(templateIdRules), media.hide);
router.delete('/media/:id/hidden', validate(templateIdRules), media.restore);
router.get('/templates/:id', validate(templateIdRules), templates.getTemplate);
router.get('/templates/:id/gif-download', validate(templateIdRules), templates.getGifDownload);
router.put('/templates/:id', uploadBaseImage, validate(templateIdRules, templateRules(true)), templates.updateTemplate);
router.delete('/templates/:id', validate(templateIdRules), templates.deleteTemplate);

// Family invitations
router.get('/invites', validate(inviteListRules), invites.listInvites);
router.post('/invites', validate(inviteCreateRules), invites.createInvite);
router.get('/invites/:id', validate(inviteIdRules), invites.getInvite);
router.put('/invites/:id', validate(inviteUpdateRules), invites.updateInvite);
router.delete('/invites/:id', validate(inviteIdRules), invites.deleteInvite);
router.post('/invites/:id/regenerate-card', validate(inviteIdRules), invites.regenerateCard);
router.patch('/invites/:id/lock', validate(inviteLockRules), invites.setLock);

// Dashboard and export
router.get('/dashboard', dashboard.getSummary);
router.get('/export.csv', dashboard.exportCsv);
router.get('/excel', excel.status);
router.post('/excel', excel.connect);
router.delete('/excel', excel.disconnect);

module.exports = router;
