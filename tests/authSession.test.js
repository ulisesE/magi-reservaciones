import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockSignInWithEmailAndPassword = vi.fn();
const mockCreateUserWithEmailAndPassword = vi.fn();
const mockSignOut = vi.fn();
const mockAuthStateReady = vi.fn();

const mockAuth = {
    currentUser: null,
    authStateReady: mockAuthStateReady
};

vi.mock('../js/firebaseConfig.js', () => ({
    db: {},
    auth: mockAuth,
    signInAnonymously: vi.fn(),
    signInWithEmailAndPassword: mockSignInWithEmailAndPassword,
    createUserWithEmailAndPassword: mockCreateUserWithEmailAndPassword,
    signOut: mockSignOut,
    onAuthStateChanged: vi.fn(),
    isFirebaseAvailable: true,
    COLLECTIONS: {
        STAFF_USERS: 'piu_staff_users',
        PLAYERS: 'piu_players'
    },
    collection: vi.fn(),
    getDocs: vi.fn(),
    setDoc: vi.fn(),
    doc: vi.fn(),
    updateDoc: vi.fn(),
    deleteDoc: vi.fn(),
    query: vi.fn(),
    where: vi.fn(),
    getDoc: vi.fn(),
    limit: vi.fn(),
    onSnapshot: vi.fn(),
    canMakeFirestoreRead: () => false,
    markQuotaExhausted: vi.fn(),
    isQuotaExhausted: () => false
}));

vi.mock('../js/core/tenantManager.js', () => ({
    tenantManager: { selectLocal: vi.fn() }
}));

vi.mock('../js/core/loyaltyManager.js', () => ({
    loyaltyManager: {}
}));

vi.mock('../js/core/auditLogger.js', () => ({
    auditLogger: { logEvent: vi.fn() },
    AUDIT_ACTIONS: { STAFF_LOGIN: 'STAFF_LOGIN', CLIENT_LOGIN: 'CLIENT_LOGIN' }
}));

vi.mock('../js/core/errorHandler.js', () => ({
    handleAppError: vi.fn()
}));

vi.mock('../js/core/notificationManager.js', () => ({
    notificationManager: { clearFcmToken: vi.fn() }
}));

const { buildFirebaseAuthEmails, hashPin } = await import('../js/core/securityUtils.js');
const { authManager } = await import('../js/core/authManager.js');

describe('buildFirebaseAuthEmails', () => {
    it('uses valid user email as primaryEmail and builds deterministic fallbackEmail', () => {
        const res = buildFirebaseAuthEmails(
            { id: 'usr_encargado_centro', username: 'encargado_centro', email: 'Centro@PiuHub.com ' },
            'sha256_abcdef1234567890'
        );
        expect(res.primaryEmail).toBe('centro@piuhub.com');
        expect(res.fallbackEmail).toBe('usr_encargado_centro_abcdef123456@session.piuhub.internal');
    });

    it('sanitizes accented and special-character usernames when email is missing or invalid', () => {
        const res = buildFirebaseAuthEmails(
            { id: 'usr_player_1', username: 'José Pérez #99!', email: 'no-es-correo' },
            'sha256_998877665544',
            'player.piuhub.internal'
        );
        expect(res.primaryEmail).toBe('jose_perez_99@player.piuhub.internal');
        expect(res.fallbackEmail).toBe('usr_player_1_998877665544@session.piuhub.internal');
    });
});

describe('authManager Firebase Auth session recovery', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockAuth.currentUser = null;
    });

    it('recovers Firebase Auth session via deterministic fallbackEmail when primary email collides after PIN change', async () => {
        const pinHash = await hashPin('9999');
        const user = {
            id: 'usr_encargado_centro',
            username: 'encargado_centro',
            email: 'centro@piuhub.com',
            pinHash
        };

        // Primary email fails sign-in (old password) and collides on create
        mockSignInWithEmailAndPassword
            .mockRejectedValueOnce({ code: 'auth/invalid-credential' })
            .mockRejectedValueOnce({ code: 'auth/invalid-credential' })
            // Fallback email first attempt: not yet created
            .mockRejectedValueOnce({ code: 'auth/user-not-found' });

        mockCreateUserWithEmailAndPassword
            .mockRejectedValueOnce({ code: 'auth/email-already-in-use' })
            .mockResolvedValueOnce({ user: { uid: 'uid_recovered_9999' } });

        const uid = await authManager._establishFirebaseAuthSession(user, '9999', {
            defaultDomain: 'piuhub.internal',
            signOutFirst: false
        });

        expect(uid).toBe('uid_recovered_9999');
        expect(mockCreateUserWithEmailAndPassword).toHaveBeenCalledTimes(2);
        const fallbackEmailUsed = mockCreateUserWithEmailAndPassword.mock.calls[1][1];
        expect(fallbackEmailUsed).toMatch(/^usr_encargado_centro_[a-f0-9]+@session\.piuhub\.internal$/);
    });

    it('waits for authStateReady before checking currentUser in ensureAuthReady', async () => {
        mockAuthStateReady.mockImplementation(async () => {
            mockAuth.currentUser = { uid: 'uid_restored_1' };
        });

        const fbUser = await authManager.ensureAuthReady(1000);
        expect(mockAuthStateReady).toHaveBeenCalledTimes(1);
        expect(fbUser).toEqual({ uid: 'uid_restored_1' });
        expect(authManager.hasFirebaseAuthSession()).toBe(true);
    });
});
