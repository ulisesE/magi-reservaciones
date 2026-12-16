// js/views/businessHomeView.js
// Página pública principal de la sucursal seleccionada (Diseño v2 Storefront — aislado en #main-content)
import { store } from '../core/store.js';
import { tenantManager } from '../core/tenantManager.js';
import { pwaManager } from '../core/pwaManager.js';
import { format12Hour, getBusinessHoursForDate, DAYS_OF_WEEK, formatDateKey, isOverlapping, addMinutesToTime, isBusinessOpenNow, timeToMinutes } from '../core/timeUtils.js';
import { catalogsManager } from '../core/catalogsManager.js';
import { tournamentManager } from '../core/tournamentManager.js';
import { escapeHTML } from '../core/securityUtils.js';

const FALLBACK_IMAGE = 'https://images.unsplash.com/photo-1511512578047-dfb367046420?auto=format&fit=crop&w=1200&q=80';

function mapsLink(business) {
    if (business.mapsUrl) return business.mapsUrl;
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(business.address || business.city || business.name)}`;
}

export async function renderBusinessHomeView(container) {
    const business = store.currentBusiness || tenantManager.getActiveBusiness();
    if (!business) return;

    const showCatalog = tenantManager.isModuleEnabled('publicCatalog', business);
    const showMachines = tenantManager.isModuleEnabled('machines', business);
    const allProducts = showCatalog ? await catalogsManager.getProductsByBusiness(business.id) : [];
    const activeProducts = allProducts.filter(p => p.status !== 'INACTIVE');
    const showcaseProducts = activeProducts.slice(0, 6);

    const machines = store.getMachines().filter(m => m.status !== 'OUT_OF_ORDER');
    const prices = machines.map(m => Number(m.hourlyRate || 0)).filter(p => p > 0);
    const minPrice = prices.length > 0 ? Math.min(...prices) : null;
    const currency = business.currencySymbol || '$';

    const isAppInstalled = pwaManager.isAppInstalled();
    const slotDuration = business.slotDuration || 60;
    const slotLabel = slotDuration === 60 ? '1h' : `${slotDuration} min`;
    const whatsapp = (business.whatsapp || '').replace(/\D/g, '');
    const mapsUrl = mapsLink(business);
    const primarySocial = business.primarySocial || '';
    const customSocials = Array.isArray(business.customSocials) ? business.customSocials : [];
    const allSocialEntries = [
        whatsapp ? { key: 'whatsapp', icon: '💬', label: 'WhatsApp', url: `https://wa.me/52${whatsapp}` } : null,
        business.instagramUrl ? { key: 'instagram', icon: '📸', label: 'Instagram', url: business.instagramUrl } : null,
        business.facebookUrl ? { key: 'facebook', icon: '📘', label: 'Facebook', url: business.facebookUrl } : null,
        business.tiktokUrl ? { key: 'tiktok', icon: '🎵', label: 'TikTok', url: business.tiktokUrl } : null,
        business.xUrl ? { key: 'x', icon: '𝕏', label: 'X', url: business.xUrl } : null,
        business.youtubeUrl ? { key: 'youtube', icon: '▶️', label: 'YouTube', url: business.youtubeUrl } : null,
        business.discordUrl ? { key: 'discord', icon: '🎮', label: 'Discord', url: business.discordUrl } : null,
        business.websiteUrl ? { key: 'website', icon: '🌐', label: 'Sitio Web', url: business.websiteUrl } : null,
        ...customSocials.filter(cs => cs && cs.url && cs.label).map(cs => ({
            key: `custom:${cs.id}`,
            icon: cs.icon || '🔗',
            label: cs.label,
            url: cs.url
        }))
    ].filter(Boolean);

    const sortedSocialEntries = [...allSocialEntries].sort(
        (a, b) => (b.key === primarySocial ? 1 : 0) - (a.key === primarySocial ? 1 : 0)
    );
    const nonWhatsappSocials = sortedSocialEntries.filter(s => s.key !== 'whatsapp');
    const featuredSocial = nonWhatsappSocials[0] || null;

    const todayKey = formatDateKey(new Date());
    const todayNum = new Date().getDay();
    const todayHours = getBusinessHoursForDate(business, todayKey);
    const todayHoursStr = todayHours.closed
        ? 'Cerrado hoy'
        : `${format12Hour(todayHours.openingTime)} – ${format12Hour(todayHours.closingTime)}`;

    // Disponibilidad en vivo (solo si está abierto EN ESTE MOMENTO y hay máquinas activas)
    const nowDate = new Date();
    const nowHHMM = `${String(nowDate.getHours()).padStart(2, '0')}:${String(nowDate.getMinutes()).padStart(2, '0')}`;
    const isOpenRightNow = isBusinessOpenNow(nowHHMM, todayHours.openingTime, todayHours.closingTime, todayHours.closed);
    const nextSlotHHMM = addMinutesToTime(nowHHMM, slotDuration);
    const todayReservations = (store.reservations || []).filter(r =>
        r.businessId === business.id &&
        r.date === todayKey &&
        r.status !== 'CANCELLED' &&
        r.status !== 'REJECTED'
    );

    const liveMachines = (isOpenRightNow && machines.length > 0)
        ? machines.map(m => {
            const busyRes = todayReservations.find(r =>
                r.machineId === m.id &&
                isOverlapping(nowHHMM, nextSlotHHMM, r.startTime, r.endTime, todayHours.openingTime, todayHours.closingTime)
            );
            return {
                id: m.id,
                name: m.name,
                model: m.model || 'PIU',
                rate: Number(m.hourlyRate || 0),
                free: !busyRes,
                busyUntil: busyRes ? format12Hour(busyRes.endTime) : null
            };
        })
        : [];
    const freeCount = liveMachines.filter(m => m.free).length;

    const statusPillText = todayHours.closed
        ? '🔴 Cerrado hoy'
        : isOpenRightNow
            ? `🟢 Abierto ahora • ${todayHoursStr}`
            : (timeToMinutes(nowHHMM) < timeToMinutes(todayHours.openingTime)
                ? `🕒 Abre hoy a las ${format12Hour(todayHours.openingTime)} • ${todayHoursStr}`
                : `🔴 Cerrado ahora • Hoy ${todayHoursStr}`);

    // Clip destacado (solo si existe URL configurada)
    const featuredClipUrl = (business.featuredClipUrl || '').trim();
    const featuredClipTitle = (business.featuredClipTitle || '').trim() || `Clip destacado en ${business.name}`;

    // Próximo evento o torneo activo (solo si existe alguno)
    const upcomingTour = tournamentManager.getUpcomingTournamentForBusiness(business.id);
    const nextEventTitle = (business.nextEventTitle || '').trim() || (upcomingTour ? `🏆 ${upcomingTour.name}` : '');
    const nextEventDesc = (business.nextEventDesc || '').trim() || (upcomingTour ? `${upcomingTour.date} • ${upcomingTour.startTime || '17:00'}${upcomingTour.prizePool ? ` • Premio: ${upcomingTour.prizePool}` : ''}` : '');
    const hasFeaturedClip = Boolean(featuredClipUrl);
    const hasNextEvent = Boolean(nextEventTitle);

    container.innerHTML = `
        <section class="home-v2-wrapper animate-fade-in">
            <!-- Hero Card Storefront -->
            <div class="home-v2-hero">
                <img class="home-v2-hero-bg" src="${escapeHTML(business.imageUrl || FALLBACK_IMAGE)}" alt="${escapeHTML(business.name)}" referrerpolicy="no-referrer" onerror="this.src='${FALLBACK_IMAGE}'">
                <div class="home-v2-hero-overlay"></div>
                <div class="home-v2-hero-inner">
                    <div class="home-v2-hero-info">
                        <div class="home-v2-status-pill ${isOpenRightNow ? 'is-open' : 'is-closed'}">
                            <span>${statusPillText}</span>
                        </div>
                        <h1 class="home-v2-title">${escapeHTML(business.logoIcon || '🕹️')} ${escapeHTML(business.name)}</h1>
                        <p class="home-v2-tagline">${escapeHTML(business.tagline || 'Tu espacio para jugar, reservar y disfrutar.')}</p>
                        <div class="home-v2-meta-chips">
                            ${machines.length > 0 ? `<span class="home-v2-chip">🕹️ ${machines.length} máquina${machines.length === 1 ? '' : 's'}</span>` : ''}
                            ${minPrice !== null ? `<span class="home-v2-chip is-price">Desde ${currency}${minPrice}/h</span>` : ''}
                            <span class="home-v2-chip">⏱️ Turnos ${slotLabel}</span>
                            ${business.city ? `<span class="home-v2-chip">📍 ${escapeHTML(business.city)}</span>` : ''}
                        </div>
                    </div>

                    <div class="home-v2-hero-cta">
                        <button type="button" id="btn-home-book" class="btn btn-primary glow-red home-v2-btn-main">
                            📅 Reservar turno ahora
                        </button>
                        ${!isAppInstalled ? `
                            <button type="button" id="btn-home-download" class="btn btn-outline home-v2-btn-sub">
                                📲 Instalar App del local
                            </button>
                        ` : ''}
                    </div>
                </div>
            </div>

            <!-- Barra de Atajos Rápidos (4 botones en 1 fila) -->
            <div class="home-v2-quick-actions">
                <a href="${escapeHTML(mapsUrl)}" target="_blank" rel="noopener noreferrer" class="home-v2-action-tile">
                    <span class="home-v2-action-icon">📍</span>
                    <span class="home-v2-action-label">Mapa</span>
                </a>
                ${whatsapp ? `
                    <a href="https://wa.me/52${whatsapp}" target="_blank" rel="noopener noreferrer" class="home-v2-action-tile ${primarySocial === 'whatsapp' ? 'is-primary-social' : ''}">
                        <span class="home-v2-action-icon">💬</span>
                        <span class="home-v2-action-label">${primarySocial === 'whatsapp' ? '⭐ WhatsApp' : 'WhatsApp'}</span>
                    </a>
                ` : `
                    <button type="button" id="btn-quick-availability" class="home-v2-action-tile">
                        <span class="home-v2-action-icon">📅</span>
                        <span class="home-v2-action-label">Horarios</span>
                    </button>
                `}
                ${showMachines ? `
                    <button type="button" id="btn-quick-machines" class="home-v2-action-tile">
                        <span class="home-v2-action-icon">🕹️</span>
                        <span class="home-v2-action-label">Máquinas</span>
                    </button>
                ` : `
                    <button type="button" id="btn-quick-book-alt" class="home-v2-action-tile">
                        <span class="home-v2-action-icon">📅</span>
                        <span class="home-v2-action-label">Agenda</span>
                    </button>
                `}
                ${featuredSocial ? `
                    <a href="${escapeHTML(featuredSocial.url)}" target="_blank" rel="noopener noreferrer" class="home-v2-action-tile ${primarySocial === featuredSocial.key ? 'is-primary-social' : ''}">
                        <span class="home-v2-action-icon">${escapeHTML(featuredSocial.icon)}</span>
                        <span class="home-v2-action-label">${primarySocial === featuredSocial.key ? `⭐ ${escapeHTML(featuredSocial.label)}` : escapeHTML(featuredSocial.label)}</span>
                    </a>
                ` : `
                    <button type="button" id="btn-quick-download" class="home-v2-action-tile">
                        <span class="home-v2-action-icon">📲</span>
                        <span class="home-v2-action-label">App</span>
                    </button>
                `}
            </div>

            <!-- En la Sala Ahora (solo si el local está abierto hoy y tiene máquinas) -->
            ${liveMachines.length > 0 ? `
                <section class="home-v2-section" style="background:var(--bg-dark-800); border:1px solid ${freeCount > 0 ? 'rgba(104,242,5,0.3)' : 'rgba(255,46,126,0.3)'}; border-radius:var(--radius-md); padding:16px;">
                    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:12px;">
                        <div style="display:flex; align-items:center; gap:8px; font-weight:800; font-size:0.92rem; color:${freeCount > 0 ? 'var(--color-neon-lime)' : 'var(--color-neon-pink)'};">
                            <span style="width:9px; height:9px; border-radius:50%; background:${freeCount > 0 ? 'var(--color-neon-lime)' : 'var(--color-neon-pink)'}; box-shadow:0 0 10px ${freeCount > 0 ? 'var(--color-neon-lime)' : 'var(--color-neon-pink)'}; display:inline-block;"></span>
                            <span>${freeCount > 0 ? `EN LA SALA AHORA: ${freeCount} de ${liveMachines.length} gabinetes libres` : 'EN LA SALA AHORA: Todas ocupadas en este momento'}</span>
                        </div>
                        <small style="color:var(--text-muted); font-size:0.75rem;">Disponibilidad en tiempo real</small>
                    </div>
                    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(210px, 1fr)); gap:10px;">
                        ${liveMachines.map(m => `
                            <div style="background:var(--bg-dark-700); border:1px solid ${m.free ? 'rgba(104,242,5,0.35)' : 'rgba(255,255,255,0.07)'}; border-radius:var(--radius-sm); padding:10px 12px; display:flex; justify-content:space-between; align-items:center; gap:10px; opacity:${m.free ? '1' : '0.72'};">
                                <div>
                                    <strong style="font-size:0.9rem; color:#fff; display:block;">🕹️ ${escapeHTML(m.name)}</strong>
                                    <small style="font-size:0.74rem; color:${m.free ? 'var(--color-neon-lime)' : 'var(--text-muted)'};">
                                        ${m.free ? `Libre ahora${m.rate > 0 ? ` • ${currency}${m.rate}/h` : ''}` : `Ocupada hasta ${escapeHTML(m.busyUntil)}`}
                                    </small>
                                </div>
                                ${m.free ? `
                                    <button type="button" class="btn btn-xs btn-home-live-book" style="background:rgba(104,242,5,0.16); border:1px solid var(--color-neon-lime); color:var(--color-neon-lime); font-weight:800;">
                                        ⚡ Apartar
                                    </button>
                                ` : `<span style="font-size:0.72rem; color:var(--text-muted); font-weight:700;">Ocupada</span>`}
                            </div>
                        `).join('')}
                    </div>
                </section>
            ` : ''}

            <!-- Clip Destacado y Próximo Evento (solo si están configurados o hay torneo activo) -->
            ${(hasFeaturedClip || hasNextEvent) ? `
                <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(280px, 1fr)); gap:14px;">
                    ${hasFeaturedClip ? `
                        <article class="home-v2-card" style="border-color:rgba(0,240,255,0.28); display:flex; flex-direction:column; justify-content:space-between; gap:10px;">
                            <div>
                                <div class="home-v2-card-kicker" style="color:var(--piu-cyan);">🎬 CLIP DESTACADO DE LA SEMANA</div>
                                <div class="home-v2-card-main" style="margin-top:4px;">${escapeHTML(featuredClipTitle)}</div>
                                <div class="home-v2-card-meta">Mira el ambiente en sala y ven a superar el score.</div>
                            </div>
                            <div style="display:flex; gap:8px; flex-wrap:wrap;">
                                <a href="${escapeHTML(featuredClipUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-sm" style="border-color:var(--piu-cyan); color:var(--piu-cyan); text-decoration:none;">
                                    <span>▶ Ver Clip</span>
                                </a>
                                <button type="button" class="btn btn-primary btn-sm btn-home-live-book">
                                    <span>🕹️ Reservar</span>
                                </button>
                            </div>
                        </article>
                    ` : ''}
                    ${hasNextEvent ? `
                        <article class="home-v2-card" style="border-color:rgba(255,46,126,0.35); background:linear-gradient(155deg, rgba(255,46,126,0.1), rgba(12,20,32,0.95)); display:flex; flex-direction:column; justify-content:space-between; gap:10px;">
                            <div>
                                <div class="home-v2-card-kicker" style="color:var(--color-neon-pink);">📣 PRÓXIMO EVENTO EN SALA</div>
                                <div class="home-v2-card-main" style="margin-top:4px;">${escapeHTML(nextEventTitle)}</div>
                                ${nextEventDesc ? `<div class="home-v2-card-meta">${escapeHTML(nextEventDesc)}</div>` : ''}
                            </div>
                            <div style="display:flex; gap:8px; flex-wrap:wrap;">
                                ${upcomingTour ? `
                                    <button type="button" id="btn-home-go-tournaments" class="btn btn-primary btn-sm glow-red">
                                        <span>🏅 Ver Torneo</span>
                                    </button>
                                ` : `
                                    <button type="button" class="btn btn-primary btn-sm glow-red btn-home-live-book">
                                        <span>🎟️ Apartar lugar</span>
                                    </button>
                                `}
                            </div>
                        </article>
                    ` : ''}
                </div>
            ` : ''}

            <!-- Vitrina de Productos (solo si existen productos activos) -->
            ${showCatalog && showcaseProducts.length > 0 ? `
                <section class="home-v2-section">
                    <div class="home-v2-section-head">
                        <div>
                            <h2 class="home-v2-section-title">🛍️ Disponible en sala</h2>
                            <p class="home-v2-section-sub">Bebidas, fichas y artículos del local</p>
                        </div>
                        <button type="button" id="btn-home-view-catalog" class="home-v2-link-btn">
                            Ver todo (${activeProducts.length}) →
                        </button>
                    </div>
                    <div class="home-v2-products-track">
                        ${showcaseProducts.map(p => {
                            const isApparel = p.category === 'ropa' && Array.isArray(p.variants) && p.variants.length > 0;
                            const priceLabel = isApparel
                                ? `Desde ${currency}${Math.min(...p.variants.map(v => Number(v.price) || 0)).toFixed(2)}`
                                : `${currency}${Number(p.price || 0).toFixed(2)}`;
                            return `
                                <article class="home-v2-product-card ${p.featured ? 'is-featured' : ''} btn-home-product-detail" data-product-id="${escapeHTML(p.id)}" role="button" tabindex="0" style="cursor:pointer;">
                                    ${p.imageUrl ? `
                                        <div class="home-v2-product-media">
                                            <img src="${escapeHTML(p.imageUrl)}" alt="${escapeHTML(p.name)}" referrerpolicy="no-referrer" onerror="this.style.display='none'">
                                        </div>
                                    ` : `
                                        <div class="home-v2-product-icon-box">
                                            <span>${escapeHTML(p.icon || '🛍️')}</span>
                                        </div>
                                    `}
                                    <div class="home-v2-product-body">
                                        <div class="home-v2-product-name" title="${escapeHTML(p.name)}">${escapeHTML(p.name)}</div>
                                        ${isApparel
                                            ? `<div class="home-v2-product-desc" style="color:var(--piu-cyan);">${p.variants.length} prenda(s) • Tallas</div>`
                                            : (p.description ? `<div class="home-v2-product-desc">${escapeHTML(p.description)}</div>` : '')}
                                        <div class="home-v2-product-price">${priceLabel}</div>
                                    </div>
                                </article>
                            `;
                        }).join('')}
                    </div>
                </section>
            ` : ''}

            <!-- Tarjetas prácticas: Ubicación/Contacto y Horarios Semanales -->
            <div class="home-v2-info-grid">
                <article class="home-v2-card">
                    <div class="home-v2-card-kicker">📍 UBICACIÓN Y CONTACTO</div>
                    <div class="home-v2-card-main">${escapeHTML(business.address || business.city || 'Dirección por confirmar')}</div>
                    <div class="home-v2-card-meta">
                        ${business.phone ? `Tel: ${escapeHTML(business.phone)}` : (whatsapp ? `WhatsApp: ${whatsapp}` : 'Contacto directo en sala')}
                    </div>
                    ${sortedSocialEntries.length > 0 ? `
                        <div class="home-v2-social-links">
                            ${sortedSocialEntries.map(s => `
                                <a href="${escapeHTML(s.url)}" target="_blank" rel="noopener noreferrer" class="home-v2-social-pill ${s.key === primarySocial ? 'is-primary-social' : ''}">
                                    ${s.key === primarySocial ? `⭐ ${escapeHTML(s.icon)} ${escapeHTML(s.label)} (Principal)` : `${escapeHTML(s.icon)} ${escapeHTML(s.label)}`}
                                </a>
                            `).join('')}
                        </div>
                    ` : ''}
                </article>

                <details class="home-v2-card home-v2-details">
                    <summary class="home-v2-details-summary">
                        <div>
                            <div class="home-v2-card-kicker">🕒 HORARIOS DE LA SEMANA</div>
                            <div class="home-v2-card-main">${todayHours.closed ? 'Cerrado hoy' : `Hoy: ${todayHoursStr}`}</div>
                        </div>
                        <span class="home-v2-details-toggle">Ver ▾</span>
                    </summary>
                    <div class="home-v2-week-list">
                        ${DAYS_OF_WEEK.map(day => {
                            const dayConfig = business.operatingHours?.[day.id] || business.operatingHours?.[String(day.id)] || {
                                open: business.openingTime || '11:00',
                                close: business.closingTime || '22:00',
                                closed: false
                            };
                            const isCurrentDay = day.id === todayNum;
                            const hoursText = dayConfig.closed ? 'Cerrado' : `${format12Hour(dayConfig.open)} – ${format12Hour(dayConfig.close)}`;
                            return `
                                <div class="home-v2-week-row ${isCurrentDay ? 'is-today' : ''}">
                                    <span>${day.name}</span>
                                    <span>${hoursText}</span>
                                </div>
                            `;
                        }).join('')}
                    </div>
                </details>
            </div>

            ${business.rules ? `
                <details class="home-v2-card home-v2-details">
                    <summary class="home-v2-details-summary">
                        <div class="home-v2-card-kicker" style="margin:0;">📜 REGLAMENTO INTERNO DE LA SALA</div>
                        <span class="home-v2-details-toggle">Leer ▾</span>
                    </summary>
                    <div class="home-v2-rules-text">${escapeHTML(business.rules)}</div>
                </details>
            ` : ''}
        </section>
    `;

    container.querySelector('#btn-home-book')?.addEventListener('click', () => store.setCurrentView('DAY'));
    container.querySelector('#btn-home-download')?.addEventListener('click', () => store.setCurrentView('DOWNLOAD'));
    container.querySelector('#btn-quick-availability')?.addEventListener('click', () => store.setCurrentView('DAY'));
    container.querySelector('#btn-quick-book-alt')?.addEventListener('click', () => store.setCurrentView('DAY'));
    container.querySelector('#btn-quick-machines')?.addEventListener('click', () => store.setCurrentView('MACHINES'));
    container.querySelector('#btn-quick-download')?.addEventListener('click', () => store.setCurrentView('DOWNLOAD'));
    container.querySelector('#btn-home-view-catalog')?.addEventListener('click', () => store.setCurrentView('CATALOG'));
    container.querySelector('#btn-home-go-tournaments')?.addEventListener('click', () => store.setCurrentView('TOURNAMENTS'));
    container.querySelectorAll('.btn-home-live-book').forEach(btn => {
        btn.addEventListener('click', () => store.setCurrentView('DAY'));
    });
    container.querySelectorAll('.btn-home-product-detail').forEach(card => {
        card.addEventListener('click', () => {
            store.selectedProductId = card.dataset.productId;
            store.setCurrentView('PRODUCT_DETAIL');
        });
    });
}
