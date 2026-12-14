import { useCallback, useRef, useState } from 'react';
import { GAME_NOTICE } from '@/lib/messages';

// a short message that disappears after 4 seconds
export function useNotice() {
    const [notice, setNotice] = useState<string | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

    const showNotice = useCallback((text: string) => {
        setNotice(text);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setNotice(null), 4000);
    }, []);

    // true = it was a notice message
    const handleMessage = useCallback(
        (type: string, p: any): boolean => {
            if (type !== GAME_NOTICE) return false;
            showNotice(p?.message ?? 'Something happened');
            return true;
        },
        [showNotice],
    );

    return { notice, showNotice, handleMessage };
}