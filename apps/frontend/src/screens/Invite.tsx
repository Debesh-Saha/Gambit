'use client';

import { useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Button } from '@/components/Button';
import { Centered } from '@/components/Centered';
import { useUser } from '@/hooks/useUser';
import { useSocket } from '@/hooks/useSocket';
import { useGame } from '@/hooks/useGame';

export default function Invite() {
  const { code } = useParams<{ code: string }>();
  const router = useRouter();
  const { user, loading, loginAsGuest } = useUser();
  const socket = useSocket();
  const { joinInvite, inviteError } = useGame();

  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [loginError, setLoginError] = useState('');
  const joinedOn = useRef<WebSocket | null>(null);

  // logged in and connected: use the invite, once per connection
  useEffect(() => {
    if (!user || !socket) return;
    if (joinedOn.current === socket) return;
    joinedOn.current = socket;
    joinInvite(code);
  }, [user, socket, code, joinInvite]);

  async function handleJoin() {
    setLoginError('');
    try {
      setBusy(true);
      await loginAsGuest(name.trim());
    } catch {
      setLoginError('Could not reach the server. Is the backend running?');
      setBusy(false);
    }
  }

  return (
    <Centered>
      <h1 className="text-3xl font-bold">Gambit</h1>

      {loading ? (
        <div className="text-neutral-400">Loading…</div>
      ) : !user ? (
        <>
          <div className="text-neutral-300">A friend invited you to play chess.</div>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Your name (optional)"
            className="w-64 rounded-lg bg-neutral-800 px-4 py-3 outline-none ring-1 ring-neutral-700 focus:ring-green-500"
          />
          <Button onClick={handleJoin} disabled={busy}>
            Join game
          </Button>
          {loginError && <div className="text-red-400">{loginError}</div>}
        </>
      ) : inviteError ? (
        <>
          <div className="max-w-xs text-center text-yellow-400">{inviteError}</div>
          <Button onClick={() => router.push('/game/random')}>Go to lobby</Button>
        </>
      ) : (
        <div className="animate-pulse text-neutral-300">Joining the game…</div>
      )}
    </Centered>
  );
}