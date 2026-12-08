import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { RefreshCw, Ticket, Clock, XCircle } from 'lucide-react';
import { apiFetch } from '../api/client';
import CountdownTimer from '../components/CountdownTimer';

export default function MyBookingsPage() {
  const [holds, setHolds] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  const loadMyBookings = useCallback(async () => {
    try {
      const data = await apiFetch('/api/my-bookings');
      setHolds(data.holds || []);
      setBookings(data.bookings || []);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Failed to load bookings' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMyBookings();
  }, [loadMyBookings]);

  async function handleCancelHold(holdId) {
    setBusyId(`hold-${holdId}`);
    setFeedback({ type: '', text: '' });
    try {
      await apiFetch(`/api/holds/${holdId}`, { method: 'DELETE' });
      setFeedback({ type: 'success', text: `Hold #${holdId} released back to inventory.` });
      await loadMyBookings();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Failed to cancel hold' });
      await loadMyBookings();
    } finally {
      setBusyId(null);
    }
  }

  async function handleCancelBooking(bookingId) {
    setBusyId(`booking-${bookingId}`);
    setFeedback({ type: '', text: '' });
    try {
      await apiFetch(`/api/bookings/${bookingId}`, { method: 'DELETE' });
      setFeedback({
        type: 'success',
        text: `Booking #${bookingId} cancelled and seats restored to inventory.`,
      });
      await loadMyBookings();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Failed to cancel booking' });
    } finally {
      setBusyId(null);
    }
  }

  const activeHolds = holds.filter(
    (h) => h.status === 'active' && new Date(h.expiresAt).getTime() > Date.now()
  );
  const pastHolds = holds.filter((h) => h.status === 'expired' || h.status === 'cancelled');
  const confirmedBookings = bookings.filter((b) => b.status === 'confirmed');
  const cancelledBookings = bookings.filter((b) => b.status === 'cancelled');

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">My Bookings & Holds</h1>
          <p className="mt-1 text-sm text-slate-600">
            Confirm active holds before expiration or cancel bookings to release seats.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setLoading(true);
            loadMyBookings();
          }}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {feedback.text && (
        <div
          className={`mt-5 rounded-xl border px-4 py-3 text-sm ${
            feedback.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-700'
              : 'border-emerald-200 bg-emerald-50 text-emerald-700'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {loading ? (
        <div className="mt-8 space-y-4">
          {[1, 2].map((n) => (
            <div key={n} className="h-28 animate-pulse rounded-2xl bg-slate-200" />
          ))}
        </div>
      ) : (
        <div className="mt-8 space-y-10">
          {/* Active Holds */}
          <section>
            <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <Clock className="h-5 w-5 text-amber-600" />
              Active Seat Holds ({activeHolds.length})
            </h2>
            {activeHolds.length === 0 ? (
              <p className="mt-2 text-sm text-slate-500">No active holds right now.</p>
            ) : (
              <div className="mt-3 grid gap-4 md:grid-cols-2">
                {activeHolds.map((hold) => (
                  <div
                    key={hold.id}
                    className="rounded-2xl border border-amber-200 bg-white p-5 shadow-sm"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-slate-400">Hold #{hold.id}</p>
                        <h3 className="text-base font-bold text-slate-900">{hold.eventName}</h3>
                        <p className="mt-1 text-sm text-slate-600">
                          {hold.seatCount} seat(s) • {hold.location || 'Venue TBD'}
                        </p>
                      </div>
                      <CountdownTimer expiresAt={hold.expiresAt} onExpire={loadMyBookings} />
                    </div>
                    <div className="mt-4 flex gap-2">
                      <Link
                        to={`/holds/${hold.id}`}
                        className="flex-1 rounded-xl bg-brand-600 px-3 py-2 text-center text-xs font-semibold text-white hover:bg-brand-700"
                      >
                        Confirm Booking
                      </Link>
                      <button
                        type="button"
                        disabled={busyId === `hold-${hold.id}`}
                        onClick={() => handleCancelHold(hold.id)}
                        className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                      >
                        {busyId === `hold-${hold.id}` ? 'Releasing...' : 'Release'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Confirmed Bookings */}
          <section>
            <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <Ticket className="h-5 w-5 text-emerald-600" />
              Confirmed Bookings ({confirmedBookings.length})
            </h2>
            {confirmedBookings.length === 0 ? (
              <div className="mt-3 rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
                <p className="text-sm text-slate-600">You have no confirmed bookings yet.</p>
                <Link
                  to="/events"
                  className="mt-3 inline-block text-sm font-semibold text-brand-600"
                >
                  Browse available events →
                </Link>
              </div>
            ) : (
              <div className="mt-3 space-y-3">
                {confirmedBookings.map((b) => (
                  <div
                    key={b.id}
                    className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                          confirmed
                        </span>
                        <span className="text-xs font-medium text-slate-500">
                          Booking #{b.id} • Hold #{b.holdId}
                        </span>
                      </div>
                      <h3 className="mt-1.5 text-base font-bold text-slate-900">{b.eventName}</h3>
                      <p className="mt-0.5 text-sm text-slate-600">
                        <span className="font-semibold">{b.seatCount}</span> seat(s) •{' '}
                        {b.location || 'Venue TBD'} •{' '}
                        {b.eventDate ? new Date(b.eventDate).toLocaleString() : 'Date TBD'}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busyId === `booking-${b.id}`}
                      onClick={() => handleCancelBooking(b.id)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                    >
                      <XCircle className="h-4 w-4" />
                      {busyId === `booking-${b.id}` ? 'Cancelling...' : 'Cancel Booking'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Cancelled & Expired History */}
          {(cancelledBookings.length > 0 || pastHolds.length > 0) && (
            <section>
              <h2 className="text-lg font-bold text-slate-900">Cancelled & Expired History</h2>
              <div className="mt-3 space-y-2.5">
                {cancelledBookings.map((b) => (
                  <div
                    key={`cb-${b.id}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm"
                  >
                    <div>
                      <span className="font-semibold text-slate-800">{b.eventName}</span>{' '}
                      <span className="text-slate-500">
                        — Booking #{b.id} ({b.seatCount} seat(s))
                      </span>
                    </div>
                    <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-700">
                      booking cancelled
                    </span>
                  </div>
                ))}
                {pastHolds.map((h) => (
                  <div
                    key={`ph-${h.id}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm"
                  >
                    <div>
                      <span className="font-semibold text-slate-800">{h.eventName}</span>{' '}
                      <span className="text-slate-500">
                        — Hold #{h.id} ({h.seatCount} seat(s))
                      </span>
                    </div>
                    <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                      hold {h.status}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
