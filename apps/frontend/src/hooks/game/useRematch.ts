import { useCallback, useState } from 'react';
import { ACCEPT_REMATCH, DECLINE_REMATCH, OFFER_REMATCH, REMATCH_DECLINED, REMATCH_OFFERED, REMATCH_UNAVAILABLE, } from '@/lib/messages';

export type RematchStatus = 'idle' | 'sent' | 'received' | 'gone';

export function useRematch(
    send: (obj: unknown) => void,
    gameId: string | undefined,
    myId: string | undefined,
    showNotice: (text: string) => void,
) {
    const [rematch, setRematch] = useState<RematchStatus>('idle');

    const offer = useCallback(() => {
        if (!gameId) return;
        setRematch('sent');
        send({ type: OFFER_REMATCH, payload: { gameId } });
    }, [gameId, send]);

    const accept = useCallback(() => {
        if (gameId) send({ type: ACCEPT_REMATCH, payload: { gameId } });
    }, [gameId, send]);

    const decline = useCallback(() => {
        if (!gameId) return;
        setRematch('gone');
        send({ type: DECLINE_REMATCH, payload: { gameId } });
    }, [gameId, send]);

    const reset = useCallback(() => setRematch('idle'), []);

    // GAME_ENDED payload: restores a pending ask after a refresh
    const fromEnded = useCallback(
        (p: any) => {
            setRematch(
                p.rematchAvailable === false? 'gone': p.rematchOfferedBy
                        ? p.rematchOfferedBy === myId ? 'sent' : 'received' : 'idle',
            );
        },
        [myId],
    );

    //true then it was a rematch message
    const handleMessage = useCallback(
        (type: string, p: any): boolean => {
            switch (type) {
                case REMATCH_OFFERED:
                    if (p.by !== myId) setRematch('received');
                    return true;
                case REMATCH_DECLINED:
                    setRematch('gone');
                    showNotice('Rematch declined');
                    return true;
                case REMATCH_UNAVAILABLE:
                    setRematch('gone');
                    showNotice('Rematch is no longer available');
                    return true;
                default:
                    return false;
            }
        },
        [myId, showNotice],
    );

    return { rematch, offer, accept, decline, reset, fromEnded, handleMessage };
}