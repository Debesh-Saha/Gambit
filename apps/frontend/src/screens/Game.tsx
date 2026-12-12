'use client';

import { ReactNode, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Button } from '@/components/Button';
import { ChessBoard } from '@/components/ChessBoard';
import { MovesTable } from '@/components/MovesTable';
import { GameEndModal } from '@/components/GameEndModal';
import { useUser } from '@/hooks/useUser';
import { useSocket } from '@/hooks/useSocket';
import { useGame } from '@/hooks/useGame';
import { Clock, useRemaining } from '@/components/Clock';
import { OfflineBanner, OpponentAwayBanner, AbortCountdown } from '@/components/Banners';
import { ConfirmDialog } from '@/components/ConfirmDialog';

function Centered({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-4">
      {children}
    </main>
  );
}

function PlayerLabel({ name, active, ms }: { name: string; active: boolean; ms?: number }) {
  return (
    <div
      className={`flex items-center justify-between rounded-lg px-4 py-2 font-medium ${active ? 'bg-green-700' : 'bg-neutral-800 text-neutral-300'
        }`}
    >
      <span>{name}</span>
      {ms !== undefined && <Clock ms={ms} />}
    </div>
  );
}

export default function Game() {
  const { gameId } = useParams<{ gameId: string }>();
  const router = useRouter();
  const { user, loading } = useUser();
  const socket = useSocket();
  const { game, fen, moves, result, notFound, message, myColour, findGame, joinGame, sendMove, resign, clock, cancelSearch, searchStatus, opponentAway, drawOfferBy, notice, offerDraw, acceptDraw, declineDraw, abortGame, abortDeadline, rematch, offerRematch, acceptRematch, declineRematch } = useGame();

  // Not logged in -> back to the landing page
  useEffect(() => {
    if (!loading && !user) router.replace('/');
  }, [loading, user, router]);

  // Opened a real game link (refresh / shared link) and we don't have it -> ask the server.
  // Skip when we already hold a LIVE game: the URL is just about to catch up (rematch, resume).
  useEffect(() => {
    if (gameId === 'random' || !socket) return;
    if (game?.gameId === gameId) return;
    if (game && !result) return;
    joinGame(gameId);
  }, [gameId, socket, game, result, joinGame]);

  const whiteMs = useRemaining(clock, 'w');
  const blackMs = useRemaining(clock, 'b');

  const [confirmResign, setConfirmResign] = useState(false);

  if (loading || !user) return <Centered>Loading…</Centered>;

  // The lobby: /game/random
  if (gameId === 'random') {
    return (
      <Centered>
        {message && <p className="text-yellow-400">{message}</p>}
        <div className="text-xl font-bold">Gambit</div>

        {!socket ? (
          <div className="animate-pulse text-neutral-300">Connecting…</div>
        ) : searchStatus === 'idle' ? (
          <Button onClick={findGame}>Play</Button>
        ) : (
          <div className="flex flex-col gap-2">
            <div className="animate-pulse text-neutral-300">
              {searchStatus === 'searching' && 'Looking for a game…'}
              {searchStatus === 'waiting' && 'Waiting for an opponent…'}
              {searchStatus === 'matched' && 'Opponent found, starting the game…'}
              {searchStatus === 'cancelling' && 'Cancelling…'}
            </div>
            {searchStatus === 'waiting' ? (
              <Button variant="danger" onClick={cancelSearch}>
                Cancel
              </Button>
            ) : (
              <div className="h-12" /> // keeps the layout from jumping
            )}
          </div>
        )}
      </Centered>
    );
  }

  if (notFound) {
    return (
      <Centered>
        <h1 className="text-2xl font-bold">Game not found</h1>
        <Button onClick={() => router.push('/')}>Home</Button>
      </Centered>
    );
  }

  if (!game) return <Centered>Joining game…</Centered>;

  const isPlayer = game.white.id === user.id || game.black.id === user.id;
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
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col items-center justify-center gap-6 p-4 lg:flex-row lg:items-start">
      {!socket && !result && <OfflineBanner />}

      <div className="w-full max-w-[560px]">
        <ChessBoard fen={fen} myColour={myColour} canMove={isPlayer && !result && !!socket} onMove={sendMove} />
      </div>

      <aside className="flex w-full max-w-[560px] flex-col gap-4 lg:w-72">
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

      {result && (
        <GameEndModal
          result={result}
          myColour={myColour}
          isPlayer={isPlayer}
          rematch={rematch}
          notice={notice}
          onNewGame={() => router.push('/game/random')}
          onOfferRematch={offerRematch}
          onAcceptRematch={acceptRematch}
          onDeclineRematch={declineRematch}
        />
      )}
    </main>
  );
}