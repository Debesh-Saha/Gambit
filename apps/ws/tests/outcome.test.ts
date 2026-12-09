import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { getOutcome, timeoutResult } from '../src/outcome';

// play moves given as "e2e4"-style strings and return the outcome after every ply
function play(moves: string[]) {
    const chess = new Chess();
    const outcomes = moves.map((m) => {
        chess.move({ from: m.slice(0, 2), to: m.slice(2, 4) });
        return getOutcome(chess);
    });
    return { chess, outcomes };
}

describe('getOutcome', () => {
    it('is null at the start of a game', () => {
        expect(getOutcome(new Chess())).toBeNull();
    });

    it('is null when the king is in check but can escape', () => {
        const { outcomes } = play(['e2e4', 'f7f6', 'd1h5']); // Qh5+, black can answer g6
        expect(outcomes[2]).toBeNull();
    });

    describe('checkmate', () => {
        it("fool's mate: black wins", () => {
            const { outcomes } = play(['f2f3', 'e7e5', 'g2g4', 'd8h4']);
            expect(outcomes.slice(0, 3)).toEqual([null, null, null]);
            expect(outcomes[3]).toEqual({ result: 'BLACK_WINS', reason: 'checkmate' });
        });

        it("scholar's mate: white wins", () => {
            const chess = new Chess('r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4');
            expect(getOutcome(chess)).toEqual({ result: 'WHITE_WINS', reason: 'checkmate' });
        });
    });

    describe('stalemate', () => {
        it.each([
            '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1',
            'k7/8/1QK5/8/8/8/8/8 b - - 0 1',
        ])('is a draw: %s', (fen) => {
            expect(getOutcome(new Chess(fen))).toEqual({ result: 'DRAW', reason: 'stalemate' });
        });

        it("Sam Loyd's 10-move stalemate game", () => {
            const loyd = [
                'e2e3', 'a7a5', 'd1h5', 'a8a6', 'h5a5', 'h7h5', 'a5c7', 'a6h6', 'h2h4', 'f7f6',
                'c7d7', 'e8f7', 'd7b7', 'd8d3', 'b7b8', 'd3h7', 'b8c8', 'f7g6', 'c8e6',
            ];
            const { outcomes } = play(loyd);
            expect(outcomes.slice(0, -1).every((o) => o === null)).toBe(true);
            expect(outcomes[outcomes.length - 1]).toEqual({ result: 'DRAW', reason: 'stalemate' });
        });
    });

    describe('insufficient material', () => {
        it.each([
            ['king vs king', '4k3/8/8/8/8/8/8/4K3 w - - 0 1'],
            ['king + bishop vs king', '4k3/8/8/8/8/8/8/3BK3 w - - 0 1'],
            ['king + knight vs king', '4k3/8/8/8/8/8/8/3NK3 w - - 0 1'],
            ['bishops on the same colour', '4kb2/8/8/8/8/8/8/2B1K3 w - - 0 1'],
        ])('%s is a draw', (_name, fen) => {
            expect(getOutcome(new Chess(fen))).toEqual({ result: 'DRAW', reason: 'insufficient_material' });
        });

        it.each([
            ['king + two knights vs king', '4k3/8/8/8/8/8/8/2NNK3 w - - 0 1'],
            ['bishops on opposite colours', '2b1k3/8/8/8/8/8/8/2B1K3 w - - 0 1'],
            ['king + pawn vs king', '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1'],
        ])('%s is NOT a draw', (_name, fen) => {
            expect(getOutcome(new Chess(fen))).toBeNull();
        });
    });

    it('threefold repetition ends on the third occurrence', () => {
        const shuffle = ['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8'];
        const { outcomes } = play(shuffle);
        expect(outcomes.slice(0, -1).every((o) => o === null)).toBe(true);
        expect(outcomes[7]).toEqual({ result: 'DRAW', reason: 'threefold_repetition' });
    });

    it('fifty-move rule triggers at 100 half-moves', () => {
        const chess = new Chess('4k3/8/8/8/8/8/8/R3K3 w - - 99 80');
        expect(getOutcome(chess)).toBeNull();
        chess.move({ from: 'a1', to: 'a2' }); // quiet rook move: half-move clock reaches 100
        expect(getOutcome(chess)).toEqual({ result: 'DRAW', reason: 'fifty_move_rule' });
    });
});

describe('timeoutResult', () => {
    const cases: [string, string, 'w' | 'b', string][] = [
        ['black flags, white has a rook', '4k3/8/8/8/8/8/8/R3K3 b - - 0 1', 'b', 'WHITE_WINS'],
        ['white flags, black has a queen', '4k2q/8/8/8/8/8/8/4K3 w - - 0 1', 'w', 'BLACK_WINS'],
        ['black flags, white has a bare king', 'r3k3/8/8/8/8/8/8/4K3 b - - 0 1', 'b', 'DRAW'],
        ['white flags, black has a bare king', '4k3/8/8/8/8/8/8/3QK3 w - - 0 1', 'w', 'DRAW'],
        ['black flags, white knight vs bare king', '4k3/8/8/8/8/8/8/3NK3 b - - 0 1', 'b', 'DRAW'],
        ['black flags, white knight vs king + pawn', '4k3/4p3/8/8/8/8/8/3NK3 b - - 0 1', 'b', 'WHITE_WINS'],
    ];

    it.each(cases)('%s', (_name, fen, loser, expected) => {
        expect(timeoutResult(new Chess(fen), loser)).toBe(expected);
    });
});