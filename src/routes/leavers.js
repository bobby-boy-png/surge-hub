// Security checks that people who left no longer have access to anything.
const router = require('express').Router();
const { requireRole } = require('../middleware');
const { listLeavers } = require('../services/exitService');

// GET /api/leavers
router.get('/', requireRole('security'), (req, res) => res.json(listLeavers()));

module.exports = router;
