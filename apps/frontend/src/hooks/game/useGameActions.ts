import { useCallback, useState } from 'react';
import { ABORT_GAME, ACCEPT_DRAW, DECLINE_DRAW, DRAW_DECLINED, DRAW_OFFERED, EXIT_GAME, OFFER_DRAW } from '@/lib/messages';

//what a player can do inside a running game: draw offers, abort, resign
export function useGameActions(
    send: (obj: unknown) => void,
    gameId: string | undefined,
    showNotice: (text: string) => void,
) {
    const [drawOfferBy, setDrawOfferBy] = useState<string | null>(null);

    const offerDraw = useCallback(() => {
        if (gameId) send({ type: OFFER_DRAW, payload: { gameId } });
    }, [gameId, send]);

    const acceptDraw = useCallback(() => {
        if (gameId) send({ type: ACCEPT_DRAW, payload: { gameId } });
    }, [gameId, send]);

    const declineDraw = useCallback(() => {
        if (gameId) send({ type: DECLINE_DRAW, payload: { gameId } });
    }, [gameId, send]);

    const abortGame = useCallback(() => {
        if (gameId) send({ type: ABORT_GAME, payload: { gameId } });
    }, [gameId, send]);

    const resign = useCallback(() => {
        if (gameId) send({ type: EXIT_GAME, payload: { gameId } });
    }, [gameId, send]);

    const reset = useCallback(() => setDrawOfferBy(null), []);

    //GAME_JOINED payload- restores a pending draw offer after a refresh
    const fromJoined = useCallback((p: any) => setDrawOfferBy(p.drawOfferedBy ?? null), []);

    // true then it was a draw message
    const handleMessage = useCallback(
        (type: string, p: any): boolean => {
            if (type === DRAW_OFFERED) {
                setDrawOfferBy(p.by);
                return true;
            }
            if (type === DRAW_DECLINED) {
                setDrawOfferBy(null);
                showNotice('Draw offer declined');
                return true;
            }
            return false;
        },
        [showNotice],
    );

    return { drawOfferBy, offerDraw, acceptDraw, declineDraw, abortGame, resign, reset, fromJoined, handleMessage };
}