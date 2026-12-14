// js/core/analyticsTracker.js
// Rastreador real de uso de módulos (GA4 + contador agregado por sesión en Firestore)
import {
    trackEvent,
    setUserProperties,
    db,
    doc,
    setDoc,
    increment,
    canMakeFirestoreRead
} from '../firebaseConfig.js';

const SESSION_TRACKED_KEY = 'piu_tracked_modules_session_v1';

export function trackModuleView(viewId, { businessId = 'global', role = 'GUEST' } = {}) {
    if (!viewId || typeof window === 'undefined') return;
    const isMobile = window.innerWidth < 768;
    const deviceType = isMobile ? 'mobile' : 'desktop';

    // 1. Firebase Analytics / GA4 (0 costo en Firestore)
    trackEvent('screen_view', {
        firebase_screen: viewId,
        firebase_screen_class: 'SPAView'
    });
    trackEvent('module_opened', {
        module_id: viewId,
        business_id: businessId,
        user_role: role,
        device_type: deviceType
    });

    try {
        if (typeof setUserProperties === 'function') {
            // setUserProperties requiere la instancia analytics, manejada en trackEvent si aplica
        }
    } catch (e) {}

    // 2. Contador agregado mensual en Firestore: máximo 1 escritura por módulo POR SESIÓN
    try {
        const seen = JSON.parse(sessionStorage.getItem(SESSION_TRACKED_KEY) || '[]');
        if (seen.includes(viewId) || !db || !canMakeFirestoreRead()) return;

        seen.push(viewId);
        sessionStorage.setItem(SESSION_TRACKED_KEY, JSON.stringify(seen));

        const monthKey = new Date().toISOString().slice(0, 7);
        const safeBiz = businessId || 'global';
        const statsRef = doc(db, 'piu_module_usage', `${monthKey}_${safeBiz}`);
        setDoc(statsRef, {
            month: monthKey,
            businessId: safeBiz,
            [`views.${viewId}`]: increment(1),
            [`devices.${deviceType}`]: increment(1),
            updatedAt: new Date().toISOString()
        }, { merge: true }).catch(() => {});
    } catch (e) {}
}

export function trackAction(actionName, params = {}) {
    trackEvent(actionName, params);
}

export function trackBookingMetric(businessId, { created = 0, confirmed = 0, durationMinutes = 0, totalCost = 0 } = {}) {
    if (!businessId) return;
    const hours = Number((Number(durationMinutes || 0) / 60).toFixed(2));
    const revenue = Number(totalCost || 0);

    if (created > 0) {
        trackEvent('booking_created', { business_id: businessId, hours, value: revenue });
    }
    if (confirmed > 0) {
        trackEvent('booking_confirmed', { business_id: businessId });
    }

    try {
        if (!db || !canMakeFirestoreRead()) return;
        const monthKey = new Date().toISOString().slice(0, 7);
        const statsRef = doc(db, 'piu_module_usage', `${monthKey}_${businessId}`);
        const payload = {
            month: monthKey,
            businessId,
            updatedAt: new Date().toISOString()
        };
        if (created > 0) payload['bookings.created'] = increment(created);
        if (confirmed > 0) payload['bookings.confirmed'] = increment(confirmed);
        if (hours > 0) payload['bookings.hours'] = increment(hours);
        if (revenue > 0) payload['bookings.revenue'] = increment(revenue);

        setDoc(statsRef, payload, { merge: true }).catch(() => {});
    } catch (e) {}
}
