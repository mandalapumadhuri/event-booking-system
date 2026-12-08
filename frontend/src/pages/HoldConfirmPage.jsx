import { useEffect, useState, useCallback, useRef } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { CheckCircle2, KeyRound, Trash2, AlertTriangle } from 'lucide-react';
import { apiFetch } from '../api/client';
import CountdownTimer from '../components/CountdownTimer';

export default function HoldConfirmPage() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [hold, setHold] = useState(null);
  const [booking, setBooking] = useState(null);
  const [idempotentReplay, setIdempotentReplay] = useState(false);
  const [loading, setLoading] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [error, setError] = useState('');

  // Stable idempotency key per hold confirmation attempt (reused safely on retries)
  const idempotencyKeyRef = useRef(
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`
  );

  const loadHold = useCallback(async () => {
    try {
      const data = await apiFetch(`/api/holds/${id}`);
      setHold(data.hold);
      setError('');
    } catch (err) {
      setError(err.message || 'Unable to load hold');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadHold();
  }, [loadHold]);

  async function handleConfirm() {
    setConfirming(true);
    setError('');
    try {
      const data = await apiFetch('/api/bookings/confirm', {
        method: 'POST',
        body: JSON.stringify({
          holdId: id,
          idempotencyKey: idempotencyKeyRef.current,
        }),
      });
      setBooking(data.booking);
      setIdempotentReplay(Boolean(data.idempotentReplay));
      await loadHold();
    } catch (err) {
      setError(err.message || 'Could not confirm booking');
      await loadHold();
    } finally {
      setConfirming(false);
    }
  }

  async function handleReleaseHold() {
    setReleasing(true);
    setError('');
    try {
      await apiFetch(`/api/holds/${id}`, { method: 'DELETE' });
      navigate('/events');
    } catch (err) {
      setError(err.message || 'Could not release hold');
      await loadHold();
    } finally {
      setReleasing(false);
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12">
        <div className="h-64 animate-pulse rounded-2xl bg-slate-200" />
      </div>
    );
  }

  if (!hold) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6">
          <p className="font-semibold text-rose-800">{error || 'Hold not found'}</p>
          <Link to="/events" className="mt-4 inline-block text-sm font-semibold text-brand-600">
            ← Browse Events
          </Link>
        </div>
      </div>
    );
  }

  const isActive = hold.status === 'active' && new Date(hold.expiresAt).getTime() > Date.now();

  return (
    <div className="mx-auto max-w-2xl px-4 py-10 sm:px-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Hold #{hold.id}
            </p>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">
              {hold.eventName || `Event #${hold.eventId}`}
            </h1>
          </div>
          {hold.status === 'active' ? (
            <CountdownTimer expiresAt={hold.expiresAt} onExpire={loadHold} />
          ) : (
            <span
              className={`rounded-full px-3 py-1 text-xs font-semibold uppercase ${
                hold.status === 'confirmed'
                  ? 'bg-emerald-100 text-emerald-700'
                  : 'bg-slate-100 text-slate-700'
              }`}
            >
              {hold.status}
            </span>
          )}
        </div>

        <div className="mt-6 grid grid-cols-2 gap-4 rounded-xl bg-slate-50 p-4 text-sm">
          <div>
            <p className="text-xs text-slate-500">Reserved Seats</p>
            <p className="text-lg font-bold text-slate-900">{hold.seatCount}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Hold Status</p>
            <p className="text-lg font-bold capitalize text-slate-900">{hold.status}</p>
          </div>
          {hold.location && (
            <div className="col-span-2">
              <p className="text-xs text-slate-500">Location</p>
              <p className="font-medium text-slate-800">{hold.location}</p>
            </div>
          )}
        </div>

        {error && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-700">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {booking ? (
          <div className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
            <div className="flex items-center gap-2 text-emerald-800">
              <CheckCircle2 className="h-5 w-5" />
              <h2 className="text-base font-bold">
                Booking Confirmed! {idempotentReplay ? '(Idempotent Replay)' : ''}
              </h2>
            </div>
            <p className="mt-2 text-sm text-emerald-900">
              Booking ID <span className="font-bold">#{booking.id}</span> for{' '}
              <span className="font-bold">{booking.seatCount}</span> seat(s) is confirmed.
            </p>
            <p className="mt-1 break-all text-xs text-emerald-700">
              Idempotency Key: <code>{booking.idempotencyKey}</code>
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Link
                to="/my-bookings"
                className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
              >
                Go to My Bookings
              </Link>
              <button
                type="button"
                onClick={handleConfirm}
                disabled={confirming}
                className="rounded-xl border border-emerald-300 bg-white px-4 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                Test Idempotent Retry
              </button>
            </div>
          </div>
        ) : isActive ? (
          <div className="mt-6 space-y-4">
            <div className="flex items-center gap-2 rounded-xl bg-indigo-50 px-3.5 py-2.5 text-xs text-indigo-800">
              <KeyRound className="h-4 w-4 shrink-0" />
              <span className="break-all">
                Idempotency Key: <code>{idempotencyKeyRef.current}</code>
              </span>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row">
              <button
                type="button"
                onClick={handleConfirm}
                disabled={confirming || releasing}
                className="flex-1 rounded-xl bg-brand-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:opacity-60"
              >
                {confirming ? 'Confirming Booking...' : 'Confirm Booking'}
              </button>
              <button
                type="button"
                onClick={handleReleaseHold}
                disabled={confirming || releasing}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 px-4 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-60"
              >
                <Trash2 className="h-4 w-4" />
                {releasing ? 'Releasing...' : 'Release Hold'}
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
            <p>
              This hold is <span className="font-semibold">{hold.status}</span> and can no longer be
              confirmed.
            </p>
            <div className="mt-3 flex gap-3">
              <Link
                to={`/events/${hold.eventId}`}
                className="rounded-lg bg-brand-600 px-4 py-2 text-xs font-semibold text-white"
              >
                Reserve Again
              </Link>
              <Link
                to="/my-bookings"
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
              >
                My Bookings
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
