import { useEffect, useState, useCallback } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Calendar, MapPin, User, RefreshCw, ShieldAlert } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';

export default function EventDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [event, setEvent] = useState(null);
  const [seatCount, setSeatCount] = useState(1);
  const [loading, setLoading] = useState(true);
  const [holding, setHolding] = useState(false);
  const [error, setError] = useState('');

  const loadEvent = useCallback(async () => {
    try {
      const data = await apiFetch(`/api/events/${id}`);
      setEvent(data.event);
      setError('');
    } catch (err) {
      setError(err.message || 'Unable to load event');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadEvent();
    const poll = setInterval(loadEvent, 10000);
    return () => clearInterval(poll);
  }, [loadEvent]);

  async function handleHoldSubmit(e) {
    e.preventDefault();
    if (!user) {
      navigate('/login', { state: { from: `/events/${id}` } });
      return;
    }

    setHolding(true);
    setError('');
    try {
      const data = await apiFetch('/api/holds', {
        method: 'POST',
        body: JSON.stringify({
          eventId: id,
          seatCount: Number(seatCount),
        }),
      });
      navigate(`/holds/${data.hold.id}`);
    } catch (err) {
      setError(err.message || 'Could not hold seats');
      await loadEvent();
    } finally {
      setHolding(false);
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
        <div className="h-80 animate-pulse rounded-2xl bg-slate-200" />
      </div>
    );
  }

  if (!event) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6">
          <p className="text-base font-semibold text-rose-800">{error || 'Event not found'}</p>
          <Link to="/events" className="mt-4 inline-block text-sm font-semibold text-brand-600">
            ← Back to Events
          </Link>
        </div>
      </div>
    );
  }

  const maxSeats = Math.max(1, event.availableSeats);

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <Link to="/events" className="text-sm font-medium text-slate-600 hover:text-slate-900">
        ← Back to all events
      </Link>

      <div className="mt-4 grid gap-6 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
              {event.category || 'General'}
            </span>
            <button
              type="button"
              onClick={loadEvent}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-800"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Live sync
            </button>
          </div>

          <h1 className="mt-3 text-2xl font-bold text-slate-900 sm:text-3xl">{event.name}</h1>
          <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-slate-600">
            {event.description || 'Limited-capacity event protected by PostgreSQL row locking.'}
          </p>

          <div className="mt-6 grid gap-3 border-t border-slate-100 pt-5 text-sm text-slate-700 sm:grid-cols-2">
            <div className="flex items-center gap-2.5">
              <Calendar className="h-4 w-4 text-brand-600" />
              <span>
                {event.eventDate
                  ? new Date(event.eventDate).toLocaleString()
                  : 'Date to be announced'}
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              <MapPin className="h-4 w-4 text-brand-600" />
              <span>{event.location || 'Location TBD'}</span>
            </div>
            <div className="flex items-center gap-2.5 sm:col-span-2">
              <User className="h-4 w-4 text-brand-600" />
              <span>Organised by {event.organiserName || 'Event Organiser'}</span>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-4">
            <div>
              <p className="text-xs text-slate-500">Total Capacity</p>
              <p className="text-xl font-bold text-slate-900">{event.capacity}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Available Now</p>
              <p className="text-xl font-bold text-emerald-700">{event.availableSeats}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Temp. Held</p>
              <p className="text-xl font-bold text-amber-700">{event.heldSeats}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Confirmed</p>
              <p className="text-xl font-bold text-indigo-700">{event.confirmedSeats}</p>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-bold text-slate-900">Reserve Seats</h2>
          <p className="mt-1 text-xs text-slate-500">
            Places a temporary hold so you have time to confirm without losing seats.
          </p>

          {error && (
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleHoldSubmit} className="mt-5 space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700">
                Number of Seats
              </label>
              <input
                type="number"
                min={1}
                max={maxSeats}
                required
                disabled={event.availableSeats <= 0}
                value={seatCount}
                onChange={(e) => setSeatCount(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100 disabled:bg-slate-100"
              />
              <p className="mt-1 text-xs text-slate-500">
                {event.availableSeats > 0
                  ? `You can hold 1 to ${event.availableSeats} seat(s).`
                  : 'All seats are currently held or booked.'}
              </p>
            </div>

            <button
              type="submit"
              disabled={holding || event.availableSeats <= 0}
              className="w-full rounded-xl bg-brand-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              {!user
                ? 'Log in to Hold Seats'
                : holding
                ? 'Locking Seats...'
                : event.availableSeats <= 0
                ? 'Sold Out'
                : `Hold ${seatCount} Seat${Number(seatCount) === 1 ? '' : 's'}`}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
