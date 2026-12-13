import type { Game } from "../Game";
import type { User } from "../SocketManager";

// The small door the feature files (invites, rematch, matchmaking) use to reach
// GameManager. Types only: no real import of GameManager, so no circular import.
export interface MatchHost {
    sendToUser(userId: string, payload: unknown): void;
    isConnected(userId: string): boolean;
    hasActiveGame(userId: string): boolean;
    isSearching(userId: string): boolean;
    isBusy(userId: string): boolean;
    resumeActiveGame(user: User): void;
    startGameBetween(whiteId: string, blackId: string): Promise<void>;
    addGame(game: Game): void;
    findGame(gameId: string): Game | undefined;
    removeGame(gameId: string): void;
}