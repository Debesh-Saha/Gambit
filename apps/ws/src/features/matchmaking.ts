import { Game } from "../Game";
import {
    CANCEL_SEARCH,
    GAME_ADDED,
    GAME_ALERT,
    INIT_GAME,
    MATCH_FOUND,
    SEARCH_CANCELLED,
} from "../messages";
import { socketManager, User } from "../SocketManager";
import type { MatchHost } from "./host";

type ClientMessage = { type: string; payload?: any };

export class Matchmaker {
    private pendingGameId: string | null = null;
    private pendingUser: User | null = null;

    constructor(private host: MatchHost) {}

    // true = it was a search message, the caller can stop looking
    async handle(user: User, message: ClientMessage): Promise<boolean> {
        switch (message.type) {
            case INIT_GAME:
                await this.findOrCreate(user);
                return true;
            case CANCEL_SEARCH:
                // tell the player only if it really worked; too late = the game start message follows
                if (this.cancel(user, true)) {
                    user.socket.send(JSON.stringify({ type: SEARCH_CANCELLED }));
                }
                return true;
            default:
                return false;
        }
    }

    isSearching(userId: string) {
        return this.pendingUser?.userId === userId;
    }

    // only the player who is actually waiting (this very socket) can cancel
    cancel(user: User, leaveRoom: boolean): boolean {
        if (!this.pendingGameId || this.pendingUser?.socket !== user.socket) return false;

        this.host.removeGame(this.pendingGameId);
        this.pendingGameId = null;
        this.pendingUser = null;
        if (leaveRoom) socketManager.removeUser(user);
        return true;
    }

    private async findOrCreate(user: User) {
        if (this.host.hasActiveGame(user.userId)) {
            this.host.resumeActiveGame(user);
            return;
        }

        let pendingGame = this.pendingGameId ? this.host.findGame(this.pendingGameId) : undefined;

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
            socketManager.broadcast(pendingGame.gameId, JSON.stringify({ type: MATCH_FOUND }));
            await pendingGame.updateSecondPlayer(user.userId);
        } else {
            const game = new Game(user.userId, null);
            this.host.addGame(game);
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
}