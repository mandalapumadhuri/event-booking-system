const express = require('express');
const { authenticate } = require('../middleware/auth');
const {
  confirmHoldBooking,
  cancelBooking,
  getMyBookingsAndHolds,
} = require('../services/bookings.service');
const { asyncHandler } = require('../utils/errors');

const router = express.Router();

router.use(authenticate);

router.post(
  '/confirm',
  asyncHandler(async (req, res) => {
    const { holdId, hold_id, idempotencyKey, idempotency_key } = req.body || {};
    const headerKey = req.headers['idempotency-key'];
    const resolvedKey = idempotencyKey ?? idempotency_key ?? headerKey;

    const { booking, idempotentReplay } = await confirmHoldBooking(req.user.id, {
      holdId: holdId ?? hold_id,
      idempotencyKey: resolvedKey,
    });

    res.status(idempotentReplay ? 200 : 201).json({
      booking,
      idempotentReplay,
    });
  })
);

router.get(
  '/mine',
  asyncHandler(async (req, res) => {
    const result = await getMyBookingsAndHolds(req.user.id);
    res.status(200).json(result);
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const booking = await cancelBooking(req.user.id, req.params.id);
    res.status(200).json({ booking });
  })
);

module.exports = router;
