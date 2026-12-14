import { useCallback, useRef, useState } from 'react';

export interface ClockState {
    white: number;
    black: number;
    active: 'w' | 'b' | null; //whose clock is running null means stopped..
    syncedAt: number;   //When we last synced with the server
}

export function useClock() {
    const totalRef = useRef(10 * 60 * 1000);
    const [clock, setClock] = useState<ClockState>({
        white: totalRef.current,
        black: totalRef.current,
        active: null,
        syncedAt: 0, //Initial 0 means no clock info for now..
    });

    const sync = useCallback(
        (total: number, p1Consumed: number, p2Consumed: number, turn: 'w' | 'b') => {
            totalRef.current = total;
            setClock({
                white: total - p1Consumed,
                black: total - p2Consumed,
                active: turn,
                syncedAt: Date.now(),
            });
        },
        [],
    );

    // game ended: stop the running clock and take off the time spent since the last sync
    const freeze = useCallback((status: string) => {
        setClock((prev) => {
            if (!prev.active) return prev;
            const spent = status === 'TIME_UP' ? Infinity : Date.now() - prev.syncedAt;
            return prev.active === 'w'
                ? { ...prev, white: Math.max(0, prev.white - spent), active: null }
                : { ...prev, black: Math.max(0, prev.black - spent), active: null };
        });
    }, []);

    // game aborted: just stop
    const stop = useCallback(() => setClock((prev) => ({ ...prev, active: null })), []);

    // joining a game: hide the clock until the server tells us the time
    const hide = useCallback(() => setClock((c) => ({ ...c, active: null, syncedAt: 0 })), []);

    return { clock, totalRef, sync, freeze, stop, hide };
}