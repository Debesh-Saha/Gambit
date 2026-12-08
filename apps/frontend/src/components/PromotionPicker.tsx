'use client';

import { useEffect } from 'react';

const CHOICES = [
  { piece: 'q', label: 'Queen' },
  { piece: 'r', label: 'Rook' },
  { piece: 'b', label: 'Bishop' },
  { piece: 'n', label: 'Knight' },
] as const;

interface Props {
  color: 'w' | 'b';
  onPick: (piece: string) => void;
  onCancel: () => void;
}

export function PromotionPicker({ color, onPick, onCancel }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  return (
    <div
      className="absolute inset-0 z-10 flex items-center justify-center rounded-lg bg-black/60"
      onClick={onCancel}
    >
      <div
        className="flex flex-col items-center gap-3 rounded-xl bg-neutral-800 p-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="text-sm font-medium text-neutral-300">Promote to</div>
        <div className="flex gap-2">
          {CHOICES.map(({ piece, label }) => (
            <button
              key={piece}
              type="button"
              aria-label={label}
              title={label}
              onClick={() => onPick(piece)}
              className="h-16 w-16 rounded-lg bg-neutral-700 p-1 transition hover:bg-green-700 sm:h-20 sm:w-20"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`/pieces/${color}${piece}.png`}
                alt={label}
                className="h-full w-full select-none"
                draggable={false}
              />
            </button>
          ))}
        </div>
        <div className="text-xs text-neutral-500">Esc to cancel</div>
      </div>
    </div>
  );
}