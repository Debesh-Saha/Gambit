import { WebSocket } from "ws";
import {ABORT_GAME,ACCEPT_DRAW,ACTIVE_GAME,DECLINE_DRAW,EXIT_GAME,GAME_ENDED,GAME_JOINED,GAME_NOT_FOUND,JOIN_ROOM,MOVE,OFFER_DRAW,RESUME_GAME,} from "./messages";
import { socketManager, User } from "./SocketManager";
import { Game } from "./Game";
import { timeControlFromMs } from "./constants";
import type { TimeControl } from "./constants";
import { db } from "./db";
import { GameStatus } from "@repo/db";
import { InviteManager } from "./features/invites";
import { RematchManager } from "./features/rematch";
import { Matchmaker } from "./features/matchmaking";
import type { MatchHost } from "./features/host";

type ClientMessage = { type: string; payload?: any };

export class GameManager implements MatchHost {
    private games: Game[] = [];
    private users: User[] = [];

    private invites = new InviteManager(this);
    private rematch = new RematchManager(this);
    private matchmaker = new Matchmaker(this);


    addUser(user: User) {
        this.users.push(user);
        this.addHandler(user);
    }

    removeUser(socket: WebSocket) {
        const user = this.users.find((u) => u.socket === socket);
        if (!user) {
            console.error("User not found?");
            return;
        }
        this.users = this.users.filter((u) => u.socket !== socket);
        this.matchmaker.cancel(user, false);

        // was this connection part of a live game?
        const game = this.findActiveGame(user.userId);

        socketManager.removeUser(user);

        // start the "come back" countdown, unless another tab of the same account is still in the game
        if (game && !socketManager.hasUser(game.gameId, user.userId)) {
            game.playerDisconnected(user.userId);
        }
    }


    sendToUser(userId: string, payload: unknown) {
        const text = JSON.stringify(payload);
        for (const u of this.users) {
            if (u.userId === userId && u.socket.readyState === WebSocket.OPEN) {
                u.socket.send(text);
            }
        }
    }

    isConnected(userId: string): boolean {
        return this.users.some((u) => u.userId === userId);
    }

    hasActiveGame(userId: string): boolean {
        return !!this.findActiveGame(userId);
    }

    isSearching(userId: string): boolean {
        return this.matchmaker.isSearching(userId);
    }

    isBusy(userId: string): boolean {
        return this.hasActiveGame(userId) || this.isSearching(userId);
    }

    addGame(game: Game) {
        game.onEnd = (id) => this.handleGameEnd(id);
        this.games.push(game);
    }

    findGame(gameId: string): Game | undefined {
        return this.games.find((g) => g.gameId === gameId);
    }

    removeGame(gameId: string) {
        this.games = this.games.filter((g) => g.gameId !== gameId);
    }

    resumeActiveGame(user: User) {
        const game = this.findActiveGame(user.userId);
        if (!game) return;

        socketManager.addUser(user, game.gameId); // so this connection gets every message of the game
        game.playerReconnected(user.userId);      // cancels a running "come back" countdown

        if (game.started) {
            user.socket.send(
                JSON.stringify({ type: ACTIVE_GAME, payload: { gameId: game.gameId } }),
            );
        }
        // if it has not started yet the INIT_GAME announcement is still coming and will reach this connection
    }

    // one place that starts a game between two known players (rematch and invite use it)

    async startGameBetween(whiteId: string, blackId: string, tc: TimeControl) {
        const game = new Game(whiteId, null, undefined, undefined, tc);
        this.addGame(game);

        // every open connection of both players joins the new room
        for (const u of this.users) {
            if (u.userId === whiteId || u.userId === blackId) socketManager.addUser(u, game.gameId);
        }
        await game.updateSecondPlayer(blackId); // sends INIT_GAME to both
    }


    private addHandler(user: User) {
        user.socket.on("message", async (data) => {
            let message: ClientMessage;

            try {
                message = JSON.parse(data.toString());
            } catch {
                return;
            }

            if (!message || typeof message.type !== "string") return;

            try {
                if (await this.invites.handle(user, message)) return;
                if (await this.rematch.handle(user, message)) return;
                if (await this.matchmaker.handle(user, message)) return;
                if (await this.handleGameMessage(user, message)) return;

                if (message.type === RESUME_GAME) {
                    this.resumeActiveGame(user);
                    return;
                }

                if (message.type === JOIN_ROOM) {
                    await this.joinRoom(user, message.payload?.gameId);
                }
            } catch (err) {
                console.error("Error handling message", message.type, err);
            }
        });
    }

    private async handleGameMessage(user: User, message: ClientMessage): Promise<boolean> {
        const game = this.findGame(message.payload?.gameId);
        switch (message.type) {
            case MOVE:
                if (game) await game.makeMove(user, message.payload.move);
                return true;
            case EXIT_GAME:
                if (game) await game.exitGame(user);
                return true;
            case OFFER_DRAW:
                game?.offerDraw(user);
                return true;
            case ACCEPT_DRAW:
                await game?.acceptDraw(user);
                return true;
            case DECLINE_DRAW:
                game?.declineDraw(user);
                return true;
            case ABORT_GAME:
                await game?.abortGame(user);
                return true;
            default:
                return false;
        }
    }


    private async joinRoom(user: User, gameId: string | undefined) {
        if (!gameId) return;

        let availableGame = this.findGame(gameId);

        const gameFromDb = await db.game.findUnique({
            where: { id: gameId },
            include: {
                moves: { orderBy: { moveNumber: "asc" } },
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
            user.socket.send(JSON.stringify({ type: GAME_NOT_FOUND }));
            return;
        }

        const blackPlayer = { id: gameFromDb.blackPlayer.id, name: gameFromDb.blackPlayer.name };
        const whitePlayer = { id: gameFromDb.whitePlayer.id, name: gameFromDb.whitePlayer.name };

        if (gameFromDb.status !== GameStatus.IN_PROGRESS) {
            user.socket.send(
                JSON.stringify({
                    type: GAME_ENDED,
                    payload: {
                        result: gameFromDb.result,
                        status: gameFromDb.status,
                        moves: gameFromDb.moves,
                        ...this.rematch.info(gameId),
                        blackPlayer,
                        whitePlayer,
                    },
                }),
            );
            return;
        }

        if (!availableGame) {
            const game = new Game(
                gameFromDb.whitePlayerId!,
                gameFromDb.blackPlayerId!,
                gameFromDb.id,
                gameFromDb.startAt,
                timeControlFromMs(gameFromDb.baseTimeMs),
            );
            game.seedMoves(gameFromDb.moves || []);
            this.addGame(game);
            availableGame = game;

            // recovery: server may have crashed right after the final move
            socketManager.addUser(user, gameId);
            if (await game.finishIfOver()) return;
        }

        user.socket.send(
            JSON.stringify({
                type: GAME_JOINED,
                payload: {
                    gameId,
                    moves: gameFromDb.moves,
                    blackPlayer,
                    whitePlayer,
                    player1TimeConsumed: availableGame.getPlayer1TimeConsumed(),
                    player2TimeConsumed: availableGame.getPlayer2TimeConsumed(),
                    timeMs: availableGame.timeControl.baseMs,
                    timeControl: availableGame.timeControl.id,
                    drawOfferedBy: availableGame.drawOfferedBy,
                    abortInMs: availableGame.getAbortInMs(),
                },
            }),
        );

        socketManager.addUser(user, gameId);
        availableGame.playerReconnected(user.userId);
    }


    // the live game this account is playing right now, if any
    private findActiveGame(userId: string): Game | undefined {
        return this.games.find(
            (g) =>
                !g.result &&
                g.player2UserId &&
                (g.player1UserId === userId || g.player2UserId === userId),
        );
    }

    // a Game calls this when it ends any way: forget it, keep a short rematch window
    private handleGameEnd(gameId: string) {
        const game = this.findGame(gameId);
        this.removeGame(gameId);
        if (game) this.rematch.recordFinished(game);
    }
}