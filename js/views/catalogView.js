// js/views/catalogView.js
// Vista pública de Catálogo de Productos y Artículos del Local
import { store } from '../core/store.js';
import { tenantManager } from '../core/tenantManager.js';
import { authManager } from '../core/authManager.js';
import { catalogsManager } from '../core/catalogsManager.js';
import { escapeHTML } from '../core/securityUtils.js';

let activeCategoryFilter = 'ALL';
let catalogSearchQuery = '';

const CATEGORY_LABELS = {
    ALL: '✨ Todos',
    bebida: '🥤 Bebidas',
    alimento: '🍿 Alimentos',
    ficha: '🪙 Fichas / Tokens',
    producto: '🛍️ Merch / Accesorios',
    inscripcion: '🏆 Torneos / Eventos',
    otro: '📦 Otros'
};

export async function renderCatalogView(container) {
    const business = store.currentBusiness || tenantManager.getActiveBusiness();
    if (!business) return;

    const isStaff = authManager.isStaff();
    const allProducts = await catalogsManager.getProductsByBusiness(business.id);
    const activeProducts = allProducts.filter(p => p.status !== 'INACTIVE');
    const currency = business.currencySymbol || '$';
    const whatsapp = (business.whatsapp || business.phone || '').replace(/\D/g, '');

    const availableCategories = ['ALL', ...new Set(activeProducts.map(p => p.category || 'producto'))];
    if (!availableCategories.includes(activeCategoryFilter)) {
        activeCategoryFilter = 'ALL';
    }

    const filtered = activeProducts.filter(p => {
        const matchCat = activeCategoryFilter === 'ALL' || (p.category || 'producto') === activeCategoryFilter;
        const q = catalogSearchQuery.trim().toLowerCase();
        const matchSearch = !q ||
            (p.name || '').toLowerCase().includes(q) ||
            (p.description || '').toLowerCase().includes(q);
        return matchCat && matchSearch;
    });

    container.innerHTML = `
        <div class="catalog-public-wrapper animate-fade-in" style="max-width:1200px; margin:0 auto;">
            <div class="view-header-bar" style="flex-wrap:wrap; gap:12px;">
                <div class="header-left">
                    <h2 class="friendly-date-title">🛍️ Catálogo de ${escapeHTML(business.name)}</h2>
                    <p class="subtitle-text">Artículos, bebidas, snacks y accesorios disponibles en sala (${activeProducts.length} producto${activeProducts.length === 1 ? '' : 's'})</p>
                </div>
                <div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center;">
                    <input type="search" id="catalog-search-input" class="cyber-input" value="${escapeHTML(catalogSearchQuery)}" placeholder="🔍 Buscar producto..." style="min-width:210px; padding:8px 12px;">
                    ${isStaff ? `
                        <button type="button" class="btn btn-primary btn-sm glow-red" id="btn-catalog-manage">
                            ⚙️ Administrar Productos
                        </button>
                    ` : ''}
                </div>
            </div>

            ${availableCategories.length > 2 ? `
                <div class="requests-filter-bar" style="margin-bottom:20px; flex-wrap:wrap;">
                    ${availableCategories.map(cat => `
                        <button type="button" class="filter-tab ${activeCategoryFilter === cat ? 'active' : ''}" data-cat="${escapeHTML(cat)}">
                            <span>${CATEGORY_LABELS[cat] || escapeHTML(cat.toUpperCase())}</span>
                        </button>
                    `).join('')}
                </div>
            ` : ''}

            ${filtered.length === 0 ? `
                <div class="empty-state" style="padding:48px 20px; text-align:center;">
                    <div class="empty-icon" style="font-size:3rem; margin-bottom:10px;">🛍️</div>
                    <h3>${activeProducts.length === 0 ? 'Aún no hay productos publicados en este local' : 'No se encontraron productos con ese filtro'}</h3>
                    <p style="color:var(--text-muted); margin-top:6px;">
                        ${isStaff
                            ? 'Agrega bebidas, snacks, fichas o merch desde "Administrar Productos" para mostrarlos aquí y en la portada.'
                            : 'Pronto el encargado agregará artículos disponibles en sala.'}
                    </p>
                </div>
            ` : `
                <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(240px, 1fr)); gap:16px;">
                    ${filtered.map(p => {
                        const catLabel = CATEGORY_LABELS[p.category] || '🛍️ Artículo';
                        const waMsg = encodeURIComponent(`Hola ${business.name}! Me interesa el producto "${p.name}" ($${Number(p.price || 0).toFixed(2)}) que vi en su catálogo.`);
                        return `
                            <article class="settings-card" style="padding:0; overflow:hidden; display:flex; flex-direction:column; justify-content:space-between; border:1px solid ${p.featured ? 'rgba(104,242,5,0.45)' : 'var(--border-color)'};">
                                <div>
                                    ${p.imageUrl ? `
                                        <div style="width:100%; height:160px; background:var(--bg-dark-700); overflow:hidden; position:relative;">
                                            <img src="${escapeHTML(p.imageUrl)}" alt="${escapeHTML(p.name)}" referrerpolicy="no-referrer" style="width:100%; height:100%; object-fit:cover;" onerror="this.style.display='none'">
                                            ${p.featured ? `<span class="badge badge-success" style="position:absolute; top:10px; left:10px; font-size:0.68rem;">⭐ Destacado</span>` : ''}
                                        </div>
                                    ` : `
                                        <div style="width:100%; height:110px; background:linear-gradient(135deg, rgba(2,56,89,0.5) 0%, rgba(1,38,35,0.8) 100%); display:flex; align-items:center; justify-content:center; font-size:3rem; position:relative;">
                                            <span>${escapeHTML(p.icon || '🛍️')}</span>
                                            ${p.featured ? `<span class="badge badge-success" style="position:absolute; top:10px; left:10px; font-size:0.68rem;">⭐ Destacado</span>` : ''}
                                        </div>
                                    `}
                                    <div style="padding:14px 16px 8px 16px;">
                                        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px;">
                                            <span class="badge badge-dark" style="font-size:0.68rem;">${escapeHTML(catLabel)}</span>
                                            <strong style="font-family:var(--font-mono); font-size:1.15rem; color:var(--color-neon-lime);">${currency}${Number(p.price || 0).toFixed(2)}</strong>
                                        </div>
                                        <h3 style="margin:0; font-size:1.05rem; color:#ffffff;">${escapeHTML(p.name)}</h3>
                                        ${p.description ? `<p style="margin:6px 0 0 0; font-size:0.82rem; color:var(--text-muted); line-height:1.4;">${escapeHTML(p.description)}</p>` : ''}
                                    </div>
                                </div>

                                <div style="padding:10px 16px 14px 16px; display:flex; gap:8px; align-items:center;">
                                    ${whatsapp ? `
                                        <a href="https://wa.me/52${whatsapp}?text=${waMsg}" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-xs" style="width:100%; text-align:center; border-color:var(--piu-cyan); color:var(--piu-cyan);">
                                            💬 Preguntar por WhatsApp
                                        </a>
                                    ` : `
                                        <span style="font-size:0.75rem; color:var(--text-muted);">Disponible en mostrador</span>
                                    `}
                                </div>
                            </article>
                        `;
                    }).join('')}
                </div>
            `}
        </div>
    `;

    container.querySelectorAll('.filter-tab[data-cat]').forEach(btn => {
        btn.addEventListener('click', () => {
            activeCategoryFilter = btn.dataset.cat;
            renderCatalogView(container);
        });
    });

    const searchInput = container.querySelector('#catalog-search-input');
    searchInput?.addEventListener('input', (e) => {
        catalogSearchQuery = e.target.value;
        renderCatalogView(container);
        const newInput = container.querySelector('#catalog-search-input');
        if (newInput) {
            newInput.focus();
            newInput.setSelectionRange(catalogSearchQuery.length, catalogSearchQuery.length);
        }
    });

    container.querySelector('#btn-catalog-manage')?.addEventListener('click', () => {
        store.setCurrentView('CATALOGS');
    });
}
