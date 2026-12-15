import { describe, it, expect } from 'vitest';
import {
    calculateEloDelta,
    calculatePiuGrade,
    getInitialEloForLeague,
    getLeagueFromElo
} from '../js/core/eloUtils.js';

describe('eloUtils', () => {
    it('calculates symmetric ELO delta for equal ratings', () => {
        const res = calculateEloDelta({ ratingA: 1200, ratingB: 1200, outcomeA: 1 });
        expect(res.deltaA).toBe(16);
        expect(res.deltaB).toBe(-16);
        expect(res.newRatingA).toBe(1216);
        expect(res.newRatingB).toBe(1184);
    });

    it('awards larger ELO gain on an upset win', () => {
        const upset = calculateEloDelta({ ratingA: 1000, ratingB: 1400, outcomeA: 1 });
        expect(upset.deltaA).toBeGreaterThan(25);
        expect(upset.newRatingA).toBeGreaterThan(1025);
    });

    it('handles draws fairly when ratings differ', () => {
        const draw = calculateEloDelta({ ratingA: 1100, ratingB: 1300, isDraw: true });
        expect(draw.deltaA).toBeGreaterThan(0);
        expect(draw.deltaB).toBeLessThan(0);
    });

    it('maps official PIU Phoenix score grades accurately', () => {
        expect(calculatePiuGrade(996000)?.grade).toBe('SSS+');
        expect(calculatePiuGrade(991000)?.grade).toBe('SSS');
        expect(calculatePiuGrade(982000)?.grade).toBe('SS');
        expect(calculatePiuGrade(952000)?.grade).toBe('AAA');
        expect(calculatePiuGrade(400000)?.grade).toBe('F');
        expect(calculatePiuGrade(0)).toBeNull();
    });

    it('maps leagues to initial ELO and back consistently', () => {
        expect(getInitialEloForLeague('Liga SSS')).toBe(1900);
        expect(getLeagueFromElo(1950)).toBe('Liga SSS');
        expect(getLeagueFromElo(1250)).toBe('Liga B');
    });
});
