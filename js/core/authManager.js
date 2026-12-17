import { 
    db, 
    auth,
    signInAnonymously,
    signInWithEmailAndPassword,
    createUserWithEmailAndPassword,
    signOut,
    onAuthStateChanged,
    isFirebaseAvailable, 
    COLLECTIONS, 
    collection, 
    getDocs, 
    setDoc, 
    doc, 
    updateDoc, 
    deleteDoc, 
    query, 
    where, 
    getDoc, 
    limit, 
    onSnapshot,
    canMakeFirestoreRead,
    markQuotaExhausted,
    isQuotaExhausted
} from '../firebaseConfig.js';
import { tenantManager } from './tenantManager.js';
import { loyaltyManager } from './loyaltyManager.js';
import { hashPin, verifyPin, sanitizeUserSession, buildFirebaseAuthEmails } from './securityUtils.js';
import { auditLogger, AUDIT_ACTIONS } from './auditLogger.js';
import { handleAppError } from './errorHandler.js';
import { notificationManager } from './notificationManager.js';

const AUTH_STORAGE_KEY = 'piu_auth_current_user_v1';

export const DEFAULT_STAFF_USERS = [
    {
        id: 'usr_superadmin',
        username: 'superadmin',
        pinHash: 'sha256_e1069f1bf3fa201b131979cfa4ef5cb0a221f7584024508933faeb0ce6c459f0', // PIN 8888 hasheado
        name: 'Super Administrador',
        role: 'SUPERADMIN',
        businessId: null,
        email: 'admin@piuhub.com',
        avatar: '👑'
    },
    {
        id: 'usr_encargado_centro',
        username: 'encargado_centro',
        pinHash: 'sha256_9c22eb4f89d38c117d917f8b965f3fef8cbb72c0199e46a782bfa881b953d6ab', // PIN 1234 hasheado
        name: 'Carlos (Encargado Centro)',
        role: 'MANAGER',
        businessId: 'biz_piu_centro',
        email: 'centro@piuhub.com',
        avatar: '🕹️'
    },
    {
        id: 'usr_encargado_galaxy',
        username: 'encargado_galaxy',
        pinHash: 'sha256_fb17f90f235b376b6b71bfb5c2a11b643a059b027ff7799d19a3b6f00db12b32', // PIN 5678 hasheado
        name: 'Elena (Encargada Galaxy Norte)',
        role: 'MANAGER',
        businessId: 'biz_arcade_galaxy',
        email: 'galaxy@piuhub.com',
        avatar: '⚡'
    }
];

class AuthManager {
    constructor() {
        this.currentUser = null;
        this.staffUsers = [];
        this.clientUsers = [];
        this.listeners = [];
        this.unsubscribeStaff = null;
        this._staffLoadedFromFirestore = false;
    }

    async init() {
        // Pre-calcular hashes para los usuarios de semilla
        for (const u of DEFAULT_STAFF_USERS) {
            if (!u.pinHash && u.pin) {
                u.pinHash = await hashPin(u.pin);
                delete u.pin;
            }
        }

        // 1. Cargar caché local y semillas
        const localStaff = localStorage.getItem('piu_staff_users_cache');
        if (localStaff) {
            try {
                const parsed = JSON.parse(localStaff);
                if (Array.isArray(parsed) && parsed.length > 0) {
                    this.staffUsers = parsed;
                    if (parsed.some(u => u.id && u.id.startsWith('usr_178'))) {
                        this._staffLoadedFromFirestore = true;
                    }
                }
            } catch (e) { this.staffUsers = []; }
        }
        if (this.staffUsers.length === 0) {
            this.staffUsers = [...DEFAULT_STAFF_USERS];
        }

        // Sincronizar encargados reales en segundo plano si hay conexión
        if (canMakeFirestoreRead()) {
            this.loadStaffUsers(true).catch(e => console.warn("[AuthManager] Sync inicial de staff diferido:", e));
        }

        const localClients = localStorage.getItem('piu_registered_players_cache');
        if (localClients) {
            try { this.clientUsers = JSON.parse(localClients); } catch (e) { this.clientUsers = []; }
        }

        // 2. Recuperar sesión guardada localmente primero (Zero-Read: evita race condition con onAuthStateChanged)
        const savedSession = localStorage.getItem(AUTH_STORAGE_KEY);
        if (savedSession) {
            try {
                const user = JSON.parse(savedSession);
                if (user && user.id) {
                    this.currentUser = sanitizeUserSession(user);
                }
            } catch (e) {
                console.warn("Error parseando sesión guardada:", e);
            }
        }

        // 3. Control reactivo de sesión con Firebase Auth (Solo lee si no hay sesión local válida)
        if (canMakeFirestoreRead() && auth) {
            onAuthStateChanged(auth, async (fbUser) => {
                if (fbUser && (!this.currentUser || this.currentUser.authUid !== fbUser.uid)) {
                    console.log(`🔐 Sesión detectada en Firebase Auth: UID = ${fbUser.uid}`);
                    try {
                        let staffDoc = await getDoc(doc(db, COLLECTIONS.STAFF_USERS, fbUser.uid));
                        if (staffDoc.exists()) {
                            this.currentUser = sanitizeUserSession({ id: staffDoc.id, authUid: fbUser.uid, ...staffDoc.data() });
                            localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(this.currentUser));
                            this.notify();
                            return;
                        }

                        let playerDoc = await getDoc(doc(db, COLLECTIONS.PLAYERS, fbUser.uid));
                        if (playerDoc.exists()) {
                            this.currentUser = sanitizeUserSession({ id: playerDoc.id, authUid: fbUser.uid, ...playerDoc.data() });
                            localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(this.currentUser));
                            this.notify();
                            return;
                        }
                    } catch (err) {
                        if (err?.code === 'resource-exhausted') markQuotaExhausted();
                        console.warn("Advertencia sincronizando sesión desde Firestore:", err);
                    }
                }
            });

            // Esperar restauración inicial de Firebase Auth (IndexedDB) sin bloquear en caso offline
            await this.ensureAuthReady(2500);
            if (this.currentUser && !this.hasFirebaseAuthSession()) {
                console.warn("⚠️ [AuthManager] Sesión local activa sin token de Firebase Auth. Si una escritura es rechazada por permisos, cierra sesión y vuelve a iniciar sesión.");
            }
        }

        return this.currentUser;
    }

    /**
     * Espera a que Firebase Auth termine de restaurar su sesión persistente antes de escribir en Firestore.
     */
    async ensureAuthReady(timeoutMs = 3000) {
        if (!isFirebaseAvailable || !auth) return null;
        if (auth.currentUser) return auth.currentUser;

        if (typeof auth.authStateReady === 'function') {
            try {
                await Promise.race([
                    auth.authStateReady(),
                    new Promise(resolve => setTimeout(resolve, timeoutMs))
                ]);
            } catch (e) {
                console.warn("[AuthManager] Error esperando authStateReady:", e);
            }
        }
        return auth.currentUser || null;
    }

    /**
     * Indica si existe un token activo de Firebase Auth (request.auth != null en Firestore Rules).
     */
    hasFirebaseAuthSession() {
        return Boolean(isFirebaseAvailable && auth && auth.currentUser);
    }

    async _signInOrCreateEmailAuth(email, password) {
        try {
            const cred = await signInWithEmailAndPassword(auth, email, password);
            return { uid: cred.user.uid, errorCode: null };
        } catch (authErr) {
            const code = authErr?.code || '';
            if (code === 'auth/user-not-found' || code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
                try {
                    const newCred = await createUserWithEmailAndPassword(auth, email, password);
                    return { uid: newCred.user.uid, errorCode: null };
                } catch (createErr) {
                    const createCode = createErr?.code || '';
                    if (createCode === 'auth/email-already-in-use') {
                        try {
                            const retryCred = await signInWithEmailAndPassword(auth, email, password);
                            return { uid: retryCred.user.uid, errorCode: null };
                        } catch (retryErr) {
                            return { uid: null, errorCode: 'auth/email-already-in-use' };
                        }
                    }
                    return { uid: null, errorCode: createCode || code };
                }
            }
            return { uid: null, errorCode: code };
        }
    }

    /**
     * Establece una sesión real de Firebase Auth usando correo sanitizado y fallback determinista
     * cuando el correo primario ya existe con un PIN anterior.
     */
    async _establishFirebaseAuthSession(user, rawPin, { defaultDomain = 'piuhub.internal', signOutFirst = false } = {}) {
        if (!isFirebaseAvailable || !auth || !rawPin) return null;

        const cleanPin = String(rawPin).trim();
        const fbPassword = await hashPin(`${cleanPin}_MAGI_PIU_SECURE_AUTH_PEPPER_2026_SALT`);
        const pinHashTag = user?.pinHash || await hashPin(cleanPin);
        const { primaryEmail, fallbackEmail } = buildFirebaseAuthEmails(user, pinHashTag, defaultDomain);

        if (signOutFirst && auth.currentUser) {
            try {
                await signOut(auth);
            } catch (e) {}
        }

        const primaryAttempt = await this._signInOrCreateEmailAuth(primaryEmail, fbPassword);
        if (primaryAttempt.uid) {
            return primaryAttempt.uid;
        }

        if (primaryAttempt.errorCode === 'auth/configuration-not-found' || primaryAttempt.errorCode === 'auth/operation-not-allowed') {
            console.warn("⚠️ [AuthManager] Proveedor Email/Password no habilitado en Firebase Auth.");
            return null;
        }

        // Si el correo primario chocó (ej. PIN actualizado en Firestore o email inválido), usar alias determinista por ID + PIN
        if (fallbackEmail && fallbackEmail !== primaryEmail) {
            const fallbackAttempt = await this._signInOrCreateEmailAuth(fallbackEmail, fbPassword);
            if (fallbackAttempt.uid) {
                console.log(`🔐 [AuthManager] Sesión Firebase Auth recuperada vía alias interno para ${user?.username || user?.id}.`);
                return fallbackAttempt.uid;
            }
            console.warn(`⚠️ [AuthManager] No se pudo autenticar en Firebase Auth (primario: ${primaryAttempt.errorCode}, fallback: ${fallbackAttempt.errorCode}).`);
        } else {
            console.warn(`⚠️ [AuthManager] No se pudo autenticar en Firebase Auth (${primaryAttempt.errorCode}).`);
        }

        return null;
    }

    syncRealtimeUsers() {
        // En la nueva arquitectura, los usuarios de staff son un mapa en memoria cargado 1 sola vez
        // Se elimina onSnapshot para evitar quema de lecturas innecesarias.
    }


    getCurrentUser() {
        return this.currentUser;
    }

    getClientUsers() {
        return this.clientUsers;
    }

    getStaffUsers() {
        return this.staffUsers;
    }

    async loadStaffUsers(forceRefresh = false) {
        if (!forceRefresh && this._staffLoadedFromFirestore && this.staffUsers && this.staffUsers.length > 0) {
            return this.staffUsers;
        }

        if (this._inFlightStaffPromise) {
            return this._inFlightStaffPromise;
        }

        this._inFlightStaffPromise = (async () => {
            if (isFirebaseAvailable && db && canMakeFirestoreRead()) {
                try {
                    const snap = await getDocs(collection(db, COLLECTIONS.STAFF_USERS));
                    if (!snap.empty) {
                        this.staffUsers = snap.docs.map(d => ({ id: d.id, ...d.data() }));
                        this._staffLoadedFromFirestore = true;
                        localStorage.setItem('piu_staff_users_cache', JSON.stringify(this.staffUsers));
                        console.log(`✅ [AuthManager] Sincronizadas ${this.staffUsers.length} cuentas de staff/encargados desde Firestore.`);
                    }
                } catch (e) {
                    console.warn("Error cargando staff de Firestore:", e);
                }
            }
            return this.staffUsers.length > 0 ? this.staffUsers : DEFAULT_STAFF_USERS;
        })().finally(() => {
            this._inFlightStaffPromise = null;
        });

        return this._inFlightStaffPromise;
    }

    async loadClientUsers(forceRefresh = false) {
        if (!forceRefresh && this.clientUsers && this.clientUsers.length > 0) {
            return this.clientUsers;
        }

        if (this._inFlightClientPromise) {
            return this._inFlightClientPromise;
        }

        this._inFlightClientPromise = (async () => {
            if (isFirebaseAvailable && db && canMakeFirestoreRead()) {
                try {
                    console.log("🔄 Actualizando jugadores desde Firestore...");
                    const snap = await getDocs(collection(db, COLLECTIONS.PLAYERS));
                    this.clientUsers = snap.docs.map(d => ({ id: d.id, ...d.data() }));
                    localStorage.setItem('piu_registered_players_cache', JSON.stringify(this.clientUsers));
                    console.log(`✅ Jugadores actualizados: ${this.clientUsers.length}`);
                } catch (e) {
                    console.warn("⚠️ Error cargando jugadores de Firestore:", e);
                }
            }
            return this.clientUsers;
        })().finally(() => {
            this._inFlightClientPromise = null;
        });

        return this._inFlightClientPromise;
    }
    getRole() {
        return this.currentUser ? this.currentUser.role : 'CLIENT';
    }

    isSuperAdmin() {
        return this.currentUser?.role === 'SUPERADMIN';
    }

    isManager() {
        return this.currentUser?.role === 'MANAGER';
    }

    isStaff() {
        return this.isSuperAdmin() || this.isManager();
    }

    isClientUser() {
        return this.currentUser?.role === 'CLIENT';
    }

    isClient() {
        return !this.currentUser || this.currentUser.role === 'CLIENT';
    }

    async login(username, pin) {
        const uTrim = username.trim().toLowerCase();
        const pTrim = pin.trim();
        let user = null;
        let candidateUsers = [];

        // 1. PRIMERO: Buscar en caché local y memoria (Zero Firestore Reads)
        const localStaff = this.staffUsers.length > 0 ? this.staffUsers : DEFAULT_STAFF_USERS;
        const localPlayers = this.clientUsers || [];

        localStaff.forEach(d => {
            candidateUsers.push({ ...d, _coll: COLLECTIONS.STAFF_USERS });
        });
        localPlayers.forEach(d => {
            if (!candidateUsers.some(c => c.id === d.id)) {
                candidateUsers.push({ ...d, _coll: COLLECTIONS.PLAYERS });
            }
        });

        // Validar credenciales contra candidatos locales
        for (const candidate of candidateUsers) {
            const matchesUsername = candidate.username?.toLowerCase() === uTrim || candidate.email?.toLowerCase() === uTrim;
            const matchesPiuId = candidate.piuGameId?.toLowerCase() === uTrim || (candidate.piuGameId && candidate.piuGameId.toLowerCase().replace(/#/g, '') === uTrim.replace(/#/g, ''));
            const matchesPhone = candidate.phone && candidate.phone.replace(/\D/g, '') === uTrim.replace(/\D/g, '');
            const matchesId = candidate.id?.toLowerCase() === uTrim;

            if (matchesUsername || matchesPiuId || matchesPhone || matchesId) {
                const storedPinOrHash = candidate.pinHash || candidate.pin;
                const isValid = await verifyPin(pTrim, storedPinOrHash);
                if (isValid) {
                    user = candidate;
                    break;
                }
            }
        }

        // 2. SEGUNDO: Si no se encontró en memoria local, buscar en Firestore (si la cuota lo permite)
        if (!user && canMakeFirestoreRead()) {
            try {
                const firestoreCandidates = [];
                const qStaffUser = query(collection(db, COLLECTIONS.STAFF_USERS), where("username", "==", uTrim));
                const staffSnap = await getDocs(qStaffUser);
                staffSnap.forEach(d => firestoreCandidates.push({ id: d.id, ...d.data(), _coll: COLLECTIONS.STAFF_USERS }));

                if (firestoreCandidates.length === 0) {
                    const qPlayerUser = query(collection(db, COLLECTIONS.PLAYERS), where("username", "==", uTrim));
                    const playerSnap = await getDocs(qPlayerUser);
                    playerSnap.forEach(d => firestoreCandidates.push({ id: d.id, ...d.data(), _coll: COLLECTIONS.PLAYERS }));
                }

                for (const candidate of firestoreCandidates) {
                    const matchesUsername = candidate.username?.toLowerCase() === uTrim || candidate.email?.toLowerCase() === uTrim;
                    if (matchesUsername) {
                        const storedPinOrHash = candidate.pinHash || candidate.pin;
                        const isValid = await verifyPin(pTrim, storedPinOrHash);
                        if (isValid) {
                            user = candidate;
                            // Guardar en caché local para futuros inicios de sesión
                            if (candidate._coll === COLLECTIONS.PLAYERS && !this.clientUsers.some(c => c.id === candidate.id)) {
                                this.clientUsers.push(candidate);
                                localStorage.setItem('piu_registered_players_cache', JSON.stringify(this.clientUsers));
                            }
                            break;
                        }
                    }
                }
            } catch (err) {
                if (err?.code === 'resource-exhausted') markQuotaExhausted();
                console.warn("Búsqueda en Firestore falló:", err);
            }
        }

        if (!user) {
            throw new Error("Usuario/GamerTag o PIN incorrecto. Verifica tus credenciales o solicita registro.");
        }


        const isStaff = user.role === 'SUPERADMIN' || user.role === 'MANAGER';

        // 3. Autenticación y vinculación transparente en Firebase Auth (Modo Híbrido seguro con fallback determinista)
        let authUid = user.authUid || null;
        if (isFirebaseAvailable && auth) {
            const establishedUid = await this._establishFirebaseAuthSession(user, pTrim, {
                defaultDomain: isStaff ? 'piuhub.internal' : 'player.piuhub.internal',
                signOutFirst: true
            });

            // Si se obtuvo un authUid real, vincularlo al documento en Firestore sin cambiar su ID histórico
            if (establishedUid) {
                authUid = establishedUid;
                user.authUid = authUid;
                if (db && user.id) {
                    try {
                        const coll = isStaff ? COLLECTIONS.STAFF_USERS : COLLECTIONS.PLAYERS;
                        const updateData = { authUid: authUid };
                        if (!user.pinHash) {
                            updateData.pinHash = await hashPin(pTrim);
                        }
                        await setDoc(doc(db, coll, user.id), updateData, { merge: true });
                        console.log(`🔗 Perfil ${user.name} (${user.id}) vinculado transparentemente a Firebase Auth UID: ${authUid}`);
                    } catch (syncErr) {
                        console.warn("Advertencia vinculando authUid a Firestore:", syncErr);
                    }
                }
            }
        }

        // Sanitizar sesión para no almacenar PINs en plano
        const safeSessionUser = sanitizeUserSession(user);
        this.currentUser = safeSessionUser;
        localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(safeSessionUser));

        if (user.role === 'MANAGER' && user.businessId) {
            await tenantManager.selectLocal(user.businessId);
        }

        // Registrar auditoría
        try {
            const loginAction = isStaff ? AUDIT_ACTIONS.STAFF_LOGIN : AUDIT_ACTIONS.CLIENT_LOGIN;
            await auditLogger.logEvent({
                businessId: safeSessionUser.businessId || 'global',
                action: loginAction,
                actor: safeSessionUser,
                details: `Inicio de sesión exitoso como ${safeSessionUser.role}: ${safeSessionUser.name} (@${safeSessionUser.username || ''})`
            });
        } catch (e) {}

        this.syncRealtimeUsers();
        this.notify();
        return safeSessionUser;
    }

    async registerClient(clientData) {
        const cleanUsername = (clientData.username || clientData.name).trim().toLowerCase().replace(/\s+/g, '_');
        const cleanPin = (clientData.pin || '').trim();

        if (!clientData.name || !cleanPin) {
            throw new Error("El nombre de jugador y el PIN de acceso son obligatorios.");
        }

        if (cleanPin.length < 4) {
            throw new Error("El PIN de seguridad debe contener al menos 4 dígitos.");
        }

        // Verificar unicidad de username
        const localStaff = localStorage.getItem('piu_staff_users_cache');
        let cachedStaff = this.staffUsers.length > 0 ? this.staffUsers : DEFAULT_STAFF_USERS;
        if (localStaff) {
            try { cachedStaff = JSON.parse(localStaff); } catch(e) {}
        }
        const staffExists = cachedStaff.some(u => u.username?.toLowerCase() === cleanUsername);

        const localPlayers = localStorage.getItem('piu_registered_players_cache');
        let cachedPlayers = [];
        if (localPlayers) {
            try { cachedPlayers = JSON.parse(localPlayers); } catch(e) {}
        }
        const clientExists = cachedPlayers.some(u => u.username?.toLowerCase() === cleanUsername);

        if (staffExists || clientExists) {
            throw new Error(`El nombre de usuario o GamerTag "${cleanUsername}" ya está registrado. Por favor elige otro.`);
        }

        if (isFirebaseAvailable && db) {
            try {
                const staffRef = collection(db, COLLECTIONS.STAFF_USERS);
                const qStaff = query(staffRef, where('username', '==', cleanUsername));
                const staffSnapshot = await getDocs(qStaff);
                if (!staffSnapshot.empty) {
                    throw new Error(`El nombre de usuario o GamerTag "${cleanUsername}" ya está registrado. Por favor elige otro.`);
                }

                const playersRef = collection(db, COLLECTIONS.PLAYERS);
                const q = query(playersRef, where('username', '==', cleanUsername));
                const querySnapshot = await getDocs(q);
                if (!querySnapshot.empty) {
                    throw new Error(`El nombre de usuario o GamerTag "${cleanUsername}" ya está registrado. Por favor elige otro.`);
                }
            } catch (err) {
                console.warn("Validación de unicidad en Firestore:", err);
            }
        }

        const securePinHash = await hashPin(cleanPin);
        const newPlayerId = 'usr_player_' + Date.now();

        // Crear credencial en Firebase Auth si es auto-registro y no hay staff activo
        let authUid = null;
        if (isFirebaseAvailable && auth && !this.isStaff()) {
            authUid = await this._establishFirebaseAuthSession({
                id: newPlayerId,
                username: cleanUsername,
                name: clientData.name.trim(),
                email: clientData.email?.trim() || '',
                pinHash: securePinHash
            }, cleanPin, {
                defaultDomain: 'player.piuhub.internal',
                signOutFirst: false
            });
        }

        const newPlayer = {
            id: newPlayerId,
            authUid: authUid,
            username: cleanUsername,
            piuGameId: clientData.piuGameId?.trim() || '',
            pinHash: securePinHash,
            name: clientData.name.trim(),
            role: 'CLIENT',
            phone: clientData.phone?.trim() || '',
            email: clientData.email?.trim() || '',
            avatar: clientData.avatar || '🕺',
            skillLevel: clientData.skillLevel || 'Liga C',
            preferredMode: clientData.preferredMode || 'Single / Double',
            notes: clientData.notes?.trim() || 'Jugador registrado',
            loyaltyPoints: 0,
            loyaltyVisits: 0,
            loyaltyTier: 'Bronce',
            createdAt: new Date().toISOString()
        };

        // 1. Guardar en Firestore (tolerante a reglas pendientes)
        if (isFirebaseAvailable && db) {
            try {
                await setDoc(doc(db, COLLECTIONS.PLAYERS, newPlayer.id), newPlayer, { merge: true });
            } catch (e) {
                console.warn("Aviso de reglas Firestore: Guardado en local mientras se aplican las reglas en la consola.", e);
            }
        }

        // 2. Actualizar memoria y caché local limpia
        if (!this.clientUsers) this.clientUsers = [];
        this.clientUsers = this.clientUsers.filter(p => p.id !== newPlayer.id);
        this.clientUsers.push(newPlayer);
        localStorage.setItem('piu_registered_players_cache', JSON.stringify(this.clientUsers));

        const safeSession = sanitizeUserSession(newPlayer);

        // Si se auto-registró un cliente, activar su sesión
        if (!this.isStaff()) {
            this.currentUser = safeSession;
            localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(safeSession));
            this.notify();
        }

        return safeSession;
    }

    /**
     * Vinculación o migración asistida de un cliente a Firebase Auth
     */
    async linkClientToFirebaseAuth(clientId, email = null, rawPin = '1234') {
        if (!isFirebaseAvailable || !auth || !db) {
            throw new Error("Se requiere conexión activa con Firebase para vincular a Firebase Auth.");
        }

        const playerDocRef = doc(db, COLLECTIONS.PLAYERS, clientId);
        const playerSnap = await getDoc(playerDocRef);
        if (!playerSnap.exists()) {
            throw new Error("El cliente no fue encontrado en la base de datos.");
        }

        const playerData = playerSnap.data();
        const username = playerData.username || ('player_' + clientId.substr(-4));
        const fbEmail = email || playerData.email || `${username}@player.piuhub.internal`;
        const fbPassword = await hashPin(`${rawPin}_MAGI_PIU_SECURE_AUTH_PEPPER_2026_SALT`);

        let authUid = null;
        try {
            const cred = await createUserWithEmailAndPassword(auth, fbEmail, fbPassword);
            authUid = cred.user.uid;
        } catch (err) {
            if (err.code === 'auth/email-already-in-use') {
                try {
                    const cred = await signInWithEmailAndPassword(auth, fbEmail, fbPassword);
                    authUid = cred.user.uid;
                } catch (signInErr) {
                    throw new Error(`El correo ${fbEmail} ya está en uso en Firebase Auth con otra contraseña.`);
                }
            } else {
                throw new Error(`Error en Firebase Auth: ${err.message || err.code}`);
            }
        }

        if (!authUid) {
            throw new Error("No se pudo obtener el UID de Firebase Auth.");
        }

        const updatePayload = {
            authUid: authUid,
            email: fbEmail,
            isAuthMigrated: true,
            migratedAt: new Date().toISOString()
        };

        if (rawPin) {
            updatePayload.pinHash = await hashPin(rawPin);
        }

        await updateDoc(playerDocRef, updatePayload);

        // Actualizar caché en memoria
        const idx = this.clientUsers.findIndex(c => c.id === clientId);
        if (idx !== -1) {
            this.clientUsers[idx] = { ...this.clientUsers[idx], ...updatePayload };
            localStorage.setItem('piu_registered_players_cache', JSON.stringify(this.clientUsers));
        }

        return { success: true, authUid, email: fbEmail };
    }

    async updateClientProfile(clientId, updatedFields) {
        delete updatedFields.role;
        delete updatedFields.id;
        delete updatedFields.accounts;
        delete updatedFields.loyaltyPoints;

        if (updatedFields.pin) {
            updatedFields.pinHash = await hashPin(updatedFields.pin);
            delete updatedFields.pin;
        }

        if (isFirebaseAvailable && db) {
            try {
                await setDoc(doc(db, COLLECTIONS.PLAYERS, clientId), updatedFields, { merge: true });
            } catch (e) {
                handleAppError(e, { context: "Error actualizando perfil en Firestore", showToast: true, rethrow: true });
            }
        }

        let cachedPlayers = this.clientUsers;
        const index = cachedPlayers.findIndex(u => u.id === clientId);
        let updatedPlayer = null;
        if (index !== -1) {
            cachedPlayers[index] = { ...cachedPlayers[index], ...updatedFields };
            updatedPlayer = cachedPlayers[index];
            localStorage.setItem('piu_registered_players_cache', JSON.stringify(cachedPlayers));
        }

        if (this.currentUser && this.currentUser.id === clientId) {
            this.currentUser = sanitizeUserSession({ ...this.currentUser, ...updatedFields });
            localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(this.currentUser));
            if (!updatedPlayer) updatedPlayer = this.currentUser;
        }

        this.notify();
        return updatedPlayer;
    }

    async logout() {
        if (this.currentUser) {
            const isStaffUser = this.currentUser.role === 'SUPERADMIN' || this.currentUser.role === 'MANAGER';
            const logoutAction = isStaffUser ? AUDIT_ACTIONS.STAFF_LOGOUT : AUDIT_ACTIONS.CLIENT_LOGOUT;

            try {
                await auditLogger.logEvent({
                    businessId: this.currentUser.businessId || 'global',
                    action: logoutAction,
                    actor: this.currentUser,
                    details: `Cierre de sesión de ${this.currentUser.name} (${this.currentUser.role})`
                });
            } catch (e) {}
            try {
                await notificationManager.clearFcmToken(this.currentUser);
            } catch (e) {}
        }

        this.currentUser = null;
        localStorage.removeItem(AUTH_STORAGE_KEY);

        if (isFirebaseAvailable && auth) {
            try {
                await signOut(auth);
            } catch (e) {}
        }

        this.notify();
    }

    async createStaffManager(userData) {
        if (!this.isSuperAdmin()) {
            throw new Error("Solo un Superadministrador puede registrar nuevos encargados o administradores.");
        }

        const cleanUsername = userData.username.trim().toLowerCase().replace(/\s+/g, '_');
        const cleanPin = (userData.pin || '').trim();
        if (!cleanPin || cleanPin.length < 4) {
            throw new Error("El PIN de acceso debe tener al menos 4 dígitos.");
        }

        const pinHash = await hashPin(cleanPin);
        let staffAuthUid = null;

        if (isFirebaseAvailable && auth) {
            const fbEmail = userData.email?.trim() || `${cleanUsername}@piuhub.internal`;
            const fbPassword = await hashPin(`${cleanPin}_MAGI_PIU_SECURE_AUTH_PEPPER_2026_SALT`);
            try {
                const cred = await createUserWithEmailAndPassword(auth, fbEmail, fbPassword);
                staffAuthUid = cred.user.uid;
            } catch (createErr) {
                if (createErr.code === 'auth/email-already-in-use') {
                    try {
                        const cred = await signInWithEmailAndPassword(auth, fbEmail, fbPassword);
                        staffAuthUid = cred.user.uid;
                    } catch (e) {}
                }
            }
        }

        const newStaffId = staffAuthUid || `usr_staff_${Date.now()}`;

        const newStaff = {
            id: newStaffId,
            authUid: staffAuthUid,
            username: cleanUsername,
            pinHash,
            name: userData.name.trim(),
            role: userData.role || 'MANAGER',
            businessId: userData.businessId || null,
            email: userData.email?.trim() || `${cleanUsername}@piuhub.internal`,
            avatar: userData.avatar || '🕹️',
            createdAt: new Date().toISOString()
        };

        if (isFirebaseAvailable && db) {
            try {
                await setDoc(doc(db, COLLECTIONS.STAFF_USERS, newStaff.id), newStaff, { merge: true });
                await auditLogger.logEvent({
                    businessId: newStaff.businessId || 'global',
                    action: AUDIT_ACTIONS.STAFF_CREATED,
                    target: { type: 'STAFF_USER', id: newStaff.id, name: newStaff.name },
                    details: `Creado usuario staff con rol ${newStaff.role} (${newStaff.name}) por ${this.currentUser?.name || 'Superadmin'}`
                });
            } catch (e) {
                handleAppError(e, { context: "Error guardando usuario staff en Firestore", showToast: true, rethrow: true });
            }
        }

        this.staffUsers.push(newStaff);
        localStorage.setItem('piu_staff_users_cache', JSON.stringify(this.staffUsers));

        this.notify();
        return newStaff;
    }

    async updateStaffManager(userId, updatedFields) {
        if (!this.isSuperAdmin() && this.currentUser?.id !== userId) {
            throw new Error("No tienes autorización para modificar datos de este usuario.");
        }

        if (updatedFields.pin) {
            updatedFields.pinHash = await hashPin(updatedFields.pin);
            delete updatedFields.pin;
        }

        if (isFirebaseAvailable && db) {
            try {
                await setDoc(doc(db, COLLECTIONS.STAFF_USERS, userId), updatedFields, { merge: true });
                await auditLogger.logEvent({
                    businessId: updatedFields.businessId || this.currentUser?.businessId || 'global',
                    action: AUDIT_ACTIONS.STAFF_UPDATED,
                    target: { type: 'STAFF_USER', id: userId, name: updatedFields.name || 'Staff' },
                    details: `Actualizados datos de usuario staff ID: ${userId}`
                });
            } catch (e) {
                handleAppError(e, { context: "Error editando usuario staff en Firestore", showToast: true, rethrow: true });
            }
        }

        const index = this.staffUsers.findIndex(u => u.id === userId);
        if (index !== -1) {
            this.staffUsers[index] = { ...this.staffUsers[index], ...updatedFields };
        } else {
            this.staffUsers.push({ id: userId, ...updatedFields });
        }
        localStorage.setItem('piu_staff_users_cache', JSON.stringify(this.staffUsers));

        if (this.currentUser && (this.currentUser.id === userId || (this.currentUser.role === 'SUPERADMIN' && updatedFields.role === 'SUPERADMIN'))) {
            this.currentUser = sanitizeUserSession({ ...this.currentUser, ...updatedFields });
            localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(this.currentUser));
        }

        this.notify();
        return this.staffUsers.find(u => u.id === userId);
    }

    async deleteStaffManager(userId) {
        if (!this.isSuperAdmin()) {
            throw new Error("Solo un Superadministrador puede eliminar usuarios de personal.");
        }

        const deletedUser = this.staffUsers.find(u => u.id === userId);

        if (isFirebaseAvailable && db) {
            try {
                await deleteDoc(doc(db, COLLECTIONS.STAFF_USERS, userId));
                await auditLogger.logEvent({
                    businessId: deletedUser?.businessId || 'global',
                    action: AUDIT_ACTIONS.STAFF_DELETED,
                    target: { type: 'STAFF_USER', id: userId, name: deletedUser?.name || 'Staff' },
                    details: `Eliminado usuario staff ID: ${userId}`
                });
            } catch (e) {
                handleAppError(e, { context: "Error eliminando staff de Firestore", showToast: true, rethrow: true });
            }
        }

        this.staffUsers = this.staffUsers.filter(u => u.id !== userId);
        localStorage.setItem('piu_staff_users_cache', JSON.stringify(this.staffUsers));

        this.notify();
        return true;
    }

    saveSessionLocally(user) {
        if (!user) return;
        this.currentUser = sanitizeUserSession(user);
        try {
            localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(this.currentUser));
        } catch (e) {
            console.warn("Error guardando sesión local:", e);
        }
        this.notify();
    }

    subscribe(listener) {
        this.listeners.push(listener);
        return () => {
            this.listeners = this.listeners.filter(l => l !== listener);
        };
    }

    notify() {
        this.listeners.forEach(l => l(this.currentUser));
    }
}

export const authManager = new AuthManager();
