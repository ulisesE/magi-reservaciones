// js/views/catalogView.js
// Vista pública de Catálogo y Detalle de Producto del Local
import { store } from '../core/store.js';
import { tenantManager } from '../core/tenantManager.js';
import { authManager } from '../core/authManager.js';
import { catalogsManager } from '../core/catalogsManager.js';
import { escapeHTML } from '../core/securityUtils.js';

let activeCategoryFilter = 'ALL';
let catalogSearchQuery = '';
let selectedVariantId = null;
let selectedSize = '';

const ALL_SIZES = ['XS', 'CH', 'M', 'G', 'XG', 'XXG'];

const CATEGORY_LABELS = {
    ALL: '✨ Todos',
    ropa: '👕 Ropa',
    bebida: '🥤 Bebidas',
    alimento: '🍿 Alimentos',
    ficha: '🪙 Fichas / Tokens',
    producto: '🛍️ Merch / Accesorios',
    inscripcion: '🏆 Torneos / Eventos',
    otro: '📦 Otros'
};

function formatProductPrice(p, currency) {
    if (p.category === 'ropa' && Array.isArray(p.variants) && p.variants.length > 0) {
        const prices = p.variants.map(v => Number(v.price) || 0);
        const min = Math.min(...prices);
        const max = Math.max(...prices);
        return min === max ? `${currency}${min.toFixed(2)}` : `Desde ${currency}${min.toFixed(2)}`;
    }
    return `${currency}${Number(p.price || 0).toFixed(2)}`;
}

export async function renderCatalogView(container) {
    const business = store.currentBusiness || tenantManager.getActiveBusiness();
    if (!business) return;

    const isStaff = authManager.isStaff();
    const allProducts = await catalogsManager.getProductsByBusiness(business.id);
    const activeProducts = allProducts.filter(p => p.status !== 'INACTIVE');
    const currency = business.currencySymbol || '$';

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
                    <p class="subtitle-text">Artículos, ropa, bebidas y accesorios disponibles en sala (${activeProducts.length} producto${activeProducts.length === 1 ? '' : 's'})</p>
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
                            ? 'Agrega ropa, bebidas, snacks o merch desde "Administrar Productos" para mostrarlos aquí y en la portada.'
                            : 'Pronto el encargado agregará artículos disponibles en sala.'}
                    </p>
                </div>
            ` : `
                <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(240px, 1fr)); gap:16px;">
                    ${filtered.map(p => {
                        const catLabel = CATEGORY_LABELS[p.category] || '🛍️ Artículo';
                        const isApparel = p.category === 'ropa' && Array.isArray(p.variants) && p.variants.length > 0;
                        const priceText = formatProductPrice(p, currency);
                        return `
                            <article class="settings-card btn-open-product-detail" data-product-id="${escapeHTML(p.id)}" role="button" tabindex="0" style="padding:0; overflow:hidden; display:flex; flex-direction:column; justify-content:space-between; cursor:pointer; border:1px solid ${p.featured ? 'rgba(104,242,5,0.45)' : 'var(--border-color)'}; transition:transform 0.16s ease, border-color 0.16s ease;">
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
                                            <strong style="font-family:var(--font-mono); font-size:1.05rem; color:var(--color-neon-lime);">${priceText}</strong>
                                        </div>
                                        <h3 style="margin:0; font-size:1.05rem; color:#ffffff;">${escapeHTML(p.name)}</h3>
                                        ${isApparel ? `<div style="margin-top:4px; font-size:0.75rem; color:var(--piu-cyan);">${p.variants.length} prenda(s) • Tallas disponibles</div>` : ''}
                                        ${p.description ? `<p style="margin:6px 0 0 0; font-size:0.82rem; color:var(--text-muted); line-height:1.4;">${escapeHTML(p.description)}</p>` : ''}
                                    </div>
                                </div>

                                <div style="padding:10px 16px 14px 16px;">
                                    <span class="btn btn-outline btn-xs" style="width:100%; text-align:center; display:block; border-color:var(--piu-cyan); color:var(--piu-cyan);">
                                        👁️ Ver detalle ${isApparel ? 'y tallas' : ''} →
                                    </span>
                                </div>
                            </article>
                        `;
                    }).join('')}
                </div>
            `}
        </div>
    `;

    container.querySelectorAll('.btn-open-product-detail').forEach(card => {
        card.addEventListener('click', () => {
            store.selectedProductId = card.dataset.productId;
            selectedVariantId = null;
            selectedSize = '';
            store.setCurrentView('PRODUCT_DETAIL');
        });
    });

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

export async function renderProductDetailView(container) {
    const business = store.currentBusiness || tenantManager.getActiveBusiness();
    if (!business) return;

    const products = await catalogsManager.getProductsByBusiness(business.id);
    const activeProducts = products.filter(p => p.status !== 'INACTIVE');
    const product = activeProducts.find(p => p.id === store.selectedProductId) || activeProducts[0];

    if (!product) {
        store.setCurrentView('HOME');
        return;
    }

    const currency = business.currencySymbol || '$';
    const whatsapp = (business.whatsapp || business.phone || '').replace(/\D/g, '');
    const catLabel = CATEGORY_LABELS[product.category] || '🛍️ Artículo';
    const isApparel = product.category === 'ropa' && Array.isArray(product.variants) && product.variants.length > 0;

    let activeVariant = null;
    if (isApparel) {
        activeVariant = product.variants.find(v => v.id === selectedVariantId) || product.variants[0];
        selectedVariantId = activeVariant.id;
        if (!Array.isArray(activeVariant.sizes) || !activeVariant.sizes.includes(selectedSize)) {
            selectedSize = (activeVariant.sizes && activeVariant.sizes[0]) || '';
        }
    }

    const displayPrice = activeVariant ? Number(activeVariant.price || 0) : Number(product.price || 0);
    const waText = isApparel
        ? `Hola ${business.name}! Me interesa "${product.name}" — ${activeVariant.label}${selectedSize ? ` • Talla ${selectedSize}` : ''} (${currency}${displayPrice.toFixed(2)}).`
        : `Hola ${business.name}! Me interesa "${product.name}" (${currency}${displayPrice.toFixed(2)}) que vi en su catálogo.`;
    const waUrl = whatsapp ? `https://wa.me/52${whatsapp}?text=${encodeURIComponent(waText)}` : '';

    container.innerHTML = `
        <div class="product-detail-wrapper animate-fade-in" style="max-width:960px; margin:0 auto;">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; margin-bottom:16px; flex-wrap:wrap;">
                <div style="display:flex; gap:8px; flex-wrap:wrap;">
                    <button type="button" id="btn-detail-back-home" class="btn btn-outline btn-xs">← Volver a Inicio</button>
                    <button type="button" id="btn-detail-back-catalog" class="btn btn-outline btn-xs">🛍️ Ver todo el Catálogo</button>
                </div>
                <span class="badge badge-dark">${escapeHTML(catLabel)}</span>
            </div>

            <div class="settings-card" style="padding:18px; display:grid; grid-template-columns:repeat(auto-fit, minmax(260px, 1fr)); gap:22px; align-items:start;">
                <!-- Visual / Foto -->
                <div style="border-radius:16px; overflow:hidden; border:1px solid var(--border-color); background:linear-gradient(135deg, rgba(2,56,89,0.55) 0%, rgba(1,38,35,0.85) 100%); min-height:240px; display:flex; align-items:center; justify-content:center; position:relative;">
                    ${product.imageUrl ? `
                        <img src="${escapeHTML(product.imageUrl)}" alt="${escapeHTML(product.name)}" referrerpolicy="no-referrer" style="width:100%; max-height:360px; object-fit:cover; display:block;" onerror="this.style.display='none'">
                    ` : `
                        <span style="font-size:5rem;">${escapeHTML(product.icon || '🛍️')}</span>
                    `}
                    ${product.featured ? `<span class="badge badge-success" style="position:absolute; top:12px; left:12px;">⭐ Destacado</span>` : ''}
                </div>

                <!-- Información y Variantes -->
                <div style="display:flex; flex-direction:column; gap:16px;">
                    <div>
                        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px;">
                            <h1 style="margin:0; font-size:1.5rem; color:#ffffff; font-family:var(--font-heading);">${escapeHTML(product.name)}</h1>
                            <strong style="font-family:var(--font-mono); font-size:1.5rem; color:var(--color-neon-lime); white-space:nowrap;">${currency}${displayPrice.toFixed(2)}</strong>
                        </div>
                        ${product.description ? `<p style="margin:8px 0 0 0; font-size:0.9rem; color:var(--text-muted); line-height:1.5;">${escapeHTML(product.description)}</p>` : ''}
                    </div>

                    ${isApparel ? `
                        <div style="display:flex; flex-direction:column; gap:8px;">
                            <div style="font-size:0.75rem; font-weight:700; text-transform:uppercase; letter-spacing:0.6px; color:var(--text-muted);">1. Elige tipo de prenda</div>
                            <div style="display:flex; flex-direction:column; gap:8px;">
                                ${product.variants.map(v => {
                                    const active = v.id === activeVariant.id;
                                    const sizesStr = Array.isArray(v.sizes) && v.sizes.length > 0 ? v.sizes.join(', ') : 'Consultar';
                                    return `
                                        <button type="button" class="btn-select-variant" data-var-id="${escapeHTML(v.id)}" style="text-align:left; padding:10px 12px; border-radius:12px; border:1px solid ${active ? 'var(--color-neon-lime)' : 'var(--border-color)'}; background:${active ? 'rgba(104,242,5,0.1)' : 'var(--bg-dark-700)'}; color:#ffffff; cursor:pointer; display:flex; justify-content:space-between; align-items:center; gap:10px;">
                                            <div>
                                                <div style="font-weight:700; font-size:0.92rem;">${escapeHTML(v.label)}</div>
                                                <div style="font-size:0.74rem; color:var(--text-muted);">Tallas: ${escapeHTML(sizesStr)}</div>
                                            </div>
                                            <strong style="font-family:var(--font-mono); font-size:1rem; color:${active ? 'var(--color-neon-lime)' : '#ffffff'};">${currency}${Number(v.price || 0).toFixed(2)}</strong>
                                        </button>
                                    `;
                                }).join('')}
                            </div>
                        </div>

                        <div style="display:flex; flex-direction:column; gap:8px;">
                            <div style="font-size:0.75rem; font-weight:700; text-transform:uppercase; letter-spacing:0.6px; color:var(--text-muted);">2. Talla disponible (${escapeHTML(activeVariant.label)})</div>
                            <div style="display:flex; flex-wrap:wrap; gap:8px;">
                                ${ALL_SIZES.map(sz => {
                                    const available = Array.isArray(activeVariant.sizes) && activeVariant.sizes.includes(sz);
                                    const selected = available && selectedSize === sz;
                                    if (!available) {
                                        return `<span style="padding:6px 12px; border-radius:10px; border:1px solid var(--border-color); font-family:var(--font-mono); font-size:0.8rem; color:var(--text-muted); opacity:0.35; text-decoration:line-through;">${sz}</span>`;
                                    }
                                    return `
                                        <button type="button" class="btn-select-size" data-size="${sz}" style="padding:6px 14px; border-radius:10px; border:1px solid ${selected ? 'var(--color-neon-lime)' : 'var(--border-color)'}; background:${selected ? 'var(--color-neon-lime)' : 'var(--bg-dark-700)'}; color:${selected ? '#05130a' : '#ffffff'}; font-family:var(--font-mono); font-weight:800; font-size:0.82rem; cursor:pointer;">
                                            ${sz}
                                        </button>
                                    `;
                                }).join('')}
                            </div>
                        </div>
                    ` : ''}

                    <div style="padding:12px; border-radius:12px; background:var(--bg-dark-700); border:1px solid var(--border-color); display:flex; flex-direction:column; gap:10px;">
                        ${waUrl ? `
                            <a href="${escapeHTML(waUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary glow-red" style="text-align:center; width:100%; font-weight:800;">
                                💬 Pedir / Apartar por WhatsApp
                            </a>
                        ` : `
                            <div style="font-size:0.85rem; color:var(--color-neon-lime); font-weight:700; text-align:center;">
                                Disponible en mostrador de ${escapeHTML(business.name)}
                            </div>
                        `}
                    </div>
                </div>
            </div>
        </div>
    `;

    container.querySelector('#btn-detail-back-home')?.addEventListener('click', () => store.setCurrentView('HOME'));
    container.querySelector('#btn-detail-back-catalog')?.addEventListener('click', () => store.setCurrentView('CATALOG'));

    container.querySelectorAll('.btn-select-variant').forEach(btn => {
        btn.addEventListener('click', () => {
            selectedVariantId = btn.dataset.varId;
            renderProductDetailView(container);
        });
    });

    container.querySelectorAll('.btn-select-size').forEach(btn => {
        btn.addEventListener('click', () => {
            selectedSize = btn.dataset.size;
            renderProductDetailView(container);
        });
    });
}
