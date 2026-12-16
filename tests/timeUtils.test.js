import { describe, it, expect, vi } from 'vitest';

vi.mock('../js/firebaseConfig.js', () => ({
    db: null,
    auth: null,
    isFirebaseAvailable: false,
    COLLECTIONS: {},
    canMakeFirestoreRead: () => false
}));

vi.mock('../js/components/toast.js', () => ({
    toast: { success: () => {}, error: () => {}, info: () => {}, warning: () => {} }
}));

vi.mock('../js/core/tenantManager.js', () => ({
    tenantManager: {
        getActiveBusiness: () => null,
        getAllBusinesses: () => []
    }
}));

vi.mock('../js/core/store.js', () => ({
    store: {}
}));

const { isOverlapping, calculateBookingCost, addMinutesToTime, isBusinessOpenNow } = await import('../js/core/timeUtils.js');

describe('timeUtils', () => {
    it('detects overlapping time intervals including overnight hours', () => {
        expect(isOverlapping('18:00', '19:00', '18:30', '19:30', '10:00', '02:00')).toBe(true);
        expect(isOverlapping('18:00', '19:00', '19:00', '20:00', '10:00', '02:00')).toBe(false);
        expect(isOverlapping('23:30', '01:00', '00:30', '01:30', '16:00', '03:00')).toBe(true);
    });

    it('calculates booking cost accurately for 1P and 2P', () => {
        const machine = { hourlyRate: 80, hourlyRate2P: 130 };
        expect(calculateBookingCost(60, 1, machine, null)).toBe(80);
        expect(calculateBookingCost(90, 2, machine, null)).toBe(195);
    });

    it('adds minutes across midnight', () => {
        expect(addMinutesToTime('23:30', 60)).toBe('00:30');
    });

    it('checks whether business is open right now including overnight schedules', () => {
        expect(isBusinessOpenNow('10:00', '16:00', '23:00', false)).toBe(false);
        expect(isBusinessOpenNow('16:00', '16:00', '23:00', false)).toBe(true);
        expect(isBusinessOpenNow('23:00', '16:00', '23:00', false)).toBe(false);
        expect(isBusinessOpenNow('01:00', '16:00', '02:00', false)).toBe(true);
        expect(isBusinessOpenNow('18:00', '16:00', '23:00', true)).toBe(false);
    });
});
