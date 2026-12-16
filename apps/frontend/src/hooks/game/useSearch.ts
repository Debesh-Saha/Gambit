import { useCallback, useState } from 'react';
import { CANCEL_SEARCH, GAME_ADDED, INIT_GAME, MATCH_FOUND } from '@/lib/messages';

export type SearchStatus = 'idle' | 'searching' | 'waiting' | 'matched' | 'cancelling';

export function useSearch(socket: WebSocket | null, send: (obj: unknown) => void) {
    const [searchState, setSearchState] = useState<{ socket: WebSocket; status: SearchStatus } | null>(null);
    //tied to the socket if the connection changes, the search resets to "idle" by itself
    const searchStatus: SearchStatus=  searchState && searchState.socket === socket ? searchState.status : 'idle';

    const find = useCallback((timeControl: string) => {
        if (!socket) return;
        setSearchState({ socket, status: 'searching' });
        //safety net never stay stuck on "searching"
        setTimeout(() => setSearchState((s) => (s?.status === 'searching' ? null : s)), 8000);
        send({ type: INIT_GAME, payload: { timeControl } });
    }, [send, socket]);

    const cancel = useCallback(() => {
        if (!socket || searchStatus !== 'waiting') return;
        setSearchState({ socket, status: 'cancelling' }); // wait for the server to confirm
        send({ type: CANCEL_SEARCH });
        setTimeout(() => setSearchState((s) => (s?.status === 'cancelling' ? null : s)), 5000);
    }, [send, socket, searchStatus]);

    const reset = useCallback(() => setSearchState(null), []);

    //true then it was a search message
    const handleMessage = useCallback(
        (type: string): boolean => {
            if (!socket) return false;
            if (type === GAME_ADDED) {
                setSearchState({ socket, status: 'waiting' });
                return true;
            }
            if (type === MATCH_FOUND) {
                setSearchState({ socket, status: 'matched' });
                return true;
            }
            return false;
        },
        [socket],
    );

    return { searchStatus, find, cancel, reset, handleMessage };
}
