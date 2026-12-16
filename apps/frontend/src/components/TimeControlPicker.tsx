'use client';

import { TIME_CONTROLS } from '@/lib/timeControls';

export function TimeControlPicker({ value, onChange, }: { value: string; onChange: (id: string) => void;}) {
    return (
        <div className="flex gap-2" role="radiogroup" aria-label="Time control">
            {TIME_CONTROLS.map((tc) => (
                <button
                    key={tc.id}
                    type="button"
                    role="radio"
                    aria-checked={tc.id === value}
                    onClick={() => onChange(tc.id)}
                    className={`flex w-24 flex-col items-center rounded-lg px-3 py-2 transition ${tc.id === value
                            ? 'bg-green-700 text-white'
                            : 'bg-neutral-800 text-neutral-300 hover:bg-neutral-700'
                        }`}
                >
                    <span className="text-lg font-bold">{tc.id}</span>
                    <span className="text-xs">{tc.name}</span>
                </button>
            ))}
        </div>
    );
}