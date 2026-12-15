import { Game } from "../Game";
import { DEFAULT_TIME_CONTROL, findTimeControl, TimeControl } from "../constants";
import {
    CANCEL_SEARCH, GAME_ADDED, GAME_ALERT, INIT_GAME, MATCH_FOUND, SEARCH_CANCELLED,
} from "../messages";
import { socketManager, User } from "../SocketManager";
import type { MatchHost } from "./host";

interface Waiting {
    gameId: string;
    user: User;
}

export class Matchmaker {
    private waiting = new Map<string, Waiting>(); // time control id -> the one player waiting

    constructor(private host: MatchHost) {}

    // true = it was a matchmaking message
    async handle(user: User, message: { type: string; payload?: any }): Promise<boolean> {
        switch (message.type) {
            case INIT_GAME:
                await this.findOrCreate(
                    user,
                    findTimeControl(message.payload?.timeControl) ?? DEFAULT_TIME_CONTROL,
                );
                return true;
            case CANCEL_SEARCH:
                // answer only if it worked; too late = the game start message follows
                if (this.cancel(user, true)) {
                    user.socket.send(JSON.stringify({ type: SEARCH_CANCELLED }));
                }
                return true;
            default:
                return false;
        }
    }

    isSearching(userId: string) {
        for (const w of this.waiting.values()) {
            if (w.user.userId === userId) return true;
        }
        return false;
    }

    // remove this connection's search, if it has one
    cancel(user: User, leaveRoom: boolean): boolean {
        for (const [tcId, w] of this.waiting) {
            if (w.user.socket !== user.socket) continue;
            this.host.removeGame(w.gameId);
            this.waiting.delete(tcId);
            if (leaveRoom) socketManager.removeUser(user);
            return true;
        }
        return false;
    }

    private async findOrCreate(user: User, tc: TimeControl) {
        // already in a live game: go back to it
        if (this.host.hasActiveGame(user.userId)) {
            this.host.resumeActiveGame(user);
            return;
        }

        // already searching (any control, any tab): no second search
        if (this.isSearching(user.userId)) {
            user.socket.send(
                JSON.stringify({
                    type: GAME_ALERT,
                    payload: { message: "You are already searching for a game." },
                }),
            );
            return;
        }

        const waiting = this.waiting.get(tc.id);
        const waitingGame = waiting ? this.host.findGame(waiting.gameId) : undefined;

        // someone waits for this control: join them
        if (waiting && waitingGame && !waitingGame.player2UserId) {
            socketManager.addUser(user, waitingGame.gameId);
            // claim BEFORE the slow part, so nobody else can take the same game
            this.waiting.delete(tc.id);
            socketManager.broadcast(waitingGame.gameId, JSON.stringify({ type: MATCH_FOUND }));
            await waitingGame.updateSecondPlayer(user.userId);
            return;
        }

        // nobody (or a stale entry): wait
        const game = new Game(user.userId, null, undefined, undefined, tc);
        this.host.addGame(game);
        this.waiting.set(tc.id, { gameId: game.gameId, user });
        socketManager.addUser(user, game.gameId);
        socketManager.broadcast(
            game.gameId,
            JSON.stringify({ type: GAME_ADDED, gameId: game.gameId }),
        );
    }
}