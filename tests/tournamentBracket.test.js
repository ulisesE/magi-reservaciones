import { describe, it, expect } from 'vitest';
import {
    nextPowerOfTwo,
    generateSingleEliminationBracket,
    advanceBracketMatch
} from '../js/core/tournamentBracket.js';

describe('tournamentBracket', () => {
    const makePlayers = (count) =>
        Array.from({ length: count }, (_, i) => ({
            id: `p_${i + 1}`,
            name: `Player ${i + 1}`,
            skillLevel: 'Liga A'
        }));

    it('computes next power of two', () => {
        expect(nextPowerOfTwo(2)).toBe(2);
        expect(nextPowerOfTwo(3)).toBe(4);
        expect(nextPowerOfTwo(5)).toBe(8);
        expect(nextPowerOfTwo(8)).toBe(8);
    });

    it('generates a 4-player bracket with 2 rounds and advances to champion', () => {
        const players = makePlayers(4);
        let rounds = generateSingleEliminationBracket(players);
        expect(rounds).toHaveLength(2);
        expect(rounds[0].matches).toHaveLength(2);
        expect(rounds[1].matches).toHaveLength(1);

        let res1 = advanceBracketMatch(rounds, 'R1_M1', { winnerId: 'p_1', scoreA: 985000, scoreB: 940000, songTitle: 'Gargoyle S19' });
        expect(res1.isTournamentComplete).toBe(false);

        let res2 = advanceBracketMatch(res1.rounds, 'R1_M2', { winnerId: 'p_3', scoreA: 970000, scoreB: 910000 });
        expect(res2.rounds[1].matches[0].playerA.id).toBe('p_1');
        expect(res2.rounds[1].matches[0].playerB.id).toBe('p_3');

        let finalRes = advanceBracketMatch(res2.rounds, 'R2_M1', { winnerId: 'p_3', scoreA: 960000, scoreB: 992000 });
        expect(finalRes.isTournamentComplete).toBe(true);
        expect(finalRes.champion.id).toBe('p_3');
    });

    it('auto-advances BYE slots for non-power-of-two participant counts', () => {
        const players = makePlayers(5);
        const rounds = generateSingleEliminationBracket(players);
        expect(rounds).toHaveLength(3);
        const byeMatches = rounds[0].matches.filter(m => m.status === 'BYE');
        expect(byeMatches.length).toBe(3);
        // At least one player should already be seeded into Round 2
        const seededR2 = rounds[1].matches.some(m => m.playerA !== null || m.playerB !== null);
        expect(seededR2).toBe(true);
    });
});
