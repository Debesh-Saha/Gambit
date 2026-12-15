import { randomBytes } from "crypto";
import { CANCEL_INVITE, CREATE_INVITE, GAME_ALERT, INVITE_CANCELLED, INVITE_CREATED, INVITE_INVALID, JOIN_INVITE, } from "../messages";
import type { User } from "../SocketManager";
import type { MatchHost } from "./host";
import { INVITE_TTL_MS, DEFAULT_TIME_CONTROL, findTimeControl, type TimeControl } from "../constants";

interface Invite {
    code: string;
    creatorId: string;
    timer: NodeJS.Timeout;
    tc: TimeControl;
}

type ClientMessage = { type: string; payload?: any };

export class InviteManager {
    private invites = new Map<string, Invite>();      // code -> invite
    private inviteByUser = new Map<string, string>(); // userId -> code (one per player)

    constructor(private host: MatchHost) { }

    // true = it was an invite message, the caller can stop looking
    async handle(user: User, message: ClientMessage): Promise<boolean> {
        switch (message.type) {
            case CREATE_INVITE:
                this.create(user, findTimeControl(message.payload?.timeControl) ?? DEFAULT_TIME_CONTROL,);
                return true;
            case CANCEL_INVITE:
                this.cancel(user);
                return true;
            case JOIN_INVITE:
                await this.join(user, message.payload?.code);
                return true;
            default:
                return false;
        }
    }

    private create(user: User, tc: TimeControl) {
        // already in a game: send them back to it
        if (this.host.hasActiveGame(user.userId)) {
            this.host.resumeActiveGame(user);
            return;
        }
        if (this.host.isSearching(user.userId)) {
            user.socket.send(
                JSON.stringify({
                    type: GAME_ALERT,
                    payload: { message: "Cancel your search first." },
                }),
            );
            return;
        }

        // one open invite per player: hand back the same one
        const existingCode = this.inviteByUser.get(user.userId);
        const existing = existingCode ? this.invites.get(existingCode) : undefined;

        if (existing && existing.tc.id === tc.id) {
            this.host.sendToUser(user.userId, {
                type: INVITE_CREATED,
                payload: { code: existing.code, timeControl: tc.id },
            });
            return;
        }

        if (existing) this.drop(existing.code);

        const code = randomBytes(6).toString("base64url"); // 8 characters, hard to guess
        const timer = setTimeout(() => this.expire(code), INVITE_TTL_MS);
        timer.unref();
        this.invites.set(code, { code, creatorId: user.userId, timer, tc });
        this.inviteByUser.set(user.userId, code);
        this.host.sendToUser(user.userId, { type: INVITE_CREATED, payload: { code, timeControl: tc.id }, });
    }

    private cancel(user: User) {
        const code = this.inviteByUser.get(user.userId);
        if (!code) return;
        this.drop(code);
        this.host.sendToUser(user.userId, { type: INVITE_CANCELLED, payload: { code } });
    }

    private async join(user: User, code: unknown) {
        const invalid = (reason: string) =>
            user.socket.send(JSON.stringify({ type: INVITE_INVALID, payload: { reason } }));

        if (typeof code !== "string") return invalid("not_found");
        const invite = this.invites.get(code);
        if (!invite) return invalid("not_found");
        if (invite.creatorId === user.userId) return invalid("own");

        // joiner already in a game: send them back to it
        if (this.host.hasActiveGame(user.userId)) {
            this.host.resumeActiveGame(user);
            return;
        }
        if (!this.host.isConnected(invite.creatorId)) return invalid("creator_offline");
        if (this.host.isBusy(user.userId) || this.host.isBusy(invite.creatorId)) {
            return invalid("busy");
        }

        // claim the invite BEFORE the slow part, so nobody else can use it
        this.drop(code);
        const creatorIsWhite = Math.random() < 0.5;
        await this.host.startGameBetween(
            creatorIsWhite ? invite.creatorId : user.userId,
            creatorIsWhite ? user.userId : invite.creatorId,
            invite.tc,
        );
    }

    private drop(code: string) {
        const invite = this.invites.get(code);
        if (!invite) return;
        clearTimeout(invite.timer);
        this.invites.delete(code);
        this.inviteByUser.delete(invite.creatorId);
    }

    private expire(code: string) {
        const invite = this.invites.get(code);
        if (!invite) return;
        this.drop(code);
        this.host.sendToUser(invite.creatorId, { type: INVITE_CANCELLED, payload: { code } });
    }
}