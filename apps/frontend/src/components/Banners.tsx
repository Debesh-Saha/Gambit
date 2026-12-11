'use client';

import { useState, useEffect } from "react";

export function OfflineBanner() {
  return (
    <div className="fixed left-1/2 top-4 z-40 -translate-x-1/2 rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white shadow-lg">
      Connection lost. Reconnecting…
    </div>
  );
}

export function OpponentAwayBanner({ until }: { until: number }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  const secs = Math.max(0, Math.ceil((until - now) / 1000));
  return (
    <div className="rounded-lg bg-yellow-600 px-4 py-2 text-sm font-medium text-white">
      Your opponent disconnected. You win in {secs}s if they don’t come back.
    </div>
  );
}

export function AbortCountdown({ until, who }: { until: number; who: string }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  const secs = Math.max(0, Math.ceil((until - now) / 1000));
  return (
    <div className="rounded-lg bg-neutral-800 px-4 py-2 text-sm text-neutral-300">
      {who} must move within{' '}
      <span className="font-mono font-semibold text-white">{secs}s</span> or the game is aborted.
    </div>
  );
}