// js/core/tournamentBracket.js
// Motor puro de generación de llaves (Brackets) y avance de rondas para Torneos PVP

/**
 * Calcula la siguiente potencia de 2 >= n (mínimo 2).
 */
export function nextPowerOfTwo(n) {
    if (n <= 2) return 2;
    let p = 2;
    while (p < n) p *= 2;
    return p;
}

/**
 * Genera una estructura completa de eliminación directa (Single Elimination) con manejo de BYEs.
 * @param {Array<{id: string, name: string, username?: string, avatar?: string, skillLevel?: string}>} participants
 * @returns {Array<{roundIndex: number, name: string, matches: Array}>}
 */
export function generateSingleEliminationBracket(participants = []) {
    if (!Array.isArray(participants) || participants.length < 2) {
        throw new Error('Se necesitan al menos 2 jugadores inscritos para generar el bracket.');
    }

    const totalSlots = nextPowerOfTwo(participants.length);
    const totalRounds = Math.log2(totalSlots);
    const byeCount = totalSlots - participants.length;
    const matchCountR1 = totalSlots / 2;

    // Distribuir BYEs primero para evitar cruces vacíos (null vs null)
    const pairsR1 = [];
    let pIdx = 0;
    for (let m = 0; m < matchCountR1; m++) {
        if (m < byeCount) {
            pairsR1.push([participants[pIdx++] || null, null]);
        } else {
            pairsR1.push([participants[pIdx++] || null, participants[pIdx++] || null]);
        }
    }

    const getRoundName = (rIdx, maxR) => {
        const remaining = maxR - rIdx;
        if (remaining === 1) return '🏆 Gran Final';
        if (remaining === 2) return '🔥 Semifinales';
        if (remaining === 3) return '⚡ Cuartos de Final';
        return `Ronda ${rIdx + 1}`;
    };

    const rounds = [];
    for (let r = 0; r < totalRounds; r++) {
        const matchCount = totalSlots / Math.pow(2, r + 1);
        const matches = [];
        for (let m = 0; m < matchCount; m++) {
            const matchId = `R${r + 1}_M${m + 1}`;
            const nextMatchId = r + 1 < totalRounds ? `R${r + 2}_M${Math.floor(m / 2) + 1}` : null;
            const nextSlot = m % 2 === 0 ? 'playerA' : 'playerB';

            matches.push({
                id: matchId,
                roundIndex: r,
                matchIndex: m,
                playerA: null,
                playerB: null,
                scoreA: null,
                scoreB: null,
                songTitle: '',
                winnerId: null,
                status: 'PENDING', // 'PENDING' | 'COMPLETED' | 'BYE'
                nextMatchId,
                nextSlot
            });
        }
        rounds.push({
            roundIndex: r,
            name: getRoundName(r, totalRounds),
            matches
        });
    }

    // Poblar Ronda 1
    const firstRound = rounds[0];
    for (let m = 0; m < firstRound.matches.length; m++) {
        const [pA, pB] = pairsR1[m];
        const match = firstRound.matches[m];
        match.playerA = pA;
        match.playerB = pB;

        // Auto-avance si hay BYE
        if (pA && !pB) {
            match.winnerId = pA.id;
            match.status = 'BYE';
            if (match.nextMatchId && rounds[1]) {
                const nextMatch = rounds[1].matches.find(nm => nm.id === match.nextMatchId);
                if (nextMatch) nextMatch[match.nextSlot] = pA;
            }
        } else if (!pA && pB) {
            match.winnerId = pB.id;
            match.status = 'BYE';
            if (match.nextMatchId && rounds[1]) {
                const nextMatch = rounds[1].matches.find(nm => nm.id === match.nextMatchId);
                if (nextMatch) nextMatch[match.nextSlot] = pB;
            }
        }
    }

    return rounds;
}

/**
 * Registra el resultado de un encuentro dentro del bracket y avanza al ganador.
 */
export function advanceBracketMatch(rounds, matchId, { winnerId, scoreA = 0, scoreB = 0, songTitle = '' }) {
    const updatedRounds = JSON.parse(JSON.stringify(rounds));
    let targetMatch = null;

    for (const round of updatedRounds) {
        const found = round.matches.find(m => m.id === matchId);
        if (found) {
            targetMatch = found;
            break;
        }
    }

    if (!targetMatch) {
        throw new Error(`Encuentro ${matchId} no encontrado en el bracket.`);
    }
    if (!targetMatch.playerA || !targetMatch.playerB) {
        throw new Error('Ambos jugadores deben estar definidos para reportar el resultado.');
    }

    const winner = targetMatch.playerA.id === winnerId
        ? targetMatch.playerA
        : targetMatch.playerB.id === winnerId
            ? targetMatch.playerB
            : null;

    if (!winner) {
        throw new Error('El ganador seleccionado no pertenece a este encuentro.');
    }

    targetMatch.winnerId = winner.id;
    targetMatch.scoreA = Number(scoreA) || 0;
    targetMatch.scoreB = Number(scoreB) || 0;
    targetMatch.songTitle = songTitle || targetMatch.songTitle || '';
    targetMatch.status = 'COMPLETED';

    if (targetMatch.nextMatchId) {
        const nextRound = updatedRounds[targetMatch.roundIndex + 1];
        const nextMatch = nextRound?.matches.find(m => m.id === targetMatch.nextMatchId);
        if (nextMatch) {
            nextMatch[targetMatch.nextSlot] = winner;
        }
    }

    const finalRound = updatedRounds[updatedRounds.length - 1];
    const finalMatch = finalRound?.matches?.[0];
    const isTournamentComplete = Boolean(finalMatch && finalMatch.status === 'COMPLETED' && finalMatch.winnerId);
    const champion = isTournamentComplete
        ? (finalMatch.playerA?.id === finalMatch.winnerId ? finalMatch.playerA : finalMatch.playerB)
        : null;

    return {
        rounds: updatedRounds,
        isTournamentComplete,
        champion
    };
}
