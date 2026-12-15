import { describe, it, expect, vi } from 'vitest';

vi.mock('../js/firebaseConfig.js', () => ({
    app: null,
    db: null,
    isFirebaseAvailable: false,
    COLLECTIONS: {},
    collection: () => {},
    doc: () => {},
    setDoc: async () => {},
    arrayUnion: () => {},
    arrayRemove: () => {},
    query: () => {},
    where: () => {},
    onSnapshot: () => () => {},
    canMakeFirestoreRead: () => false,
    markQuotaExhausted: () => {}
}));

vi.mock('../js/components/toast.js', () => ({
    toast: { success: () => {}, error: () => {}, info: () => {}, warning: () => {} }
}));

vi.mock('../js/core/updateManager.js', () => ({
    updateManager: { bindServiceWorker: () => {} }
}));

const { notificationManager } = await import('../js/core/notificationManager.js');

describe('notificationManager role & branch segmentation', () => {
    it('delivers client challenges and reservations only to the target client', () => {
        notificationManager.activeSessionContext = { id: 'player_1', role: 'CLIENT', businessId: null };

        expect(notificationManager.shouldDeliverToCurrentSession({
            targetRole: 'CLIENT',
            targetUserId: 'player_1'
        })).toBe(true);

        // Otro cliente
        expect(notificationManager.shouldDeliverToCurrentSession({
            targetRole: 'CLIENT',
            targetUserId: 'player_2'
        })).toBe(false);

        // Notificación de locatario
        expect(notificationManager.shouldDeliverToCurrentSession({
            targetRole: 'MANAGER',
            businessId: 'biz_1'
        })).toBe(false);
    });

    it('delivers manager notifications strictly to the matching businessId', () => {
        notificationManager.activeSessionContext = { id: 'staff_1', role: 'MANAGER', businessId: 'biz_centro' };

        expect(notificationManager.shouldDeliverToCurrentSession({
            targetRole: 'MANAGER',
            businessId: 'biz_centro'
        })).toBe(true);

        // Otra sucursal
        expect(notificationManager.shouldDeliverToCurrentSession({
            targetRole: 'MANAGER',
            businessId: 'biz_galaxy'
        })).toBe(false);

        // Alerta exclusiva de Superadmin
        expect(notificationManager.shouldDeliverToCurrentSession({
            targetRole: 'SUPERADMIN',
            businessId: 'biz_centro'
        })).toBe(false);
    });
});
