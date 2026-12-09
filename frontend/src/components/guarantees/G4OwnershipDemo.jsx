import { useEffect, useState, useCallback } from 'react';
import {
  ShieldAlert,
  ShieldCheck,
  Lock,
  Loader2,
  Eye,
  CheckSquare,
  Trash2,
  RefreshCw,
} from 'lucide-react';
import { apiFetch } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import InlineAuthNotice from './InlineAuthNotice';

export default function G4OwnershipDemo() {
  const { user } = useAuth();
  const [targets, setTargets] = useState(null);
  const [loadingTargets, setLoadingTargets] = useState(false);
  const [targetError, setTargetError] = useState('');
  const [logs, setLogs] = useState([]);
  const [busyAction, setBusyAction] = useState('');

  const loadForeignTargets = useCallback(async () => {
    if (!user) return;
    setLoadingTargets(true);
    setTargetError('');
    try {
      const data = await apiFetch('/api/demo/ownership-target', { method: 'POST' });
      setTargets(data);
    } catch (err) {
      setTargetError(err.message || 'Unable to load cross-user test target');
    } finally {
      setLoadingTargets(false);
    }
  }, [user]);

  useEffect(() => {
    loadForeignTargets();
  }, [loadForeignTargets]);

  async function runUnauthorizedAttempt(actionKey, label, method, path, body = null) {
    setBusyAction(actionKey);
    const started = performance.now();
    try {
      const data = await apiFetch(path, {
        method,
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      // Should not succeed for foreign resource
      setLogs((prev) => [
        {
          id: Date.now() + Math.random(),
          label,
          method,
          path,
          status: 200,
          code: 'UNEXPECTED_OK',
          message: JSON.stringify(data),
          blocked: false,
          durationMs: Math.round(performance.now() - started),
        },
        ...prev,
      ]);
    } catch (err) {
      setLogs((prev) => [
        {
          id: Date.now() + Math.random(),
          label,
          method,
          path,
          status: err.status || 403,
          code: err.code || 'FORBIDDEN',
          message: err.message,
          blocked: err.status === 403 || err.status === 401,
          durationMs: Math.round(performance.now() - started),
        },
        ...prev,
      ]);
    } finally {
      setBusyAction('');
    }
  }

  return (
    <div className="space-y-5">
      {/* Explanation */}
      <div className="rounded-2xl border border-rose-100 bg-rose-50/60 p-4">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <div className="space-y-1.5 text-xs leading-relaxed text-slate-700">
            <p className="text-sm font-bold text-slate-900">
              Backend Ownership Enforcement (<code className="text-rose-700">403 FORBIDDEN</code>)
            </p>
            <p>
              Even if an attacker guesses another user&apos;s Hold ID or Booking ID, every endpoint locks the row and
              checks <code>String(row.user_id) === String(req.user.id)</code> on the server before revealing data or
              mutating state.
            </p>
          </div>
        </div>
      </div>

      {!user && (
        <div className="space-y-3">
          <InlineAuthNotice description="Sign in to test cross-user 403 FORBIDDEN ownership protection against a real foreign hold & booking, or test unauthenticated 401 below." />
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-slate-900">Unauthenticated Access Probe</p>
                <p className="text-xs text-slate-500">
                  Sends a real unauthenticated <code>GET /api/holds/1</code> request to verify <code>401 UNAUTHORIZED</code>.
                </p>
              </div>
              <button
                type="button"
                disabled={busyAction === 'unauth'}
                onClick={() =>
                  runUnauthorizedAttempt('unauth', 'Unauthenticated Hold Read', 'GET', '/api/holds/1')
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-600"
              >
                <Lock className="h-3.5 w-3.5" />
                Probe GET /api/holds/1
              </button>
            </div>
          </div>
        </div>
      )}

      {user && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Cross-User Ownership Verification</h3>
              <p className="text-xs text-slate-500">
                Acting as <strong>{user.name}</strong> (<code>User #{user.id}</code>) attempting actions on another
                user&apos;s PostgreSQL records.
              </p>
            </div>
            <button
              type="button"
              onClick={loadForeignTargets}
              disabled={loadingTargets}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingTargets ? 'animate-spin' : ''}`} />
              Refresh Targets
            </button>
          </div>

          {targetError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
              {targetError}
            </div>
          )}

          {loadingTargets ? (
            <div className="flex items-center gap-2 py-4 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" />
              Fetching another user&apos;s real Hold & Booking IDs...
            </div>
          ) : (
            targets && (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                    <p className="font-semibold text-slate-500">Foreign Hold Target</p>
                    <p className="mt-1 text-sm font-bold text-slate-900">
                      Hold #{targets.targetHold.id}
                    </p>
                    <p className="text-slate-600">Owner: {targets.targetHold.ownerLabel}</p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                    <p className="font-semibold text-slate-500">Foreign Booking Target</p>
                    <p className="mt-1 text-sm font-bold text-slate-900">
                      Booking #{targets.targetBooking.id}
                    </p>
                    <p className="text-slate-600">Owner: {targets.targetBooking.ownerLabel}</p>
                  </div>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() =>
                      runUnauthorizedAttempt(
                        'read-hold',
                        "Read Another User's Hold",
                        'GET',
                        `/api/holds/${targets.targetHold.id}`
                      )
                    }
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800 transition hover:bg-rose-100 disabled:opacity-50"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    GET /api/holds/{targets.targetHold.id}
                  </button>

                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() =>
                      runUnauthorizedAttempt(
                        'confirm-hold',
                        "Confirm Another User's Hold",
                        'POST',
                        '/api/bookings/confirm',
                        {
                          holdId: targets.targetHold.id,
                          idempotencyKey: crypto.randomUUID(),
                        }
                      )
                    }
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800 transition hover:bg-rose-100 disabled:opacity-50"
                  >
                    <CheckSquare className="h-3.5 w-3.5" />
                    POST /api/bookings/confirm
                  </button>

                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() =>
                      runUnauthorizedAttempt(
                        'cancel-hold',
                        "Cancel Another User's Hold",
                        'DELETE',
                        `/api/holds/${targets.targetHold.id}`
                      )
                    }
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800 transition hover:bg-rose-100 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    DELETE /api/holds/{targets.targetHold.id}
                  </button>

                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() =>
                      runUnauthorizedAttempt(
                        'cancel-booking',
                        "Cancel Another User's Booking",
                        'DELETE',
                        `/api/bookings/${targets.targetBooking.id}`
                      )
                    }
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800 transition hover:bg-rose-100 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    DELETE /api/bookings/{targets.targetBooking.id}
                  </button>
                </div>
              </>
            )
          )}
        </div>
      )}

      {logs.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Authorization Enforcement Responses
          </p>
          {logs.map((log) => (
            <div
              key={log.id}
              className={`rounded-xl border p-3 text-xs ${
                log.blocked
                  ? 'border-emerald-200 bg-emerald-50/70 text-slate-800'
                  : 'border-rose-300 bg-rose-50 text-rose-900'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-bold">
                  <ShieldAlert className="h-4 w-4 text-rose-600" />
                  {log.label} — <code>{log.method} {log.path}</code>
                </span>
                <span className="rounded-full bg-rose-100 px-2.5 py-0.5 font-mono text-[11px] font-bold text-rose-800">
                  HTTP {log.status} • {log.code}
                </span>
              </div>
              <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-900 px-3 py-2 text-[11px] text-rose-200">
                {JSON.stringify(
                  { error: { code: log.code, message: log.message } },
                  null,
                  2
                )}
              </pre>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
