// js/views/businessHomeView.js
// Página pública principal de la sucursal seleccionada (Diseño v2 Storefront — aislado en #main-content)
import { store } from '../core/store.js';
import { tenantManager } from '../core/tenantManager.js';
import { pwaManager } from '../core/pwaManager.js';
import { format12Hour, getBusinessHoursForDate, DAYS_OF_WEEK } from '../core/timeUtils.js';
import { catalogsManager } from '../core/catalogsManager.js';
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

    const todayNum = new Date().getDay();
    const todayHours = getBusinessHoursForDate(business, new Date().toISOString().slice(0, 10));
    const todayHoursStr = todayHours.closed
        ? 'Cerrado hoy'
        : `${format12Hour(todayHours.openingTime)} – ${format12Hour(todayHours.closingTime)}`;

    container.innerHTML = `
        <section class="home-v2-wrapper animate-fade-in">
            <!-- Hero Card Storefront -->
            <div class="home-v2-hero">
                <img class="home-v2-hero-bg" src="${escapeHTML(business.imageUrl || FALLBACK_IMAGE)}" alt="${escapeHTML(business.name)}" referrerpolicy="no-referrer" onerror="this.src='${FALLBACK_IMAGE}'">
                <div class="home-v2-hero-overlay"></div>
                <div class="home-v2-hero-inner">
                    <div class="home-v2-hero-info">
                        <div class="home-v2-status-pill ${todayHours.closed ? 'is-closed' : 'is-open'}">
                            <span>${todayHours.closed ? '🔴 Cerrado hoy' : `🟢 Abierto hoy • ${todayHoursStr}`}</span>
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
    container.querySelectorAll('.btn-home-product-detail').forEach(card => {
        card.addEventListener('click', () => {
            store.selectedProductId = card.dataset.productId;
            store.setCurrentView('PRODUCT_DETAIL');
        });
    });
}
