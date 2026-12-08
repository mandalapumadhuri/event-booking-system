import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { PlusCircle, RefreshCw } from 'lucide-react';
import { apiFetch } from '../api/client';

const CATEGORIES = ['Concert', 'Workshop', 'Bus', 'Conference', 'General'];

export default function OrganiserDashboardPage() {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  const [form, setForm] = useState({
    name: '',
    category: 'Concert',
    location: '',
    eventDate: '',
    capacity: 20,
    description: '',
  });

  const loadMine = useCallback(async () => {
    try {
      const data = await apiFetch('/api/events/mine');
      setEvents(data.events || []);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Failed to load organiser events' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMine();
  }, [loadMine]);

  async function handleCreateEvent(e) {
    e.preventDefault();
    setFeedback({ type: '', text: '' });

    const cap = Number(form.capacity);
    if (!Number.isInteger(cap) || cap <= 0) {
      setFeedback({ type: 'error', text: 'Capacity must be a positive whole number.' });
      return;
    }

    setCreating(true);
    try {
      await apiFetch('/api/events', {
        method: 'POST',
        body: JSON.stringify({
          name: form.name,
          category: form.category,
          location: form.location,
          eventDate: form.eventDate ? new Date(form.eventDate).toISOString() : null,
          capacity: cap,
          description: form.description,
        }),
      });
      setForm({
        name: '',
        category: 'Concert',
        location: '',
        eventDate: '',
        capacity: 20,
        description: '',
      });
      setFeedback({ type: 'success', text: 'Event created and live for bookings!' });
      await loadMine();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Failed to create event' });
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">Organiser Dashboard</h1>
          <p className="mt-1 text-sm text-slate-600">
            Publish limited-capacity events and monitor live seat holds & confirmed bookings.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setLoading(true);
            loadMine();
          }}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh Stats
        </button>
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <PlusCircle className="h-5 w-5 text-brand-600" />
            Create New Event
          </h2>

          {feedback.text && (
            <div
              className={`mt-4 rounded-xl border px-3.5 py-2.5 text-xs ${
                feedback.type === 'error'
                  ? 'border-rose-200 bg-rose-50 text-rose-700'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-700'
              }`}
            >
              {feedback.text}
            </div>
          )}

          <form onSubmit={handleCreateEvent} className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Event Name *</label>
              <input
                type="text"
                required
                minLength={3}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Indie Acoustic Night"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Category</label>
                <select
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-brand-600 focus:outline-none"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Fixed Capacity *
                </label>
                <input
                  type="number"
                  min={1}
                  max={1000000}
                  required
                  value={form.capacity}
                  onChange={(e) => setForm({ ...form, capacity: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-brand-600 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">Location</label>
              <input
                type="text"
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                placeholder="City Auditorium / Route 42 Express"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-brand-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">Date & Time</label>
              <input
                type="datetime-local"
                value={form.eventDate}
                onChange={(e) => setForm({ ...form, eventDate: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-brand-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">Description</label>
              <textarea
                rows={3}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Share schedule, seating notes, or entry instructions..."
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-brand-600 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={creating}
              className="w-full rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-700 disabled:opacity-60"
            >
              {creating ? 'Publishing Event...' : 'Publish Event'}
            </button>
          </form>
        </div>

        <div className="lg:col-span-2">
          <h2 className="text-lg font-bold text-slate-900">Your Events ({events.length})</h2>
          {loading ? (
            <div className="mt-4 space-y-3">
              {[1, 2].map((n) => (
                <div key={n} className="h-28 animate-pulse rounded-2xl bg-slate-200" />
              ))}
            </div>
          ) : events.length === 0 ? (
            <div className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
              <p className="text-sm text-slate-600">
                You haven&apos;t created any events yet. Use the form on the left to publish one.
              </p>
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              {events.map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                        {ev.category}
                      </span>
                      <h3 className="mt-1.5 text-lg font-bold text-slate-900">{ev.name}</h3>
                      <p className="text-xs text-slate-500">
                        {ev.location || 'Location TBD'} •{' '}
                        {ev.eventDate ? new Date(ev.eventDate).toLocaleString() : 'Date TBD'}
                      </p>
                    </div>
                    <Link
                      to={`/events/${ev.id}`}
                      className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Open Public Page
                    </Link>
                  </div>

                  <div className="mt-4 grid grid-cols-4 gap-2 rounded-xl bg-slate-50 p-3 text-center text-xs">
                    <div>
                      <p className="text-slate-500">Capacity</p>
                      <p className="text-base font-bold text-slate-900">{ev.capacity}</p>
                    </div>
                    <div>
                      <p className="text-slate-500">Available</p>
                      <p className="text-base font-bold text-emerald-700">{ev.availableSeats}</p>
                    </div>
                    <div>
                      <p className="text-slate-500">Held</p>
                      <p className="text-base font-bold text-amber-700">{ev.heldSeats}</p>
                    </div>
                    <div>
                      <p className="text-slate-500">Confirmed</p>
                      <p className="text-base font-bold text-indigo-700">{ev.confirmedSeats}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
