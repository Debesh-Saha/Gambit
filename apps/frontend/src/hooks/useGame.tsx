'use client';

import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BLACK, Chess } from "chess.js";
import { useSocket } from "./useSocket";
import { useUser } from "./useUser";
import { EXIT_GAME, GAME_ADDED, GAME_ALERT, GAME_ENDED, GAME_JOINED, GAME_NOT_FOUND, INIT_GAME, JOIN_ROOM, MOVE, CANCEL_SEARCH, MATCH_FOUND, SEARCH_CANCELLED, OPPONENT_DISCONNECTED, OPPONENT_RECONNECTED, ACTIVE_GAME, RESUME_GAME, ABORT_GAME, ACCEPT_DRAW, DECLINE_DRAW, DRAW_DECLINED, DRAW_OFFERED, GAME_ABORTED, GAME_NOTICE, OFFER_DRAW, OFFER_REMATCH, ACCEPT_REMATCH, DECLINE_REMATCH, REMATCH_OFFERED, REMATCH_DECLINED, REMATCH_UNAVAILABLE } from "@/lib/messages";
import { applyMove, describeEnd } from "@/lib/chess";

export interface Player {
    id: string;
    name: string;
    isGuest: boolean;
}
export interface GameInfo {
    gameId: string;
    white: Player;
    black: Player;
}
export interface GameResult {
    result: string;
    status: string;
    reason: string;
}

export interface ClockState {
    white: number;  //Time left for the moment at syncedAt..
    black: number;
    active: 'w' | 'b' | null; //whose clock is running null means stopped..
    syncedAt: number;   //When we last synced with the server
}

export type SearchStatus = 'idle' | 'searching' | 'waiting' | 'matched' | 'cancelling';

export type RematchStatus = 'idle' | 'sent' | 'received' | 'gone';

interface GameContextValue {
    game: GameInfo | null;
    fen: string;
    moves: string[];
    result: GameResult | null;
    notFound: boolean;
    message: string | null;
    myColour: 'w' | 'b';
    clock: ClockState;
    findGame: () => void;
    joinGame: (gameId: string) => void;
    sendMove: (from: string, to: string, promotion?: string) => void;
    resign: () => void;
    cancelSearch: () => void;
    searchStatus: SearchStatus;
    opponentAway: { until: number } | null;
    drawOfferBy: string | null;
    notice: string | null;
    offerDraw: () => void;
    acceptDraw: () => void;
    declineDraw: () => void;
    abortGame: () => void;
    abortDeadline: number | null;
    rematch: RematchStatus;
    offerRematch: () => void;
    acceptRematch: () => void;
    declineRematch: () => void;
}

const GameContext = createContext<GameContextValue | null>(null);

export function GameProvider({ children }: { children: ReactNode }) {
    const socket = useSocket();
    const { user } = useUser();
    const router = useRouter();
    const chessRef = useRef(new Chess());
    const pendingJoin = useRef('');
    const totalRef = useRef(10 * 60 * 1000);

    const [game, setGame] = useState<GameInfo | null>(null);
    const [fen, setFen] = useState(chessRef.current.fen());
    const [moves, setMoves] = useState<string[]>([]);
    const [result, setResult] = useState<GameResult | null>(null);
    const [notFound, setNotFound] = useState(false);
    const [message, setMessage] = useState<string | null>(null);
    const [clock, setClock] = useState<ClockState>({
        white: totalRef.current,
        black: totalRef.current,
        active: null,
        syncedAt: 0, //Initial 0 means no clock info for now..
    });

    const [searchState, setSearchState] = useState<{ socket: WebSocket; status: SearchStatus } | null>(null);
    // tied to the socket: if the connection changes, the search resets to "idle" by itself
    const searchStatus: SearchStatus = searchState && searchState.socket === socket ? searchState.status : 'idle';

    const [opponentAway, setOpponentAway] = useState<{ until: number } | null>(null);
    const joinedOn = useRef<WebSocket | null>(null);
    const myId = user?.id;

    const [drawOfferBy, setDrawOfferBy] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    const [abortDeadline, setAbortDeadline] = useState<number | null>(null);
    const [rematch, setRematch] = useState<RematchStatus>('idle');

    const showNotice = useCallback((text: string) => {
        setNotice(text);
        if (noticeTimer.current) clearTimeout(noticeTimer.current);
        noticeTimer.current = setTimeout(() => setNotice(null), 4000);
    }, []);

    const syncClock = useCallback(
        (total: number, p1Consumed: number, p2Consumed: number, turn: 'w' | 'b') => {
            totalRef.current = total;
            setClock({
                white: total - p1Consumed,
                black: total - p2Consumed,
                active: turn,
                syncedAt: Date.now(),
            });
        },
        [],);
    //Replay the list of moves from the start.. when joining or loading a game..
    const loadMoves = useCallback((list: { from: string; to: string, san?: string | null }[]) => {
        const chess = new Chess();
        const sans: string[] = [];
        for (const m of list) {
            try {
                sans.push(applyMove(chess, m).san);
            } catch {
                console.error('Bad move in history', m);
            }
        }
        chessRef.current = chess;
        setFen(chess.fen());
        setMoves(sans);
    }, []);

    // Listen to everything the server sends
    useEffect(() => {
        if (!socket) return;

        const onMessage = (event: MessageEvent) => {
            const message = JSON.parse(event.data);
            const p = message.payload;

            switch (message.type) {
                case GAME_ADDED:
                    setSearchState({ socket, status: 'waiting' });
                    break;

                case MATCH_FOUND:
                    setSearchState({ socket, status: 'matched' });
                    break;

                case SEARCH_CANCELLED:
                    setSearchState(null);
                    setMessage(null);
                    break;

                case INIT_GAME:
                    setRematch('idle');
                    setAbortDeadline(p.abortInMs ? Date.now() + p.abortInMs : null);
                    setDrawOfferBy(null);
                    setSearchState(null);
                    setResult(null);
                    setNotFound(false);
                    setMessage(null);
                    setGame({ gameId: p.gameId, white: p.whitePlayer, black: p.blackPlayer });
                    loadMoves(p.moves ?? []);
                    syncClock(p.timeMs ?? totalRef.current, 0, 0, 'w');
                    joinedOn.current = socket;
                    setOpponentAway(null);
                    router.push(`/game/${p.gameId}`);
                    break;

                case ACTIVE_GAME:
                    //The server says we are already in a game..
                    setSearchState(null);
                    router.push(`/game/${p.gameId}`);
                    break;

                case GAME_ALERT:
                    setSearchState(null);   //Only when searching
                    setMessage(p?.message ?? 'Something happened');
                    break;

                case MOVE:
                    try {
                        const played = applyMove(chessRef.current, p.move);
                        setFen(chessRef.current.fen());
                        setMoves((prev) => [...prev, played.san]);
                        syncClock(
                            totalRef.current,
                            p.player1TimeConsumed,
                            p.player2TimeConsumed,
                            chessRef.current.turn(),
                        );
                        setAbortDeadline(p.abortInMs ? Date.now() + p.abortInMs : null);
                    } catch {
                        console.error('Server sent a move we cannot play', p.move);
                    }
                    break;

                case GAME_JOINED:
                    setAbortDeadline(p.abortInMs ? Date.now() + p.abortInMs : null);
                    setDrawOfferBy(p.drawOfferedBy ?? null);
                    setResult(null);
                    setNotFound(false);
                    setGame({ gameId: p.gameId, white: p.whitePlayer, black: p.blackPlayer });
                    loadMoves(p.moves ?? []);
                    syncClock(
                        p.timeMs ?? totalRef.current,
                        p.player1TimeConsumed,
                        p.player2TimeConsumed,
                        chessRef.current.turn(),
                    );
                    joinedOn.current = socket;
                    break;

                case GAME_ENDED:
                    setRematch(
                        p.rematchAvailable === false ? 'gone' : p.rematchOfferedBy
                            ? (p.rematchOfferedBy === myId ? 'sent' : 'received')
                            : 'idle',
                    );
                    setAbortDeadline(null);
                    setDrawOfferBy(null);
                    setOpponentAway(null);
                    if (p.whitePlayer && p.blackPlayer) {
                        setGame((prev) => ({
                            gameId: prev?.gameId ?? pendingJoin.current,
                            white: p.whitePlayer,
                            black: p.blackPlayer,
                        }));
                        if (Array.isArray(p.moves)) loadMoves(p.moves);
                    }
                    setResult({
                        result: p.result,
                        status: p.status,
                        reason: describeEnd(chessRef.current, p.status, p.result),
                    });
                    setClock((prev) => {
                        if (!prev.active) return prev;
                        const spent = p.status === 'TIME_UP' ? Infinity : Date.now() - prev.syncedAt;
                        return prev.active === 'w'
                            ? { ...prev, white: Math.max(0, prev.white - spent), active: null }
                            : { ...prev, black: Math.max(0, prev.black - spent), active: null };
                    });
                    break;

                case GAME_NOT_FOUND:
                    setNotFound(true);
                    break;

                case GAME_ALERT:
                    setSearchState((s) => (s?.status === 'searching' ? null : s));
                    setMessage(p?.message ?? 'Something happened');
                    break;

                case OPPONENT_DISCONNECTED:
                    if (p.userId !== myId) setOpponentAway({ until: Date.now() + p.graceMs });
                    break;

                case OPPONENT_RECONNECTED:
                    setOpponentAway(null);
                    break;

                case DRAW_OFFERED:
                    setDrawOfferBy(p.by);
                    break;

                case DRAW_DECLINED:
                    setDrawOfferBy(null);
                    showNotice('Draw offer declined');
                    break;

                case GAME_NOTICE:
                    showNotice(p?.message ?? 'Something happened');
                    break;

                case GAME_ABORTED: {
                    setAbortDeadline(null);
                    setDrawOfferBy(null);
                    setOpponentAway(null);
                    setClock((prev) => ({ ...prev, active: null }));
                    const who = p?.slow === 'w' ? 'White' : p?.slow === 'b' ? 'Black' : null;
                    setResult({
                        result: 'NONE',
                        status: 'ABORTED',
                        reason: who
                            ? `${who} did not move in time. No result was recorded.`
                            : 'No result was recorded.',
                    });
                    break;
                }

                case REMATCH_OFFERED:
                    if (p.by !== myId) setRematch('received');
                    break;

                case REMATCH_DECLINED:
                    setRematch('gone');
                    showNotice('Rematch declined');
                    break;

                case REMATCH_UNAVAILABLE:
                    setRematch('gone');
                    showNotice('Rematch is no longer available');
                    break;
            }
        };

        socket.addEventListener('message', onMessage);
        return () => socket.removeEventListener('message', onMessage);
    }, [socket, router, loadMoves, syncClock, myId, showNotice]);

    const send = useCallback(
        (obj: unknown) => {
            if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(obj));
        },
        [socket],
    );

    const askedOn = useRef<WebSocket | null>(null);
    useEffect(() => {
        if (!socket || game) return;
        if (askedOn.current === socket) return;
        askedOn.current = socket;
        send({ type: RESUME_GAME });
    }, [socket, game, send]);

    const findGame = useCallback(() => {
        if (!socket) return;
        setResult(null);
        setMessage(null);
        setSearchState({ socket, status: 'searching' });
        // safety net: never stay stuck on "searching"
        setTimeout(() => setSearchState((s) => (s?.status === 'searching' ? null : s)), 8000);
        send({ type: INIT_GAME });
    }, [send, socket]);

    const cancelSearch = useCallback(() => {
        if (!socket || searchStatus !== 'waiting') return;
        setSearchState({ socket, status: 'cancelling' }); // wait for the server to confirm
        send({ type: CANCEL_SEARCH });
        setTimeout(() => setSearchState((s) => (s?.status === 'cancelling' ? null : s)), 5000);
    }, [send, socket, searchStatus]);

    const joinGame = useCallback(
        (gameId: string) => {
            pendingJoin.current = gameId;
            setNotFound(false);
            setClock((c) => ({ ...c, active: null, syncedAt: 0 }));
            send({ type: JOIN_ROOM, payload: { gameId } });
        },
        [send],
    );

    // After a reconnect we have a NEW socket: ask the server to put us back in our game
    useEffect(() => {
        if (!socket || !game || result) return;
        if (joinedOn.current === socket) return; // this socket already got the game
        joinedOn.current = socket;
        joinGame(game.gameId);
    }, [socket, game, result, joinGame]);

    // We do NOT change the board here. We ask the server, and the board
    // changes when the server's "move" message comes back (server = boss).
    const sendMove = useCallback(
        (from: string, to: string, promotion: string = 'q') => {
            if (!game || result) return;
            const copy = new Chess(chessRef.current.fen());
            let move;
            try {
                move = copy.move({ from, to, promotion });
            } catch {
                return; // illegal move
            }
            send({ type: MOVE, payload: { gameId: game.gameId, move } });
        },
        [game, result, send],
    );

    const resign = useCallback(() => {
        if (game) send({ type: EXIT_GAME, payload: { gameId: game.gameId } });
    }, [game, send]);

    const offerDraw = useCallback(() => {
        if (game) send({ type: OFFER_DRAW, payload: { gameId: game.gameId } });
    }, [game, send]);

    const acceptDraw = useCallback(() => {
        if (game) send({ type: ACCEPT_DRAW, payload: { gameId: game.gameId } });
    }, [game, send]);

    const declineDraw = useCallback(() => {
        if (game) send({ type: DECLINE_DRAW, payload: { gameId: game.gameId } });
    }, [game, send]);

    const abortGame = useCallback(() => {
        if (game) send({ type: ABORT_GAME, payload: { gameId: game.gameId } });
    }, [game, send]);

    const offerRematch = useCallback(() => {
        if (!game) return;
        setRematch('sent');
        send({ type: OFFER_REMATCH, payload: { gameId: game.gameId } });
    }, [game, send]);

    const acceptRematch = useCallback(() => {
        if (game) send({ type: ACCEPT_REMATCH, payload: { gameId: game.gameId } });
    }, [game, send]);

    const declineRematch = useCallback(() => {
        if (!game) return;
        setRematch('gone');
        send({ type: DECLINE_REMATCH, payload: { gameId: game.gameId } });
    }, [game, send]);

    const myColour: 'w' | 'b' = game && user && game.black.id === user.id ? 'b' : 'w';

    return (
        <GameContext.Provider
            value={{ game, fen, moves, result, notFound, message, myColour, clock, findGame, joinGame, sendMove, resign, cancelSearch, searchStatus, opponentAway, drawOfferBy, notice, offerDraw, acceptDraw, declineDraw, abortGame, abortDeadline, rematch, offerRematch, acceptRematch, declineRematch }}
        >
            {children}
        </GameContext.Provider>
    );
}

export function useGame() {
    const ctx = useContext(GameContext);
    if (!ctx) throw new Error('useGame must be used inside <GameProvider>');
    return ctx;
}