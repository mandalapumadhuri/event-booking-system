const { pool } = require('../db/pool');
const { AppError, parsePositiveIntId } = require('../utils/errors');

function formatEventRow(row) {
  return {
    id: String(row.id),
    organiserId: String(row.organiser_id),
    organiserName: row.organiser_name || null,
    name: row.name,
    description: row.description,
    eventDate: row.event_date,
    location: row.location,
    category: row.category || 'General',
    capacity: Number(row.capacity),
    heldSeats: Number(row.held_seats || 0),
    confirmedSeats: Number(row.confirmed_seats || 0),
    availableSeats: Number(row.available_seats ?? row.capacity),
    createdAt: row.created_at,
  };
}

const EVENT_AVAILABILITY_SELECT = `
  WITH active_holds_agg AS (
    SELECT event_id, COALESCE(SUM(seat_count), 0)::int AS held_seats
    FROM holds
    WHERE status = 'active' AND expires_at > NOW()
    GROUP BY event_id
  ),
  confirmed_bookings_agg AS (
    SELECT event_id, COALESCE(SUM(seat_count), 0)::int AS confirmed_seats
    FROM bookings
    WHERE status = 'confirmed'
    GROUP BY event_id
  )
  SELECT
    e.id,
    e.organiser_id,
    u.name AS organiser_name,
    e.name,
    e.description,
    e.event_date,
    e.location,
    e.category,
    e.capacity,
    e.created_at,
    COALESCE(h.held_seats, 0)::int AS held_seats,
    COALESCE(b.confirmed_seats, 0)::int AS confirmed_seats,
    (e.capacity - COALESCE(h.held_seats, 0) - COALESCE(b.confirmed_seats, 0))::int AS available_seats
  FROM events e
  JOIN users u ON u.id = e.organiser_id
  LEFT JOIN active_holds_agg h ON h.event_id = e.id
  LEFT JOIN confirmed_bookings_agg b ON b.event_id = e.id
`;

async function createEvent(organiserId, { name, description, eventDate, location, category, capacity }) {
  const cleanName = typeof name === 'string' ? name.trim() : '';
  const cleanDescription = typeof description === 'string' ? description.trim() : null;
  const cleanLocation = typeof location === 'string' ? location.trim() : null;
  const cleanCategory =
    typeof category === 'string' && category.trim() ? category.trim() : 'General';

  if (cleanName.length < 3 || cleanName.length > 150) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Event name must be between 3 and 150 characters');
  }

  const parsedCapacity = Number(capacity);
  if (!Number.isInteger(parsedCapacity) || parsedCapacity <= 0 || parsedCapacity > 1000000) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Capacity must be a positive integer between 1 and 1,000,000'
    );
  }

  let parsedDate = null;
  if (eventDate !== undefined && eventDate !== null && String(eventDate).trim() !== '') {
    const d = new Date(eventDate);
    if (Number.isNaN(d.getTime())) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid eventDate format');
    }
    parsedDate = d.toISOString();
  }

  if (cleanLocation && cleanLocation.length > 255) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Location cannot exceed 255 characters');
  }
  if (cleanCategory.length > 100) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Category cannot exceed 100 characters');
  }

  const insertRes = await pool.query(
    `INSERT INTO events (organiser_id, name, description, event_date, location, category, capacity)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id`,
    [organiserId, cleanName, cleanDescription, parsedDate, cleanLocation, cleanCategory, parsedCapacity]
  );

  return getEventById(insertRes.rows[0].id);
}

async function listEvents({ search, category, organiserId } = {}) {
  const conditions = [];
  const params = [];

  if (organiserId) {
    params.push(organiserId);
    conditions.push(`e.organiser_id = $${params.length}`);
  }

  if (typeof category === 'string' && category.trim() && category.trim().toLowerCase() !== 'all') {
    params.push(category.trim());
    conditions.push(`LOWER(COALESCE(e.category, 'General')) = LOWER($${params.length})`);
  }

  if (typeof search === 'string' && search.trim()) {
    params.push(`%${search.trim()}%`);
    const idx = params.length;
    conditions.push(
      `(e.name ILIKE $${idx} OR COALESCE(e.description, '') ILIKE $${idx} OR COALESCE(e.location, '') ILIKE $${idx})`
    );
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const query = `${EVENT_AVAILABILITY_SELECT} ${whereClause} ORDER BY COALESCE(e.event_date, e.created_at) ASC, e.id DESC`;

  const result = await pool.query(query, params);
  return result.rows.map(formatEventRow);
}

async function getEventById(rawId) {
  const eventId = parsePositiveIntId(rawId, 'eventId');
  const query = `${EVENT_AVAILABILITY_SELECT} WHERE e.id = $1`;
  const result = await pool.query(query, [eventId]);

  if (result.rows.length === 0) {
    throw new AppError(404, 'EVENT_NOT_FOUND', 'Event not found');
  }

  return formatEventRow(result.rows[0]);
}

module.exports = {
  createEvent,
  listEvents,
  getEventById,
};
