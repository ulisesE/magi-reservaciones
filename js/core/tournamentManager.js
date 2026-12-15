// js/core/tournamentManager.js
// Gestor de Torneos Oficiales PIU para Locatarios, Superadmin y Jugadores (FireStore v1.9.10)
import {
    db,
    isFirebaseAvailable,
    COLLECTIONS,
    collection,
    getDocs,
    setDoc,
    doc,
    updateDoc,
    deleteDoc,
    query,
    where,
    orderBy,
    limit,
    canMakeFirestoreRead,
    markQuotaExhausted
} from '../firebaseConfig.js';
import { generateSingleEliminationBracket, advanceBracketMatch } from './tournamentBracket.js';
import { handleAppError } from './errorHandler.js';

const TOURNAMENTS_CACHE_KEY = 'piu_tournaments_cache_v1';

export const TOURNAMENT_STATUS = {
    REGISTRATION: 'REGISTRATION',
    IN_PROGRESS: 'IN_PROGRESS',
    COMPLETED: 'COMPLETED'
};

class TournamentManager {
    getLocalTournaments() {
        try {
            return JSON.parse(localStorage.getItem(TOURNAMENTS_CACHE_KEY) || '[]');
        } catch (e) {
            return [];
        }
    }

    saveLocalTournaments(list) {
        try {
            localStorage.setItem(TOURNAMENTS_CACHE_KEY, JSON.stringify(list));
        } catch (e) {}
    }

    hasActiveTournaments(businessId = null) {
        const list = this.getLocalTournaments();
        const filtered = businessId ? list.filter(t => t.businessId === businessId) : list;
        return filtered.length > 0;
    }

    getUpcomingTournamentForBusiness(businessId) {
        if (!businessId) return null;
        const list = this.getLocalTournaments()
            .filter(t => t.businessId === businessId && t.status !== TOURNAMENT_STATUS.COMPLETED);
        list.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
        return list[0] || null;
    }

    async getTournaments({ businessId = null, forceRefresh = false } = {}) {
        let list = this.getLocalTournaments();

        if ((list.length === 0 || forceRefresh) && isFirebaseAvailable && db && canMakeFirestoreRead()) {
            try {
                const q = businessId
                    ? query(collection(db, COLLECTIONS.TOURNAMENTS), where('businessId', '==', businessId), limit(50))
                    : query(collection(db, COLLECTIONS.TOURNAMENTS), orderBy('createdAt', 'desc'), limit(50));
                const snap = await getDocs(q);
                const remote = [];
                snap.forEach(d => remote.push({ id: d.id, ...d.data() }));

                if (businessId) {
                    const others = list.filter(t => t.businessId !== businessId);
                    list = [...remote, ...others];
                } else {
                    list = remote;
                }
                this.saveLocalTournaments(list);
            } catch (err) {
                if (err?.code === 'resource-exhausted') markQuotaExhausted();
                console.warn('[TournamentManager] Error cargando torneos:', err);
            }
        }

        const filtered = businessId ? list.filter(t => t.businessId === businessId) : list;
        return filtered.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    }

    async createTournament({
        name,
        businessId,
        businessName,
        date,
        startTime = '17:00',
        leagueFilter = 'ALL',
        maxParticipants = 16,
        entryFee = 0,
        prizePool = '',
        songRules = '',
        createdBy = null
    }) {
        if (!name || !businessId || !date) {
            throw new Error('Nombre, sucursal y fecha son obligatorios para crear un torneo.');
        }

        const id = `tour_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const tournament = {
            id,
            name: name.trim(),
            businessId,
            businessName: businessName || 'Sucursal',
            date,
            startTime,
            leagueFilter,
            maxParticipants: Number(maxParticipants) || 16,
            entryFee: Math.max(0, Number(entryFee) || 0),
            prizePool: prizePool.trim(),
            songRules: songRules.trim(),
            status: TOURNAMENT_STATUS.REGISTRATION,
            participants: [],
            rounds: [],
            champion: null,
            createdBy: createdBy ? { id: createdBy.id, name: createdBy.name, role: createdBy.role || 'STAFF' } : null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        };

        if (isFirebaseAvailable && db) {
            try {
                await setDoc(doc(db, COLLECTIONS.TOURNAMENTS, id), tournament);
            } catch (err) {
                handleAppError(err, { context: 'Error creando torneo', showToast: true, rethrow: true });
            }
        }

        const list = this.getLocalTournaments();
        list.unshift(tournament);
        this.saveLocalTournaments(list);
        return tournament;
    }

    async joinTournament(tournamentId, player) {
        if (!player?.id) throw new Error('Inicia sesión para inscribirte al torneo.');
        const list = this.getLocalTournaments();
        const tour = list.find(t => t.id === tournamentId) || (await this.getTournaments({ forceRefresh: true })).find(t => t.id === tournamentId);
        if (!tour) throw new Error('Torneo no encontrado.');
        if (tour.status !== TOURNAMENT_STATUS.REGISTRATION) {
            throw new Error('Las inscripciones de este torneo ya están cerradas.');
        }
        if (tour.participants.some(p => p.id === player.id)) {
            throw new Error('Este jugador ya está inscrito en el torneo.');
        }
        if (tour.participants.length >= tour.maxParticipants) {
            throw new Error('El torneo alcanzó el cupo máximo de participantes.');
        }

        const participant = {
            id: player.id,
            name: player.name,
            username: player.username || '',
            avatar: player.avatar || '🕺',
            skillLevel: player.skillLevel || 'Liga C',
            isWalkIn: !!player.isWalkIn,
            joinedAt: new Date().toISOString()
        };

        const updatedParticipants = [...tour.participants, participant];
        const updatePayload = { participants: updatedParticipants, updatedAt: new Date().toISOString() };

        if (isFirebaseAvailable && db) {
            await updateDoc(doc(db, COLLECTIONS.TOURNAMENTS, tournamentId), updatePayload);
        }

        const updated = { ...tour, ...updatePayload };
        const all = this.getLocalTournaments();
        this.saveLocalTournaments(all.map(t => (t.id === tournamentId ? updated : t)));
        return updated;
    }

    async addManualParticipant(tournamentId, { name, skillLevel = 'Liga C', username = '' }) {
        const cleanName = (name || '').trim();
        if (!cleanName) throw new Error('El nombre del jugador es obligatorio.');
        const walkInPlayer = {
            id: `walkin_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            name: cleanName,
            username: username.trim(),
            avatar: '🕹️',
            skillLevel,
            isWalkIn: true
        };
        return this.joinTournament(tournamentId, walkInPlayer);
    }

    async removeParticipant(tournamentId, participantId) {
        const all = this.getLocalTournaments();
        const tour = all.find(t => t.id === tournamentId);
        if (!tour) throw new Error('Torneo no encontrado.');
        if (tour.status !== TOURNAMENT_STATUS.REGISTRATION) {
            throw new Error('Solo se pueden retirar participantes antes de iniciar las llaves.');
        }

        const updatedParticipants = tour.participants.filter(p => p.id !== participantId);
        const updatePayload = { participants: updatedParticipants, updatedAt: new Date().toISOString() };

        if (isFirebaseAvailable && db) {
            await updateDoc(doc(db, COLLECTIONS.TOURNAMENTS, tournamentId), updatePayload);
        }

        const updated = { ...tour, ...updatePayload };
        this.saveLocalTournaments(all.map(t => (t.id === tournamentId ? updated : t)));
        return updated;
    }

    async startTournamentBracket(tournamentId) {
        const all = this.getLocalTournaments();
        const tour = all.find(t => t.id === tournamentId);
        if (!tour) throw new Error('Torneo no encontrado.');
        if (tour.participants.length < 2) {
            throw new Error('Se necesitan al menos 2 participantes inscritos para iniciar las llaves.');
        }

        const rounds = generateSingleEliminationBracket(tour.participants);
        const updatePayload = {
            status: TOURNAMENT_STATUS.IN_PROGRESS,
            rounds,
            startedAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        };

        if (isFirebaseAvailable && db) {
            await updateDoc(doc(db, COLLECTIONS.TOURNAMENTS, tournamentId), updatePayload);
        }

        const updated = { ...tour, ...updatePayload };
        this.saveLocalTournaments(all.map(t => (t.id === tournamentId ? updated : t)));
        return updated;
    }

    async reportMatchResult(tournamentId, matchId, { winnerId, scoreA = 0, scoreB = 0, songTitle = '' }) {
        const all = this.getLocalTournaments();
        const tour = all.find(t => t.id === tournamentId);
        if (!tour) throw new Error('Torneo no encontrado.');

        const result = advanceBracketMatch(tour.rounds, matchId, { winnerId, scoreA, scoreB, songTitle });

        const updatePayload = {
            rounds: result.rounds,
            status: result.isTournamentComplete ? TOURNAMENT_STATUS.COMPLETED : TOURNAMENT_STATUS.IN_PROGRESS,
            champion: result.champion || null,
            updatedAt: new Date().toISOString()
        };

        if (isFirebaseAvailable && db) {
            await updateDoc(doc(db, COLLECTIONS.TOURNAMENTS, tournamentId), updatePayload);
        }

        const updated = { ...tour, ...updatePayload };
        this.saveLocalTournaments(all.map(t => (t.id === tournamentId ? updated : t)));
        return updated;
    }

    async deleteTournament(tournamentId) {
        if (!tournamentId) return false;
        if (isFirebaseAvailable && db) {
            try {
                await deleteDoc(doc(db, COLLECTIONS.TOURNAMENTS, tournamentId));
            } catch (err) {
                handleAppError(err, { context: 'Error eliminando torneo', showToast: true, rethrow: true });
            }
        }
        const all = this.getLocalTournaments().filter(t => t.id !== tournamentId);
        this.saveLocalTournaments(all);
        return true;
    }
}

export const tournamentManager = new TournamentManager();
