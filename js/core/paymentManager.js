// js/core/paymentManager.js
// Gestor de Pagos en Línea, Anticipos y Liquidación de Cuentas (Mercado Pago / Stripe / Link Directo)
import { db, isFirebaseAvailable, COLLECTIONS, doc, setDoc } from '../firebaseConfig.js';
import { modal } from '../components/modal.js';
import { toast } from '../components/toast.js';
import { escapeHTML } from './securityUtils.js';

const DEFAULT_FUNCTIONS_BASE_URL = 'https://us-central1-test-89a00.cloudfunctions.net';

class PaymentManager {
    /**
     * Genera un intent de pago en Firestore / Cloud Function y retorna { id, referenceCode, checkoutUrl, amount, currency }.
     */
    async createCheckoutIntent({
        business,
        playerId = null,
        playerName = 'Cliente',
        purpose = 'DEPOSIT', // 'DEPOSIT' | 'ACCOUNT_SETTLEMENT'
        reservationId = null,
        amount,
        description = 'Pago RevelVO Play'
    }) {
        const numericAmount = Math.round((Number(amount) || 0) * 100) / 100;
        if (!business?.id || numericAmount <= 0) {
            throw new Error('Se requiere sucursal y un monto mayor a $0.');
        }

        const provider = business.paymentProvider || 'MANUAL_TRANSFER';
        const baseLink = business.paymentLinkUrl || '';

        // 1. Si usa Cloud Function (Mercado Pago Checkout Pro dinámico)
        if (provider === 'CLOUD_FUNCTION' || provider === 'MERCADOPAGO_API') {
            const endpoint = business.paymentFunctionUrl || `${DEFAULT_FUNCTIONS_BASE_URL}/createPaymentLink`;
            try {
                const resp = await fetch(endpoint, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        businessId: business.id,
                        playerId,
                        playerName,
                        purpose,
                        reservationId,
                        amount: numericAmount,
                        description
                    })
                });
                if (resp.ok) {
                    return await resp.json();
                }
            } catch (err) {
                console.warn('[PaymentManager] Fallback local tras fallo en createPaymentLink:', err);
            }
        }

        // 2. Fallback / Link directo configurado por sucursal (Mercado Pago Link, Stripe Link, Clip)
        const intentId = `pay_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const referenceCode = `RV-${intentId.slice(-6).toUpperCase()}`;
        const intentDoc = {
            id: intentId,
            referenceCode,
            businessId: business.id,
            playerId,
            playerName,
            purpose,
            reservationId,
            amount: numericAmount,
            currency: business.currency || 'MXN',
            description,
            checkoutUrl: baseLink || null,
            provider,
            status: 'PENDING',
            createdAt: new Date().toISOString()
        };

        if (isFirebaseAvailable && db) {
            try {
                await setDoc(doc(db, COLLECTIONS.PAYMENT_INTENTS, intentId), intentDoc);
            } catch (e) {
                console.warn('[PaymentManager] No se pudo guardar intent en Firestore:', e);
            }
        }

        return intentDoc;
    }

    /**
     * Abre un modal interactivo para completar un pago en línea (Anticipo o Liquidación de Cuenta).
     */
    async openPaymentModal({
        business,
        playerId = null,
        playerName = 'Cliente',
        purpose = 'DEPOSIT',
        reservationId = null,
        amount,
        description = 'Pago RevelVO Play'
    }) {
        const currencySymbol = business?.currencySymbol || '$';
        const currency = business?.currency || 'MXN';
        let intent = null;

        try {
            intent = await this.createCheckoutIntent({
                business,
                playerId,
                playerName,
                purpose,
                reservationId,
                amount,
                description
            });
        } catch (err) {
            toast.error(err.message || 'No se pudo iniciar el pago.');
            return null;
        }

        const hasUrl = Boolean(intent.checkoutUrl);
        const waText = encodeURIComponent(
            `💳 *COMPROBANTE DE PAGO - ${business.name}*\n` +
            `🔖 *Referencia:* ${intent.referenceCode}\n` +
            `👤 *Jugador:* ${playerName}\n` +
            `📝 *Concepto:* ${description}\n` +
            `💰 *Monto:* ${currencySymbol}${intent.amount.toFixed(2)} ${currency}\n\n` +
            `Adjunto mi comprobante de pago. ¡Gracias!`
        );
        const waLink = business?.whatsapp
            ? `https://wa.me/${business.whatsapp}?text=${waText}`
            : `https://api.whatsapp.com/send?text=${waText}`;

        const html = `
            <div style="display:flex; flex-direction:column; gap:14px;">
                <div style="background:linear-gradient(135deg, rgba(0,240,255,0.1), rgba(104,242,5,0.08)); border:1px solid rgba(0,240,255,0.35); border-radius:var(--radius-md); padding:16px; text-align:center;">
                    <span style="font-size:0.75rem; color:var(--text-muted); text-transform:uppercase; letter-spacing:1px;">Monto a Pagar</span>
                    <div style="font-size:2rem; font-weight:900; color:var(--color-neon-lime); font-family:var(--font-mono); margin:4px 0;">
                        ${currencySymbol}${intent.amount.toFixed(2)} <small style="font-size:0.9rem; color:var(--text-secondary);">${escapeHTML(currency)}</small>
                    </div>
                    <div style="font-size:0.85rem; color:#fff;">${escapeHTML(description)}</div>
                    <div style="margin-top:8px;">
                        <span class="badge badge-primary" style="font-family:var(--font-mono);">REF: ${escapeHTML(intent.referenceCode)}</span>
                    </div>
                </div>

                ${hasUrl ? `
                    <a href="${escapeHTML(intent.checkoutUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary glow-red" style="width:100%; justify-content:center; padding:12px; font-weight:800; text-decoration:none;">
                        <span>💳 Ir a Pasarela de Pago Segura</span>
                    </a>
                ` : ''}

                ${business?.paymentInstructions ? `
                    <div style="background:var(--bg-dark-700); padding:12px; border-radius:var(--radius-sm); border:1px dashed rgba(255,255,255,0.15);">
                        <strong style="font-size:0.8rem; color:var(--piu-cyan); display:block; margin-bottom:4px;">🏦 Datos para Transferencia / Depósito:</strong>
                        <p style="margin:0; font-size:0.82rem; color:var(--text-secondary); white-space:pre-line; font-family:var(--font-mono);">${escapeHTML(business.paymentInstructions)}</p>
                    </div>
                ` : ''}

                <a href="${waLink}" target="_blank" rel="noopener noreferrer" class="btn btn-outline" style="width:100%; justify-content:center; border-color:#25D366; color:#25D366; text-decoration:none;">
                    <span>💬 Enviar Comprobante por WhatsApp (${escapeHTML(intent.referenceCode)})</span>
                </a>
            </div>
        `;

        modal.open({
            title: purpose === 'DEPOSIT' ? '💳 Pago de Anticipo' : '💳 Liquidar Cuenta en Línea',
            content: html,
            footer: `<button type="button" class="btn btn-outline" onclick="document.querySelector('.modal-close-btn')?.click()">Cerrar</button>`
        });

        return intent;
    }
}

export const paymentManager = new PaymentManager();
