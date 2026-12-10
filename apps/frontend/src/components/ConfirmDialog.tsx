'use client';

import { useEffect } from 'react';
import { Button } from './Button';

interface Props {
  title: string;
  body?: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({ title, body, confirmLabel, onConfirm, onCancel }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={onCancel}>
      <div role="dialog" aria-modal="true" aria-label={title} className="flex w-80 flex-col gap-4 rounded-xl bg-neutral-800 p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-xl font-bold">{title}</h2>
        {body && <p className="text-neutral-400">{body}</p>}
        <div className="flex gap-2">
          <Button variant="danger" className="flex-1" onClick={onConfirm}>
            {confirmLabel}
          </Button>
          <Button className="flex-1" onClick={onCancel}>
            Keep playing
          </Button>
        </div>
      </div>
    </div>
  );
}