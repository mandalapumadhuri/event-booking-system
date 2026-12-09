import { useEffect, useState, useCallback, useRef } from 'react';
import {
  X,
  Lock,
  Timer,
  Repeat,
  ShieldCheck,
  Scale,
  RefreshCw,
} from 'lucide-react';
import { apiFetch } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import G1OversellingDemo from './G1OversellingDemo';
import G2ExpiryDemo from './G2ExpiryDemo';
import G3IdempotencyDemo from './G3IdempotencyDemo';
import G4OwnershipDemo from './G4OwnershipDemo';
import G5ReconciliationDemo from './G5ReconciliationDemo';

export const GUARANTEE_TABS = [
  {
    id: 'g1',
    code: 'G1',
    label: 'Zero Overselling',
    subtitle: 'PostgreSQL FOR UPDATE row locks serialize concurrent seat reservations',
    icon: Lock,
  },
  {
    id: 'g2',
    code: 'G2',
    label: 'Self-Expiring Holds',
    subtitle: 'Timed holds release automatically upon TTL expiration',
    icon: Timer,
  },
  {
    id: 'g3',
    code: 'G3',
    label: 'Idempotent Confirm',
    subtitle: 'Retrying with the same idempotency key never creates duplicate bookings',
    icon: Repeat,
  },
  {
    id: 'g4',
    code: 'G4',
    label: 'Strict Ownership',
    subtitle: 'Backend verifies user_id on every hold & booking mutation (403 FORBIDDEN)',
    icon: ShieldCheck,
  },
  {
    id: 'g5',
    code: 'G5',
    label: 'Inventory Reconciliation',
    subtitle: 'Live calculation: available = capacity - active_holds - confirmed_bookings',
    icon: Scale,
  },
];

export default function GuaranteeDemoModal({
  activeTab,
  onTabChange,
  onClose,
  onEventsUpdated,
}) {
  const { user } = useAuth();
  const [events, setEvents] = useState([]);
  const [selectedEventId, setSelectedEventId] = useState('');
  const [loadingEvents, setLoadingEvents] = useState(true);
  const closeBtnRef = useRef(null);

  const loadEvents = useCallback(async () => {
    try {
      const data = await apiFetch('/api/events');
      const list = data.events || [];
      setEvents(list);
      setSelectedEventId((prev) => {
        if (prev && list.some((e) => String(e.id) === String(prev))) return prev;
        return list.length > 0 ? String(list[0].id) : '';
      });
      onEventsUpdated?.(list);
    } catch {
      setEvents([]);
    } finally {
      setLoadingEvents(false);
    }
  }, [onEventsUpdated]);

  const refreshSingleEvent = useCallback(
    async (eventId) => {
      try {
        const data = await apiFetch(`/api/events/${eventId}`);
        const updated = data.event;
        setEvents((prev) => {
          const next = prev.map((e) => (String(e.id) === String(updated.id) ? updated : e));
          onEventsUpdated?.(next);
          return next;
        });
        return updated;
      } catch {
        return null;
      }
    },
    [onEventsUpdated]
  );

  useEffect(() => {
    if (!activeTab) return;
    loadEvents();
  }, [activeTab, loadEvents]);

  useEffect(() => {
    if (!activeTab) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeBtnRef.current?.focus();

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [activeTab, onClose]);

  if (!activeTab) return null;

  const currentMeta = GUARANTEE_TABS.find((t) => t.id === activeTab) || GUARANTEE_TABS[0];
  const CurrentIcon = currentMeta.icon;
  const selectedEvent = events.find((e) => String(e.id) === String(selectedEventId)) || events[0] || null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="guarantee-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-modal-in flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-slate-50 shadow-2xl">
        {/* Top Modal Header */}
        <div className="border-b border-slate-200 bg-white px-5 py-4 sm:px-6">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-white shadow-sm">
                <CurrentIcon className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-[11px] font-bold text-brand-700">
                    {currentMeta.code}
                  </span>
                  <h2 id="guarantee-modal-title" className="text-lg font-bold text-slate-900">
                    {currentMeta.label}
                  </h2>
                </div>
                <p className="mt-0.5 text-xs text-slate-600">{currentMeta.subtitle}</p>
              </div>
            </div>

            <button
              ref={closeBtnRef}
              type="button"
              onClick={onClose}
              aria-label="Close guarantee demonstration modal"
              className="rounded-xl p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* 5 Guarantee Switcher Tabs */}
          <div
            role="tablist"
            aria-label="SeatLock Guarantee Demonstrations"
            className="mt-4 flex gap-1.5 overflow-x-auto pb-1"
          >
            {GUARANTEE_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = tab.id === activeTab;
              return (
                <button
                  key={tab.id}
                  role="tab"
                  type="button"
                  aria-selected={isActive}
                  onClick={() => onTabChange(tab.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 ${
                    isActive
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.code}:</span>
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Live Context Bar: Target Event & Auth */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white/80 px-5 py-2.5 text-xs sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="demo-event-select" className="font-semibold text-slate-600">
              Target Event:
            </label>
            {loadingEvents ? (
              <span className="text-slate-400">Loading events...</span>
            ) : events.length === 0 ? (
              <span className="text-rose-600">No events available</span>
            ) : (
              <select
                id="demo-event-select"
                value={selectedEvent?.id || ''}
                onChange={(e) => setSelectedEventId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 focus:border-brand-600 focus:outline-none"
              >
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.name} ({ev.availableSeats}/{ev.capacity} available)
                  </option>
                ))}
              </select>
            )}
            {selectedEvent && (
              <button
                type="button"
                onClick={() => refreshSingleEvent(selectedEvent.id)}
                title="Refresh event seat counts from PostgreSQL"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
              >
                <RefreshCw className="h-3 w-3" />
                Sync
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {selectedEvent && (
              <div className="hidden items-center gap-2 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-700 sm:flex">
                <span>Cap: {selectedEvent.capacity}</span>
                <span>•</span>
                <span className="text-amber-700">Held: {selectedEvent.heldSeats}</span>
                <span>•</span>
                <span className="text-indigo-700">Booked: {selectedEvent.confirmedSeats}</span>
                <span>•</span>
                <span className="font-bold text-emerald-700">Avail: {selectedEvent.availableSeats}</span>
              </div>
            )}
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                user
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-slate-200 text-slate-700'
              }`}
            >
              {user ? `${user.name} (${user.role})` : 'Guest (Read-only)'}
            </span>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          {activeTab === 'g1' && (
            <G1OversellingDemo
              key={`g1-${selectedEvent?.id || 'none'}`}
              selectedEvent={selectedEvent}
              onRefreshEvent={refreshSingleEvent}
            />
          )}
          {activeTab === 'g2' && (
            <G2ExpiryDemo
              key={`g2-${selectedEvent?.id || 'none'}`}
              selectedEvent={selectedEvent}
              onRefreshEvent={refreshSingleEvent}
            />
          )}
          {activeTab === 'g3' && (
            <G3IdempotencyDemo
              key={`g3-${selectedEvent?.id || 'none'}`}
              selectedEvent={selectedEvent}
              onRefreshEvent={refreshSingleEvent}
            />
          )}
          {activeTab === 'g4' && <G4OwnershipDemo />}
          {activeTab === 'g5' && (
            <G5ReconciliationDemo
              key={`g5-${selectedEvent?.id || 'none'}`}
              selectedEvent={selectedEvent}
              onRefreshEvent={refreshSingleEvent}
            />
          )}
        </div>
      </div>
    </div>
  );
}
