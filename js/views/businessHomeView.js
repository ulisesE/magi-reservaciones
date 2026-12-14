// Página pública principal de la sucursal seleccionada.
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
    const allProducts = showCatalog ? await catalogsManager.getProductsByBusiness(business.id) : [];
    const activeProducts = allProducts.filter(p => p.status !== 'INACTIVE');
    const showcaseProducts = activeProducts.slice(0, 6);
    const currency = business.currencySymbol || '$';

    const isAppInstalled = pwaManager.isAppInstalled();
    const slotDuration = business.slotDuration || 60;
    const slotLabel = slotDuration === 60 ? 'cada hora' : `cada ${slotDuration} minutos`;
    const whatsapp = (business.whatsapp || '').replace(/\D/g, '');
    const mapsUrl = mapsLink(business);

    // Horarios de hoy y semanal
    const todayNum = new Date().getDay();
    const todayHours = getBusinessHoursForDate(business, new Date().toISOString().slice(0, 10));
    const todayHoursStr = todayHours.closed 
        ? 'Cerrado hoy' 
        : `Hoy: ${format12Hour(todayHours.openingTime)} – ${format12Hour(todayHours.closingTime)}`;

    container.innerHTML = `
        <section class="business-home animate-fade-in">
            <div class="business-home-hero">
                <img class="business-home-image" src="${business.imageUrl || FALLBACK_IMAGE}" alt="${business.name}" referrerpolicy="no-referrer" onerror="this.src='${FALLBACK_IMAGE}'">
                <div class="business-home-overlay"></div>
                <div class="business-home-content">
                    <span class="business-home-badge">${business.logoIcon || '🎮'} ${business.city || 'Sucursal'}</span>
                    <h1>${business.name}</h1>
                    <p>${business.tagline || 'Tu espacio para jugar, reservar y disfrutar.'}</p>
                    <div class="business-home-actions">
                        <button id="btn-home-book" class="btn btn-primary glow-red">Ver horarios y reservar</button>
                        ${!isAppInstalled ? `
                            <button id="btn-home-download" class="btn btn-outline" style="border-color:var(--color-neon-cyan); color:var(--color-neon-cyan); font-weight:700;">📲 Descargar App</button>
                        ` : ''}
                        <a href="${mapsUrl}" target="_blank" rel="noopener noreferrer" class="btn btn-outline">Ver ubicación</a>
                    </div>
                </div>
            </div>

            ${!isAppInstalled ? `
                <!-- Banner Promocional de Descarga de App PWA -->
                <div class="business-home-pwa-cta" style="margin: 24px auto 0 auto; max-width: 1200px; padding: 18px 24px; background: linear-gradient(135deg, rgba(0, 229, 255, 0.1) 0%, rgba(8, 140, 79, 0.15) 100%); border: 1px solid var(--color-neon-cyan); border-radius: var(--radius-md); display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 16px; box-shadow: 0 0 20px rgba(0, 229, 255, 0.12);">
                    <div style="display: flex; align-items: center; gap: 14px;">
                        <span style="font-size: 2.2rem; filter: drop-shadow(0 0 10px var(--color-neon-cyan));">📲</span>
                        <div>
                            <strong style="color: #ffffff; font-size: 1.05rem; display: block; font-family: var(--font-heading); letter-spacing: 0.5px;">
                                DESCARGA LA APP EXCLUSIVA DE ${business.name.toUpperCase()}
                            </strong>
                            <p style="margin: 2px 0 0 0; font-size: 0.82rem; color: var(--text-secondary);">
                                Instala la PWA en tu celular para apartar turnos en 1 clic, recibir retos de Arena Versus y mostrar tu pase digital.
                            </p>
                        </div>
                    </div>
                    <button type="button" class="btn btn-primary glow-cyan" id="btn-banner-download-pwa" style="border-radius: var(--radius-full); padding: 9px 20px; font-weight: 800; font-size: 0.88rem; white-space: nowrap;">
                        <span>📲 Obtener Enlace & Descargar</span>
                    </button>
                </div>
            ` : ''}

            <div class="business-home-info-grid">
                <article class="business-info-card">
                    <span class="business-info-icon">📍</span>
                    <div>
                        <small>UBICACIÓN</small>
                        <strong>${business.address || business.city || 'Dirección por confirmar'}</strong>
                        ${business.city ? `<span>${business.city}</span>` : ''}
                    </div>
                </article>
                <article class="business-info-card">
                    <span class="business-info-icon">🕒</span>
                    <div style="width: 100%;">
                        <small>HORARIO</small>
                        <strong>${todayHoursStr}</strong>
                        <details style="margin-top: 5px; cursor: pointer; font-size: 0.82rem; color: var(--text-muted);">
                            <summary style="outline: none; color: var(--piu-cyan);">Ver horarios semanales</summary>
                            <div style="margin-top: 6px; display: grid; gap: 4px; border-top: 1px dashed rgba(255,255,255,0.1); padding-top: 6px;">
                                ${DAYS_OF_WEEK.map(day => {
                                    const dayConfig = business.operatingHours?.[day.id] || business.operatingHours?.[String(day.id)] || {
                                        open: business.openingTime || '11:00',
                                        close: business.closingTime || '22:00',
                                        closed: false
                                    };
                                    const isCurrentDay = day.id === todayNum;
                                    const boldStyle = isCurrentDay ? 'color: var(--color-neon-lime); font-weight: bold;' : '';
                                    const hoursText = dayConfig.closed ? 'Cerrado' : `${format12Hour(dayConfig.open)} - ${format12Hour(dayConfig.close)}`;
                                    return `
                                        <div style="display: flex; justify-content: space-between; ${boldStyle}">
                                            <span>${day.name}:</span>
                                            <span>${hoursText}</span>
                                        </div>
                                    `;
                                }).join('')}
                            </div>
                        </details>
                        <span style="display: block; margin-top: 4px;">Reservas ${slotLabel}</span>
                    </div>
                </article>
                <article class="business-info-card">
                    <span class="business-info-icon">📱</span>
                    <div>
                        <small>CONTACTO</small>
                        <strong>${business.phone || (whatsapp ? `WhatsApp ${whatsapp}` : 'Contacto por confirmar')}</strong>
                        ${whatsapp ? `<a href="https://wa.me/52${whatsapp}" target="_blank" rel="noopener noreferrer">Enviar WhatsApp</a>` : ''}
                    </div>
                </article>
            </div>
            
            ${business.rules ? `
                <section class="business-home-rules" style="margin: 40px auto 0 auto; padding: 24px; background: rgba(255, 255, 255, 0.02); border: 1px dashed rgba(255, 255, 255, 0.15); border-radius: var(--radius-md); text-align: left; max-width: 1200px;">
                    <div style="display:flex; align-items:center; gap:10px; margin-bottom: 16px; border-bottom: 1px solid var(--border-color); padding-bottom: 10px;">
                        <span style="font-size: 1.5rem;">📜</span>
                        <h3 style="margin:0; font-family:var(--font-heading); color:#ffffff; font-size: 1.2rem; letter-spacing: 1.5px;">REGLAMENTO INTERNO DE LA SALA</h3>
                    </div>
                    <div style="color:var(--text-secondary); font-size:0.92rem; line-height: 1.6; white-space: pre-line; padding: 4px 8px;">${business.rules}</div>
                </section>
            ` : ''}

            ${showCatalog && showcaseProducts.length > 0 ? `
                <section class="business-home-catalog" style="margin: 36px auto 0 auto; max-width: 1200px;">
                    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; margin-bottom:16px;">
                        <div>
                            <span class="section-kicker" style="display:block;">PRODUCTOS EN SALA</span>
                            <h2 style="margin:2px 0 0 0; font-family:var(--font-heading); color:#ffffff;">🛍️ Catálogo de ${escapeHTML(business.name)}</h2>
                        </div>
                        <button type="button" id="btn-home-view-catalog" class="btn btn-outline btn-sm" style="border-color:var(--color-neon-lime); color:var(--color-neon-lime); font-weight:700;">
                            Ver Catálogo Completo (${activeProducts.length}) →
                        </button>
                    </div>
                    <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(210px, 1fr)); gap:14px;">
                        ${showcaseProducts.map(p => `
                            <article class="settings-card" style="padding:0; overflow:hidden; display:flex; flex-direction:column; border:1px solid ${p.featured ? 'rgba(104,242,5,0.4)' : 'var(--border-color)'};">
                                ${p.imageUrl ? `
                                    <div style="width:100%; height:130px; background:var(--bg-dark-700); overflow:hidden;">
                                        <img src="${escapeHTML(p.imageUrl)}" alt="${escapeHTML(p.name)}" referrerpolicy="no-referrer" style="width:100%; height:100%; object-fit:cover;" onerror="this.style.display='none'">
                                    </div>
                                ` : `
                                    <div style="width:100%; height:90px; background:linear-gradient(135deg, rgba(2,56,89,0.45) 0%, rgba(1,38,35,0.75) 100%); display:flex; align-items:center; justify-content:center; font-size:2.4rem;">
                                        ${escapeHTML(p.icon || '🛍️')}
                                    </div>
                                `}
                                <div style="padding:12px 14px;">
                                    <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
                                        <strong style="color:#ffffff; font-size:0.95rem;">${escapeHTML(p.name)}</strong>
                                        <span style="font-family:var(--font-mono); font-weight:800; color:var(--color-neon-lime);">${currency}${Number(p.price || 0).toFixed(2)}</span>
                                    </div>
                                    ${p.description ? `<p style="margin:5px 0 0 0; font-size:0.78rem; color:var(--text-muted);">${escapeHTML(p.description)}</p>` : ''}
                                </div>
                            </article>
                        `).join('')}
                    </div>
                </section>
            ` : ''}

            <section class="business-home-details">
                <div>
                    <span class="section-kicker">INFORMACIÓN DEL LOCAL</span>
                    <h2>Todo listo para tu próxima sesión</h2>
                    <p>Consulta la disponibilidad de las máquinas y elige un intervalo de reserva configurado para esta sucursal.</p>
                </div>
                <div class="business-home-detail-actions">
                    <button id="btn-home-availability" class="btn btn-secondary">Ir a la vista de reservas</button>
                    ${business.instagramUrl ? `<a href="${business.instagramUrl}" target="_blank" rel="noopener noreferrer" class="btn btn-outline">Instagram</a>` : ''}
                    ${business.facebookUrl ? `<a href="${business.facebookUrl}" target="_blank" rel="noopener noreferrer" class="btn btn-outline">Facebook</a>` : ''}
                </div>
            </section>
        </section>
    `;

    container.querySelector('#btn-home-book')?.addEventListener('click', () => store.setCurrentView('DAY'));
    container.querySelector('#btn-home-download')?.addEventListener('click', () => store.setCurrentView('DOWNLOAD'));
    container.querySelector('#btn-banner-download-pwa')?.addEventListener('click', () => store.setCurrentView('DOWNLOAD'));
    container.querySelector('#btn-home-availability')?.addEventListener('click', () => store.setCurrentView('DAY'));
    container.querySelector('#btn-home-view-catalog')?.addEventListener('click', () => store.setCurrentView('CATALOG'));
}
