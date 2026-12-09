import { useEffect, useState, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  ShieldCheck,
  Timer,
  Repeat,
  Lock,
  ArrowRight,
  PlayCircle,
  Scale,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import EventCard from '../components/EventCard';
import GuaranteeDemoModal from '../components/guarantees/GuaranteeDemoModal';

export default function HomePage() {
  const { user } = useAuth();
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeGuarantee, setActiveGuarantee] = useState(null);
  const lastFocusedCardRef = useRef(null);

  useEffect(() => {
    apiFetch('/api/events')
      .then((data) => setEvents((data.events || []).slice(0, 3)))
      .catch(() => setEvents([]))
      .finally(() => setLoading(false));
  }, []);

  const handleEventsUpdated = useCallback((allEvents) => {
    if (Array.isArray(allEvents)) {
      setEvents(allEvents.slice(0, 3));
    }
  }, []);

  function openGuarantee(tabId, event) {
    lastFocusedCardRef.current = event?.currentTarget || null;
    setActiveGuarantee(tabId);
  }

  function closeGuarantee() {
    setActiveGuarantee(null);
    requestAnimationFrame(() => {
      lastFocusedCardRef.current?.focus();
    });
  }

  const singleGuarantees = [
    {
      id: 'g1',
      icon: Lock,
      badge: 'G1',
      title: 'Zero Overselling (G1)',
      desc: 'PostgreSQL FOR UPDATE row locks serialize simultaneous seat holds per event.',
      cta: 'Test Concurrent Race',
    },
    {
      id: 'g2',
      icon: Timer,
      badge: 'G2',
      title: 'Self-Expiring Holds (G2)',
      desc: 'Unconfirmed holds release automatically after their TTL so seats never get stuck.',
      cta: 'Watch Live Expiry',
    },
    {
      id: 'g3',
      icon: Repeat,
      badge: 'G3',
      title: 'Idempotent Confirm (G3)',
      desc: 'Network retries reuse the same idempotency key and never create duplicate bookings.',
      cta: 'Simulate Retries',
    },
  ];

  return (
    <div>
      <section className="bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
          <div className="max-w-3xl">
            <span className="inline-flex items-center rounded-full bg-indigo-500/20 px-3 py-1 text-xs font-semibold text-indigo-200 ring-1 ring-inset ring-indigo-400/30">
              PostgreSQL Transactional Seat Locking
            </span>
            <h1 className="mt-4 text-3xl font-extrabold tracking-tight sm:text-5xl">
              Fair, Race-Safe Reservations for Limited-Capacity Events
            </h1>
            <p className="mt-4 text-base text-slate-300 sm:text-lg">
              Book concerts, workshops, and bus seats with temporary timed holds, idempotent
              confirmations, and real-time PostgreSQL inventory reconciliation.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                to="/events"
                className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-500"
              >
                Browse Live Events
                <ArrowRight className="h-4 w-4" />
              </Link>
              {!user ? (
                <Link
                  to="/register"
                  className="inline-flex items-center rounded-xl border border-slate-600 bg-white/5 px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/10"
                >
                  Create Free Account
                </Link>
              ) : user.role === 'organiser' ? (
                <Link
                  to="/organiser"
                  className="inline-flex items-center rounded-xl border border-slate-600 bg-white/5 px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/10"
                >
                  Open Organiser Dashboard
                </Link>
              ) : (
                <Link
                  to="/my-bookings"
                  className="inline-flex items-center rounded-xl border border-slate-600 bg-white/5 px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/10"
                >
                  View My Bookings
                </Link>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6" aria-label="System Guarantees">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Interactive Architecture Guarantees (Click any card to run live PostgreSQL demos)
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {singleGuarantees.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={(e) => openGuarantee(item.id, e)}
              aria-label={`Open interactive demo for ${item.title}`}
              className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2"
            >
              <div>
                <div className="mb-3 flex items-center justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600 transition group-hover:bg-brand-600 group-hover:text-white">
                    <item.icon className="h-5 w-5" />
                  </div>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-600 group-hover:bg-brand-50 group-hover:text-brand-700">
                    {item.badge}
                  </span>
                </div>
                <h2 className="text-sm font-bold text-slate-900">{item.title}</h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">{item.desc}</p>
              </div>
              <div className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-brand-600">
                <PlayCircle className="h-3.5 w-3.5" />
                <span>{item.cta}</span>
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </div>
            </button>
          ))}

          {/* G4 & G5 Card with sibling interactive triggers (no nested buttons) */}
          <div className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-md">
            <button
              type="button"
              onClick={(e) => openGuarantee('g4', e)}
              aria-label="Open interactive demo for Strict Ownership (G4) and Inventory Reconciliation (G5)"
              className="w-full rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2"
            >
              <div className="mb-3 flex items-center justify-between">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600 transition group-hover:bg-brand-600 group-hover:text-white">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-600 group-hover:bg-brand-50 group-hover:text-brand-700">
                  G4 &amp; G5
                </span>
              </div>
              <h2 className="text-sm font-bold text-slate-900">Strict Ownership (G4 &amp; G5)</h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Backend verifies user ownership on every confirm/cancel while keeping inventory reconciled.
              </p>
            </button>

            <div className="mt-4 flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={(e) => openGuarantee('g4', e)}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-brand-50 px-2.5 py-1.5 text-[11px] font-semibold text-brand-700 transition hover:bg-brand-600 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
              >
                <ShieldCheck className="h-3 w-3" />
                G4 Ownership
              </button>
              <button
                type="button"
                onClick={(e) => openGuarantee('g5', e)}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 transition hover:bg-emerald-600 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
              >
                <Scale className="h-3 w-3" />
                G5 Live Sync
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Featured Events</h2>
            <p className="text-sm text-slate-600">Live seat counts fetched from PostgreSQL</p>
          </div>
          <Link to="/events" className="text-sm font-semibold text-brand-600 hover:text-brand-700">
            View all events →
          </Link>
        </div>

        {loading ? (
          <div className="grid gap-6 md:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-72 animate-pulse rounded-2xl bg-slate-200" />
            ))}
          </div>
        ) : events.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
            <p className="text-sm text-slate-600">No events published yet.</p>
          </div>
        ) : (
          <div className="grid gap-6 md:grid-cols-3">
            {events.map((ev) => (
              <EventCard key={ev.id} event={ev} />
            ))}
          </div>
        )}
      </section>

      <GuaranteeDemoModal
        activeTab={activeGuarantee}
        onTabChange={setActiveGuarantee}
        onClose={closeGuarantee}
        onEventsUpdated={handleEventsUpdated}
      />
    </div>
  );
}
