import { Button } from './Button';
import { GameResult, RematchStatus } from '@/hooks/useGame';

interface Props {
    result: GameResult;
    myColour: 'w' | 'b';
    isPlayer: boolean;
    rematch: RematchStatus;
    notice: string | null;
    onNewGame: () => void;
    onOfferRematch: () => void;
    onAcceptRematch: () => void;
    onDeclineRematch: () => void;
}

export function GameEndModal({ result, myColour, isPlayer, rematch, notice, onNewGame, onOfferRematch, onAcceptRematch, onDeclineRematch }: Props) {
    const aborted = result.status === 'ABORTED';

    let title = 'Draw';
    if (aborted) {
        title = 'Game aborted';
    } else if (result.result === 'WHITE_WINS' || result.result === 'BLACK_WINS') {
        const whiteWon = result.result === 'WHITE_WINS';
        if (!isPlayer) title = whiteWon ? 'White wins' : 'Black wins';
        else title = whiteWon === (myColour === 'w') ? 'You won!' : 'You lost';
    }

    const canRematch = isPlayer && !aborted;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
            <div className="flex w-80 flex-col items-center gap-4 rounded-xl bg-neutral-800 p-8 text-center shadow-2xl">
                <h2 className="text-3xl font-bold">{title}</h2>
                <p className="text-neutral-400">{aborted ? result.reason : `by ${result.reason}`}</p>

                {canRematch && rematch === 'received' && (
                    <div className="flex w-full flex-col gap-2">
                        <p className="text-sm text-neutral-200">Your opponent wants a rematch</p>
                        <div className="flex gap-2">
                            <Button className="flex-1" onClick={onAcceptRematch}>Accept</Button>
                            <Button variant="danger" className="flex-1" onClick={onDeclineRematch}>Decline</Button>
                        </div>
                    </div>
                )}
                {canRematch && rematch === 'sent' && (
                    <p className="animate-pulse text-sm text-neutral-300">Rematch offered. Waiting…</p>
                )}
                {canRematch && rematch === 'idle' && (
                    <Button className="w-full" onClick={onOfferRematch}>Rematch</Button>
                )}

                {notice && <p className="text-sm text-yellow-400">{notice}</p>}

                <Button variant="secondary" className="w-full" onClick={onNewGame}>New game</Button>
            </div>
        </div>
    );
}