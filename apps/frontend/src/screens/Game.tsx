'use client';

import { useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Button } from '@/components/Button';
import { Centered } from '@/components/Centered';
import { ChessBoard } from '@/components/ChessBoard';
import { GameEndModal } from '@/components/GameEndModal';
import { GameSidebar } from '@/components/GameSidebar';
import { Lobby } from '@/components/Lobby';
import { OfflineBanner } from '@/components/Banners';
import { useUser } from '@/hooks/useUser';
import { useSocket } from '@/hooks/useSocket';
import { useGame } from '@/hooks/useGame';

export default function Game() {
  const { gameId } = useParams<{ gameId: string }>();
  const router = useRouter();
  const { user, loading } = useUser();
  const socket = useSocket();
  const {
    game, fen, result, notFound, myColour, joinGame, sendMove,
    notice, rematch, offerRematch, acceptRematch, declineRematch,
  } = useGame();

  //Not logged in- back to the landing page
  useEffect(() => {
    if (!loading && !user) router.replace('/');
  }, [loading, user, router]);

  //Opened a real game link (refresh / shared link) and we don't have it- ask the server.
  //Skip when we already hold a LIVE game: the URL is just about to catch up (rematch, resume).
  useEffect(() => {
    if (gameId === 'random' || !socket) return;
    if (game?.gameId === gameId) return;
    if (game && !result) return;
    joinGame(gameId);
  }, [gameId, socket, game, result, joinGame]);

  if (loading || !user) return <Centered>Loading…</Centered>;

  if (gameId === 'random') return <Lobby />;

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

  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col items-center justify-center gap-6 p-4 lg:flex-row lg:items-start">
      {!socket && !result && <OfflineBanner />}

      <div className="w-full max-w-[560px]">
        <ChessBoard fen={fen} myColour={myColour} canMove={isPlayer && !result && !!socket} onMove={sendMove} />
      </div>

      <GameSidebar isPlayer={isPlayer} />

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