const express = require('express');
const { authenticate, requireRole } = require('../middleware/auth');
const { createEvent, listEvents, getEventById } = require('../services/events.service');
const { asyncHandler } = require('../utils/errors');

const router = express.Router();

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { search, category } = req.query;
    const events = await listEvents({ search, category });
    res.status(200).json({ events });
  })
);

router.get(
  '/mine',
  authenticate,
  requireRole('organiser'),
  asyncHandler(async (req, res) => {
    const events = await listEvents({ organiserId: req.user.id });
    res.status(200).json({ events });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const event = await getEventById(req.params.id);
    res.status(200).json({ event });
  })
);

router.post(
  '/',
  authenticate,
  requireRole('organiser'),
  asyncHandler(async (req, res) => {
    const { name, description, eventDate, event_date, location, category, capacity } = req.body || {};
    const event = await createEvent(req.user.id, {
      name,
      description,
      eventDate: eventDate ?? event_date,
      location,
      category,
      capacity,
    });
    res.status(201).json({ event });
  })
);

module.exports = router;
