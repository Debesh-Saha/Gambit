export interface TimeControl {
    id: string;          // "5+0"
    label: string;
    baseMs: number;      // time per player
    firstMoveMs: number; // time for each of the first two moves before auto-abort
    category: 'BLITZ' | 'RAPID'; // must be a value of the TimeControl enum in the schema
}

const BLITZ_3: TimeControl = {
    id: '3+0', label: '3 min', baseMs: 3 * 60 * 1000, firstMoveMs: 15 * 1000, category: 'BLITZ',
};
const BLITZ_5: TimeControl = {
    id: '5+0', label: '5 min', baseMs: 5 * 60 * 1000, firstMoveMs: 20 * 1000, category: 'BLITZ',
};
const RAPID_10: TimeControl = {
    id: '10+0', label: '10 min', baseMs: 10 * 60 * 1000, firstMoveMs: 30 * 1000, category: 'RAPID',
};

export const TIME_CONTROLS: TimeControl[] = [BLITZ_3, BLITZ_5, RAPID_10];

export const DEFAULT_TIME_CONTROL = RAPID_10;


export function findTimeControl(id: unknown): TimeControl | undefined {
    return TIME_CONTROLS.find((tc) => tc.id === id);
}

// after a restart: find the control that matches the saved base time
export function timeControlFromMs(ms: number): TimeControl {
    return TIME_CONTROLS.find((tc) => tc.baseMs === ms) ?? DEFAULT_TIME_CONTROL;
}

export const DISCONNECT_GRACE_MS = 30 * 1000;     // time to come back after a disconnect
export const RECENT_GAME_TTL_MS = 2 * 60 * 1000;  // rematch window
export const INVITE_TTL_MS = 10 * 60 * 1000;      // invite link life

export const PROMOTION_PIECES = ['q', 'r', 'b', 'n'] as const;