import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Scale, RefreshCw, CheckCircle2, ArrowRight, Database } from 'lucide-react';
import { apiFetch } from '../../api/client';
import { useAuth } from '../../context/AuthContext';

export default function G5ReconciliationDemo({ selectedEvent, onRefreshEvent }) {
  const { user } = useAuth();
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState(() => new Date().toLocaleTimeString());
  const [mutating, setMutating] = useState(false);
  const [demoHoldId, setDemoHoldId] = useState(null);
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    setLastSyncedAt(new Date().toLocaleTimeString());
  }, [selectedEvent]);

  async function handleSync() {
    if (!selectedEvent) return;
    setSyncing(true);
    await onRefreshEvent(selectedEvent.id);
    setLastSyncedAt(new Date().toLocaleTimeString());
    setSyncing(false);
  }

  async function quickHoldToggle() {
    if (!selectedEvent || !user) return;
    setMutating(true);
    setFeedback('');
    try {
      if (demoHoldId) {
        const releasedId = demoHoldId;
        try {
          await apiFetch(`/api/holds/${releasedId}`, { method: 'DELETE' });
          setFeedback(`Released Hold #${releasedId} — watch active_holds decrease and available increase.`);
        } finally {
          setDemoHoldId(null);
        }
      } else {
        const res = await apiFetch('/api/holds', {
          method: 'POST',
          body: JSON.stringify({ eventId: selectedEvent.id, seatCount: 1 }),
        });
        setDemoHoldId(res.hold.id);
        setFeedback(`Placed Hold #${res.hold.id} (1 seat) — watch active_holds increase and available decrease.`);
      }
      await onRefreshEvent(selectedEvent.id);
      setLastSyncedAt(new Date().toLocaleTimeString());
    } catch (err) {
      setFeedback(err.message || 'Operation failed');
    } finally {
      setMutating(false);
    }
  }

  if (!selectedEvent) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
        No events found in PostgreSQL yet.
      </div>
    );
  }

  const capacity = selectedEvent.capacity || 0;
  const activeHolds = selectedEvent.heldSeats || 0;
  const confirmedBookings = selectedEvent.confirmedSeats || 0;
  const available = selectedEvent.availableSeats ?? 0;

  const computedAvailable = capacity - activeHolds - confirmedBookings;
  const isReconciled = computedAvailable === available && available >= 0;

  const safeCap = Math.max(1, capacity);
  const confirmedPct = Math.min(100, (confirmedBookings / safeCap) * 100);
  const heldPct = Math.min(100 - confirmedPct, (activeHolds / safeCap) * 100);
  const availablePct = Math.max(0, 100 - confirmedPct - heldPct);

  return (
    <div className="space-y-5">
      {/* Explanation */}
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
            <Scale className="h-4 w-4" />
          </div>
          <div className="space-y-1.5 text-xs leading-relaxed text-slate-700">
            <p className="text-sm font-bold text-slate-900">
              Live PostgreSQL Inventory Reconciliation
            </p>
            <p>
              Seat counts are never stored as mutable counters that can drift. Every read runs two pre-aggregated CTEs
              (<code>active_holds_agg</code> and <code>confirmed_bookings_agg</code>) and derives availability
              atomically:
            </p>
            <p className="inline-block rounded-lg bg-white px-3 py-1.5 font-mono text-xs font-bold text-slate-900 ring-1 ring-emerald-200">
              available = capacity - active_holds - confirmed_bookings
            </p>
          </div>
        </div>
      </div>

      {/* Live Reconciliation Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Live GET /api/events/{selectedEvent.id}
            </p>
            <h3 className="text-base font-bold text-slate-900">{selectedEvent.name}</h3>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-slate-500">Synced {lastSyncedAt}</span>
            <button
              type="button"
              disabled={syncing}
              onClick={handleSync}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              Re-sync
            </button>
          </div>
        </div>

        {/* Formula Visualization */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-7 sm:items-center">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-center sm:col-span-1">
            <p className="text-[11px] font-medium text-slate-500">capacity</p>
            <p className="mt-1 text-2xl font-extrabold text-slate-900">{capacity}</p>
          </div>
          <div className="hidden text-center text-xl font-bold text-slate-400 sm:block">−</div>
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-center sm:col-span-1">
            <p className="text-[11px] font-medium text-amber-800">active_holds</p>
            <p className="mt-1 text-2xl font-extrabold text-amber-700">{activeHolds}</p>
          </div>
          <div className="hidden text-center text-xl font-bold text-slate-400 sm:block">−</div>
          <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-center sm:col-span-1">
            <p className="text-[11px] font-medium text-indigo-800">confirmed</p>
            <p className="mt-1 text-2xl font-extrabold text-indigo-700">{confirmedBookings}</p>
          </div>
          <div className="hidden text-center text-xl font-bold text-slate-400 sm:block">=</div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-center sm:col-span-1">
            <p className="text-[11px] font-medium text-emerald-800">available</p>
            <p className="mt-1 text-2xl font-extrabold text-emerald-700">{available}</p>
          </div>
        </div>

        {/* Stacked Seat Bar */}
        <div>
          <div className="mb-1.5 flex justify-between text-[11px] font-medium text-slate-600">
            <span>Seat Distribution ({capacity} total)</span>
            <span>
              {confirmedBookings} confirmed • {activeHolds} held • {available} free
            </span>
          </div>
          <div className="flex h-3.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="bg-indigo-600 transition-all duration-300"
              style={{ width: `${confirmedPct}%` }}
              title={`Confirmed: ${confirmedBookings}`}
            />
            <div
              className="bg-amber-500 transition-all duration-300"
              style={{ width: `${heldPct}%` }}
              title={`Active Holds: ${activeHolds}`}
            />
            <div
              className="bg-emerald-500 transition-all duration-300"
              style={{ width: `${availablePct}%` }}
              title={`Available: ${available}`}
            />
          </div>
        </div>

        {/* Invariant Status */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
            isReconciled
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            Invariant Check: {capacity} − {activeHolds} − {confirmedBookings} = {computedAvailable}{' '}
            {isReconciled ? '(Matches PostgreSQL ✓)' : '(Mismatch)'}
          </span>
          <span className="inline-flex items-center gap-1 font-mono text-[11px]">
            <Database className="h-3.5 w-3.5" />
            Non-negative: {available >= 0 ? 'PASS' : 'FAIL'}
          </span>
        </div>

        {feedback && (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs text-indigo-900">
            {feedback}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          {user ? (
            <button
              type="button"
              disabled={mutating || (!demoHoldId && available <= 0)}
              onClick={quickHoldToggle}
              className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-brand-700 disabled:opacity-50"
            >
              {demoHoldId ? 'Release Test Hold (Restore +1 Seat)' : 'Hold 1 Seat Live (−1 Available)'}
            </button>
          ) : (
            <span className="text-xs text-slate-500">
              Live public read active. Sign in to test mutating holds & watching counters update.
            </span>
          )}

          <Link
            to={`/events/${selectedEvent.id}`}
            className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:text-brand-700"
          >
            Open Event Page
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    </div>
  );
}
