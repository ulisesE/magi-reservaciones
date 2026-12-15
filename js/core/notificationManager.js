import { app, isFirebaseAvailable, db, COLLECTIONS, collection, doc, setDoc, arrayUnion, arrayRemove, query, where, onSnapshot, canMakeFirestoreRead, markQuotaExhausted } from '../firebaseConfig.js';
import { toast } from '../components/toast.js';
import { updateManager } from './updateManager.js';

class NotificationManager {
    constructor() {
        this.swRegistration = null;
        this.isInitialized = false;
        this.realtimeUnsubscribers = [];
        this.knownChallengeIds = new Set();
        this.knownReservationIds = new Set();
        this.hasInitializedSnapshot = false;
        this.activeSessionContext = null;
    }

    /**
     * Inicializa el Service Worker y valida compatibilidad en el navegador.
     */
    async init() {
        if (!this.isSupported()) {
            console.log("ℹ️ Las notificaciones del navegador o Service Workers no son soportados en este entorno.");
            return false;
        }

        try {
            this.swRegistration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
            console.log("🔔 Service Worker PWA & Notificaciones registrado con éxito. Scope:", this.swRegistration.scope);
            this.isInitialized = true;

            // Vincular con el gestor de actualizaciones
            updateManager.bindServiceWorker(this.swRegistration);

            // Escuchar cambios de controlador
            navigator.serviceWorker.addEventListener('controllerchange', () => {
                console.log("🔔 Nuevo Service Worker tomó el control de la página.");
            });

            return true;
        } catch (err) {
            console.warn("No se pudo registrar el Service Worker de notificaciones:", err);
            return false;
        }
    }

    /**
     * Verifica si el navegador soporta Notificaciones y Service Workers.
     */
    isSupported() {
        return typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator;
    }

    /**
     * Retorna el estado actual de los permisos ('default', 'granted', 'denied').
     */
    getPermissionStatus() {
        if (!this.isSupported()) return 'unsupported';
        return Notification.permission;
    }

    /**
     * Solicita permiso al usuario para mostrar notificaciones flotantes en su dispositivo.
     */
    async requestPermission() {
        if (!this.isSupported()) {
            toast.warning("Tu navegador no soporta notificaciones de escritorio.");
            return false;
        }

        try {
            const permission = await Notification.requestPermission();
            if (permission === 'granted') {
                toast.success("🔔 ¡Notificaciones activadas! Recibirás alertas de retas y reservaciones.");
                // Enviar notificación de bienvenida
                await this.sendNotification({
                    title: '🎮 RevelVO Play',
                    body: '¡Notificaciones activadas con éxito! Te avisaremos cuando recibas retos o tus reservas sean confirmadas.',
                    tag: 'welcome-notification'
                });
                return true;
            } else if (permission === 'denied') {
                toast.error("Permiso de notificaciones denegado en el navegador.");
                return false;
            }
            return false;
        } catch (e) {
            console.warn("Error solicitando permisos:", e);
            return false;
        }
    }

    /**
     * MÉTODO GENÉRICO PRINCIPAL
     * Envía una petición al Service Worker intermediario para desplegar cualquier tipo de notificación.
     */
    async sendNotification({
        title = 'RevelVO Play',
        body = '',
        icon = '/icons/icon-192.png',
        badge = '/icons/favicon-64.png',
        tag = `piu-${Date.now()}`,
        url = '/',
        data = {},
        vibrate = [200, 100, 200, 100, 200],
        actions = [],
        silent = false,
        requireInteraction = false
    } = {}) {
        if (this.getPermissionStatus() !== 'granted') {
            console.log(`[NotificationManager] Notificación suprimida (permiso: ${this.getPermissionStatus()}): ${title}`);
            return false;
        }

        const payload = {
            type: 'SHOW_NOTIFICATION',
            title,
            body,
            icon,
            badge,
            tag,
            url,
            data,
            vibrate,
            actions,
            silent,
            requireInteraction
        };

        // 1. Vía Service Worker postMessage (Intermediario Activo)
        if (navigator.serviceWorker && navigator.serviceWorker.controller) {
            navigator.serviceWorker.controller.postMessage(payload);
            return true;
        }

        // 2. Vía Service Worker Registration directo
        if (this.swRegistration && this.swRegistration.showNotification) {
            try {
                await this.swRegistration.showNotification(title, {
                    body,
                    icon,
                    badge,
                    tag,
                    data: { url, ...data },
                    vibrate,
                    actions
                });
                return true;
            } catch (e) {
                console.warn("Error en swRegistration.showNotification, intentando fallback:", e);
            }
        }

        // 3. Fallback a Notification API tradicional
        try {
            const notif = new Notification(title, {
                body,
                icon,
                tag,
                data: { url, ...data }
            });
            notif.onclick = () => {
                window.focus();
                if (url && url !== '/') {
                    window.location.href = url;
                }
                notif.close();
            };
            return true;
        } catch (err) {
            console.warn("Error mostrando notificación nativa:", err);
            return false;
        }
    }

    // =========================================================================
    // HELPERS CONVENIENTES PARA MÓDULOS DE LA APLICACIÓN
    // =========================================================================

    /**
     * Alerta de Reto PVP Recibido
     */
    async notifyChallengeReceived({ challengerName, league = 'Liga C', date, startTime, businessName, challengeId }) {
        return this.sendNotification({
            title: `⚔️ ¡Nuevo Reto de ${challengerName}!`,
            body: `@${challengerName} (${league}) te ha desafiado a una reta para el ${date} a las ${startTime} en ${businessName || 'la Sala'}. ¡Entra a responder!`,
            tag: `challenge-received-${challengeId}`,
            url: `/?view=VERSUS&challenge=${challengeId}`,
            requireInteraction: true
        });
    }

    /**
     * Alerta de Reto Aceptado
     */
    async notifyChallengeAccepted({ opponentName, date, startTime, businessName, challengeId }) {
        return this.sendNotification({
            title: `🟢 ¡Reto Aceptado con ${opponentName}!`,
            body: `El encuentro ha sido confirmado para el ${date} a las ${startTime} en ${businessName}. La reservación ya está agendada.`,
            tag: `challenge-accepted-${challengeId}`,
            url: `/?view=VERSUS&challenge=${challengeId}`
        });
    }

    /**
     * Alerta de Estado de Reservación (Aprobada / Modificada)
     */
    async notifyBookingStatus({ status, date, startTime, machineName, businessName, reservationId }) {
        const isApproved = status === 'CONFIRMED';
        const isCancelled = status === 'CANCELLED';
        const isRejected = status === 'REJECTED';

        let title = '🎟️ Actualización de Reservación';
        if (isApproved) title = '✔️ ¡Reservación Aprobada!';
        if (isCancelled) title = '❌ Reservación Cancelada';
        if (isRejected) title = '⚠️ Reservación No Aprobada';

        const body = `Tu turno para ${machineName || 'la máquina'} el ${date} (${startTime}) en ${businessName || 'la sucursal'} se encuentra ${status}.`;

        return this.sendNotification({
            title,
            body,
            tag: `booking-status-${reservationId}`,
            url: `/?view=MY_PROFILE&res=${reservationId}`
        });
    }

    /**
     * Alerta Genérica Personalizada
     */
    async notifyCustom({ title, body, url = '/', tag = `custom-${Date.now()}` }) {
        return this.sendNotification({ title, body, url, tag });
    }

    /**
     * Escuchador reactivo en tiempo real para disparar notificaciones segmentadas por ROL:
     * 1. JUGADORES (CLIENT): Retos propios, contrapropuestas y estado de sus reservaciones.
     * 2. ENCARGADOS/LOCATARIOS (MANAGER/STAFF): Nuevas solicitudes y cancelaciones de SU sucursal.
     * 3. SUPERADMINISTRADOR (SUPERADMIN): Alertas globales de la red y registros de auditoría.
     */
    setupRealtimeListeners(currentUser) {
        // Limpiar escuchadores anteriores
        this.realtimeUnsubscribers.forEach(unsub => unsub());
        this.realtimeUnsubscribers = [];

        this.activeSessionContext = currentUser
            ? { id: currentUser.id, role: currentUser.role || 'CLIENT', businessId: currentUser.businessId || null }
            : null;

        if (!currentUser || !canMakeFirestoreRead()) return;

        const role = currentUser.role || 'CLIENT';
        const isClient = role === 'CLIENT';
        const isStaff = role === 'MANAGER' || role === 'STAFF';
        const isSuperAdmin = role === 'SUPERADMIN';
        const userBizId = currentUser.businessId;

        try {
            // =========================================================================
            // A. NOTIFICACIONES PARA JUGADORES (CLIENT)
            // =========================================================================
            if (isClient && currentUser.id) {
                // 1. Retos donde soy el retado (opponent)
                const qIncomingChallenges = query(
                    collection(db, COLLECTIONS.CHALLENGES),
                    where("opponent.id", "==", currentUser.id)
                );

                const unsubIncoming = onSnapshot(qIncomingChallenges, (snapshot) => {
                    snapshot.docChanges().forEach((change) => {
                        const chal = { id: change.doc.id, ...change.doc.data() };
                        
                        if (change.type === 'added') {
                            if (this.hasInitializedSnapshot && !this.knownChallengeIds.has(chal.id)) {
                                if (chal.status === 'PENDING' && chal.turn === currentUser.id) {
                                    this.notifyChallengeReceived({
                                        challengerName: chal.challenger.name,
                                        league: chal.challenger.league,
                                        date: chal.schedule.date,
                                        startTime: chal.schedule.startTime,
                                        businessName: chal.location.businessName || chal.location.externalName,
                                        challengeId: chal.id
                                    });
                                }
                            }
                            this.knownChallengeIds.add(chal.id);
                        } else if (change.type === 'modified') {
                            if (chal.status === 'COUNTER_OFFERED' && chal.turn === currentUser.id) {
                                this.sendNotification({
                                    title: `🔄 Contrapropuesta de ${chal.challenger.name}`,
                                    body: `Ha propuesto un nuevo horario: ${chal.schedule.date} a las ${chal.schedule.startTime} en ${chal.location.businessName || chal.location.externalName}.`,
                                    tag: `challenge-counter-${chal.id}`,
                                    url: `/?view=VERSUS&challenge=${chal.id}`
                                });
                            }
                        }
                    });
                }, (err) => {
                    console.warn("ℹ️ Escuchador de retos entrantes:", err.message);
                });
                this.realtimeUnsubscribers.push(unsubIncoming);

                // 2. Retos donde soy el retador (challenger) y el rival aceptó o contrapropuso
                const qOutgoingChallenges = query(
                    collection(db, COLLECTIONS.CHALLENGES),
                    where("challenger.id", "==", currentUser.id)
                );

                const unsubOutgoing = onSnapshot(qOutgoingChallenges, (snapshot) => {
                    snapshot.docChanges().forEach((change) => {
                        const chal = { id: change.doc.id, ...change.doc.data() };
                        if (change.type === 'modified' && this.hasInitializedSnapshot) {
                            if (chal.status === 'ACCEPTED') {
                                this.notifyChallengeAccepted({
                                    opponentName: chal.opponent.name,
                                    date: chal.schedule.date,
                                    startTime: chal.schedule.startTime,
                                    businessName: chal.location.businessName || chal.location.externalName,
                                    challengeId: chal.id
                                });
                            } else if (chal.status === 'COUNTER_OFFERED' && chal.turn === currentUser.id) {
                                this.sendNotification({
                                    title: `🔄 Contrapropuesta de ${chal.opponent.name}`,
                                    body: `Ha propuesto un nuevo horario: ${chal.schedule.date} a las ${chal.schedule.startTime} en ${chal.location.businessName || chal.location.externalName}.`,
                                    tag: `challenge-counter-${chal.id}`,
                                    url: `/?view=VERSUS&challenge=${chal.id}`
                                });
                            } else if (chal.status === 'REJECTED') {
                                this.sendNotification({
                                    title: `❌ Reto Declinado`,
                                    body: `${chal.opponent.name} no pudo aceptar el reto para el ${chal.schedule.date}.`,
                                    tag: `challenge-rejected-${chal.id}`,
                                    url: `/?view=VERSUS`
                                });
                            }
                        }
                    });
                }, (err) => {
                    console.warn("ℹ️ Escuchador de retos salientes:", err.message);
                });
                this.realtimeUnsubscribers.push(unsubOutgoing);

                // 3. Reservaciones propias del cliente
                const qReservations = query(
                    collection(db, COLLECTIONS.RESERVATIONS),
                    where("clientId", "==", currentUser.id)
                );

                const unsubReservations = onSnapshot(qReservations, (snapshot) => {
                    snapshot.docChanges().forEach((change) => {
                        const res = { id: change.doc.id, ...change.doc.data() };
                        if (change.type === 'added') {
                            this.knownReservationIds.add(res.id);
                        } else if (change.type === 'modified') {
                            if (this.hasInitializedSnapshot) {
                                this.notifyBookingStatus({
                                    status: res.status,
                                    date: res.date,
                                    startTime: res.startTime,
                                    machineName: res.machineName,
                                    businessName: res.businessName,
                                    reservationId: res.id
                                });
                            }
                        }
                    });
                }, (err) => {
                    console.warn("ℹ️ Escuchador de reservaciones cliente:", err.message);
                });
                this.realtimeUnsubscribers.push(unsubReservations);
            }

            // =========================================================================
            // B. NOTIFICACIONES PARA ENCARGADOS / LOCATARIOS (MANAGER / STAFF)
            // =========================================================================
            if (isStaff && userBizId) {
                // Escuchar únicamente nuevas solicitudes PENDING en SU sucursal (evita descargar miles de reservas históricas)
                const qStaffReservations = query(
                    collection(db, COLLECTIONS.RESERVATIONS),
                    where("businessId", "==", userBizId),
                    where("status", "==", "PENDING")
                );

                const unsubStaffRes = onSnapshot(qStaffReservations, (snapshot) => {
                    snapshot.docChanges().forEach((change) => {
                        const res = { id: change.doc.id, ...change.doc.data() };
                        
                        if (change.type === 'added') {
                            if (this.hasInitializedSnapshot && !this.knownReservationIds.has(res.id)) {
                                if (res.status === 'PENDING') {
                                    this.sendNotification({
                                        title: `📥 Nueva Solicitud en Tu Sucursal`,
                                        body: `${res.clientName || 'Un jugador'} solicitó ${res.machineName || 'una máquina'} para el ${res.date} a las ${res.startTime}.`,
                                        tag: `staff-new-booking-${res.id}`,
                                        url: `/?view=REQUESTS`
                                    });
                                }
                            }
                            this.knownReservationIds.add(res.id);
                        } else if (change.type === 'modified' && this.hasInitializedSnapshot) {
                            if (res.status === 'CANCELLED') {
                                this.sendNotification({
                                    title: `❌ Turno Cancelado en Tu Sucursal`,
                                    body: `La reserva de ${res.clientName} del ${res.date} (${res.startTime}) fue cancelada.`,
                                    tag: `staff-cancelled-${res.id}`,
                                    url: `/?view=DAY`
                                });
                            }
                        }
                    });
                }, (err) => {
                    console.warn("ℹ️ Escuchador de reservaciones staff:", err.message);
                });
                this.realtimeUnsubscribers.push(unsubStaffRes);
            }

            // =========================================================================
            // C. NOTIFICACIONES PARA SUPERADMINISTRADORES (SUPERADMIN)
            // =========================================================================
            if (isSuperAdmin) {
                // Escuchar nuevas solicitudes pendientes globales en cualquier sucursal
                const qSuperRes = query(
                    collection(db, COLLECTIONS.RESERVATIONS),
                    where("status", "==", "PENDING")
                );

                const unsubSuperRes = onSnapshot(qSuperRes, (snapshot) => {
                    snapshot.docChanges().forEach((change) => {
                        const res = { id: change.doc.id, ...change.doc.data() };
                        if (change.type === 'added') {
                            if (this.hasInitializedSnapshot && !this.knownReservationIds.has(res.id)) {
                                this.sendNotification({
                                    title: `👑 [Superadmin] Nueva Solicitud en Red`,
                                    body: `${res.clientName || 'Jugador'} en ${res.businessName || 'Local'} (${res.date} • ${res.startTime}).`,
                                    tag: `super-booking-${res.id}`,
                                    url: `/?view=SUPERADMIN`
                                });
                            }
                            this.knownReservationIds.add(res.id);
                        }
                    });
                }, (err) => {
                    console.warn("ℹ️ Escuchador de reservaciones superadmin:", err.message);
                });
                this.realtimeUnsubscribers.push(unsubSuperRes);
            }

            // Marcar snapshot inicial después de 3 segundos para evitar disparar alertas de registros antiguos
            setTimeout(() => {
                this.hasInitializedSnapshot = true;
            }, 3000);

        } catch (err) {
            console.warn("Error configurando escuchadores en tiempo real de notificaciones:", err);
        }
    }

    /**
     * Registra el token FCM Web Push del dispositivo en el documento del usuario en Firestore.
     * Permite recibir notificaciones Push reales aunque la pestaña o app esté cerrada.
     */
    async registerFcmToken(user, vapidKey = null) {
        if (!user || !user.id || !this.isSupported()) return null;
        if (this.getPermissionStatus() !== 'granted') {
            const granted = await this.requestPermission();
            if (!granted) return null;
        }
        if (!isFirebaseAvailable || !app || !db) return null;

        try {
            const { getMessaging, getToken, onMessage, isSupported } = await import(
                'https://www.gstatic.com/firebasejs/12.17.1/firebase-messaging.js'
            );
            const supported = await isSupported();
            if (!supported) {
                console.log('[FCM] Firebase Messaging no soportado en este navegador.');
                return null;
            }

            const messaging = getMessaging(app);
            const resolvedVapid = vapidKey || this.getVapidKey();
            const tokenOptions = { serviceWorkerRegistration: this.swRegistration || undefined };
            if (resolvedVapid) {
                tokenOptions.vapidKey = resolvedVapid;
            }

            const token = await getToken(messaging, tokenOptions);
            if (token) {
                localStorage.setItem('piu_fcm_token_v1', token);
                const isStaff = user.role === 'SUPERADMIN' || user.role === 'MANAGER';
                const targetColl = isStaff ? COLLECTIONS.STAFF_USERS : COLLECTIONS.PLAYERS;
                await setDoc(doc(db, targetColl, user.id), {
                    fcmTokens: arrayUnion(token),
                    fcmUpdatedAt: new Date().toISOString()
                }, { merge: true });

                onMessage(messaging, (payload) => {
                    const data = payload?.data || {};
                    if (!this.shouldDeliverToCurrentSession(data)) {
                        return;
                    }
                    const notif = payload?.notification || {};
                    this.sendNotification({
                        title: notif.title || 'RevelVO Play',
                        body: notif.body || 'Nueva notificación',
                        url: data.url || '/',
                        data
                    });
                });

                console.log('🔔 [FCM] Token Web Push registrado en Firestore.');
                return token;
            }
        } catch (err) {
            console.warn('[FCM] No se pudo obtener/registrar el token FCM (verifica VAPID key si aplica):', err?.message || err);
        }
        return null;
    }

    /**
     * Verifica que una notificación FCM entrante corresponda al nivel (rol), usuario y sucursal activos.
     */
    shouldDeliverToCurrentSession(data = {}) {
        const ctx = this.activeSessionContext;
        if (!ctx) return false;

        if (data.targetRole && data.targetRole !== ctx.role) {
            return false;
        }
        if (data.targetUserId && data.targetUserId !== ctx.id) {
            return false;
        }
        if (ctx.role === 'MANAGER' && data.businessId && ctx.businessId && data.businessId !== ctx.businessId) {
            return false;
        }
        return true;
    }

    /**
     * Desvincula el token FCM del dispositivo al cerrar sesión para evitar fugas entre cuentas/roles.
     */
    async clearFcmToken(user) {
        const token = this.getSavedFcmToken();
        this.activeSessionContext = null;
        if (!token || !user?.id || !isFirebaseAvailable || !db) return;

        try {
            const isStaff = user.role === 'SUPERADMIN' || user.role === 'MANAGER';
            const targetColl = isStaff ? COLLECTIONS.STAFF_USERS : COLLECTIONS.PLAYERS;
            await setDoc(doc(db, targetColl, user.id), {
                fcmTokens: arrayRemove(token)
            }, { merge: true });
        } catch (e) {
            console.warn('[FCM] No se pudo desvincular token al cerrar sesión:', e?.message || e);
        }
    }

    setVapidKey(key) {
        try {
            if (key) localStorage.setItem('piu_fcm_vapid_key', String(key).trim());
            else localStorage.removeItem('piu_fcm_vapid_key');
        } catch (e) {}
    }

    getVapidKey() {
        try {
            return localStorage.getItem('piu_fcm_vapid_key') || null;
        } catch (e) {
            return null;
        }
    }

    getSavedFcmToken() {
        try {
            return localStorage.getItem('piu_fcm_token_v1') || null;
        } catch (e) {
            return null;
        }
    }
}

export const notificationManager = new NotificationManager();
