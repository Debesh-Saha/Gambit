import type { Game } from "../Game";
import { ACCEPT_REMATCH, DECLINE_REMATCH, OFFER_REMATCH, REMATCH_DECLINED, REMATCH_OFFERED, REMATCH_UNAVAILABLE, } from "../messages";
import type { User } from "../SocketManager";
import type { MatchHost } from "./host";
import { RECENT_GAME_TTL_MS, type TimeControl } from "../constants";

interface RematchRecord {
    whiteId: string;
    blackId: string;
    offeredBy: string | null;
    timer: NodeJS.Timeout;
    tc: TimeControl;
}

type ClientMessage = { type: string; payload?: any };

const REMATCH_MESSAGES = [OFFER_REMATCH, ACCEPT_REMATCH, DECLINE_REMATCH];

export class RematchManager {
    private records = new Map<string, RematchRecord>(); // old gameId -> record

    constructor(private host: MatchHost) { }

    // true = it was a rematch message, the caller can stop looking
    async handle(user: User, message: ClientMessage): Promise<boolean> {
        if (!REMATCH_MESSAGES.includes(message.type)) return false;
        await this.process(user, message);
        return true;
    }

    // called when a game ends: keep a short rematch window open
    recordFinished(game: Game) {
        if (!game.result || game.aborted || !game.player2UserId) return;

        const gameId = game.gameId;
        const timer = setTimeout(() => this.expire(gameId), RECENT_GAME_TTL_MS);
        timer.unref(); // do not keep the process alive
        this.records.set(gameId, {
            whiteId: game.player1UserId,
            blackId: game.player2UserId,
            offeredBy: null,
            timer,
            tc: game.timeControl,
        });
    }

    // goes into the GAME_ENDED payload of a finished game
    info(gameId: string) {
        return {
            rematchAvailable: this.records.has(gameId),
            rematchOfferedBy: this.records.get(gameId)?.offeredBy ?? null,
        };
    }

    private async process(user: User, message: ClientMessage) {
        const gameId = message.payload?.gameId;
        if (typeof gameId !== "string") return;

        const record = this.records.get(gameId);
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
                await this.start(gameId, record);
                return;
            }
            record.offeredBy = user.userId;
            this.host.sendToUser(opponentId, {
                type: REMATCH_OFFERED,
                payload: { gameId, by: user.userId },
            });
        }

        if (message.type === ACCEPT_REMATCH) {
            if (record.offeredBy !== opponentId) return; // nothing to accept
            await this.start(gameId, record);
        }

        if (message.type === DECLINE_REMATCH) {
            if (record.offeredBy !== opponentId) return;
            this.drop(gameId);
            this.host.sendToUser(opponentId, { type: REMATCH_DECLINED, payload: { gameId } });
        }
    }

    private drop(gameId: string) {
        const record = this.records.get(gameId);
        if (!record) return;
        clearTimeout(record.timer);
        this.records.delete(gameId);
    }

    private expire(gameId: string) {
        const record = this.records.get(gameId);
        if (!record) return;
        this.records.delete(gameId);
        if (record.offeredBy) {
            const msg = { type: REMATCH_UNAVAILABLE, payload: { gameId } };
            this.host.sendToUser(record.whiteId, msg);
            this.host.sendToUser(record.blackId, msg);
        }
    }

    private async start(oldGameId: string, record: RematchRecord) {
        this.drop(oldGameId);

        const white = record.blackId; // colours swap
        const black = record.whiteId;

        if (this.host.isBusy(white) || this.host.isBusy(black)) {
            const msg = { type: REMATCH_UNAVAILABLE, payload: { gameId: oldGameId } };
            this.host.sendToUser(white, msg);
            this.host.sendToUser(black, msg);
            return;
        }
        await this.host.startGameBetween(white, black, record.tc);
    }
}