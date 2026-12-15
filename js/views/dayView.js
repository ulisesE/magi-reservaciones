// js/views/dayView.js
// Vista Día: Grid Interactivo de Horas x Máquinas con estado y nombre del cliente
import { store } from '../core/store.js';
import { authManager } from '../core/authManager.js';
import { 
    formatDateKey, 
    formatFriendlyDate, 
    format12Hour, 
    formatDuration,
    generateTimeSlots, 
    timeToMinutes, 
    isOverlapping,
    getBusinessHoursForDate,
    DAYS_OF_WEEK
} from '../core/timeUtils.js';
import { openBookingModal, showReservationTicket } from './clientBookingModal.js';
import { openModifyModal } from './requestsView.js';
import { openReorderMachinesModal } from './machinesView.js';
import { modal } from '../components/modal.js';
import { toast } from '../components/toast.js';
import { escapeHTML } from '../core/securityUtils.js';

let currentMachineFilter = 'ALL';
let pocRangeSelection = null; // { machineId, date, startIdx, endIdx }

function isMatrix100Mode() {
    try { return localStorage.getItem('piu_day_matrix100_poc') === 'true'; } catch (e) { return false; }
}

export function renderDayView(container) {
    const business = store.currentBusiness;
    const machines = store.getMachines();
    const activeMachines = machines.filter(m => m.status !== 'OUT_OF_ORDER');
    const selectedDate = store.selectedDate || formatDateKey(new Date());
    const isStaff = authManager.isStaff();
    const useMatrix100 = isMatrix100Mode();

    if (pocRangeSelection && pocRangeSelection.date !== selectedDate) {
        pocRangeSelection = null;
    }

    // Validar si el filtro actual sigue existiendo en las máquinas activas
    if (currentMachineFilter !== 'ALL' && !activeMachines.some(m => m.id === currentMachineFilter)) {
        currentMachineFilter = 'ALL';
    }

    const displayedMachines = currentMachineFilter === 'ALL'
        ? activeMachines
        : activeMachines.filter(m => m.id === currentMachineFilter);

    // Actualizar suscripción de reservas en el store
    store.updateReservationsSubscription(selectedDate, selectedDate);

    // Generar slots horarios según configuración del negocio
    const { openingTime, closingTime, closed } = getBusinessHoursForDate(business, selectedDate);
    const slots = closed ? [] : generateTimeSlots(
        openingTime,
        closingTime,
        business.slotDuration || 60
    );

    // Obtener todas las reservaciones del día
    const dayReservations = store.getReservations({ date: selectedDate, excludeRejectedCancelled: true });

    // Controles de fecha (Ayer, Hoy, Mañana, Date Picker)
    const prevDate = new Date(selectedDate + 'T00:00:00');
    prevDate.setDate(prevDate.getDate() - 1);
    const prevDateKey = formatDateKey(prevDate);

    const nextDate = new Date(selectedDate + 'T00:00:00');
    nextDate.setDate(nextDate.getDate() + 1);
    const nextDateKey = formatDateKey(nextDate);

    const isToday = selectedDate === formatDateKey(new Date());

    container.innerHTML = `
        <div class="day-view-wrapper animate-fade-in">
            <!-- Day View Header Controls -->
            <div class="view-header-bar">
                <div class="date-navigator">
                    <div class="date-step-controls" aria-label="Cambiar día">
                        <button class="btn btn-icon btn-secondary" id="btn-prev-day" title="Día anterior" aria-label="Día anterior">◀</button>
                        <button class="btn btn-icon btn-secondary" id="btn-next-day" title="Día siguiente" aria-label="Día siguiente">▶</button>
                    </div>
                    <div class="current-date-info">
                        <input type="date" id="input-day-picker" class="cyber-input-date" value="${selectedDate}">
                        <h2 class="friendly-date-title">${formatFriendlyDate(selectedDate)}</h2>
                        ${isToday ? '<span class="badge badge-primary">HOY</span>' : ''}
                    </div>
                    <button class="btn btn-secondary btn-sm" id="btn-today-day">Ir a Hoy</button>
                </div>

                <div class="grid-legend">
                    <span class="legend-item"><span class="legend-dot dot-available"></span> Libre</span>
                    <span class="legend-item"><span class="legend-dot dot-pending"></span> Reservado</span>
                    <span class="legend-item"><span class="legend-dot dot-confirmed"></span> Confirmada</span>
                    <span class="legend-item"><span class="legend-dot dot-maintenance"></span> Mantenimiento</span>
                </div>
            </div>

            <!-- Selector Rápido de Máquinas (Filtro por Chips) & Reordenar Columnas Staff -->
            ${activeMachines.length > 1 ? `
                <div class="machine-filter-bar-container" style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; margin-bottom:12px;">
                    <div class="machine-filter-bar" role="toolbar" aria-label="Filtrar por máquina" style="margin-bottom:0;">
                        <button class="machine-filter-chip ${currentMachineFilter === 'ALL' ? 'active' : ''}" data-filter="ALL" title="Ver todas las máquinas con columnas fijas">
                            <span>🕹️ Todas</span>
                            <span class="chip-count">${activeMachines.length}</span>
                        </button>
                        ${activeMachines.map(m => `
                            <button class="machine-filter-chip ${currentMachineFilter === m.id ? 'active' : ''}" data-filter="${m.id}" title="Ver solo ${escapeHTML(m.name)}">
                                <span>${escapeHTML(m.name)}</span>
                            </button>
                        `).join('')}
                    </div>
                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                        <button class="btn btn-outline btn-xs" id="btn-toggle-matrix100" style="border-radius:var(--radius-full); padding:5px 12px; font-size:0.75rem; border-color:${useMatrix100 ? 'var(--color-neon-lime)' : 'var(--border-color)'}; color:${useMatrix100 ? 'var(--color-neon-lime)' : 'var(--text-main)'}; font-weight:700; display:inline-flex; align-items:center; gap:5px;" title="Alternar entre Matriz 100% sin scroll (PoC) y Tabla Clásica">
                            <span>${useMatrix100 ? '📋 Vista Clásica' : '✨ Probar Matriz 100% (PoC)'}</span>
                        </button>
                        ${isStaff ? `
                            <button class="btn btn-outline btn-xs" id="btn-day-reorder-mach" style="border-radius:var(--radius-full); padding:5px 12px; font-size:0.75rem; border-color:var(--color-neon-cyan); color:var(--color-neon-cyan); font-weight:700; display:inline-flex; align-items:center; gap:5px;" title="Reordenar las columnas de máquinas en este día">
                                <span>⇅ Reordenar Columnas</span>
                            </button>
                        ` : ''}
                    </div>
                </div>
            ` : `
                <div style="display:flex; justify-content:flex-end; margin-bottom:10px;">
                    <button class="btn btn-outline btn-xs" id="btn-toggle-matrix100" style="border-radius:var(--radius-full); padding:5px 12px; font-size:0.75rem; border-color:${useMatrix100 ? 'var(--color-neon-lime)' : 'var(--border-color)'}; color:${useMatrix100 ? 'var(--color-neon-lime)' : 'var(--text-main)'}; font-weight:700;">
                        <span>${useMatrix100 ? '📋 Vista Clásica' : '✨ Probar Matriz 100% (PoC)'}</span>
                    </button>
                </div>
            `}

            <!-- Grid Horas x Máquinas -->
            <div class="grid-container-card">
                ${closed ? `
                    <div class="empty-state animate-fade-in" style="padding: 40px 20px; text-align: center;">
                        <div class="empty-icon" style="font-size: 3rem; margin-bottom: 12px;">⏰</div>
                        <h3 style="color: var(--color-neon-lime); font-family: var(--font-heading); letter-spacing: 1px;">Sucursal Cerrada este día</h3>
                        <p style="color: var(--text-muted); font-size: 0.95rem; margin-top: 8px;">
                            Esta sucursal está programada como cerrada los días <strong>${DAYS_OF_WEEK[new Date(selectedDate + 'T00:00:00').getDay()].name}</strong>.<br>
                            Por favor selecciona otra fecha en el calendario.
                        </p>
                    </div>
                ` : activeMachines.length === 0 ? `
                    <div class="empty-state">
                        <div class="empty-icon">🕹️</div>
                        <h3>No hay máquinas registradas en esta sucursal</h3>
                        <p>Agrega máquinas desde la pestaña "Máquinas" para habilitar las reservaciones.</p>
                    </div>
                ` : useMatrix100 ? renderMatrix100Grid(displayedMachines, slots, dayReservations, business, selectedDate, openingTime, closingTime) : `
                    <div class="matrix-table-responsive">
                        <table class="grid-matrix-table">
                            <thead>
                                <tr>
                                    <th class="col-time-header">
                                        <div class="time-header-content">
                                            <span>⏰ HORARIO</span>
                                        </div>
                                    </th>
                                    ${displayedMachines.map(m => `
                                        <th class="col-machine-header">
                                            <div class="machine-header-card">
                                                <div class="mach-name">${escapeHTML(m.name)}</div>
                                                <div class="mach-badge-row">
                                                    <span class="badge badge-dark">${escapeHTML(m.model)}</span>
                                                    <span class="badge ${m.status === 'AVAILABLE' ? 'badge-success' : 'badge-warning'}">
                                                        ${m.status === 'AVAILABLE' ? `${business.currencySymbol}${m.hourlyRate}/h` : 'Mantenimiento'}
                                                    </span>
                                                </div>
                                            </div>
                                        </th>
                                    `).join('')}
                                </tr>
                            </thead>
                            <tbody>
                                ${slots.map(slot => {
                                    return `
                                        <tr class="grid-time-row">
                                            <!-- Columna de Hora (Sticky Izquierda) -->
                                            <td class="cell-time-label">
                                                <div class="time-block-label">
                                                    <strong>${format12Hour(slot.start)}</strong>
                                                    <small>${format12Hour(slot.end)}</small>
                                                </div>
                                            </td>

                                            <!-- Columnas de Cada Máquina -->
                                            ${displayedMachines.map(machine => {
                                                if (machine.status === 'MAINTENANCE') {
                                                    return `
                                                        <td class="cell-slot cell-maintenance"
                                                            data-machine-name="${escapeHTML(machine.name)}"
                                                            title="${escapeHTML(machine.name)} • En Mantenimiento">
                                                            <div class="slot-content slot-locked">
                                                                <span class="lock-icon">🔧</span>
                                                                <span class="lock-text">Mantenimiento</span>
                                                            </div>
                                                        </td>
                                                    `;
                                                }

                                                // Buscar si hay reserva que cruce este slot
                                                const reservation = dayReservations.find(r => 
                                                    r.machineId === machine.id && 
                                                    isOverlapping(slot.start, slot.end, r.startTime, r.endTime, openingTime, closingTime)
                                                );

                                                if (reservation) {
                                                    const isPending = reservation.status === 'PENDING';
                                                    const isConfirmed = reservation.status === 'CONFIRMED';
                                                    const statusClass = isPending ? 'slot-pending' : 'slot-confirmed';
                                                    const isFirstSlotOfBooking = reservation.startTime === slot.start;

                                                    return `
                                                        <td class="cell-slot ${statusClass}" 
                                                            data-res-id="${reservation.id}"
                                                            data-machine-name="${escapeHTML(machine.name)}"
                                                            title="${escapeHTML(machine.name)} • ${reservation.startTime} a ${reservation.endTime} • ${escapeHTML(reservation.clientName)} (${isPending ? 'Reservado' : 'Confirmada'})">
                                                            <div class="slot-content occupied-slot" title="Click para ver detalles o gestionar">
                                                                <div class="slot-occupant">
                                                                    <span class="status-indicator-dot"></span>
                                                                    <strong class="occupant-name">${escapeHTML(reservation.clientName)}</strong>
                                                                </div>
                                                                <div class="slot-meta">
                                                                    <span class="slot-hours">${reservation.startTime} - ${reservation.endTime}</span>
                                                                    <span class="slot-status-pill">${isPending ? 'Reservado' : 'Confirmada'}</span>
                                                                </div>
                                                            </div>
                                                        </td>
                                                    `;
                                                }

                                                // Slot Disponible / Libre
                                                return `
                                                    <td class="cell-slot cell-available" 
                                                        data-machine-id="${machine.id}" 
                                                        data-slot-start="${slot.start}" 
                                                        data-date="${selectedDate}"
                                                        data-machine-name="${escapeHTML(machine.name)}"
                                                        title="${escapeHTML(machine.name)} • ${format12Hour(slot.start)} a ${format12Hour(slot.end)} (Click para apartar)">
                                                        <button class="slot-book-btn" title="Click para reservar en ${escapeHTML(machine.name)} de ${format12Hour(slot.start)} a ${format12Hour(slot.end)}">
                                                            <span class="plus-icon">＋</span>
                                                            <span class="book-text">Disponible</span>
                                                        </button>
                                                    </td>
                                                `;
                                            }).join('')}
                                        </tr>
                                    `;
                                }).join('')}
                            </tbody>
                        </table>
                    </div>
                `}
            </div>
        </div>
    `;

    // Eventos de Navegación de Fecha
    container.querySelector('#btn-prev-day')?.addEventListener('click', () => {
        store.setSelectedDate(prevDateKey);
    });

    container.querySelector('#btn-next-day')?.addEventListener('click', () => {
        store.setSelectedDate(nextDateKey);
    });

    container.querySelector('#btn-today-day')?.addEventListener('click', () => {
        store.setSelectedDate(formatDateKey(new Date()));
    });

    container.querySelector('#input-day-picker')?.addEventListener('change', (e) => {
        if (e.target.value) {
            store.setSelectedDate(e.target.value);
        }
    });

    // Eventos de Filtro Rápido de Máquinas (Chips)
    container.querySelectorAll('.machine-filter-chip').forEach(chip => {
        chip.addEventListener('click', () => {
            currentMachineFilter = chip.dataset.filter;
            renderDayView(container);
        });
    });

    // Evento Reordenar Columnas Staff en Vista Día
    container.querySelector('#btn-day-reorder-mach')?.addEventListener('click', () => {
        openReorderMachinesModal(container);
    });

    // Toggle Matriz 100% PoC
    container.querySelector('#btn-toggle-matrix100')?.addEventListener('click', () => {
        const next = !isMatrix100Mode();
        try { localStorage.setItem('piu_day_matrix100_poc', String(next)); } catch (e) {}
        pocRangeSelection = null;
        renderDayView(container);
    });

    // Evento Click en Slot Libre -> Abrir Modal de Reservación con máquina, fecha y hora precargadas
    const availableSlots = container.querySelectorAll('.cell-available');
    availableSlots.forEach(cell => {
        cell.addEventListener('click', () => {
            const machId = cell.dataset.machineId;
            const slotStart = cell.dataset.slotStart;
            const date = cell.dataset.date;
            openBookingModal({ machineId: machId, date, startTime: slotStart });
        });
    });

    // Evento Click en Slot Ocupado -> Abrir Detalles / Gestión de Reserva
    const occupiedSlots = container.querySelectorAll('.cell-slot[data-res-id], .m100-booking-card[data-res-id]');
    occupiedSlots.forEach(cell => {
        cell.addEventListener('click', () => {
            const resId = cell.dataset.resId;
            const reservation = store.reservations.find(r => r.id === resId);
            if (reservation) {
                openReservationDetailModal(reservation);
            }
        });
    });

    // Eventos Matriz 100% PoC (Selección de rango en 2 toques)
    container.querySelectorAll('.m100-slot-free, .m100-selected-range').forEach(btn => {
        btn.addEventListener('click', () => {
            const machineId = btn.dataset.machineId;
            const slotIdx = parseInt(btn.dataset.slotIdx, 10);
            if (isNaN(slotIdx)) return;

            if (!pocRangeSelection || pocRangeSelection.machineId !== machineId || pocRangeSelection.date !== selectedDate) {
                pocRangeSelection = { machineId, date: selectedDate, startIdx: slotIdx, endIdx: slotIdx };
                renderDayView(container);
                return;
            }
            if (pocRangeSelection.startIdx === slotIdx && pocRangeSelection.endIdx === slotIdx) {
                pocRangeSelection = null;
                renderDayView(container);
                return;
            }

            const min = Math.min(pocRangeSelection.startIdx, slotIdx);
            const max = Math.max(pocRangeSelection.startIdx, slotIdx);
            // Verificar que no haya una reserva ocupada en medio del rango
            let hasConflict = false;
            for (let i = min; i <= max; i++) {
                const s = slots[i];
                if (!s) { hasConflict = true; break; }
                const occupied = dayReservations.some(res =>
                    res.machineId === machineId &&
                    isOverlapping(s.start, s.end, res.startTime, res.endTime, openingTime, closingTime)
                );
                if (occupied) { hasConflict = true; break; }
            }

            pocRangeSelection = hasConflict
                ? { machineId, date: selectedDate, startIdx: slotIdx, endIdx: slotIdx }
                : { machineId, date: selectedDate, startIdx: min, endIdx: max };
            renderDayView(container);
        });
    });

    container.querySelector('#m100-clear-btn')?.addEventListener('click', () => {
        pocRangeSelection = null;
        renderDayView(container);
    });

    container.querySelector('#m100-book-btn')?.addEventListener('click', () => {
        if (!pocRangeSelection) return;
        const startSlot = slots[pocRangeSelection.startIdx];
        const endSlot = slots[pocRangeSelection.endIdx];
        if (!startSlot || !endSlot) return;
        const slotDur = business.slotDuration || 60;
        const durationMinutes = (pocRangeSelection.endIdx - pocRangeSelection.startIdx + 1) * slotDur;
        const targetMachineId = pocRangeSelection.machineId;
        pocRangeSelection = null;
        openBookingModal({
            machineId: targetMachineId,
            date: selectedDate,
            startTime: startSlot.start,
            durationMinutes
        });
    });
}

/**
 * Modal de detalle y acciones de una reservación ocupada
 */
function openReservationDetailModal(reservation) {
    const business = store.currentBusiness;
    const machine = store.getMachineById(reservation.machineId);
    const isStaff = authManager.isStaff();
    const currentUser = authManager.getCurrentUser();
    
    const isOwner = currentUser && (
        (reservation.clientId && reservation.clientId === currentUser.id) ||
        (reservation.clientUsername && reservation.clientUsername === currentUser.username) ||
        (reservation.clientPhone && currentUser.phone && reservation.clientPhone.replace(/\D/g, '') === currentUser.phone.replace(/\D/g, ''))
    );
    const canSeeSensitive = isStaff || isOwner;

    const contentHtml = `
        <div class="res-detail-dialog">
            <div class="detail-header-card">
                <div class="client-avatar">🕺</div>
                <div>
                    <h3 class="detail-client-name">${escapeHTML(reservation.clientName)}</h3>
                    ${canSeeSensitive ? `
                        <p class="detail-phone">📞 ${escapeHTML(reservation.clientPhone || 'Sin teléfono')}</p>
                        ${reservation.clientEmail ? `<p class="detail-email" style="font-size:0.78rem; color:var(--text-muted); margin-top:2px;">✉️ ${escapeHTML(reservation.clientEmail)}</p>` : ''}
                    ` : `
                        <p class="detail-phone" style="color:var(--text-muted); font-size:0.82rem; font-style:italic;">📞 Teléfono: [Oculto por Privacidad]</p>
                    `}
                </div>
                <div class="detail-status">
                    <span class="badge ${reservation.status === 'CONFIRMED' ? 'badge-success' : 'badge-warning'}">
                        ${reservation.status === 'CONFIRMED' ? 'CONFIRMADA' : 'RESERVADO 🔐'}
                    </span>
                </div>
            </div>

            <div class="detail-grid">
                <div class="detail-item">
                    <span class="d-label">MÁQUINA:</span>
                    <strong>${machine ? escapeHTML(machine.name) : 'PIU'} (${machine ? escapeHTML(machine.model) : ''})</strong>
                </div>
                <div class="detail-item">
                    <span class="d-label">MODO DE JUEGO:</span>
                    <strong>${reservation.playersMode === 2 ? '👥 2 Jugadores' : '👤 1 Jugador'}</strong>
                </div>
                <div class="detail-item">
                    <span class="d-label">FECHA:</span>
                    <strong>${formatFriendlyDate(reservation.date)}</strong>
                </div>
                <div class="detail-item">
                    <span class="d-label">HORARIO:</span>
                    <strong>${format12Hour(reservation.startTime)} a ${format12Hour(reservation.endTime)} (${formatDuration(reservation.durationMinutes)})</strong>
                </div>
                <div class="detail-item">
                    <span class="d-label">COSTO:</span>
                    <strong class="highlight-gold">${business.currencySymbol}${reservation.totalCost} ${business.currency}</strong>
                </div>
            </div>

            ${reservation.notes ? `
                <div class="detail-notes-box">
                    <span class="d-label">NOTAS DEL CLIENTE:</span>
                    <p>${escapeHTML(reservation.notes)}</p>
                </div>
            ` : ''}

            ${reservation.adminNotes ? `
                <div class="detail-notes-box admin-note">
                    <span class="d-label">NOTAS DEL ENCARGADO:</span>
                    <p>${escapeHTML(reservation.adminNotes)}</p>
                </div>
            ` : ''}
        </div>
    `;

    let footerHtml = `
        <button type="button" class="btn btn-secondary" id="btn-close-detail">Cerrar</button>
        <button type="button" class="btn btn-info" id="btn-view-ticket">🎟️ Ver Pase Digital</button>
    `;

    if (isStaff) {
        footerHtml = `
            <button type="button" class="btn btn-danger btn-sm" id="btn-delete-res">🗑️ Eliminar</button>
            <div class="flex-spacer"></div>
            <button type="button" class="btn btn-warning" id="btn-modify-res">✏️ Modificar</button>
            ${reservation.status === 'PENDING' ? `
                <button type="button" class="btn btn-danger" id="btn-reject-res">Rechazar</button>
                <button type="button" class="btn btn-success glow-green" id="btn-approve-res">Aprobar</button>
            ` : `
                <button type="button" class="btn btn-info" id="btn-view-ticket">🎟️ Ticket</button>
            `}
        `;
    }

    const modalEl = modal.open({
        title: 'Detalle de Reservación',
        icon: '📋',
        contentHtml,
        footerHtml,
        maxWidth: '520px'
    });

    modalEl.querySelector('#btn-close-detail')?.addEventListener('click', () => modal.close());

    modalEl.querySelector('#btn-view-ticket')?.addEventListener('click', () => {
        modal.close();
        showReservationTicket(reservation);
    });

    modalEl.querySelector('#btn-modify-res')?.addEventListener('click', () => {
        modal.close();
        openModifyModal(reservation);
    });

    // Acciones de Encargado
    modalEl.querySelector('#btn-approve-res')?.addEventListener('click', async () => {
        try {
            await store.approveReservation(reservation.id);
            modal.close();
            toast.success(`Reservación de ${reservation.clientName} aprobada.`);
        } catch (e) {
            toast.error(e.message);
        }
    });

    modalEl.querySelector('#btn-reject-res')?.addEventListener('click', async () => {
        const reason = prompt("Motivo de rechazo o cancelación:", "Horario ocupado o mantenimiento.");
        if (reason !== null) {
            try {
                await store.rejectReservation(reservation.id, reason);
                modal.close();
                toast.warning(`Reservación de ${reservation.clientName} rechazada.`);
            } catch (e) {
                toast.error(e.message);
            }
        }
    });

    modalEl.querySelector('#btn-delete-res')?.addEventListener('click', async () => {
        if (confirm(`¿Estás seguro de eliminar permanentemente la reservación de ${reservation.clientName}? Se borrará de la base de datos y se liberará el horario de la máquina.`)) {
            try {
                await store.deleteReservation(reservation.id);
                modal.close();
                toast.success("Reservación eliminada definitivamente.");
            } catch (e) {
                toast.error(e.message || "Error al eliminar la reservación.");
            }
        }
    });
}

function renderMatrix100Grid(displayedMachines, slots, dayReservations, business, selectedDate, openingTime, closingTime) {
    if (!slots || slots.length === 0) return '';
    const slotDur = business?.slotDuration || 60;
    const currency = business?.currencySymbol || '$';
    const colCount = displayedMachines.length;
    const gridStyle = `grid-template-columns: 48px repeat(${colCount}, minmax(0, 1fr));`;

    let itemsHtml = `<div class="m100-corner">HR</div>`;
    displayedMachines.forEach(m => {
        const isMaint = m.status === 'MAINTENANCE';
        itemsHtml += `
            <div class="m100-mach-head ${isMaint ? 'is-maint' : ''}">
                <div class="m100-mach-name" title="${escapeHTML(m.name)}">${escapeHTML(m.name)}</div>
                <div class="m100-mach-rate">${isMaint ? 'Taller' : `${currency}${m.hourlyRate}/h`}</div>
            </div>
        `;
    });

    slots.forEach((slot, rowIdx) => {
        const shortTime = format12Hour(slot.start).replace(':00 ', '').replace(' AM', 'a').replace(' PM', 'p').replace(' ', '');
        itemsHtml += `
            <div class="m100-time-cell" style="grid-column:1; grid-row:${rowIdx + 2};">
                <span>${shortTime}</span>
            </div>
        `;
    });

    displayedMachines.forEach((m, mIdx) => {
        const col = mIdx + 2;
        if (m.status === 'MAINTENANCE') {
            itemsHtml += `
                <div class="m100-maint-block" style="grid-column:${col}; grid-row:2 / span ${slots.length};">
                    <span>🔧</span>
                    <small>Taller</small>
                </div>
            `;
            return;
        }

        let sIdx = 0;
        while (sIdx < slots.length) {
            const slot = slots[sIdx];
            const res = dayReservations.find(r =>
                r.machineId === m.id &&
                isOverlapping(slot.start, slot.end, r.startTime, r.endTime, openingTime, closingTime)
            );

            if (res) {
                let span = 1;
                while (sIdx + span < slots.length) {
                    const nextSlot = slots[sIdx + span];
                    if (isOverlapping(nextSlot.start, nextSlot.end, res.startTime, res.endTime, openingTime, closingTime)) {
                        span++;
                    } else {
                        break;
                    }
                }
                const isPending = res.status === 'PENDING';
                const durText = formatDuration(res.durationMinutes || span * slotDur);
                itemsHtml += `
                    <button type="button" class="m100-booking-card ${isPending ? 'is-reserved' : 'is-confirmed'}" data-res-id="${escapeHTML(res.id)}" style="grid-column:${col}; grid-row:${sIdx + 2} / span ${span};" title="${escapeHTML(res.clientName)} (${res.startTime} - ${res.endTime})">
                        <span class="m100-booking-name">${escapeHTML(res.clientName)}</span>
                        <span class="m100-booking-dur">${durText}</span>
                    </button>
                `;
                sIdx += span;
                continue;
            }

            const sel = pocRangeSelection;
            const isSel = sel && sel.machineId === m.id && sel.date === selectedDate && sIdx >= sel.startIdx && sIdx <= sel.endIdx;
            if (isSel && sIdx === sel.startIdx) {
                const span = sel.endIdx - sel.startIdx + 1;
                const mins = span * slotDur;
                const startT = format12Hour(slots[sel.startIdx].start);
                const endT = format12Hour(slots[sel.endIdx].end);
                itemsHtml += `
                    <button type="button" class="m100-selected-range" data-machine-id="${escapeHTML(m.id)}" data-slot-idx="${sIdx}" style="grid-column:${col}; grid-row:${sIdx + 2} / span ${span};">
                        <span class="m100-sel-dur">✓ ${formatDuration(mins)}</span>
                        <span class="m100-sel-time">${startT} – ${endT}</span>
                    </button>
                `;
                sIdx += span;
                continue;
            }
            if (isSel) { sIdx++; continue; }

            itemsHtml += `
                <button type="button" class="m100-slot-free" data-machine-id="${escapeHTML(m.id)}" data-slot-idx="${sIdx}" style="grid-column:${col}; grid-row:${sIdx + 2};" title="Toca inicio y fin para reservar en ${escapeHTML(m.name)}">
                    +
                </button>
            `;
            sIdx++;
        }
    });

    let stickyBarHtml = '';
    if (pocRangeSelection && pocRangeSelection.date === selectedDate) {
        const mach = displayedMachines.find(x => x.id === pocRangeSelection.machineId);
        const sSlot = slots[pocRangeSelection.startIdx];
        const eSlot = slots[pocRangeSelection.endIdx];
        if (mach && sSlot && eSlot) {
            const mins = (pocRangeSelection.endIdx - pocRangeSelection.startIdx + 1) * slotDur;
            const estPrice = Math.round((mins / 60) * Number(mach.hourlyRate || 0));
            stickyBarHtml = `
                <div class="m100-sticky-bar">
                    <div class="m100-sticky-info">
                        <strong>${format12Hour(sSlot.start)} – ${format12Hour(eSlot.end)} (${formatDuration(mins)})</strong>
                        <span>${escapeHTML(mach.name)} • ${currency}${estPrice}</span>
                    </div>
                    <div class="m100-sticky-actions">
                        <button type="button" class="btn btn-outline btn-xs" id="m100-clear-btn">Limpiar</button>
                        <button type="button" class="btn btn-primary btn-sm glow-red" id="m100-book-btn">Reservar →</button>
                    </div>
                </div>
            `;
        }
    }

    return `
        <div class="m100-hint">
            <span>✨ <strong>PoC Matriz 100%</strong> • 0 scroll horizontal • Toca <strong>+</strong> inicio y <strong>+</strong> fin para elegir tu rango</span>
        </div>
        <div class="m100-grid" style="${gridStyle}">
            ${itemsHtml}
        </div>
        ${stickyBarHtml}
    `;
}
