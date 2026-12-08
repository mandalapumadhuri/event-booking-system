import { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';

export default function CountdownTimer({ expiresAt, onExpire }) {
  const [remainingMs, setRemainingMs] = useState(() =>
    Math.max(0, new Date(expiresAt).getTime() - Date.now())
  );

  useEffect(() => {
    const target = new Date(expiresAt).getTime();
    let expiredNotified = false;

    const tick = () => {
      const diff = Math.max(0, target - Date.now());
      setRemainingMs(diff);
      if (diff === 0 && !expiredNotified) {
        expiredNotified = true;
        onExpire?.();
      }
    };

    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [expiresAt, onExpire]);

  const totalSeconds = Math.ceil(remainingMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const formatted = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  const isUrgent = totalSeconds > 0 && totalSeconds <= 60;
  const isExpired = totalSeconds === 0;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold tabular-nums ${
        isExpired
          ? 'bg-rose-100 text-rose-700'
          : isUrgent
          ? 'bg-amber-100 text-amber-800'
          : 'bg-indigo-100 text-indigo-800'
      }`}
    >
      <Clock className="h-3.5 w-3.5" />
      {isExpired ? 'Expired (00:00)' : `Expires in ${formatted}`}
    </span>
  );
}
