'use client';

import { useState } from 'react';
import { Button } from './Button';

export function InvitePanel({ code, timeControl, onCancel }: { code: string; timeControl: string | null; onCancel: () => void }) {
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/invite/${code}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard blocked: the user can select and copy by hand
    }
  }

  return (
    <div className="flex w-80 flex-col gap-3 text-center">
      <div className="text-neutral-300">Send this link to your friend</div>
      {timeControl && <p className="text-sm text-neutral-400">{timeControl} game</p>}
      <input
        readOnly
        value={link}
        onFocus={(e) => e.currentTarget.select()}
        className="w-full rounded-lg bg-neutral-800 px-3 py-2 text-sm text-neutral-200 outline-none ring-1 ring-neutral-700"
      />
      <Button onClick={copy}>{copied ? 'Copied!' : 'Copy link'}</Button>
      <div className="animate-pulse text-sm text-neutral-400">Waiting for your friend…</div>
      <div className="text-xs text-neutral-500">The link works for 10 minutes.</div>
      <Button variant="secondary" onClick={onCancel}>
        Cancel
      </Button>
    </div>
  );
}