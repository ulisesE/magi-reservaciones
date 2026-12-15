// js/firebaseConfig.js
// Firebase SDKs v12.17.1 (Modular via CDN)
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.17.1/firebase-app.js";
import { getAnalytics, logEvent as _logEvent, setUserProperties } from "https://www.gstatic.com/firebasejs/12.17.1/firebase-analytics.js";
import { 
    getAuth, 
    signInAnonymously, 
    signInWithEmailAndPassword, 
    createUserWithEmailAndPassword, 
    signOut, 
    onAuthStateChanged 
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";
import { 
    initializeFirestore,
    persistentLocalCache,
    persistentMultipleTabManager,
    getFirestore, 
    collection, 
    addDoc, 
    doc, 
    updateDoc, 
    deleteDoc, 
    onSnapshot as _onSnapshot, 
    query, 
    where, 
    getDocs as _getDocs, 
    setDoc, 
    getDoc as _getDoc,
    runTransaction,
    writeBatch,
    serverTimestamp,
    increment,
    orderBy,
    limit,
    startAfter,
    disableNetwork,
    enableNetwork,
    arrayUnion,
    arrayRemove
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

// Configuración de Firebase
const firebaseConfig = {
    apiKey: "AIzaSyBT7YHE7n0QhX59zFO2Vh-rmNbWHlMJ70M",
    authDomain: "test-89a00.firebaseapp.com",
    projectId: "test-89a00",
    storageBucket: "test-89a00.firebasestorage.app",
    messagingSenderId: "739684870971",
    appId: "1:739684870971:web:d952fd16787fd5fef3251e",
    measurementId: "G-VFKW95L3SG"
};

// Inicializar instancia de Firebase
let app = null;
let db = null;
let auth = null;
let analytics = null;
let isFirebaseAvailable = false;

try {
    app = initializeApp(firebaseConfig);
    try {
        db = initializeFirestore(app, {
            localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
        });
        console.log("💾 Firestore con caché persistente local (IndexedDB) activado");
    } catch (cacheErr) {
        db = getFirestore(app);
        console.warn("⚠️ Fallback a Firestore sin caché persistente:", cacheErr?.message || cacheErr);
    }
    auth = getAuth(app);
    try {
        analytics = getAnalytics(app);
        console.log("📈 Firebase Analytics inicializado");
    } catch (analyticsError) {
        console.warn("⚠️ No se pudo inicializar Firebase Analytics:", analyticsError);
    }
    isFirebaseAvailable = true;
    console.log("⚡ Firebase y Auth conectados exitosamente al proyecto: test-89a00");
    if (isQuotaExhausted() && db) {
        disableNetwork(db).catch(() => {});
        console.warn("🛡️ [QUOTA_SHIELD] Cuota agotada detectada previamente. Red de Firestore desconectada al inicio para evitar errores 429.");
    }
} catch (error) {
    console.warn("⚠️ No se pudo inicializar Firebase, operando en modo LocalStorage:", error);
}

/**
 * ============================================================================
 * CATÁLOGOS AISLADOS (BUCKET VIRTUAL / NAMESPACE):
 * Para proteger y NO tocar las colecciones existentes del usuario ('booking', 'settings', 'users'),
 * todos los catálogos y datos de esta app residen en colecciones dedicadas con prefijo 'piu_':
 * ============================================================================
 * 1. piu_businesses      -> Catálogo de Negocios y Sucursales independientes (Multi-Tenant)
 * 2. piu_staff_users     -> Catálogo de Usuarios del Sistema (Superadmin y Encargados asignados por local)
 * 3. piu_machines        -> Catálogo de Maquinitas Pump It Up (Gabinetes LX/TX/FX, versiones, sensores)
 * 4. piu_reservations    -> Catálogo de Reservaciones y Solicitudes de Horarios
 * 5. piu_operating_rules -> Catálogo de Horarios de Apertura y Reglas Operativas
 * 6. piu_game_versions   -> Catálogo de Versiones del Juego (Phoenix, XX, Prime 2, etc.)
 * 7. piu_players         -> Catálogo / Directorio de Jugadores y Gamertags
 * 8. piu_audit_logs      -> Catálogo de Auditoría de Acciones de Encargados
 */
export const FIRESTORE_PREFIX = "piu";

export const COLLECTIONS = {
    BUSINESSES: `${FIRESTORE_PREFIX}_businesses`,
    STAFF_USERS: `${FIRESTORE_PREFIX}_staff_users`,
    MACHINES: `${FIRESTORE_PREFIX}_machines`,
    RESERVATIONS: `${FIRESTORE_PREFIX}_reservations`,
    OPERATING_RULES: `${FIRESTORE_PREFIX}_operating_rules`,
    GAME_VERSIONS: `${FIRESTORE_PREFIX}_game_versions`,
    PLAYERS: `${FIRESTORE_PREFIX}_players`,
    CABINET_MODELS: `${FIRESTORE_PREFIX}_cabinet_models`,
    MACHINE_FEATURES: `${FIRESTORE_PREFIX}_machine_features`,
    AUDIT_LOGS: `${FIRESTORE_PREFIX}_audit_logs`,
    LOYALTY_REWARDS: `${FIRESTORE_PREFIX}_loyalty_rewards`,
    REDEMPTIONS: `${FIRESTORE_PREFIX}_redemptions`,
    PLAYER_ACCOUNTS: `${FIRESTORE_PREFIX}_player_accounts`,
    CONSUMPTIONS: `${FIRESTORE_PREFIX}_consumptions`,
    PRODUCTS: `${FIRESTORE_PREFIX}_products`,
    REWARDS: `${FIRESTORE_PREFIX}_rewards`,
    MACHINE_SCHEDULES: `${FIRESTORE_PREFIX}_machine_schedules`,
    CHALLENGES: `${FIRESTORE_PREFIX}_challenges`,
    TOURNAMENTS: `${FIRESTORE_PREFIX}_tournaments`,
    PAYMENT_INTENTS: `${FIRESTORE_PREFIX}_payment_intents`
};

export function isOnline() {
    return typeof navigator !== 'undefined' ? navigator.onLine : true;
}

// ============================================================================
// ESCUDO DE PROTECCIÓN CONTRA CUOTA AGOTADA (429 / RESOURCE EXHAUSTED)
// ============================================================================
const QUOTA_STORAGE_KEY = 'piu_quota_exhausted_date_v1';

export function isQuotaExhausted() {
    try {
        const storedDate = localStorage.getItem(QUOTA_STORAGE_KEY);
        if (!storedDate) return false;
        const todayStr = new Date().toISOString().slice(0, 10);
        if (storedDate === todayStr) {
            return true;
        } else {
            // Nuevo día: restablecer el flag de cuota
            localStorage.removeItem(QUOTA_STORAGE_KEY);
            return false;
        }
    } catch (e) {
        return false;
    }
}

export function markQuotaExhausted() {
    try {
        const todayStr = new Date().toISOString().slice(0, 10);
        localStorage.setItem(QUOTA_STORAGE_KEY, todayStr);
        if (db) {
            disableNetwork(db).catch(() => {});
        }
        console.warn("🛡️ [QUOTA_SHIELD] Cuota diaria de Firestore alcanzada. Desconectando red de Firestore (disableNetwork) para evitar errores 429 y operar 100% en memoria/LocalStorage.");
    } catch (e) {}
}

export function resetQuotaShield() {
    try {
        localStorage.removeItem(QUOTA_STORAGE_KEY);
        if (db) {
            enableNetwork(db).catch(() => {});
        }
        console.log("🔄 [QUOTA_SHIELD] Cuota restablecida manualmente y red de Firestore reconectada.");
    } catch (e) {}
}

if (typeof window !== 'undefined') {
    window.markQuotaExhausted = markQuotaExhausted;
    window.resetQuotaShield = resetQuotaShield;
}

export function canMakeFirestoreRead() {
    return isFirebaseAvailable && db && !isQuotaExhausted() && isOnline();
}

// =========================================================================
// MONITOR DE LECTURAS DE FIRESTORE EN TIEMPO REAL (ZERO-LEAK AUDITOR)
// =========================================================================
let totalSessionReads = 0;
const readListeners = new Set();

export function onReadCountChange(fn) {
    if (typeof fn === 'function') readListeners.add(fn);
}

export function getTotalSessionReads() {
    return totalSessionReads;
}

function notifyReadCount() {
    readListeners.forEach(fn => {
        try { fn(totalSessionReads); } catch (e) {}
    });
}

export async function getDocs(q) {
    if (!canMakeFirestoreRead()) {
        throw new Error("QUOTA_EXHAUSTED_OR_OFFLINE");
    }
    const snap = await _getDocs(q);
    const count = snap.size || 0;
    totalSessionReads += count;
    notifyReadCount();
    const collName = q?.id || q?._query?.path?.segments?.join('/') || 'consulta';
    console.log(`%c📊 [FIRESTORE MONITOR] getDocs (${collName}): ${count} documentos leídos | Total en esta sesión: ${totalSessionReads}`, "color:#00ff88; font-weight:bold;");
    return snap;
}

export function onSnapshot(q, onNext, onError) {
    let isFirstSnapshot = true;
    return _onSnapshot(q, (snapshot) => {
        if (isFirstSnapshot) {
            const count = snapshot.size || 0;
            totalSessionReads += count;
            notifyReadCount();
            console.log(`%c📡 [FIRESTORE MONITOR] onSnapshot (carga inicial): ${count} documentos | Total en esta sesión: ${totalSessionReads}`, "color:#00ddff; font-weight:bold;");
            isFirstSnapshot = false;
        } else {
            const changesCount = snapshot.docChanges().length;
            if (changesCount > 0) {
                totalSessionReads += changesCount;
                notifyReadCount();
                console.log(`%c📡 [FIRESTORE MONITOR] onSnapshot (cambios reactivos): ${changesCount} documentos | Total en esta sesión: ${totalSessionReads}`, "color:#FFB800; font-weight:bold;");
            }
        }
        if (onNext) onNext(snapshot);
    }, (err) => {
        if (err?.code === 'resource-exhausted') {
            markQuotaExhausted();
        }
        if (onError) onError(err);
    });
}

export async function getDoc(docRef) {
    if (!canMakeFirestoreRead()) {
        throw new Error("QUOTA_EXHAUSTED_OR_OFFLINE");
    }
    const snap = await _getDoc(docRef);
    totalSessionReads += (snap.exists() ? 1 : 1);
    notifyReadCount();
    console.log(`%c📄 [FIRESTORE MONITOR] getDoc: 1 documento (${snap.id}) | Total en esta sesión: ${totalSessionReads}`, "color:#C3D91E; font-weight:bold;");
    return snap;
}

if (typeof window !== 'undefined') {
    window.__getFirestoreReads = () => totalSessionReads;
    window.__resetFirestoreReads = () => { totalSessionReads = 0; notifyReadCount(); };
}

export function trackEvent(eventName, params = {}) {
    if (!analytics) return;
    try {
        _logEvent(analytics, eventName, params);
    } catch (e) {}
}

export { 
    app, 
    db, 
    auth,
    analytics,
    setUserProperties,
    isFirebaseAvailable,
    signInAnonymously,
    signInWithEmailAndPassword,
    createUserWithEmailAndPassword,
    signOut,
    onAuthStateChanged,
    collection, 
    addDoc, 
    doc, 
    updateDoc, 
    deleteDoc, 
    query, 
    where, 
    setDoc, 
    runTransaction,
    writeBatch,
    serverTimestamp,
    increment,
    orderBy,
    limit,
    startAfter,
    arrayUnion,
    arrayRemove
};
