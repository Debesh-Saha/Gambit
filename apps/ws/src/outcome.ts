import { Chess, Square } from "chess.js";

export type GameResult = 'WHITE_WINS' | 'BLACK_WINS' | 'DRAW';
export type EndReason = 'checkmate' | 'stalemate' | 'insufficient_material' | 'threefold_repetition' | 'fifty_move_rule';

export interface Outcome {
    result: GameResult;
    reason: EndReason;
}

// Has the game ended on the board itself? (null = still going)
export function getOutcome(board: Chess): Outcome | null {
    if (board.isCheckmate()) {
        // the side to move is the one that got mated
        return { result: board.turn() === 'w' ? 'BLACK_WINS' : 'WHITE_WINS', reason: 'checkmate' };
    }
    if (board.isStalemate()) return { result: 'DRAW', reason: 'stalemate' };
    if (board.isInsufficientMaterial()) return { result: 'DRAW', reason: 'insufficient_material' };
    if (board.isThreefoldRepetition()) return { result: 'DRAW', reason: 'threefold_repetition' };
    if (board.isDrawByFiftyMoves()) return { result: 'DRAW', reason: 'fifty_move_rule' };
    return null;
}

function nonKingPieces(board: Chess, color: 'w' | 'b'): string[] {
    const pieces: string[] = [];
    for (const row of board.board()) {
        for (const square of row) {
            if (square && square.color === color && square.type !== 'k') pieces.push(square.type);
        }
    }
    return pieces;
}

// Result when `loser` runs out of time. Normally the opponent wins, but if the opponent
// can't possibly give mate, it's a draw. (Conservative: a bare king can never mate, and
// king + one minor piece can't mate a bare king. Everything else counts as a win.)
export function timeoutResult(board: Chess, loser: 'w' | 'b'): GameResult {
    const winner = loser === 'w' ? 'b' : 'w';
    const winnerPieces = nonKingPieces(board, winner);
    const loserPieces = nonKingPieces(board, loser);

    const cannotMate =
        winnerPieces.length === 0 ||
        (winnerPieces.length === 1 &&
            (winnerPieces[0] === 'b' || winnerPieces[0] === 'n') &&
            loserPieces.length === 0);

    if (cannotMate) return 'DRAW';
    return winner === 'w' ? 'WHITE_WINS' : 'BLACK_WINS';
}

// Is this move a pawn reaching the last rank (so the player must pick a piece)?
export function isPromoting(chess: Chess, from: Square, to: Square): boolean {
    if (!from) return false;

    const piece = chess.get(from);
    if (piece?.type !== 'p') return false;
    if (piece.color !== chess.turn()) return false;
    if (!['1', '8'].some((it) => to.endsWith(it))) return false;

    return chess
        .moves({ square: from, verbose: true })
        .map((it) => it.to)
        .includes(to);
}