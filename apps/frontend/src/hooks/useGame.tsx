'use client';

import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Chess } from "chess.js";
import { useSocket } from "./useSocket";
import { useUser } from "./useUser";
import { useNotice } from "./game/useNotice";
import { useClock } from "./game/useClock";
import type { ClockState } from "./game/useClock";
import { useSearch } from "./game/useSearch";
import type { SearchStatus } from "./game/useSearch";
import { useInvite } from "./game/useInvite";
import { useRematch } from "./game/useRematch";
import type { RematchStatus } from "./game/useRematch";
import { useGameActions } from "./game/useGameActions";
import { ACTIVE_GAME, GAME_ABORTED, GAME_ALERT, GAME_ENDED, GAME_JOINED, GAME_NOT_FOUND, INIT_GAME, JOIN_ROOM, MOVE, OPPONENT_DISCONNECTED, OPPONENT_RECONNECTED, RESUME_GAME, SEARCH_CANCELLED, } from "@/lib/messages";
import { applyMove, describeEnd } from "@/lib/chess";

// other files import these types from here
export type { ClockState, SearchStatus, RematchStatus };

export interface Player {
    id: string;
    name: string;
    isGuest: boolean;
}
export interface GameInfo {
    gameId: string;
    white: Player;
    black: Player;
    timeControl?: string;
}
export interface GameResult {
    result: string;
    status: string;
    reason: string;
}

interface GameContextValue {
    game: GameInfo | null;
    fen: string;
    moves: string[];
    result: GameResult | null;
    notFound: boolean;
    message: string | null;
    myColour: 'w' | 'b';
    clock: ClockState;
    findGame: (timeControl: string) => void;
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
    inviteCode: string | null;
    inviteError: string | null;
    inviteTimeControl: string | null;
    createInvite: (timeControl: string) => void;
    cancelInvite: () => void;
    joinInvite: (code: string) => void;
}

const GameContext = createContext<GameContextValue | null>(null);

export function GameProvider({ children }: { children: ReactNode }) {
    const socket = useSocket();
    const { user } = useUser();
    const router = useRouter();
    const chessRef = useRef(new Chess());
    const pendingJoin = useRef('');
    const joinedOn = useRef<WebSocket | null>(null);
    const askedOn = useRef<WebSocket | null>(null);
    const myId = user?.id ? String(user.id) : undefined;

    const [game, setGame] = useState<GameInfo | null>(null);
    const [fen, setFen] = useState(chessRef.current.fen());
    const [moves, setMoves] = useState<string[]>([]);
    const [result, setResult] = useState<GameResult | null>(null);
    const [notFound, setNotFound] = useState(false);
    const [message, setMessage] = useState<string | null>(null);
    const [opponentAway, setOpponentAway] = useState<{ until: number } | null>(null);
    const [abortDeadline, setAbortDeadline] = useState<number | null>(null);

    const send = useCallback(
        (obj: unknown) => {
            if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(obj));
        },
        [socket],
    );

    //feature hooks: each one owns its state, its actions and its messages
    const { notice, showNotice, handleMessage: handleNotice } = useNotice();

    const { clock, totalRef, sync: syncClock, freeze: freezeClock, stop: stopClock, hide: hideClock } = useClock();

    const { searchStatus, find, cancel: cancelSearch, reset: resetSearch, handleMessage: handleSearch } = useSearch(socket, send);

    const { inviteCode, inviteError, inviteTimeControl, createInvite, cancelInvite, joinInvite, reset: resetInvite, handleMessage: handleInvite } = useInvite(send);

    const { rematch, offer: offerRematch, accept: acceptRematch, decline: declineRematch, reset: resetRematch, fromEnded, handleMessage: handleRematch } = useRematch(send, game?.gameId, myId, showNotice);

    const { drawOfferBy, offerDraw, acceptDraw, declineDraw, abortGame, resign, reset: resetActions, fromJoined, handleMessage: handleActions } = useGameActions(send, game?.gameId, showNotice);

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

            //Messages that belong to a feature go to that feature first
            if (
                handleInvite(message.type, p) || handleSearch(message.type) || handleRematch(message.type, p) || handleActions(message.type, p) || handleNotice(message.type, p)
            ) return;

            //The rest is the core of the game itself
            switch (message.type) {
                case SEARCH_CANCELLED:
                    resetSearch();
                    setMessage(null);
                    break;

                case INIT_GAME:
                    resetRematch();
                    resetActions();
                    resetSearch();
                    resetInvite();
                    setAbortDeadline(p.abortInMs ? Date.now() + p.abortInMs : null);
                    setResult(null);
                    setNotFound(false);
                    setMessage(null);
                    setGame({ gameId: p.gameId, white: p.whitePlayer, black: p.blackPlayer, timeControl: p.timeControl });
                    loadMoves(p.moves ?? []);
                    syncClock(p.timeMs ?? totalRef.current, 0, 0, 'w');
                    joinedOn.current = socket;
                    setOpponentAway(null);
                    router.push(`/game/${p.gameId}`);
                    break;

                case ACTIVE_GAME:
                    //The server says we are already in a game..
                    resetSearch();
                    router.push(`/game/${p.gameId}`);
                    break;

                case GAME_ALERT:
                    resetSearch();   //Only when searching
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
                    fromJoined(p);
                    setResult(null);
                    setNotFound(false);
                    setGame({ gameId: p.gameId, white: p.whitePlayer, black: p.blackPlayer, timeControl: p.timeControl });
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
                    fromEnded(p);
                    resetActions();
                    setAbortDeadline(null);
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
                    freezeClock(p.status);
                    break;

                case GAME_NOT_FOUND:
                    setNotFound(true);
                    break;

                case OPPONENT_DISCONNECTED:
                    if (p.userId !== myId) setOpponentAway({ until: Date.now() + p.graceMs });
                    break;

                case OPPONENT_RECONNECTED:
                    setOpponentAway(null);
                    break;

                case GAME_ABORTED: {
                    setAbortDeadline(null);
                    resetActions();
                    setOpponentAway(null);
                    stopClock();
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
            }
        };

        socket.addEventListener('message', onMessage);
        return () => socket.removeEventListener('message', onMessage);
    }, [
        socket, router, myId, loadMoves, syncClock, totalRef, freezeClock, stopClock,
        handleInvite, handleSearch, handleRematch, handleActions, handleNotice,
        resetSearch, resetInvite, resetRematch, resetActions, fromEnded, fromJoined,
    ]);

    // On a fresh connection with no game: ask the server if we are already playing
    useEffect(() => {
        if (!socket || game) return;
        if (askedOn.current === socket) return;
        askedOn.current = socket;
        send({ type: RESUME_GAME });
    }, [socket, game, send]);

    const findGame = useCallback((timeControl: string) => {
        setResult(null);
        setMessage(null);
        find(timeControl);
    }, [find]);

    const joinGame = useCallback(
        (gameId: string) => {
            pendingJoin.current = gameId;
            setNotFound(false);
            hideClock();
            send({ type: JOIN_ROOM, payload: { gameId } });
        },
        [send, hideClock],
    );

    // After a reconnect we have a NEW socket: ask the server to put us back in our game
    useEffect(() => {
        if (!socket || !game || result) return;
        if (joinedOn.current === socket) return; // this socket already got the game
        joinedOn.current = socket;
        joinGame(game.gameId);
    }, [socket, game, result, joinGame]);

    //We do NOT change the board here. We ask the server, and the board
    //changes when the server's "move" message comes back (server = boss).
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

    const myColour: 'w' | 'b' = game && user && game.black.id === user.id ? 'b' : 'w';

    return (
        <GameContext.Provider
            value={{
                game, fen, moves, result, notFound, message, myColour, clock,
                findGame, joinGame, sendMove, resign, cancelSearch, searchStatus,
                opponentAway, drawOfferBy, notice, offerDraw, acceptDraw, declineDraw,
                abortGame, abortDeadline, rematch, offerRematch, acceptRematch, declineRematch,
                inviteCode, inviteError, inviteTimeControl, createInvite, cancelInvite, joinInvite,
            }}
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