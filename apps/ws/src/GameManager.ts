import { WebSocket } from "ws";
import { GAME_OVER, INIT_GAME, JOIN_GAME, MOVE, OPPONENT_DISCONNECTED, JOIN_ROOM, GAME_JOINED, GAME_NOT_FOUND, GAME_ALERT, GAME_ADDED, GAME_ENDED, EXIT_GAME, CANCEL_SEARCH, MATCH_FOUND, SEARCH_CANCELLED, ACTIVE_GAME, RESUME_GAME, OFFER_DRAW, ACCEPT_DRAW, DECLINE_DRAW, ABORT_GAME, OFFER_REMATCH, ACCEPT_REMATCH, DECLINE_REMATCH, REMATCH_OFFERED, REMATCH_DECLINED, REMATCH_UNAVAILABLE } from "./messages";
import { Square } from "chess.js";
import { socketManager, User } from "./SocketManager";
import { Game, isPromoting, GAME_TIME_MS } from "./Game";
import { db } from "./db";
import { GameStatus } from "@repo/db";

const RECENT_GAME_TTL_MS = 2 * 60 * 1000; //Rematch time window..

interface RematchRecord {
    whiteId: string;
    blackId: string;
    offeredBy: string | null;
    timer: NodeJS.Timeout;
}

export class GameManager {
    private games: Game[];
    private pendingGameId: string | null;
    private users: User[];
    private pendingUser: User | null;
    private rematches = new Map<string, RematchRecord>();

    constructor() {
        this.games = [];
        this.pendingGameId = null;
        this.users = [];
        this.pendingUser = null;
    }

    addUser(user: User) {
        this.users.push(user);
        this.addHandler(user);
    }

    removeUser(socket: WebSocket) {
        const user = this.users.find((user) => user.socket === socket);
        if (!user) {
            console.error("User not found?");
            return;
        }
        this.users = this.users.filter((user) => user.socket !== socket);
        this.cancelPendingGame(user, false);

        // was this connection part of a live game?
        const game = this.games.find(
            (g) =>
                !g.result &&
                g.player2UserId &&
                (g.player1UserId === user.userId || g.player2UserId === user.userId),
        );

        socketManager.removeUser(user);

        // start the "come back" countdown, unless another tab of the same account is still in the game
        if (game && !socketManager.hasUser(game.gameId, user.userId)) {
            game.playerDisconnected(user.userId);
        }
    }

    private cancelPendingGame(user: User, leaveRoom: boolean): boolean {
        // only the player who is actually waiting (this very socket) can cancel
        if (!this.pendingGameId || this.pendingUser?.socket !== user.socket) return false;

        this.removeGame(this.pendingGameId);
        this.pendingGameId = null;
        this.pendingUser = null;
        if (leaveRoom) socketManager.removeUser(user);
        return true;
    }

    //The live game this aacount is playing right now.. if any..
    private findActiveGame(userId: string): Game | undefined {
        return this.games.find(
            (g) =>
                !g.result &&
                g.player2UserId &&
                (g.player1UserId === userId || g.player2UserId === userId),
        );
    }

    //Put this connection back into the player's game and.. if it is running send them there..
    private resumeActiveGame(user: User) {
        const game = this.findActiveGame(user.userId);
        if (!game) return;

        socketManager.addUser(user, game.gameId); //So this connection gets every message of the game
        game.playerReconnected(user.userId);      //Cancels a running "come back" countdown

        if (game.started) {
            user.socket.send(
                JSON.stringify({ type: ACTIVE_GAME, payload: { gameId: game.gameId } }),
            );
        }
        //If it hasn't started yet the INIT_GAME announcement is still coming and will reach this connection..
    }

    removeGame(gameId: string) {
        this.games = this.games.filter((g) => g.gameId !== gameId);
    }

    private addHandler(user: User) {
        user.socket.on("message", async (data) => {
            let message;

            try {
                message = JSON.parse(data.toString());
            } catch {
                return;
            }

            if (!message || typeof message.type !== "string") return;

            try {
                if (message.type === INIT_GAME) {
                    if (this.findActiveGame(user.userId)) {
                        this.resumeActiveGame(user);
                        return;
                    }
                    let pendingGame = this.pendingGameId
                        ? this.games.find((x) => x.gameId === this.pendingGameId)
                        : undefined;

                    if (!pendingGame || pendingGame.player2UserId) {
                        pendingGame = undefined;
                        this.pendingGameId = null;
                        this.pendingUser = null;
                    }

                    if (pendingGame) {
                        if (user.userId === pendingGame.player1UserId) {
                            user.socket.send(
                                JSON.stringify({
                                    type: GAME_ALERT,
                                    payload: {
                                        message: "You are already searching for a game in another tab.",
                                    },
                                }),
                            );
                            return;
                        }
                        socketManager.addUser(user, pendingGame.gameId);
                        // clear BEFORE the await, so nobody else can grab the same game
                        this.pendingGameId = null;
                        this.pendingUser = null;
                        // tell both players right away, before the slow database step
                        socketManager.broadcast(
                            pendingGame.gameId,
                            JSON.stringify({ type: MATCH_FOUND }),
                        );
                        await pendingGame.updateSecondPlayer(user.userId);
                    } else {
                        const game = new Game(user.userId, null);
                        game.onEnd = (id) => this.handleGameEnd(id);
                        this.games.push(game);
                        this.pendingGameId = game.gameId;
                        this.pendingUser = user;
                        socketManager.addUser(user, game.gameId);
                        socketManager.broadcast(
                            game.gameId,
                            JSON.stringify({
                                type: GAME_ADDED,
                                gameId: game.gameId,
                            }),
                        );
                    }
                }

                if (message.type === OFFER_DRAW || message.type === ACCEPT_DRAW || message.type === DECLINE_DRAW || message.type === ABORT_GAME) {
                    const game = this.games.find((g) => g.gameId === message.payload?.gameId);
                    if (!game) return;

                    if (message.type === OFFER_DRAW) game.offerDraw(user);
                    if (message.type === ACCEPT_DRAW) await game.acceptDraw(user);
                    if (message.type === DECLINE_DRAW) game.declineDraw(user);
                    if (message.type === ABORT_GAME) await game.abortGame(user);
                }

                if (message.type === CANCEL_SEARCH) {
                    const cancelled = this.cancelPendingGame(user, true);
                    // if it was too late to cancel, say nothing: the game start message follows
                    if (cancelled) {
                        user.socket.send(JSON.stringify({ type: SEARCH_CANCELLED }));
                    }
                }

                if (message.type === RESUME_GAME) {
                    this.resumeActiveGame(user);
                }

                if (message.type === MOVE) {
                    const game = this.games.find((g) => g.gameId === message.payload?.gameId);
                    if (game) {
                        await game.makeMove(user, message.payload.move);
                        if (game.result) this.removeGame(game.gameId);
                    }
                }

                if (message.type === EXIT_GAME) {
                    const game = this.games.find((g) => g.gameId === message.payload?.gameId);
                    if (game) {
                        await game.exitGame(user);
                        if (game.result) this.removeGame(game.gameId);
                    }
                }

                if (message.type === JOIN_ROOM) {
                    const gameId = message.payload?.gameId;
                    if (!gameId) return;

                    let availableGame = this.games.find((game) => game.gameId === gameId);

                    const gameFromDb = await db.game.findUnique({
                        where: { id: gameId },
                        include: {
                            moves: {
                                orderBy: {
                                    moveNumber: "asc",
                                },
                            },
                            blackPlayer: true,
                            whitePlayer: true,
                        },
                    });

                    if (availableGame && !availableGame.player2UserId) {
                        socketManager.addUser(user, availableGame.gameId);
                        await availableGame.updateSecondPlayer(user.userId);
                        return;
                    }

                    if (!gameFromDb) {
                        user.socket.send(
                            JSON.stringify({
                                type: GAME_NOT_FOUND,
                            }),
                        );
                        return;
                    }

                    if (gameFromDb.status !== GameStatus.IN_PROGRESS) {
                        user.socket.send(
                            JSON.stringify({
                                type: GAME_ENDED,
                                payload: {
                                    result: gameFromDb.result,
                                    status: gameFromDb.status,
                                    moves: gameFromDb.moves,
                                    rematchAvailable: this.rematches.has(gameId),
                                    rematchOfferedBy: this.rematches.get(gameId)?.offeredBy ?? null,
                                    blackPlayer: {
                                        id: gameFromDb.blackPlayer.id,
                                        name: gameFromDb.blackPlayer.name,
                                    },
                                    whitePlayer: {
                                        id: gameFromDb.whitePlayer.id,
                                        name: gameFromDb.whitePlayer.name,
                                    },
                                },
                            }),
                        );
                        return;
                    }

                    if (!availableGame) {
                        const game = new Game(
                            gameFromDb?.whitePlayerId!,
                            gameFromDb?.blackPlayerId!,
                            gameFromDb.id,
                            gameFromDb.startAt,
                        );
                        game.onEnd = (id) => this.handleGameEnd(id);

                        game.seedMoves(gameFromDb?.moves || []);
                        this.games.push(game);
                        availableGame = game;

                        // Recovery: server may have crashed right after the final move
                        socketManager.addUser(user, gameId);
                        if (await game.finishIfOver()) return;
                    }

                    console.log(availableGame.getPlayer1TimeConsumed());
                    console.log(availableGame.getPlayer2TimeConsumed());

                    user.socket.send(
                        JSON.stringify({
                            type: GAME_JOINED,
                            payload: {
                                gameId,
                                moves: gameFromDb.moves,
                                blackPlayer: {
                                    id: gameFromDb.blackPlayer.id,
                                    name: gameFromDb.blackPlayer.name,
                                },
                                whitePlayer: {
                                    id: gameFromDb.whitePlayer.id,
                                    name: gameFromDb.whitePlayer.name,
                                },
                                player1TimeConsumed: availableGame.getPlayer1TimeConsumed(),
                                player2TimeConsumed: availableGame.getPlayer2TimeConsumed(),
                                timeMs: GAME_TIME_MS,
                                drawOfferedBy: availableGame.drawOfferedBy,
                                abortInMs: availableGame.getAbortInMs(),
                            },
                        }),
                    );

                    socketManager.addUser(user, gameId);
                    availableGame.playerReconnected(user.userId);
                }

                if (message.type === OFFER_REMATCH || message.type === ACCEPT_REMATCH || message.type === DECLINE_REMATCH) {
                    const gameId = message.payload?.gameId;
                    if (typeof gameId !== "string") return;

                    const record = this.rematches.get(gameId);
                    const isPlayer =
                        !!record && (record.whiteId === user.userId || record.blackId === user.userId);

                    if (!record || !isPlayer) {
                        if (message.type !== DECLINE_REMATCH) {
                            user.socket.send(
                                JSON.stringify({ type: REMATCH_UNAVAILABLE, payload: { gameId } }),
                            );
                        }
                        return;
                    }

                    const opponentId = record.whiteId === user.userId ? record.blackId : record.whiteId;

                    if (message.type === OFFER_REMATCH) {
                        if (record.offeredBy === user.userId) return; // already asked
                        if (record.offeredBy === opponentId) {        // both want it: go
                            await this.startRematch(gameId, record);
                            return;
                        }
                        record.offeredBy = user.userId;
                        this.sendToUser(opponentId, {
                            type: REMATCH_OFFERED,
                            payload: { gameId, by: user.userId },
                        });
                    }

                    if (message.type === ACCEPT_REMATCH) {
                        if (record.offeredBy !== opponentId) return; // nothing to accept
                        await this.startRematch(gameId, record);
                    }

                    if (message.type === DECLINE_REMATCH) {
                        if (record.offeredBy !== opponentId) return;
                        this.dropRematch(gameId);
                        this.sendToUser(opponentId, { type: REMATCH_DECLINED, payload: { gameId } });
                    }
                }
            } catch (err) {
                console.error("Error handling message", message.type, err);
            }
        });
    }

    // send to every open connection of one player (works after refresh, second tab)
    private sendToUser(userId: string, payload: unknown) {
        const text = JSON.stringify(payload);
        for (const u of this.users) {
            if (u.userId === userId && u.socket.readyState === WebSocket.OPEN) {
                u.socket.send(text);
            }
        }
    }

    // a Game calls this when it ends any way: forget it, keep short rematch window
    private handleGameEnd(gameId: string) {
        const game = this.games.find((g) => g.gameId === gameId);
        this.removeGame(gameId);
        if (!game || !game.result || game.aborted || !game.player2UserId) return;

        const timer = setTimeout(() => this.expireRematch(gameId), RECENT_GAME_TTL_MS);
        timer.unref(); // do not keep the process alive
        this.rematches.set(gameId, {
            whiteId: game.player1UserId,
            blackId: game.player2UserId,
            offeredBy: null,
            timer,
        });
    }

    private dropRematch(gameId: string) {
        const record = this.rematches.get(gameId);
        if (!record) return;
        clearTimeout(record.timer);
        this.rematches.delete(gameId);
    }

    private expireRematch(gameId: string) {
        const record = this.rematches.get(gameId);
        if (!record) return;
        this.rematches.delete(gameId);
        if (record.offeredBy) {
            const msg = { type: REMATCH_UNAVAILABLE, payload: { gameId } };
            this.sendToUser(record.whiteId, msg);
            this.sendToUser(record.blackId, msg);
        }
    }

    private async startRematch(oldGameId: string, record: RematchRecord) {
        this.dropRematch(oldGameId);

        const white = record.blackId; // colours swap
        const black = record.whiteId;
        const busy = (id: string) => !!this.findActiveGame(id) || this.pendingUser?.userId === id;

        if (busy(white) || busy(black)) {
            const msg = { type: REMATCH_UNAVAILABLE, payload: { gameId: oldGameId } };
            this.sendToUser(white, msg);
            this.sendToUser(black, msg);
            return;
        }

        const game = new Game(white, null);
        game.onEnd = (id) => this.handleGameEnd(id);
        this.games.push(game);

        // every open connection of both players joins the new room
        for (const u of this.users) {
            if (u.userId === white || u.userId === black) socketManager.addUser(u, game.gameId);
        }
        await game.updateSecondPlayer(black); // sends INIT_GAME to both
    }
}