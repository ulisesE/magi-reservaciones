// js/views/tournamentsView.js
// Módulo de Torneos Oficiales para Locatarios, Superadmin y Jugadores (Brackets en Vivo)
import { tournamentManager, TOURNAMENT_STATUS } from '../core/tournamentManager.js';
import { calculatePiuGrade } from '../core/eloUtils.js';
import { authManager } from '../core/authManager.js';
import { tenantManager } from '../core/tenantManager.js';
import { store } from '../core/store.js';
import { modal } from '../components/modal.js';
import { toast } from '../components/toast.js';
import { escapeHTML } from '../core/securityUtils.js';
import { formatDateKey } from '../core/timeUtils.js';

let selectedTournamentId = null;
let superadminBranchFilter = 'ALL';

export async function renderTournamentsView(container, { forceRefresh = false } = {}) {
    if (!container) return;

    const currentUser = authManager.getCurrentUser();
    const isSuperAdmin = authManager.isSuperAdmin();
    const isStaff = authManager.isStaff();
    const activeBusiness = store.currentBusiness || tenantManager.getActiveBusiness();
    const allBusinesses = tenantManager.getAllBusinesses();

    const queryBizId = isSuperAdmin
        ? (superadminBranchFilter === 'ALL' ? null : superadminBranchFilter)
        : (activeBusiness?.id || null);

    const tournaments = await tournamentManager.getTournaments({ businessId: queryBizId, forceRefresh });

    if (selectedTournamentId && !tournaments.some(t => t.id === selectedTournamentId)) {
        selectedTournamentId = null;
    }
    const activeTour = selectedTournamentId
        ? tournaments.find(t => t.id === selectedTournamentId)
        : tournaments[0] || null;

    container.innerHTML = `
        <div class="tournaments-view-wrapper animate-fade-in" style="max-width:1200px; margin:0 auto; display:flex; flex-direction:column; gap:16px;">
            <div class="view-header-bar" style="flex-wrap:wrap; gap:12px;">
                <div class="header-left">
                    <h2 class="friendly-date-title">🏅 Torneos Oficiales ${isSuperAdmin ? '(Red Global)' : activeBusiness ? `• ${escapeHTML(activeBusiness.name)}` : ''}</h2>
                    <p class="subtitle-text">Creación de torneos, inscripción de jugadores (con cuenta o en mostrador) y llaves en vivo.</p>
                </div>

                <div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center;">
                    ${isSuperAdmin ? `
                        <select id="select-tour-biz-filter" class="cyber-select" style="min-width:190px;">
                            <option value="ALL" ${superadminBranchFilter === 'ALL' ? 'selected' : ''}>🌐 Todas las Sucursales</option>
                            ${allBusinesses.map(b => `<option value="${escapeHTML(b.id)}" ${superadminBranchFilter === b.id ? 'selected' : ''}>🏬 ${escapeHTML(b.name)}</option>`).join('')}
                        </select>
                    ` : ''}
                    <button type="button" id="btn-refresh-tournaments" class="btn btn-outline btn-sm">🔄 Actualizar</button>
                    ${isStaff ? `
                        <button type="button" id="btn-create-tournament" class="btn btn-primary btn-sm glow-red">
                            <span>➕ Crear Torneo</span>
                        </button>
                    ` : ''}
                </div>
            </div>

            ${tournaments.length === 0 ? `
                <div class="settings-card" style="text-align:center; padding:48px 20px; background:var(--bg-dark-800); border:1px dashed var(--border-color);">
                    <div style="font-size:3rem; margin-bottom:10px;">🏆</div>
                    <strong style="font-size:1.15rem; color:#fff;">Aún no hay torneos registrados</strong>
                    <p style="color:var(--text-muted); font-size:0.86rem; margin:6px auto 16px auto; max-width:460px;">
                        ${isStaff
                            ? 'Crea el primer torneo de tu local, inscribe participantes y genera las llaves de eliminación directa en 1 clic.'
                            : 'Cuando la sucursal publique un torneo oficial, podrás ver las llaves e inscribirte aquí.'}
                    </p>
                    ${isStaff ? `
                        <button type="button" id="btn-empty-create-tour" class="btn btn-primary btn-sm glow-red">
                            <span>➕ Crear Primer Torneo</span>
                        </button>
                    ` : ''}
                </div>
            ` : `
                <div style="display:flex; gap:10px; overflow-x:auto; padding-bottom:6px;">
                    ${tournaments.map(t => {
                        const isSelected = activeTour && activeTour.id === t.id;
                        const statusColor = t.status === TOURNAMENT_STATUS.COMPLETED
                            ? 'var(--color-neon-lime)'
                            : t.status === TOURNAMENT_STATUS.IN_PROGRESS
                                ? 'var(--color-neon-pink)'
                                : 'var(--piu-cyan)';
                        const statusLabel = t.status === TOURNAMENT_STATUS.COMPLETED
                            ? 'Finalizado'
                            : t.status === TOURNAMENT_STATUS.IN_PROGRESS
                                ? 'En Curso'
                                : 'Inscripciones';
                        return `
                            <button type="button" class="btn btn-sm btn-select-tour ${isSelected ? 'btn-primary' : 'btn-outline'}" data-tour-id="${escapeHTML(t.id)}" style="white-space:nowrap; display:flex; align-items:center; gap:8px;">
                                <span>🏆 ${escapeHTML(t.name)}</span>
                                <span style="font-size:0.68rem; padding:2px 6px; border-radius:99px; background:rgba(0,0,0,0.35); color:${statusColor};">${statusLabel}</span>
                            </button>
                        `;
                    }).join('')}
                </div>

                ${activeTour ? renderTournamentDetail(activeTour, currentUser, isStaff, isSuperAdmin) : ''}
            `}
        </div>
    `;

    // Listeners globales
    container.querySelector('#select-tour-biz-filter')?.addEventListener('change', (e) => {
        superadminBranchFilter = e.target.value;
        selectedTournamentId = null;
        renderTournamentsView(container);
    });

    container.querySelector('#btn-refresh-tournaments')?.addEventListener('click', () => {
        renderTournamentsView(container, { forceRefresh: true });
    });

    const handleOpenCreate = () => {
        const selectableBusinesses = isSuperAdmin
            ? allBusinesses
            : (activeBusiness ? [activeBusiness] : allBusinesses.filter(b => b.id === currentUser?.businessId));

        openCreateTournamentModal(currentUser, selectableBusinesses, activeBusiness?.id, () => {
            renderTournamentsView(container);
        });
    };

    container.querySelector('#btn-create-tournament')?.addEventListener('click', handleOpenCreate);
    container.querySelector('#btn-empty-create-tour')?.addEventListener('click', handleOpenCreate);

    container.querySelectorAll('.btn-select-tour').forEach(btn => {
        btn.addEventListener('click', () => {
            selectedTournamentId = btn.dataset.tourId;
            renderTournamentsView(container);
        });
    });

    if (activeTour) {
        container.querySelector('#btn-join-tournament')?.addEventListener('click', async () => {
            try {
                await tournamentManager.joinTournament(activeTour.id, currentUser);
                toast.success(`🎉 ¡Te inscribiste a "${activeTour.name}"!`);
                renderTournamentsView(container);
            } catch (err) {
                toast.error(err.message);
            }
        });

        container.querySelector('#btn-add-manual-participant')?.addEventListener('click', () => {
            openAddParticipantModal(activeTour, () => renderTournamentsView(container));
        });

        container.querySelectorAll('.btn-remove-participant').forEach(btn => {
            btn.addEventListener('click', async () => {
                const pid = btn.dataset.playerId;
                try {
                    await tournamentManager.removeParticipant(activeTour.id, pid);
                    toast.info('Participante retirado del torneo.');
                    renderTournamentsView(container);
                } catch (err) {
                    toast.error(err.message);
                }
            });
        });

        container.querySelector('#btn-start-bracket')?.addEventListener('click', async () => {
            try {
                await tournamentManager.startTournamentBracket(activeTour.id);
                toast.success('🔥 ¡Llaves generadas! El torneo ha comenzado.');
                renderTournamentsView(container);
            } catch (err) {
                toast.error(err.message);
            }
        });

        container.querySelector('#btn-delete-tournament')?.addEventListener('click', async () => {
            if (!confirm(`¿Eliminar el torneo "${activeTour.name}"? Esta acción no se puede deshacer.`)) return;
            try {
                await tournamentManager.deleteTournament(activeTour.id);
                selectedTournamentId = null;
                toast.success('Torneo eliminado.');
                renderTournamentsView(container);
            } catch (err) {
                toast.error(err.message);
            }
        });

        container.querySelectorAll('.btn-report-tour-match').forEach(btn => {
            btn.addEventListener('click', () => {
                openReportMatchModal(activeTour, btn.dataset.matchId, () => {
                    renderTournamentsView(container);
                });
            });
        });
    }
}

function renderTournamentDetail(tour, currentUser, isStaff, isSuperAdmin) {
    const canManageThisTour = isSuperAdmin || (isStaff && (!currentUser?.businessId || currentUser.businessId === tour.businessId));
    const isJoined = Boolean(currentUser && tour.participants.some(p => p.id === currentUser.id));
    const canJoinSelf = Boolean(currentUser && currentUser.role === 'CLIENT' && tour.status === TOURNAMENT_STATUS.REGISTRATION && !isJoined && tour.participants.length < tour.maxParticipants);

    return `
        <div class="settings-card" style="padding:20px; background:var(--bg-dark-800); border:1px solid rgba(0,240,255,0.2);">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:14px; margin-bottom:16px;">
                <div>
                    <h3 style="margin:0; font-size:1.35rem; color:#fff;">🏆 ${escapeHTML(tour.name)}</h3>
                    <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:6px;">
                        <span class="badge badge-primary">🏬 ${escapeHTML(tour.businessName)}</span>
                        <span class="badge" style="background:rgba(255,255,255,0.08); color:var(--text-secondary);">📅 ${escapeHTML(tour.date)} • ${escapeHTML(tour.startTime || '17:00')}</span>
                        <span class="badge" style="background:rgba(104,242,5,0.12); color:var(--color-neon-lime);">👥 ${tour.participants.length}/${tour.maxParticipants} Jugadores</span>
                        ${tour.entryFee > 0 ? `<span class="badge" style="background:rgba(255,184,0,0.15); color:var(--color-neon-gold);">💵 Inscripción $${tour.entryFee}</span>` : `<span class="badge badge-success">🎟️ Entrada Libre</span>`}
                        ${tour.prizePool ? `<span class="badge" style="background:rgba(255,0,85,0.15); color:var(--color-neon-pink);">🎁 Premio: ${escapeHTML(tour.prizePool)}</span>` : ''}
                    </div>
                    ${tour.songRules ? `<p style="margin:8px 0 0 0; font-size:0.82rem; color:var(--text-muted);">🎵 Reglas: ${escapeHTML(tour.songRules)}</p>` : ''}
                </div>

                <div style="display:flex; gap:8px; flex-wrap:wrap;">
                    ${canJoinSelf ? `
                        <button type="button" id="btn-join-tournament" class="btn btn-primary btn-sm glow-red">
                            <span>⚔️ Inscribirme al Torneo</span>
                        </button>
                    ` : isJoined && tour.status === TOURNAMENT_STATUS.REGISTRATION ? `
                        <span class="badge badge-success" style="padding:8px 12px;">✅ Ya estás inscrito</span>
                    ` : ''}
                    ${canManageThisTour && tour.status === TOURNAMENT_STATUS.REGISTRATION ? `
                        <button type="button" id="btn-add-manual-participant" class="btn btn-outline btn-sm" style="border-color:var(--piu-cyan); color:var(--piu-cyan);">
                            <span>➕ Inscribir Jugador</span>
                        </button>
                    ` : ''}
                    ${canManageThisTour && tour.status === TOURNAMENT_STATUS.REGISTRATION && tour.participants.length >= 2 ? `
                        <button type="button" id="btn-start-bracket" class="btn btn-primary btn-sm" style="background:linear-gradient(135deg,#00f0ff,#68f205); color:#021818; font-weight:800;">
                            <span>⚡ Generar Llaves e Iniciar</span>
                        </button>
                    ` : ''}
                    ${canManageThisTour ? `
                        <button type="button" id="btn-delete-tournament" class="btn btn-outline btn-sm" style="border-color:#ff5252; color:#ff5252;" title="Eliminar torneo">
                            <span>🗑️</span>
                        </button>
                    ` : ''}
                </div>
            </div>

            ${tour.champion ? `
                <div style="background:linear-gradient(135deg, rgba(255,215,0,0.18), rgba(104,242,5,0.12)); border:1px solid rgba(255,215,0,0.5); border-radius:var(--radius-md); padding:16px; text-align:center; margin-bottom:16px;">
                    <div style="font-size:2rem;">👑</div>
                    <strong style="font-size:1.15rem; color:var(--color-neon-gold);">CAMPEÓN DEL TORNEO: ${escapeHTML(tour.champion.name)}</strong>
                    <div style="font-size:0.82rem; color:var(--text-secondary);">${escapeHTML(tour.champion.skillLevel || 'Liga C')}</div>
                </div>
            ` : ''}

            ${tour.rounds && tour.rounds.length > 0 ? `
                <div style="display:flex; gap:16px; overflow-x:auto; padding:8px 4px;">
                    ${tour.rounds.map(round => `
                        <div style="min-width:250px; flex:1; display:flex; flex-direction:column; gap:10px;">
                            <div style="font-weight:800; font-size:0.88rem; color:var(--piu-cyan); text-transform:uppercase; letter-spacing:0.5px; border-bottom:1px solid rgba(255,255,255,0.1); padding-bottom:6px;">
                                ${escapeHTML(round.name)}
                            </div>
                            ${round.matches.map(m => {
                                const pAName = m.playerA ? escapeHTML(m.playerA.name) : (m.status === 'BYE' ? 'BYE' : 'Por definir');
                                const pBName = m.playerB ? escapeHTML(m.playerB.name) : (m.status === 'BYE' ? 'BYE' : 'Por definir');
                                const aWon = m.winnerId && m.playerA && m.winnerId === m.playerA.id;
                                const bWon = m.winnerId && m.playerB && m.winnerId === m.playerB.id;
                                const gradeA = m.scoreA ? calculatePiuGrade(m.scoreA) : null;
                                const gradeB = m.scoreB ? calculatePiuGrade(m.scoreB) : null;
                                const canReport = canManageThisTour && m.status === 'PENDING' && m.playerA && m.playerB;

                                return `
                                    <div style="background:var(--bg-dark-700); border:1px solid rgba(255,255,255,0.08); border-radius:var(--radius-sm); padding:10px; display:flex; flex-direction:column; gap:6px;">
                                        <div style="display:flex; justify-content:space-between; font-size:0.7rem; color:var(--text-muted);">
                                            <span>${escapeHTML(m.id)}</span>
                                            <span>${m.songTitle ? `🎵 ${escapeHTML(m.songTitle)}` : ''}</span>
                                        </div>
                                        <div style="display:flex; justify-content:space-between; align-items:center; padding:4px 6px; border-radius:4px; background:${aWon ? 'rgba(104,242,5,0.12)' : 'rgba(0,0,0,0.2)'};">
                                            <span style="font-size:0.84rem; color:${aWon ? 'var(--color-neon-lime)' : '#fff'}; font-weight:${aWon ? '800' : '500'};">${pAName}</span>
                                            <span style="font-family:var(--font-mono); font-size:0.78rem; color:var(--text-secondary);">
                                                ${m.scoreA !== null ? m.scoreA.toLocaleString() : '-'}
                                                ${gradeA ? `<strong style="color:${gradeA.color}; margin-left:4px;">${gradeA.grade}</strong>` : ''}
                                            </span>
                                        </div>
                                        <div style="display:flex; justify-content:space-between; align-items:center; padding:4px 6px; border-radius:4px; background:${bWon ? 'rgba(104,242,5,0.12)' : 'rgba(0,0,0,0.2)'};">
                                            <span style="font-size:0.84rem; color:${bWon ? 'var(--color-neon-lime)' : '#fff'}; font-weight:${bWon ? '800' : '500'};">${pBName}</span>
                                            <span style="font-family:var(--font-mono); font-size:0.78rem; color:var(--text-secondary);">
                                                ${m.scoreB !== null ? m.scoreB.toLocaleString() : '-'}
                                                ${gradeB ? `<strong style="color:${gradeB.color}; margin-left:4px;">${gradeB.grade}</strong>` : ''}
                                            </span>
                                        </div>
                                        ${canReport ? `
                                            <button type="button" class="btn btn-outline btn-xs btn-report-tour-match" data-match-id="${escapeHTML(m.id)}" style="margin-top:4px; border-color:var(--piu-cyan); color:var(--piu-cyan);">
                                                <span>📊 Reportar Score</span>
                                            </button>
                                        ` : ''}
                                    </div>
                                `;
                            }).join('')}
                        </div>
                    `).join('')}
                </div>
            ` : `
                <div>
                    <strong style="font-size:0.88rem; color:var(--text-secondary); display:block; margin-bottom:8px;">Jugadores Inscritos (${tour.participants.length}):</strong>
                    <div style="display:flex; gap:8px; flex-wrap:wrap;">
                        ${tour.participants.length === 0 ? '<span style="color:var(--text-muted); font-size:0.82rem;">Aún no hay participantes. Usa "➕ Inscribir Jugador" para agregar participantes de mostrador o espera inscripciones.</span>' : tour.participants.map(p => `
                            <span class="badge" style="background:var(--bg-dark-700); border:1px solid rgba(255,255,255,0.1); padding:6px 10px; display:inline-flex; align-items:center; gap:6px;">
                                <span>${p.avatar || '🕺'} ${escapeHTML(p.name)} <small style="color:var(--piu-cyan);">(${escapeHTML(p.skillLevel || 'Liga C')})</small></span>
                                ${canManageThisTour ? `
                                    <button type="button" class="btn-remove-participant" data-player-id="${escapeHTML(p.id)}" style="background:none; border:none; color:#ff5252; cursor:pointer; font-size:0.8rem; padding:0 2px;" title="Retirar del torneo">✕</button>
                                ` : ''}
                            </span>
                        `).join('')}
                    </div>
                </div>
            `}
        </div>
    `;
}

function openCreateTournamentModal(currentUser, selectableBusinesses, defaultBizId, onCreated) {
    const todayStr = formatDateKey(new Date());
    const html = `
        <form id="form-create-tournament" style="display:flex; flex-direction:column; gap:12px;">
            <div class="form-group">
                <label>Nombre del Torneo *</label>
                <input type="text" id="tour-name" class="cyber-input" required placeholder="Ej. Copa Phoenix Tláhuac 2026">
            </div>
            <div class="form-row grid-2">
                <div class="form-group">
                    <label>Sucursal Sede *</label>
                    <select id="tour-biz" class="cyber-select" required>
                        ${selectableBusinesses.map(b => `<option value="${escapeHTML(b.id)}" ${b.id === defaultBizId ? 'selected' : ''}>${escapeHTML(b.name)}</option>`).join('')}
                    </select>
                </div>
                <div class="form-group">
                    <label>Fecha *</label>
                    <input type="date" id="tour-date" class="cyber-input" value="${todayStr}" required>
                </div>
            </div>
            <div class="form-row grid-3">
                <div class="form-group">
                    <label>Hora</label>
                    <input type="time" id="tour-time" class="cyber-input" value="17:00">
                </div>
                <div class="form-group">
                    <label>Cupo Máximo</label>
                    <select id="tour-max" class="cyber-select">
                        <option value="8">8 Jugadores</option>
                        <option value="16" selected>16 Jugadores</option>
                        <option value="32">32 Jugadores</option>
                    </select>
                </div>
                <div class="form-group">
                    <label>Inscripción ($)</label>
                    <input type="number" id="tour-fee" class="cyber-input" value="50" min="0">
                </div>
            </div>
            <div class="form-group">
                <label>Premio / Bolsa</label>
                <input type="text" id="tour-prize" class="cyber-input" placeholder="Ej. $1,000 + Tarjeta AM.PASS + 3h gratis">
            </div>
            <div class="form-group">
                <label>Reglas / Nivel de Canciones</label>
                <input type="text" id="tour-rules" class="cyber-input" placeholder="Ej. Single S16-S20 al mejor de 3 canciones">
            </div>
        </form>
    `;

    const modalEl = modal.open({
        title: '🏆 Crear Torneo Oficial PIU',
        contentHtml: html,
        footerHtml: `
            <button type="button" class="btn btn-outline" id="btn-cancel-tour">Cancelar</button>
            <button type="button" class="btn btn-primary glow-red" id="btn-save-tour">Crear Torneo</button>
        `
    });

    modalEl.querySelector('#btn-cancel-tour').onclick = () => modal.close();
    modalEl.querySelector('#btn-save-tour').onclick = async () => {
        const name = modalEl.querySelector('#tour-name').value.trim();
        const bizSelect = modalEl.querySelector('#tour-biz');
        const businessId = bizSelect.value;
        const businessName = bizSelect.options[bizSelect.selectedIndex]?.text || 'Sucursal';
        const date = modalEl.querySelector('#tour-date').value;
        const startTime = modalEl.querySelector('#tour-time').value;
        const maxParticipants = Number(modalEl.querySelector('#tour-max').value);
        const entryFee = Number(modalEl.querySelector('#tour-fee').value);
        const prizePool = modalEl.querySelector('#tour-prize').value.trim();
        const songRules = modalEl.querySelector('#tour-rules').value.trim();

        try {
            const created = await tournamentManager.createTournament({
                name, businessId, businessName, date, startTime, maxParticipants, entryFee, prizePool, songRules, createdBy: currentUser
            });
            selectedTournamentId = created.id;
            modal.close();
            toast.success(`🏆 Torneo "${name}" creado.`);
            onCreated?.();
        } catch (err) {
            toast.error(err.message);
        }
    };
}

function openAddParticipantModal(tour, onAdded) {
    const html = `
        <div style="display:flex; flex-direction:column; gap:12px;">
            <div class="form-group">
                <label>Nombre o GamerTag del Jugador *</label>
                <input type="text" id="tp-name" class="cyber-input" placeholder="Ej. AlexPIU / Carlos">
            </div>
            <div class="form-group">
                <label>División / Nivel</label>
                <select id="tp-league" class="cyber-select">
                    <option value="Liga SSS">⭐ Liga SSS</option>
                    <option value="Liga SS">⭐ Liga SS</option>
                    <option value="Liga S">⭐ Liga S</option>
                    <option value="Liga A">⭐ Liga A</option>
                    <option value="Liga B">⭐ Liga B</option>
                    <option value="Liga C" selected>⭐ Liga C</option>
                    <option value="Liga D">⭐ Liga D</option>
                </select>
            </div>
        </div>
    `;

    const modalEl = modal.open({
        title: `➕ Inscribir Jugador en "${escapeHTML(tour.name)}"`,
        contentHtml: html,
        footerHtml: `
            <button type="button" class="btn btn-outline" id="btn-cancel-tp">Cancelar</button>
            <button type="button" class="btn btn-primary glow-red" id="btn-save-tp">Inscribir</button>
        `
    });

    modalEl.querySelector('#btn-cancel-tp').onclick = () => modal.close();
    modalEl.querySelector('#btn-save-tp').onclick = async () => {
        const name = modalEl.querySelector('#tp-name').value.trim();
        const skillLevel = modalEl.querySelector('#tp-league').value;
        try {
            await tournamentManager.addManualParticipant(tour.id, { name, skillLevel });
            modal.close();
            toast.success(`✅ ${name} inscrito al torneo.`);
            onAdded?.();
        } catch (err) {
            toast.error(err.message);
        }
    };
}

function openReportMatchModal(tour, matchId, onSaved) {
    let match = null;
    for (const r of tour.rounds) {
        const found = r.matches.find(m => m.id === matchId);
        if (found) { match = found; break; }
    }
    if (!match || !match.playerA || !match.playerB) return;

    const html = `
        <div style="display:flex; flex-direction:column; gap:12px;">
            <div class="form-group">
                <label>Canción / Nivel Jugado</label>
                <input type="text" id="tm-song" class="cyber-input" placeholder="Ej. Gargoyle S19">
            </div>
            <div class="form-row grid-2">
                <div class="form-group">
                    <label>Score ${escapeHTML(match.playerA.name)}</label>
                    <input type="number" id="tm-score-a" class="cyber-input" min="0" max="1000000" placeholder="985000">
                </div>
                <div class="form-group">
                    <label>Score ${escapeHTML(match.playerB.name)}</label>
                    <input type="number" id="tm-score-b" class="cyber-input" min="0" max="1000000" placeholder="972000">
                </div>
            </div>
            <div class="form-group">
                <label>Ganador Oficial *</label>
                <select id="tm-winner" class="cyber-select">
                    <option value="${escapeHTML(match.playerA.id)}">🏆 ${escapeHTML(match.playerA.name)}</option>
                    <option value="${escapeHTML(match.playerB.id)}">🏆 ${escapeHTML(match.playerB.name)}</option>
                </select>
            </div>
        </div>
    `;

    const modalEl = modal.open({
        title: `📊 Reportar Resultado (${match.id})`,
        contentHtml: html,
        footerHtml: `
            <button type="button" class="btn btn-outline" id="btn-cancel-tm">Cancelar</button>
            <button type="button" class="btn btn-primary glow-red" id="btn-save-tm">Guardar y Avanzar</button>
        `
    });

    modalEl.querySelector('#btn-cancel-tm').onclick = () => modal.close();
    modalEl.querySelector('#btn-save-tm').onclick = async () => {
        const songTitle = modalEl.querySelector('#tm-song').value.trim();
        const scoreA = Number(modalEl.querySelector('#tm-score-a').value) || 0;
        const scoreB = Number(modalEl.querySelector('#tm-score-b').value) || 0;
        const winnerId = modalEl.querySelector('#tm-winner').value;

        try {
            await tournamentManager.reportMatchResult(tour.id, match.id, { winnerId, scoreA, scoreB, songTitle });
            modal.close();
            toast.success('✅ Resultado guardado y ganador avanzado en el bracket.');
            onSaved?.();
        } catch (err) {
            toast.error(err.message);
        }
    };
}
