import { useState } from 'react';
import {
  Repeat,
  KeyRound,
  CheckCircle2,
  XCircle,
  Play,
  Zap,
  Trash2,
  RefreshCw,
  Loader2,
} from 'lucide-react';
import { apiFetch } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import InlineAuthNotice from './InlineAuthNotice';

function makeUuid() {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function G3IdempotencyDemo({ selectedEvent, onRefreshEvent }) {
  const { user } = useAuth();
  const [hold, setHold] = useState(null);
  const [idempotencyKey, setIdempotencyKey] = useState(makeUuid);
  const [attempts, setAttempts] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [cleanedUp, setCleanedUp] = useState(false);

  const confirmedBookingId = attempts.find((a) => a.ok && a.bookingId)?.bookingId || null;

  async function createDemoHold() {
    if (!selectedEvent || !user) return;
    setBusy(true);
    setError('');
    setAttempts([]);
    setCleanedUp(false);
    setIdempotencyKey(makeUuid());

    try {
      const data = await apiFetch('/api/holds', {
        method: 'POST',
        body: JSON.stringify({ eventId: selectedEvent.id, seatCount: 1 }),
      });
      setHold(data.hold);
      await onRefreshEvent(selectedEvent.id);
    } catch (err) {
      setError(err.message || 'Could not create temporary hold');
    } finally {
      setBusy(false);
    }
  }

  async function sendConfirmOnce(overrideKey = null) {
    if (!hold || !user) return;
    setBusy(true);
    setError('');
    const keyToUse = overrideKey || idempotencyKey;
    const reqIndex = attempts.length + 1;
    const started = performance.now();

    try {
      const data = await apiFetch('/api/bookings/confirm', {
        method: 'POST',
        body: JSON.stringify({ holdId: hold.id, idempotencyKey: keyToUse }),
      });
      setAttempts((prev) => [
        ...prev,
        {
          attempt: reqIndex,
          ok: true,
          status: data.idempotentReplay ? 200 : 201,
          idempotentReplay: Boolean(data.idempotentReplay),
          bookingId: data.booking.id,
          keyUsed: keyToUse,
          durationMs: Math.round(performance.now() - started),
        },
      ]);
      await onRefreshEvent(hold.eventId);
    } catch (err) {
      setAttempts((prev) => [
        ...prev,
        {
          attempt: reqIndex,
          ok: false,
          status: err.status || 409,
          code: err.code || 'ERROR',
          message: err.message,
          keyUsed: keyToUse,
          durationMs: Math.round(performance.now() - started),
        },
      ]);
    } finally {
      setBusy(false);
    }
  }

  async function sendRetryBurst() {
    if (!hold || !user) return;
    setBusy(true);
    setError('');
    const baseIdx = attempts.length;

    const calls = [1, 2, 3].map((offset) => {
      const started = performance.now();
      return apiFetch('/api/bookings/confirm', {
        method: 'POST',
        body: JSON.stringify({ holdId: hold.id, idempotencyKey }),
      })
        .then((data) => ({
          attempt: baseIdx + offset,
          ok: true,
          status: data.idempotentReplay ? 200 : 201,
          idempotentReplay: Boolean(data.idempotentReplay),
          bookingId: data.booking.id,
          keyUsed: idempotencyKey,
          durationMs: Math.round(performance.now() - started),
        }))
        .catch((err) => ({
          attempt: baseIdx + offset,
          ok: false,
          status: err.status || 409,
          code: err.code || 'ERROR',
          message: err.message,
          keyUsed: idempotencyKey,
          durationMs: Math.round(performance.now() - started),
        }));
    });

    const settled = await Promise.all(calls);
    setAttempts((prev) => [...prev, ...settled]);
    await onRefreshEvent(hold.eventId);
    setBusy(false);
  }

  async function cleanupDemoBooking() {
    if (!confirmedBookingId) return;
    setBusy(true);
    try {
      await apiFetch(`/api/bookings/${confirmedBookingId}`, { method: 'DELETE' });
      setCleanedUp(true);
      await onRefreshEvent(hold.eventId);
    } catch (err) {
      setError(err.message || 'Could not cancel demo booking');
    } finally {
      setBusy(false);
    }
  }

  const uniqueBookingIds = Array.from(
    new Set(attempts.filter((a) => a.ok && a.bookingId).map((a) => a.bookingId))
  );

  return (
    <div className="space-y-5">
      {/* Explanation */}
      <div className="rounded-2xl border border-indigo-100 bg-indigo-50/70 p-4">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-white">
            <Repeat className="h-4 w-4" />
          </div>
          <div className="space-y-1.5 text-xs leading-relaxed text-slate-700">
            <p className="text-sm font-bold text-slate-900">
              How Idempotency Keys Guarantee Exactly-Once Booking Creation
            </p>
            <p>
              <code>bookings</code> enforces{' '}
              <code>UNIQUE (user_id, idempotency_key)</code> and <code>UNIQUE (hold_id)</code> inside PostgreSQL.
              The first <code>POST /api/bookings/confirm</code> creates the booking (<code>201 Created</code>). Every
              subsequent retry with the same key returns the exact same booking (<code>200 OK</code>,{' '}
              <code>idempotentReplay: true</code>).
            </p>
          </div>
        </div>
      </div>

      {!user && (
        <InlineAuthNotice description="Sign in to create a real hold and fire repeated confirmation requests with the same idempotency key." />
      )}

      {selectedEvent ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-4">
          {/* Step 1: Create Hold */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-3.5">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Step 1 • Prepare Hold</p>
              <p className="text-sm font-semibold text-slate-900">
                {hold
                  ? `Active Hold #${hold.id} (${hold.seatCount} seat on ${selectedEvent.name})`
                  : `Reserve 1 temporary seat on ${selectedEvent.name}`}
              </p>
            </div>
            <button
              type="button"
              disabled={!user || busy || selectedEvent.availableSeats <= 0}
              onClick={createDemoHold}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-brand-600 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busy && !hold ? 'animate-spin' : ''}`} />
              {hold ? 'Start Fresh Hold' : 'Create 1-Seat Hold'}
            </button>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
              {error}
            </div>
          )}

          {/* Step 2: Idempotency Key & Confirm Actions */}
          {hold && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3.5 py-2.5 text-xs text-indigo-900">
                <div className="flex items-center gap-2 break-all">
                  <KeyRound className="h-4 w-4 shrink-0 text-brand-600" />
                  <span>
                    Idempotency Key: <code className="font-semibold">{idempotencyKey}</code>
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  disabled={busy || cleanedUp}
                  onClick={() => sendConfirmOnce()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:opacity-50"
                >
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                  {attempts.some((a) => a.ok) ? 'Retry Confirm (Same Key)' : 'Send Confirm (1st Attempt)'}
                </button>

                <button
                  type="button"
                  disabled={busy || cleanedUp}
                  onClick={sendRetryBurst}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2.5 text-xs font-semibold text-indigo-800 transition hover:bg-indigo-100 disabled:opacity-50"
                >
                  <Zap className="h-3.5 w-3.5" />
                  Fire 3x Concurrent Retries
                </button>

                {confirmedBookingId && !cleanedUp && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => sendConfirmOnce(makeUuid())}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
                  >
                    Test New Key on Confirmed Hold (Expect 409)
                  </button>
                )}

                {confirmedBookingId && !cleanedUp && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={cleanupDemoBooking}
                    className="ml-auto inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Cancel Demo Booking
                  </button>
                )}
              </div>

              {cleanedUp && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800">
                  Demo booking #{confirmedBookingId} cancelled and seat returned to inventory.
                </div>
              )}

              {uniqueBookingIds.length === 1 && attempts.filter((a) => a.ok).length > 1 && (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  <span>
                    Verified across {attempts.filter((a) => a.ok).length} requests: strictly 1 booking created
                    (Booking #{uniqueBookingIds[0]})!
                  </span>
                </div>
              )}

              {attempts.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Confirmation Request Log
                  </p>
                  <div className="space-y-2">
                    {attempts.map((item) => (
                      <div
                        key={item.attempt}
                        className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                          item.ok
                            ? 'border-emerald-200 bg-emerald-50/60 text-emerald-900'
                            : 'border-rose-200 bg-rose-50/60 text-rose-900'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          {item.ok ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                          ) : (
                            <XCircle className="h-4 w-4 text-rose-600" />
                          )}
                          <div>
                            <span className="font-bold">Attempt #{item.attempt}:</span>{' '}
                            {item.ok ? (
                              <>
                                HTTP {item.status} • Booking <strong>#{item.bookingId}</strong> •{' '}
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                    item.idempotentReplay
                                      ? 'bg-indigo-100 text-indigo-800'
                                      : 'bg-emerald-200 text-emerald-900'
                                  }`}
                                >
                                  idempotentReplay: {String(item.idempotentReplay)}
                                </span>
                              </>
                            ) : (
                              <>
                                HTTP {item.status} ({item.code}) — {item.message}
                              </>
                            )}
                          </div>
                        </div>
                        <span className="font-mono text-[10px] opacity-75">{item.durationMs}ms</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
          No events found in PostgreSQL yet.
        </div>
      )}
    </div>
  );
}
