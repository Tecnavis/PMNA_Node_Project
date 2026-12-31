const express = require('express');
const router = express.Router();
const jwt = require('../Middileware/jwt');
const c = require('../Controller/intake');

// Tecnavis Connect -> RSA (secret key in the x-intake-key header, no login)
router.post('/whatsapp', c.fromConnect);

// admin website (roles checked in Middileware/accessPolicy.js)
router.get('/', jwt, c.list);
router.get('/pending-count', jwt, c.pendingCount);
router.post('/paste', jwt, c.paste);
router.post('/test', jwt, c.test);
router.get('/rules', jwt, c.listRules);
router.post('/rules', jwt, c.createRule);
router.post('/rules/merge', jwt, c.mergeRules);
router.put('/rules/:id', jwt, c.updateRule);
router.delete('/rules/:id', jwt, c.deleteRule);
router.get('/settings', jwt, c.getSettings);
router.put('/settings', jwt, c.saveSettings);
router.get('/:id', jwt, c.getOne);
router.put('/:id', jwt, c.update);
router.post('/:id/book', jwt, c.book);
router.post('/:id/reject', jwt, c.reject);
router.post('/:id/reopen', jwt, c.reopen);
router.delete('/:id', jwt, c.remove);

module.exports = router;
