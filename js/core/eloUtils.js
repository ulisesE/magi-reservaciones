// js/core/eloUtils.js
// Utilidades puras para cálculo de Ranking ELO dinámico y escala oficial de grados Pump It Up Phoenix

export const DEFAULT_INITIAL_ELO = 1200;

export const LEAGUE_ELO_BASE = {
    'Liga SSS': 1900,
    'Liga SS': 1700,
    'Liga S': 1500,
    'Liga A': 1350,
    'Liga B': 1250,
    'Liga C': 1150,
    'Liga D': 1000,
    'Sin Liga': 1000
};

export function getInitialEloForLeague(league) {
    return LEAGUE_ELO_BASE[league] ?? DEFAULT_INITIAL_ELO;
}

export function getLeagueFromElo(elo) {
    const r = Number(elo) || DEFAULT_INITIAL_ELO;
    if (r >= 1900) return 'Liga SSS';
    if (r >= 1700) return 'Liga SS';
    if (r >= 1500) return 'Liga S';
    if (r >= 1350) return 'Liga A';
    if (r >= 1200) return 'Liga B';
    if (r >= 1050) return 'Liga C';
    return 'Liga D';
}

/**
 * Calcula el nuevo rating ELO para dos jugadores tras un encuentro PVP.
 * @param {object} params
 * @param {number} params.ratingA
 * @param {number} params.ratingB
 * @param {number} [params.outcomeA] - 1 si gana A, 0 si gana B, 0.5 si empate.
 * @param {boolean} [params.isDraw=false]
 * @param {number} [params.kFactor=32]
 */
export function calculateEloDelta({ ratingA = DEFAULT_INITIAL_ELO, ratingB = DEFAULT_INITIAL_ELO, outcomeA = 1, isDraw = false, kFactor = 32 }) {
    const rA = Number(ratingA) || DEFAULT_INITIAL_ELO;
    const rB = Number(ratingB) || DEFAULT_INITIAL_ELO;
    const actualA = isDraw ? 0.5 : (Number(outcomeA) === 1 ? 1 : 0);
    const actualB = 1 - actualA;

    const expectedA = 1 / (1 + Math.pow(10, (rB - rA) / 400));
    const expectedB = 1 - expectedA;

    const deltaA = Math.round(kFactor * (actualA - expectedA));
    const deltaB = Math.round(kFactor * (actualB - expectedB));

    return {
        newRatingA: Math.max(100, rA + deltaA),
        newRatingB: Math.max(100, rB + deltaB),
        deltaA,
        deltaB
    };
}

/**
 * Convierte un puntaje numérico (0 - 1,000,000) a la escala oficial de grados PIU Phoenix.
 */
export function calculatePiuGrade(score) {
    const s = Number(score);
    if (!Number.isFinite(s) || s <= 0) return null;
    if (s >= 995000) return { grade: 'SSS+', color: '#00F0FF' };
    if (s >= 990000) return { grade: 'SSS', color: '#00F0FF' };
    if (s >= 985000) return { grade: 'SS+', color: '#FFD700' };
    if (s >= 980000) return { grade: 'SS', color: '#FFD700' };
    if (s >= 975000) return { grade: 'S+', color: '#FFB800' };
    if (s >= 970000) return { grade: 'S', color: '#FFB800' };
    if (s >= 960000) return { grade: 'AAA+', color: '#68F205' };
    if (s >= 950000) return { grade: 'AAA', color: '#68F205' };
    if (s >= 925000) return { grade: 'AA+', color: '#C3D91E' };
    if (s >= 900000) return { grade: 'AA', color: '#C3D91E' };
    if (s >= 825000) return { grade: 'A+', color: '#38BDF8' };
    if (s >= 750000) return { grade: 'A', color: '#38BDF8' };
    if (s >= 650000) return { grade: 'B', color: '#A78BFA' };
    if (s >= 550000) return { grade: 'C', color: '#F97316' };
    if (s >= 450000) return { grade: 'D', color: '#EF4444' };
    return { grade: 'F', color: '#9CA3AF' };
}
