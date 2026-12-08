const express = require('express');
const { authenticate } = require('../middleware/auth');
const { createHold, getHoldById, cancelHold } = require('../services/holds.service');
const { asyncHandler } = require('../utils/errors');

const router = express.Router();

router.use(authenticate);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const { eventId, event_id, seatCount, seat_count } = req.body || {};
    const hold = await createHold(req.user.id, {
      eventId: eventId ?? event_id,
      seatCount: seatCount ?? seat_count,
    });
    res.status(201).json({ hold });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const hold = await getHoldById(req.user.id, req.params.id);
    res.status(200).json({ hold });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const hold = await cancelHold(req.user.id, req.params.id);
    res.status(200).json({ hold });
  })
);

module.exports = router;
