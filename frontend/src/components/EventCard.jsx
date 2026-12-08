import { Link } from 'react-router-dom';
import { Calendar, MapPin, Users, ArrowRight } from 'lucide-react';

export default function EventCard({ event }) {
  const capacity = event.capacity || 1;
  const occupied = event.heldSeats + event.confirmedSeats;
  const fillPct = Math.min(100, Math.round((occupied / capacity) * 100));

  const statusBadge =
    event.availableSeats <= 0
      ? { label: 'Sold Out', cls: 'bg-rose-100 text-rose-700' }
      : event.availableSeats <= Math.max(3, Math.ceil(capacity * 0.2))
      ? { label: 'Limited Seats', cls: 'bg-amber-100 text-amber-800' }
      : { label: 'Available', cls: 'bg-emerald-100 text-emerald-700' };

  return (
    <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-brand-200 hover:shadow-md">
      <div>
        <div className="mb-3 flex items-center justify-between gap-2">
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
            {event.category || 'General'}
          </span>
          <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusBadge.cls}`}>
            {statusBadge.label}
          </span>
        </div>

        <h3 className="text-lg font-bold text-slate-900">{event.name}</h3>
        <p className="mt-1.5 line-clamp-2 text-sm text-slate-600">
          {event.description || 'Limited-capacity event with real-time PostgreSQL seat locking.'}
        </p>

        <div className="mt-4 space-y-1.5 text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-slate-400" />
            <span>
              {event.eventDate
                ? new Date(event.eventDate).toLocaleString()
                : 'Date to be announced'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-slate-400" />
            <span>{event.location || 'Venue TBD'}</span>
          </div>
        </div>
      </div>

      <div className="mt-5 border-t border-slate-100 pt-4">
        <div className="mb-2 flex items-center justify-between text-xs">
          <span className="flex items-center gap-1 font-medium text-slate-700">
            <Users className="h-4 w-4 text-brand-600" />
            {event.availableSeats} / {event.capacity} available
          </span>
          <span className="text-slate-500">{fillPct}% claimed</span>
        </div>

        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className={`h-full transition-all ${
              event.availableSeats <= 0 ? 'bg-rose-500' : 'bg-brand-600'
            }`}
            style={{ width: `${fillPct}%` }}
          />
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-2 text-center text-[11px]">
          <div>
            <p className="text-slate-500">Total</p>
            <p className="font-semibold text-slate-800">{event.capacity}</p>
          </div>
          <div>
            <p className="text-slate-500">Held</p>
            <p className="font-semibold text-amber-700">{event.heldSeats}</p>
          </div>
          <div>
            <p className="text-slate-500">Booked</p>
            <p className="font-semibold text-emerald-700">{event.confirmedSeats}</p>
          </div>
        </div>

        <Link
          to={`/events/${event.id}`}
          className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-600"
        >
          View & Book Seats
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </div>
  );
}
