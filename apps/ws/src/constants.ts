export const GAME_TIME_MS = 10 * 60 * 1000;       // clock per player
export const FIRST_MOVES_TIMEOUT_MS = 30 * 1000;  // each of the first two moves
export const DISCONNECT_GRACE_MS = 30 * 1000;     // time to come back after a disconnect
export const ABANDON_AFTER_MS = 60 * 1000;        // idle after move 2 (testing: 10 * 60 * 1000)
export const RECENT_GAME_TTL_MS = 2 * 60 * 1000;  // rematch window
export const INVITE_TTL_MS = 10 * 60 * 1000;      // invite link life

export const PROMOTION_PIECES = ['q', 'r', 'b', 'n'] as const;