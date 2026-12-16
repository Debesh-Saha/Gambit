import { useCallback, useState } from 'react';
import { CANCEL_INVITE, CREATE_INVITE, INVITE_CANCELLED, INVITE_CREATED, INVITE_INVALID, JOIN_INVITE, } from '@/lib/messages';

function inviteErrorText(reason: string) {
    switch (reason) {
        case 'own':
            return 'This is your own invite link. Send it to a friend.';
        case 'creator_offline':
            return 'Your friend left. Ask them for a new link.';
        case 'busy':
            return 'One of you is already in a game.';
        default:
            return 'This invite link is not valid any more.';
    }
}

export function useInvite(send: (obj: unknown) => void) {
    const [inviteCode, setInviteCode] = useState<string | null>(null);
    const [inviteError, setInviteError] = useState<string | null>(null);
    const [inviteTimeControl, setInviteTimeControl] = useState<string | null>(null);

    const createInvite = useCallback((timeControl: string) => {
        send({ type: CREATE_INVITE, payload: { timeControl } });
    }, [send]);

    const cancelInvite = useCallback(() => {
        send({ type: CANCEL_INVITE });
        setInviteCode(null);
    }, [send]);

    const joinInvite = useCallback(
        (code: string) => {
            setInviteError(null);
            send({ type: JOIN_INVITE, payload: { code } });
        },
        [send],
    );

    //a game started then clear everything
    const reset = useCallback(() => {
        setInviteCode(null);
        setInviteError(null);
        setInviteTimeControl(null);
    }, []);

    //true, it was an invite message
    const handleMessage = useCallback((type: string, p: any): boolean => {
        switch (type) {
            case INVITE_CREATED:
                setInviteCode(p.code);
                setInviteTimeControl(p.timeControl ?? null);
                setInviteError(null);
                return true;
            case INVITE_CANCELLED:
                setInviteCode(null);
                setInviteTimeControl(null);
                return true;
            case INVITE_INVALID:
                setInviteError(inviteErrorText(p?.reason));
                return true;
            default:
                return false;
        }
    }, []);

    return { inviteCode, inviteError, inviteTimeControl, createInvite, cancelInvite, joinInvite, reset, handleMessage };
}