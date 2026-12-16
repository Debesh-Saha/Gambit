export const TIME_CONTROLS = [
  { id: '3+0', name: 'Blitz' },
  { id: '5+0', name: 'Blitz' },
  { id: '10+0', name: 'Rapid' },
] as const;

export const DEFAULT_TIME_CONTROL = '10+0';

export function timeControlName(id?: string | null) {
  return TIME_CONTROLS.find((t) => t.id === id)?.name ?? '';
}