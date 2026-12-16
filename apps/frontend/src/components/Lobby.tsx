'use client';

import { Button } from './Button';
import { Centered } from './Centered';
import { InvitePanel } from './InvitePanel';
import { useGame } from '@/hooks/useGame';
import { useSocket } from '@/hooks/useSocket';
import { useState } from 'react';
import { DEFAULT_TIME_CONTROL } from '@/lib/timeControls';
import { TimeControlPicker } from './TimeControlPicker';

// the page at /game/random: find a random opponent or invite a friend
export function Lobby() {
  const socket = useSocket();
  const { message, searchStatus, inviteCode, inviteTimeControl, findGame, cancelSearch, createInvite, cancelInvite } = useGame();

  const [tcId, setTcId] = useState(DEFAULT_TIME_CONTROL);

  return (
    <Centered>
      {message && <p className="text-yellow-400">{message}</p>}
      <div className="text-xl font-bold">Gambit</div>

      {!socket ? (
        <div className="animate-pulse text-neutral-300">Connecting…</div>
      ) : inviteCode ? (
        <InvitePanel code={inviteCode} timeControl={inviteTimeControl} onCancel={cancelInvite} />
      ) : searchStatus === 'idle' ? (
        <div className="flex flex-col gap-2">
          <TimeControlPicker value={tcId} onChange={setTcId} />
          <Button onClick={() => findGame(tcId)}>Play</Button>
          <Button variant="secondary" onClick={() => createInvite(tcId)}>
            Play a friend
          </Button>
        </div>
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