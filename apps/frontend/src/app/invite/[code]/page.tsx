import { Suspense } from 'react';
import Invite from '@/screens/Invite';

export default function InvitePage() {
  return (
    <Suspense fallback={<p className="p-8 text-center text-neutral-400">Loading…</p>}>
      <Invite />
    </Suspense>
  );
}