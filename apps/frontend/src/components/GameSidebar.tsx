'use client';

import { useState } from 'react';
import { AbortCountdown, OpponentAwayBanner } from './Banners';
import { Button } from './Button';
import { Clock, useRemaining } from './Clock';
import { ConfirmDialog } from './ConfirmDialog';
import { MovesTable } from './MovesTable';
import { useGame } from '@/hooks/useGame';
import { useUser } from '@/hooks/useUser';
import { timeControlName } from '@/lib/timeControls';

function PlayerLabel({ name, active, ms }: { name: string; active: boolean; ms?: number }) {
  return (
    <div className={`flex items-center justify-between rounded-lg px-4 py-2 font-medium ${active ? 'bg-green-700' : 'bg-neutral-800 text-neutral-300'}`}>
      <span>{name}</span>
      {ms !== undefined && <Clock ms={ms} />}
    </div>
  );
}

//Everything on the right of the board: players, clocks, moves, draw / abort / resign
export function GameSidebar({ isPlayer }: { isPlayer: boolean }) {
  const { user } = useUser();
  const {
    game, fen, moves, result, myColour, clock, opponentAway, drawOfferBy, notice,
    abortDeadline, offerDraw, acceptDraw, declineDraw, abortGame, resign,
  } = useGame();
  const [confirmResign, setConfirmResign] = useState(false);
  const whiteMs = useRemaining(clock, 'w'); // hooks first, then the early return
  const blackMs = useRemaining(clock, 'b');

  if (!game || !user) return null;

  const me = myColour === 'w' ? game.white : game.black;
  const opponent = myColour === 'w' ? game.black : game.white;
  const turn = fen.split(' ')[1]; // 'w' or 'b'
  const showClocks = clock.syncedAt > 0;
  const myMs = myColour === 'w' ? whiteMs : blackMs;
  const opponentMs = myColour === 'w' ? blackMs : whiteMs;
  const iOffered = drawOfferBy === user.id;
  const opponentOffered = drawOfferBy !== null && drawOfferBy !== user.id;
  const canAbort = isPlayer && !result && moves.length < 2;

  return (
    <>
      <aside className="flex w-full max-w-[560px] flex-col gap-4 lg:w-72">
        {game.timeControl && (
          <p className="text-sm text-neutral-400">
            {game.timeControl} · {timeControlName(game.timeControl)}
          </p>
        )}
        {isPlayer && !result && opponentAway && <OpponentAwayBanner until={opponentAway.until} />}
        <PlayerLabel
          name={opponent.name}
          active={!result && turn !== myColour}
          ms={showClocks ? opponentMs : undefined}
        />
        <MovesTable moves={moves} />
        <PlayerLabel
          name={isPlayer ? `${me.name} (you)` : me.name}
          active={!result && turn === myColour}
          ms={showClocks ? myMs : undefined}
        />
        {!result && abortDeadline && (
          <AbortCountdown until={abortDeadline} who={turn === 'w' ? 'White' : 'Black'} />
        )}

        {isPlayer && !result && opponentOffered && (
          <div className="rounded-lg bg-neutral-800 p-3">
            <p className="mb-2 text-sm font-medium text-neutral-200">Your opponent offers a draw</p>
            <div className="flex gap-2">
              <Button className="flex-1" onClick={acceptDraw}>Accept</Button>
              <Button variant="danger" className="flex-1" onClick={declineDraw}>Decline</Button>
            </div>
          </div>
        )}

        {notice && <p className="text-sm text-yellow-400">{notice}</p>}

        {isPlayer && !result && (
          canAbort ? (
            <Button variant="danger" onClick={abortGame}>Abort game</Button>
          ) : (
            <div className="flex gap-2">
              <Button className="flex-1" onClick={offerDraw} disabled={iOffered}>
                {iOffered ? 'Draw offered' : 'Offer draw'}
              </Button>
              <Button variant="danger" className="flex-1" onClick={() => setConfirmResign(true)}>
                Resign
              </Button>
            </div>
          )
        )}
      </aside>

      {confirmResign && !result && (
        <ConfirmDialog
          title="Resign this game?"
          body="You will lose the game."
          confirmLabel="Yes, resign"
          onConfirm={() => {
            resign();
            setConfirmResign(false);
          }}
          onCancel={() => setConfirmResign(false)}
        />
      )}
    </>
  );
}