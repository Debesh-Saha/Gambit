import { Chess } from "chess.js";

interface MoveLike {
  san?: string | null;
  from: string;
  to: string;
  promotion?: string | null;
}

//Play a move that come from server.. SAN is available use that else fallback to from/to
export function applyMove(chess: Chess, m: MoveLike) {
  if (m.san) {
    try {
      return chess.move(m.san);
    }
    catch {
      //Fallback through to from/to
    }
  }
  return chess.move({ from: m.from, to: m.to, promotion: m.promotion ?? 'q' });
}

// Human-readable reason a game ended. Needs the board WITH its move history (for repetition).
export function describeEnd(chess: Chess, status: string, result: string): string {
  switch (status) {
    case 'PLAYER_EXIT':
      return 'resignation';
    case 'ABANDONED':
      return 'abandonment';
    case 'TIME_UP':
      return result === 'DRAW' ? 'timeout against insufficient material' : 'timeout';
    case 'COMPLETED':
      if (chess.isCheckmate()) return 'checkmate';
      if (chess.isStalemate()) return 'stalemate';
      if (chess.isInsufficientMaterial()) return 'insufficient material';
      if (chess.isThreefoldRepetition()) return 'threefold repetition';
      if (chess.isDrawByFiftyMoves()) return 'the fifty-move rule';
      return result === 'DRAW' ? 'agreement' : 'completion';
    default:
      return status.toLowerCase().replace(/_/g, ' ');
  }
}