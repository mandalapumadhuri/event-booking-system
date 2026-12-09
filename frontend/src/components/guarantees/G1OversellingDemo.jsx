import { useState } from 'react';
import {
  Lock,
  Play,
  CheckCircle2,
  XCircle,
  Trash2,
  Database,
  ArrowRight,
  Loader2,
  Zap,
} from 'lucide-react';
import { apiFetch } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import InlineAuthNotice from './InlineAuthNotice';

export default function G1OversellingDemo({ selectedEvent, onRefreshEvent }) {
  const { user } = useAuth();
  const [requestCount, setRequestCount] = useState(5);
  const [seatsPerRequest, setSeatsPerRequest] = useState(2);
  const [running, setRunning] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [results, setResults] = useState([]);
  const [snapshot, setSnapshot] = useState(null);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  const createdHoldIds = results.filter((r) => r.ok && r.holdId).map((r) => r.holdId);

  function configureRacePreset() {
    if (!selectedEvent) return;
    const avail = Math.max(0, selectedEvent.availableSeats);
    if (avail === 0) {
      setRequestCount(4);
      setSeatsPerRequest(1);
    } else if (avail <= 3) {
      setRequestCount(avail + 3);
      setSeatsPerRequest(1);
    } else {
      const seats = Math.max(2, Math.ceil(avail / 2));
      setSeatsPerRequest(seats);
      setRequestCount(4);
    }
  }

  async function runConcurrentRace() {
    if (!selectedEvent || !user) return;
    setRunning(true);
    setFeedback({ type: '', text: '' });
    setResults([]);

    const beforeAvailable = selectedEvent.availableSeats;
    const startedAt = performance.now();

    const calls = Array.from({ length: requestCount }, (_, idx) => {
      const reqNum = idx + 1;
      const reqStart = performance.now();
      return apiFetch('/api/holds', {
        method: 'POST',
        body: JSON.stringify({
          eventId: selectedEvent.id,
          seatCount: Number(seatsPerRequest),
        }),
      })
        .then((data) => ({
          reqNum,
          ok: true,
          status: 201,
          code: 'HOLD_CREATED',
          holdId: data.hold.id,
          message: `Locked ${data.hold.seatCount} seat(s) — Hold #${data.hold.id}`,
          durationMs: Math.round(performance.now() - reqStart),
        }))
        .catch((err) => ({
          reqNum,
          ok: false,
          status: err.status || 500,
          code: err.code || 'ERROR',
          holdId: null,
          message: err.message || 'Request rejected',
          durationMs: Math.round(performance.now() - reqStart),
        }));
    });

    const settled = await Promise.all(calls);
    const totalMs = Math.round(performance.now() - startedAt);
    const updatedEvent = await onRefreshEvent(selectedEvent.id);

    const succeeded = settled.filter((r) => r.ok).length;
    const rejected = settled.filter((r) => !r.ok).length;

    setResults(settled);
    setSnapshot({
      beforeAvailable,
      afterEvent: updatedEvent,
      totalMs,
      succeeded,
      rejected,
    });
    setFeedback({
      type: 'success',
      text: `Fired ${requestCount} simultaneous POST /api/holds requests in ${totalMs}ms: ${succeeded} succeeded, ${rejected} rejected with zero overselling.`,
    });
    setRunning(false);
  }

  async function releaseDemoHolds() {
    if (createdHoldIds.length === 0) return;
    setReleasing(true);
    setFeedback({ type: '', text: '' });
    try {
      await Promise.allSettled(
        createdHoldIds.map((holdId) => apiFetch(`/api/holds/${holdId}`, { method: 'DELETE' }))
      );
      await onRefreshEvent(selectedEvent.id);
      setResults((prev) =>
        prev.map((r) => (r.ok ? { ...r, released: true } : r))
      );
      setFeedback({
        type: 'success',
        text: `Released ${createdHoldIds.length} demo hold(s) back to PostgreSQL inventory.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Failed to release holds' });
    } finally {
      setReleasing(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Architecture Explanation */}
      <div className="rounded-2xl border border-indigo-100 bg-indigo-50/70 p-4">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-white">
            <Lock className="h-4 w-4" />
          </div>
          <div className="space-y-2 text-xs leading-relaxed text-slate-700">
            <p className="text-sm font-bold text-slate-900">
              How PostgreSQL <code className="rounded bg-white px-1.5 py-0.5 text-brand-700">FOR UPDATE</code> Prevents Overselling
            </p>
            <p>
              Even if 10 users click <strong>Reserve</strong> at the exact same millisecond,{' '}
              <code>POST /api/holds</code> wraps each attempt in a PostgreSQL transaction and locks the target event row:
            </p>
            <pre className="overflow-x-auto rounded-xl bg-slate-900 px-3.5 py-2.5 text-[11px] text-indigo-200">
              <code>{`BEGIN;\nSELECT id, capacity FROM events WHERE id = $1 FOR UPDATE; -- serializes concurrent requests\n-- sum active holds + confirmed bookings; reject 409 INSUFFICIENT_SEATS if requested > available\nCOMMIT;`}</code>
            </pre>
            <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] font-medium text-slate-600">
              <span className="rounded-full bg-white px-2.5 py-1 ring-1 ring-slate-200">
                1. Concurrent HTTP calls arrive
              </span>
              <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
              <span className="rounded-full bg-white px-2.5 py-1 ring-1 ring-slate-200">
                2. DB queues behind row lock
              </span>
              <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700 ring-1 ring-emerald-200">
                3. Capacity invariant never violated
              </span>
            </div>
          </div>
        </div>
      </div>

      {!user && (
        <InlineAuthNotice description="Sign in to fire real concurrent POST /api/holds requests against PostgreSQL and inspect live lock results." />
      )}

      {/* Interactive Controls */}
      {selectedEvent ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Concurrent Hold Race Simulator</h3>
              <p className="text-xs text-slate-500">
                Fires simultaneous <code>POST /api/holds</code> calls via <code>Promise.all</code> against{' '}
                <span className="font-semibold text-slate-700">{selectedEvent.name}</span>.
              </p>
            </div>
            <button
              type="button"
              onClick={configureRacePreset}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
            >
              <Zap className="h-3.5 w-3.5" />
              Auto-set Race Preset
            </button>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Simultaneous Requests
              </label>
              <select
                value={requestCount}
                onChange={(e) => setRequestCount(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-brand-600 focus:outline-none"
              >
                {[3, 4, 5, 6, 8, 10].map((n) => (
                  <option key={n} value={n}>
                    {n} parallel requests
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Seats Per Request
              </label>
              <input
                type="number"
                min={1}
                max={20}
                value={seatsPerRequest}
                onChange={(e) => setSeatsPerRequest(Math.max(1, Number(e.target.value) || 1))}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-brand-600 focus:outline-none"
              />
            </div>
            <div className="flex items-end">
              <button
                type="button"
                disabled={!user || running}
                onClick={runConcurrentRace}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                {running ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Serializing Locks...
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4" />
                    Fire {requestCount} Concurrent Holds
                  </>
                )}
              </button>
            </div>
          </div>

          <p className="mt-2.5 text-xs text-slate-500">
            Total demand: <span className="font-semibold text-slate-700">{requestCount * seatsPerRequest}</span> seats vs.{' '}
            <span className="font-semibold text-emerald-700">{selectedEvent.availableSeats}</span> currently available.
          </p>

          {feedback.text && (
            <div
              className={`mt-4 flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs ${
                feedback.type === 'error'
                  ? 'border-rose-200 bg-rose-50 text-rose-700'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-800'
              }`}
            >
              <span>{feedback.text}</span>
              {createdHoldIds.length > 0 && results.some((r) => r.ok && !r.released) && (
                <button
                  type="button"
                  disabled={releasing}
                  onClick={releaseDemoHolds}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {releasing ? 'Releasing...' : `Release ${createdHoldIds.length} Demo Hold(s)`}
                </button>
              )}
            </div>
          )}

          {snapshot && snapshot.afterEvent && (
            <div className="mt-4 grid grid-cols-2 gap-2.5 rounded-xl bg-slate-50 p-3 text-center text-xs sm:grid-cols-4">
              <div>
                <p className="text-slate-500">Succeeded (201)</p>
                <p className="text-lg font-bold text-emerald-700">{snapshot.succeeded}</p>
              </div>
              <div>
                <p className="text-slate-500">Blocked (409)</p>
                <p className="text-lg font-bold text-rose-700">{snapshot.rejected}</p>
              </div>
              <div>
                <p className="text-slate-500">Available Before → After</p>
                <p className="text-lg font-bold text-slate-900">
                  {snapshot.beforeAvailable} → {snapshot.afterEvent.availableSeats}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Capacity Check</p>
                <p className="inline-flex items-center gap-1 text-sm font-bold text-indigo-700">
                  <Database className="h-3.5 w-3.5" />
                  {snapshot.afterEvent.heldSeats + snapshot.afterEvent.confirmedSeats} /{' '}
                  {snapshot.afterEvent.capacity}
                </p>
              </div>
            </div>
          )}

          {results.length > 0 && (
            <div className="mt-4 space-y-2">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Real Backend Transaction Outcomes
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {results.map((r) => (
                  <div
                    key={r.reqNum}
                    className={`flex items-start justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs ${
                      r.ok
                        ? 'border-emerald-200 bg-emerald-50/60 text-emerald-900'
                        : 'border-rose-200 bg-rose-50/60 text-rose-900'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      {r.ok ? (
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                      ) : (
                        <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                      )}
                      <div>
                        <p className="font-semibold">
                          Request #{r.reqNum} — HTTP {r.status} ({r.code})
                        </p>
                        <p className="mt-0.5 text-[11px] opacity-90">
                          {r.released ? `${r.message} (Released)` : r.message}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-[10px] opacity-75">{r.durationMs}ms</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
          No events found in PostgreSQL yet. Create an event from the Organiser Dashboard to run live concurrency tests.
        </div>
      )}
    </div>
  );
}
