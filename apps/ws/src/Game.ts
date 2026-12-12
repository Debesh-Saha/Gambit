import { Chess, Move, Square } from 'chess.js';
import { DRAW_DECLINED, DRAW_OFFERED, GAME_ABORTED, GAME_ALERT, GAME_ENDED, GAME_NOTICE, INIT_GAME, MOVE, OPPONENT_DISCONNECTED, OPPONENT_RECONNECTED } from './messages';
import { db } from './db';
import { randomUUID } from 'crypto';
import { socketManager, User } from './SocketManager';
import { AuthProvider } from '@repo/db';
import { getOutcome, timeoutResult } from './outcome';

type GAME_STATUS = 'IN_PROGRESS' | 'COMPLETED' | 'ABANDONED' | 'TIME_UP' | 'PLAYER_EXIT';
type GAME_RESULT = "WHITE_WINS" | "BLACK_WINS" | "DRAW";

export const GAME_TIME_MS = 10 * 60 * 1000;
const DISCONNECT_GRACE_MS = 30 * 1000;
const FIRST_MOVES_TIMEOUT_MS = 30 * 1000;
const PROMOTION_PIECES = ['q', 'r', 'b', 'n'] as const;

export function isPromoting(chess: Chess, from: Square, to: Square) {
    if (!from) {
        return false;
    }

    const piece = chess.get(from);

    if (piece?.type !== 'p') {
        return false;
    }

    if (piece.color !== chess.turn()) {
        return false;
    }

    if (!['1', '8'].some((it) => to.endsWith(it))) {
        return false;
    }

    return chess
        .moves({ square: from, verbose: true })
        .map((it) => it.to)
        .includes(to);
}

export class Game {
    public gameId: string;
    public player1UserId: string;
    public player2UserId: string | null;
    public board: Chess;
    private moveCount = 0;
    private timer: NodeJS.Timeout | null = null;
    private moveTimer: NodeJS.Timeout | null = null;
    public result: GAME_RESULT | null = null;
    private player1TimeConsumed = 0;
    private player2TimeConsumed = 0;
    private startTime = new Date(Date.now());
    private lastMoveTime = new Date(Date.now());
    private disconnectTimers = new Map<string, NodeJS.Timeout>();
    // set by GameManager, so a game removes itself when it ends for ANY reason
    public onEnd: ((gameId: string) => void) | null = null;
    public started = false; //true once the game starts
    public drawOfferedBy: string | null = null;
    private lastOfferAtPly = new Map<string, number>();
    public aborted = false;
    private startTimer: NodeJS.Timeout | null = null;
    private startDeadline: number | null = null;

    constructor(player1UserId: string, player2UserId: string | null, gameId?: string, startTime?: Date) {
        this.player1UserId = player1UserId;
        this.player2UserId = player2UserId;
        this.board = new Chess();
        this.gameId = gameId ?? randomUUID();
        if (startTime) {
            this.startTime = startTime;
            this.lastMoveTime = startTime;
        }
    }

    seedMoves(moves: {
        id: string;
        gameId: string;
        moveNumber: number;
        from: string;
        to: string;
        comments: string | null;
        timeTaken: number | null;
        createdAt: Date;
        san: string | null;
    }[]) {
        console.log(moves);
        moves.forEach((move) => {
            try {
                // replay by SAN: it carries the promotion piece (e8=N), which from/to alone does not
                if (move.san) {
                    this.board.move(move.san);
                } else {
                    this.board.move({ from: move.from, to: move.to, promotion: 'q' });
                }
            } catch {
                // old rows with a missing or odd SAN: fall back to from/to
                this.board.move({ from: move.from, to: move.to, promotion: 'q' });
            }
        });
        this.moveCount = moves.length;
        const lastMove = moves[moves.length - 1];
        if (lastMove !== undefined) {
            this.lastMoveTime = lastMove.createdAt;
        }

        moves.map((move, index) => {
            if (move.timeTaken) {
                if (index % 2 === 0) {
                    this.player1TimeConsumed += move.timeTaken;
                } else {
                    this.player2TimeConsumed += move.timeTaken;
                }
            }
        });
        this.started = true;
        this.resetAbandonTimer();
        this.resetMoveTimer();
        this.resetStartTimer();
    }

    async updateSecondPlayer(player2UserId: string) {
        this.player2UserId = player2UserId;

        const users = await db.user.findMany({
            where: {
                id: {
                    in: [this.player1UserId, this.player2UserId ?? ''],
                },
            },
        });

        try {
            await this.createGameInDb();
        } catch (e) {
            console.error(e);
            // creation failed: free both players instead of leaving them stuck in a game that doesn't exist
            socketManager.broadcast(
                this.gameId,
                JSON.stringify({
                    type: GAME_ALERT,
                    payload: { message: 'Could not start the game. Please try again.' },
                }),
            );
            this.onEnd?.(this.gameId);
            return;
        }

        const WhitePlayer = users.find((user) => user.id === this.player1UserId);
        const BlackPlayer = users.find((user) => user.id === this.player2UserId);

        socketManager.broadcast(
            this.gameId,
            JSON.stringify({
                type: INIT_GAME,
                payload: {
                    gameId: this.gameId,
                    whitePlayer: {
                        name: WhitePlayer?.name,
                        id: this.player1UserId,
                        isGuest: WhitePlayer?.provider === AuthProvider.GUEST,
                    },
                    blackPlayer: {
                        name: BlackPlayer?.name,
                        id: this.player2UserId,
                        isGuest: BlackPlayer?.provider === AuthProvider.GUEST,
                    },
                    fen: this.board.fen(),
                    moves: [],
                    timeMs: GAME_TIME_MS,
                    abortInMs: FIRST_MOVES_TIMEOUT_MS,
                },
            }),
        );
        this.started = true;
        this.resetStartTimer();
    }

    async createGameInDb() {
        this.startTime = new Date(Date.now());
        this.lastMoveTime = this.startTime;

        const game = await db.game.create({
            data: {
                id: this.gameId,
                timeControl: 'CLASSICAL',
                status: 'IN_PROGRESS',
                startAt: this.startTime,
                currentFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
                whitePlayer: {
                    connect: {
                        id: this.player1UserId,
                    },
                },
                blackPlayer: {
                    connect: {
                        id: this.player2UserId ?? '',
                    },
                },
            },
            include: {
                whitePlayer: true,
                blackPlayer: true,
            },
        });
        this.gameId = game.id;
    }

    async addMoveToDb(move: Move, moveTimestamp: Date) {
        // one statement = atomic by itself, one round trip
        await db.move.create({
            data: {
                gameId: this.gameId,
                moveNumber: this.moveCount + 1,
                from: move.from,
                to: move.to,
                before: move.before,
                after: move.after,
                createdAt: moveTimestamp,
                timeTaken: moveTimestamp.getTime() - this.lastMoveTime.getTime(),
                san: move.san,
            },
        });
    }

    async makeMove(user: User, move: Move) {
        // validate the type of move using zod
        if (this.board.turn() === 'w' && user.userId !== this.player1UserId) {
            return;
        }

        if (this.board.turn() === 'b' && user.userId !== this.player2UserId) {
            return;
        }

        if (this.result || this.aborted) {
            console.error(`User ${user.userId} is making a move post game completion`);
            return;
        }

        const moveTimestamp = new Date(Date.now());

        //a pawn promoting needs a choice: use the player's choice or fallback to queen
        const promotion = isPromoting(this.board, move.from, move.to) ?
            (PROMOTION_PIECES.find((p) => p === move.promotion) ?? 'q') : undefined;

        let played: Move;

        try {
            played = this.board.move({
                from: move.from,
                to: move.to,
                ...(promotion ? { promotion } : {}),
            });
        } catch (e) {
            console.error('Error while making move');
            return;
        }

        try {
            await this.addMoveToDb(played, moveTimestamp);
        } catch (err) {
            console.error('Could not save move, undoing it', err);
            this.board.undo();
            return;
        }

        // moving on without answering a draw offer counts as declining it
        if (this.drawOfferedBy && this.drawOfferedBy !== user.userId) {
            this.drawOfferedBy = null;
            socketManager.broadcast(this.gameId, JSON.stringify({ type: DRAW_DECLINED }));
        }

        if (this.board.turn() === 'b') {
            this.player1TimeConsumed += moveTimestamp.getTime() - this.lastMoveTime.getTime();
        }
        if (this.board.turn() === 'w') {
            this.player2TimeConsumed += moveTimestamp.getTime() - this.lastMoveTime.getTime();
        }

        this.resetAbandonTimer();
        this.resetMoveTimer();
        this.lastMoveTime = moveTimestamp;

        socketManager.broadcast(
            this.gameId,
            JSON.stringify({
                type: MOVE,
                payload: {
                    move: played,
                    player1TimeConsumed: this.player1TimeConsumed,
                    player2TimeConsumed: this.player2TimeConsumed,
                    abortInMs: this.moveCount + 1 < 2 ? FIRST_MOVES_TIMEOUT_MS : null,
                },
            }),
        );

        const outcome = getOutcome(this.board);
        if (outcome) {
            await this.endGame('COMPLETED', outcome.result);
        }

        this.moveCount++;
        this.resetStartTimer();
    }

    getPlayer1TimeConsumed() {
        if (this.board.turn() === 'w') {
            return this.player1TimeConsumed + (new Date(Date.now()).getTime() - this.lastMoveTime.getTime());
        }
        return this.player1TimeConsumed;
    }

    getPlayer2TimeConsumed() {
        if (this.board.turn() === 'b') {
            return this.player2TimeConsumed + (new Date(Date.now()).getTime() - this.lastMoveTime.getTime());
        }
        return this.player2TimeConsumed;
    }

    async resetAbandonTimer() {
        if (this.timer) {
            clearTimeout(this.timer);
        }
        this.timer = setTimeout(() => {
            this.endGame("ABANDONED", this.board.turn() === 'b' ? 'WHITE_WINS' : 'BLACK_WINS');
        }, 60 * 1000); //For testing purpose- 60*1000*10 but for dev- 60*1000
    }

    async resetMoveTimer() {
        if (this.moveTimer) {
            clearTimeout(this.moveTimer)
        }
        const turn = this.board.turn();
        const timeLeft = GAME_TIME_MS - (turn === 'w' ? this.player1TimeConsumed : this.player2TimeConsumed);

        this.moveTimer = setTimeout(() => {
            this.endGame('TIME_UP', timeoutResult(this.board, turn));
        }, timeLeft);
    }

    async exitGame(user: User) {
        if (user.userId !== this.player1UserId && user.userId !== this.player2UserId) return;
        await this.endGame('PLAYER_EXIT', user.userId === this.player2UserId ? 'WHITE_WINS' : 'BLACK_WINS');
    }

    playerDisconnected(userId: string) {
        if (this.result || !this.player2UserId) return;
        if (userId !== this.player1UserId && userId !== this.player2UserId) return;
        if (this.disconnectTimers.has(userId)) return;

        const leaverIsWhite = userId === this.player1UserId;
        this.disconnectTimers.set(
            userId,
            setTimeout(() => {
                this.disconnectTimers.delete(userId);
                this.endGame('ABANDONED', leaverIsWhite ? 'BLACK_WINS' : 'WHITE_WINS');
            }, DISCONNECT_GRACE_MS),
        );

        socketManager.broadcast(
            this.gameId,
            JSON.stringify({
                type: OPPONENT_DISCONNECTED,
                payload: { userId, graceMs: DISCONNECT_GRACE_MS },
            }),
        );
    }

    playerReconnected(userId: string) {
        const timer = this.disconnectTimers.get(userId);
        if (!timer) return;
        clearTimeout(timer);
        this.disconnectTimers.delete(userId);

        socketManager.broadcast(
            this.gameId,
            JSON.stringify({ type: OPPONENT_RECONNECTED, payload: { userId } }),
        );
    }

    async endGame(status: GAME_STATUS, result: GAME_RESULT) {
        if (this.result || this.aborted) return;
        this.result = result;
        const updatedGame = await db.game.update({
            data: {
                status,
                result: result,
                currentFen: this.board.fen(),   //Final position, saved once
            },
            where: {
                id: this.gameId,
            },
            include: {
                moves: {
                    orderBy: {
                        moveNumber: 'asc',
                    },
                },
                blackPlayer: true,
                whitePlayer: true,
            }
        });

        socketManager.broadcast(
            this.gameId,
            JSON.stringify({
                type: GAME_ENDED,
                payload: {
                    result,
                    status,
                    moves: updatedGame.moves,
                    blackPlayer: {
                        id: updatedGame.blackPlayer.id,
                        name: updatedGame.blackPlayer.name,
                    },
                    whitePlayer: {
                        id: updatedGame.whitePlayer.id,
                        name: updatedGame.whitePlayer.name,
                    },
                },
            }),
        );
        this.clearTimer();
        this.clearMoveTimer();
        this.disconnectTimers.forEach((t) => clearTimeout(t));
        this.disconnectTimers.clear();
        this.onEnd?.(this.gameId);
        this.clearStartTimer();
    }

    // After rebuilding a game from the database: did the server crash right after the final move?
    async finishIfOver(): Promise<boolean> {
        if (this.result) return true;
        const outcome = getOutcome(this.board);
        if (!outcome) return false;
        await this.endGame('COMPLETED', outcome.result);
        return true;
    }

    private isPlayer(userId: string) {
        return userId === this.player1UserId || userId === this.player2UserId;
    }

    private isFinished() {
        return !!this.result || this.aborted;
    }

    offerDraw(user: User) {
        if (this.isFinished() || !this.player2UserId || !this.isPlayer(user.userId)) return;
        if (this.moveCount < 2) return; // before that, players can abort instead

        // the opponent already offered: offering back means "yes"
        if (this.drawOfferedBy && this.drawOfferedBy !== user.userId) {
            this.acceptDraw(user);
            return;
        }
        if (this.drawOfferedBy === user.userId) return; // already offered

        const last = this.lastOfferAtPly.get(user.userId);
        if (last !== undefined && this.moveCount - last < 2) {
            user.socket.send(
                JSON.stringify({
                    type: GAME_NOTICE,
                    payload: { message: 'Play a move before offering a draw again.' },
                }),
            );
            return;
        }

        this.lastOfferAtPly.set(user.userId, this.moveCount);
        this.drawOfferedBy = user.userId;
        socketManager.broadcast(
            this.gameId,
            JSON.stringify({ type: DRAW_OFFERED, payload: { by: user.userId } }),
        );
    }

    async acceptDraw(user: User) {
        if (this.isFinished() || !this.isPlayer(user.userId)) return;
        if (!this.drawOfferedBy || this.drawOfferedBy === user.userId) return; // nothing to accept
        this.drawOfferedBy = null;
        await this.endGame('COMPLETED', 'DRAW');
    }

    declineDraw(user: User) {
        if (this.isFinished() || !this.isPlayer(user.userId)) return;
        if (!this.drawOfferedBy || this.drawOfferedBy === user.userId) return;
        this.drawOfferedBy = null;
        socketManager.broadcast(this.gameId, JSON.stringify({ type: DRAW_DECLINED }));
    }

    private clearStartTimer() {
        if (this.startTimer) clearTimeout(this.startTimer);
        this.startTimer = null;
        this.startDeadline = null;
    }

    // While fewer than 2 moves have been played, each move must come within 30 seconds
    // of the previous event, otherwise the game is aborted (no result).
    private resetStartTimer() {
        this.clearStartTimer();
        if (this.moveCount >= 2 || this.isFinished()) return;

        const slow = this.board.turn(); // the side that has to move now
        this.startDeadline = Date.now() + FIRST_MOVES_TIMEOUT_MS;
        this.startTimer = setTimeout(() => {
            this.abortForInactivity(slow);
        }, FIRST_MOVES_TIMEOUT_MS);
    }

    // milliseconds left before an automatic abort, or null if no such timer is running
    getAbortInMs(): number | null {
        if (!this.startDeadline) return null;
        return Math.max(0, this.startDeadline - Date.now());
    }

    // Removes a game that barely started and tells everyone. Returns false if the database refused.
    private async performAbort(slow?: 'w' | 'b'): Promise<boolean> {
        this.aborted = true; // block moves while we clean up
        try {
            await db.$transaction([
                db.move.deleteMany({ where: { gameId: this.gameId } }),
                db.game.delete({ where: { id: this.gameId } }),
            ]);
        } catch (e) {
            console.error('Could not abort game', e);
            this.aborted = false;
            return false;
        }

        this.clearTimer();
        this.clearMoveTimer();
        this.clearStartTimer();
        this.disconnectTimers.forEach((t) => clearTimeout(t));
        this.disconnectTimers.clear();

        socketManager.broadcast(
            this.gameId,
            JSON.stringify({ type: GAME_ABORTED, payload: { gameId: this.gameId, slow } }),
        );
        this.onEnd?.(this.gameId);
        return true;
    }

    // a player pressed "Abort game"
    async abortGame(user: User) {
        if (this.isFinished() || !this.started || !this.isPlayer(user.userId)) return;
        if (this.moveCount >= 2) return; // too late to abort: resign instead
        const ok = await this.performAbort();
        if (!ok) {
            user.socket.send(
                JSON.stringify({
                    type: GAME_NOTICE,
                    payload: { message: 'Could not abort the game. Please try again.' },
                }),
            );
        }
    }

    // the player who had to move did not do it in time
    private async abortForInactivity(slow: 'w' | 'b') {
        if (this.isFinished() || this.moveCount >= 2) return;
        const ok = await this.performAbort(slow);
        if (!ok) this.resetStartTimer(); // the database refused: try again in 30 seconds
    }

    clearMoveTimer() {
        if (this.moveTimer) clearTimeout(this.moveTimer);
    }

    setTimer(timer: NodeJS.Timeout) {
        this.timer = timer;
    }

    clearTimer() {
        if (this.timer) clearTimeout(this.timer);
    }
}