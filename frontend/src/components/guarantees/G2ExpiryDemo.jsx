import { useState, useEffect, useCallback } from 'react';
import {
  Timer,
  Play,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  Clock,
  ShieldAlert,
} from 'lucide-react';
import { apiFetch } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import CountdownTimer from '../CountdownTimer';
import InlineAuthNotice from './InlineAuthNotice';

export default function G2ExpiryDemo({ selectedEvent, onRefreshEvent }) {
  const { user } = useAuth();
  const [hold, setHold] = useState(null);
  const [ttlSeconds, setTtlSeconds] = useState(12);
  const [seatCount, setSeatCount] = useState(2);
  const [creating, setCreating] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [confirmAttemptResult, setConfirmAttemptResult] = useState(null);
  const [beforeAvailable, setBeforeAvailable] = useState(null);
  const [afterExpiryEvent, setAfterExpiryEvent] = useState(null);
  const [error, setError] = useState('');
  const [remainingPct, setRemainingPct] = useState(100);

  useEffect(() => {
    if (!hold || hold.status !== 'active') {
      setRemainingPct(0);
      return;
    }
    const createdMs = new Date(hold.createdAt).getTime();
    const expiresMs = new Date(hold.expiresAt).getTime();
    const totalMs = Math.max(1000, expiresMs - createdMs);

    const updateBar = () => {
      const left = Math.max(0, expiresMs - Date.now());
      setRemainingPct(Math.round((left / totalMs) * 100));
    };
    updateBar();
    const id = setInterval(updateBar, 250);
    return () => clearInterval(id);
  }, [hold]);

  const handleHoldExpired = useCallback(async () => {
    if (!hold) return;
    setVerifying(true);
    try {
      // Trigger lazy expiration read on GET /api/holds/:id and re-read event inventory
      const [holdRes, eventRes] = await Promise.all([
        apiFetch(`/api/holds/${hold.id}`),
        onRefreshEvent(hold.eventId),
      ]);
      setHold(holdRes.hold);
      setAfterExpiryEvent(eventRes);
    } catch (err) {
      setError(err.message || 'Failed to verify hold expiration');
    } finally {
      setVerifying(false);
    }
  }, [hold, onRefreshEvent]);

  async function createShortDemoHold() {
    if (!selectedEvent || !user) return;
    setCreating(true);
    setError('');
    setConfirmAttemptResult(null);
    setAfterExpiryEvent(null);
    setBeforeAvailable(selectedEvent.availableSeats);

    try {
      const data = await apiFetch('/api/demo/short-hold', {
        method: 'POST',
        body: JSON.stringify({
          eventId: selectedEvent.id,
          seatCount: Number(seatCount),
          ttlSeconds: Number(ttlSeconds),
        }),
      });
      setHold(data.hold);
      await onRefreshEvent(selectedEvent.id);
    } catch (err) {
      setError(err.message || 'Could not create hold');
      await onRefreshEvent(selectedEvent.id);
    } finally {
      setCreating(false);
    }
  }

  async function createStandardHold() {
    if (!selectedEvent || !user) return;
    setCreating(true);
    setError('');
    setConfirmAttemptResult(null);
    setAfterExpiryEvent(null);
    setBeforeAvailable(selectedEvent.availableSeats);

    try {
      const data = await apiFetch('/api/holds', {
        method: 'POST',
        body: JSON.stringify({
          eventId: selectedEvent.id,
          seatCount: Number(seatCount),
        }),
      });
      setHold(data.hold);
      await onRefreshEvent(selectedEvent.id);
    } catch (err) {
      setError(err.message || 'Could not create standard hold');
      await onRefreshEvent(selectedEvent.id);
    } finally {
      setCreating(false);
    }
  }

  async function handleReleaseEarly() {
    if (!hold) return;
    setVerifying(true);
    setError('');
    try {
      const data = await apiFetch(`/api/holds/${hold.id}`, { method: 'DELETE' });
      setHold(data.hold);
      const ev = await onRefreshEvent(hold.eventId);
      setAfterExpiryEvent(ev);
    } catch (err) {
      setError(err.message || 'Could not release hold');
    } finally {
      setVerifying(false);
    }
  }

  async function testConfirmExpiredHold() {
    if (!hold) return;
    setVerifying(true);
    setConfirmAttemptResult(null);
    try {
      const key = crypto.randomUUID();
      await apiFetch('/api/bookings/confirm', {
        method: 'POST',
        body: JSON.stringify({ holdId: hold.id, idempotencyKey: key }),
      });
    } catch (err) {
      setConfirmAttemptResult({
        status: err.status || 409,
        code: err.code || 'HOLD_EXPIRED',
        message: err.message,
      });
    } finally {
      setVerifying(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Explanation */}
      <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-600 text-white">
            <Timer className="h-4 w-4" />
          </div>
          <div className="space-y-1.5 text-xs leading-relaxed text-slate-700">
            <p className="text-sm font-bold text-slate-900">
              How Self-Expiring Holds Free Stuck Inventory Automatically
            </p>
            <p>
              Every hold gets a server-assigned <code>expires_at</code> timestamp in PostgreSQL. Availability queries
              always filter <code>status = &apos;active&apos; AND expires_at &gt; NOW()</code>, so seats become available
              the instant the TTL lapses—even before the background sweeper updates the status column to{' '}
              <code>&apos;expired&apos;</code>.
            </p>
          </div>
        </div>
      </div>

      {!user && (
        <InlineAuthNotice description="Sign in to place a real timed hold in PostgreSQL, watch the countdown, and observe seats return automatically." />
      )}

      {selectedEvent ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Live Hold & Expiry Watch</h3>
              <p className="text-xs text-slate-500">
                Place a 12-second quick-expiry hold (<code>POST /api/demo/short-hold</code>) or standard 10-minute hold (
                <code>POST /api/holds</code>).
              </p>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Seats to Hold</label>
              <input
                type="number"
                min={1}
                max={Math.max(1, selectedEvent.availableSeats)}
                value={seatCount}
                onChange={(e) => setSeatCount(Math.max(1, Number(e.target.value) || 1))}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-brand-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Demo TTL (sec)</label>
              <select
                value={ttlSeconds}
                onChange={(e) => setTtlSeconds(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-brand-600 focus:outline-none"
              >
                <option value={8}>8 seconds</option>
                <option value={12}>12 seconds</option>
                <option value={20}>20 seconds</option>
              </select>
            </div>
            <div className="flex items-end">
              <button
                type="button"
                disabled={!user || creating || selectedEvent.availableSeats <= 0}
                onClick={createShortDemoHold}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-3 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-amber-700 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                <Play className="h-3.5 w-3.5" />
                {creating ? 'Locking...' : `Start ${ttlSeconds}s Hold`}
              </button>
            </div>
            <div className="flex items-end">
              <button
                type="button"
                disabled={!user || creating || selectedEvent.availableSeats <= 0}
                onClick={createStandardHold}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Clock className="h-3.5 w-3.5" />
                Standard 10m Hold
              </button>
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {hold && (
            <div
              className={`rounded-2xl border p-4 transition-colors ${
                hold.status === 'active'
                  ? 'border-amber-200 bg-amber-50/50'
                  : hold.status === 'expired'
                  ? 'border-emerald-200 bg-emerald-50/50'
                  : 'border-slate-200 bg-slate-50'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Hold #{hold.id} • {hold.seatCount} seat(s)
                  </span>
                  <h4 className="text-base font-bold text-slate-900">
                    Status:{' '}
                    <span
                      className={
                        hold.status === 'active'
                          ? 'text-amber-700'
                          : hold.status === 'expired'
                          ? 'text-rose-700'
                          : 'text-slate-700'
                      }
                    >
                      {hold.status.toUpperCase()}
                    </span>
                  </h4>
                </div>
                {hold.status === 'active' ? (
                  <CountdownTimer expiresAt={hold.expiresAt} onExpire={handleHoldExpired} />
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-3 py-1 text-xs font-semibold text-slate-700">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    Seats Released
                  </span>
                )}
              </div>

              {hold.status === 'active' && (
                <div className="mt-3">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-amber-100">
                    <div
                      className="h-full bg-amber-500 transition-all duration-200"
                      style={{ width: `${remainingPct}%` }}
                    />
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                    <span>
                      PostgreSQL is currently reserving <strong>{hold.seatCount}</strong> seat(s) in{' '}
                      <code>heldSeats</code>. Wait for countdown to hit <code>00:00</code> to watch auto-release.
                    </span>
                    <button
                      type="button"
                      disabled={verifying}
                      onClick={handleReleaseEarly}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Release Early
                    </button>
                  </div>
                </div>
              )}

              {hold.status === 'expired' && (
                <div className="mt-3 space-y-3">
                  <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-white px-3.5 py-2.5 text-xs text-emerald-800">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    <div>
                      <p className="font-bold">Hold expired & seats automatically restored!</p>
                      <p className="mt-0.5">
                        Available seats:{' '}
                        {beforeAvailable !== null ? `${beforeAvailable} → ` : ''}
                        {beforeAvailable !== null ? `${beforeAvailable - hold.seatCount} (held) → ` : ''}
                        <strong>{afterExpiryEvent?.availableSeats ?? selectedEvent.availableSeats}</strong> (restored).
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={verifying}
                      onClick={testConfirmExpiredHold}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                    >
                      <ShieldAlert className="h-3.5 w-3.5" />
                      Try Confirming Expired Hold (Expect 409)
                    </button>
                    <button
                      type="button"
                      onClick={() => onRefreshEvent(hold.eventId)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Re-sync Event
                    </button>
                  </div>

                  {confirmAttemptResult && (
                    <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                      <strong>HTTP {confirmAttemptResult.status} ({confirmAttemptResult.code}):</strong>{' '}
                      {confirmAttemptResult.message}
                    </div>
                  )}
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
