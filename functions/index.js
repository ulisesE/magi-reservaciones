const { onRequest } = require("firebase-functions/v2/https");
const { onDocumentCreated, onDocumentUpdated, onDocumentWritten } = require("firebase-functions/v2/firestore");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const admin = require("firebase-admin");

if (!admin.apps.length) {
    admin.initializeApp();
}

const db = admin.firestore();

// ============================================================================
// HELPERS DE NOTIFICACIONES PUSH (FCM) SEGMENTADAS POR NIVEL Y LOCAL
// ============================================================================

async function collectTokensForUserIds(collectionName, userIds = [], expectedRole = null) {
    const tokens = new Set();
    for (const uid of userIds) {
        if (!uid) continue;
        try {
            const snap = await db.collection(collectionName).doc(uid).get();
            if (!snap.exists) continue;
            const data = snap.data() || {};
            if (expectedRole && (data.role || "CLIENT") !== expectedRole) continue;
            if (Array.isArray(data.fcmTokens)) {
                data.fcmTokens.forEach((t) => { if (t) tokens.add(t); });
            }
            if (data.fcmToken) tokens.add(data.fcmToken);
        } catch (err) {
            console.warn(`Error leyendo tokens FCM de ${collectionName}/${uid}:`, err);
        }
    }
    return Array.from(tokens);
}

/**
 * Obtiene tokens FCM ÚNICAMENTE de los encargados/locatarios (MANAGER/STAFF) asignados a un businessId específico.
 */
async function collectManagersTokensForBusiness(businessId) {
    if (!businessId) return [];
    const tokens = new Set();
    try {
        const snap = await db.collection("piu_staff_users")
            .where("businessId", "==", businessId)
            .get();
        snap.forEach((docSnap) => {
            const data = docSnap.data() || {};
            const role = data.role || "";
            if (role !== "MANAGER" && role !== "STAFF") return;
            if (Array.isArray(data.fcmTokens)) {
                data.fcmTokens.forEach((t) => { if (t) tokens.add(t); });
            }
            if (data.fcmToken) tokens.add(data.fcmToken);
        });
    } catch (err) {
        console.warn("Error leyendo tokens de locatarios:", err);
    }
    return Array.from(tokens);
}

/**
 * Obtiene tokens FCM ÚNICAMENTE de usuarios con rol SUPERADMIN.
 */
async function collectSuperAdminTokens() {
    const tokens = new Set();
    try {
        const snap = await db.collection("piu_staff_users")
            .where("role", "==", "SUPERADMIN")
            .get();
        snap.forEach((docSnap) => {
            const data = docSnap.data() || {};
            if (Array.isArray(data.fcmTokens)) {
                data.fcmTokens.forEach((t) => { if (t) tokens.add(t); });
            }
            if (data.fcmToken) tokens.add(data.fcmToken);
        });
    } catch (err) {
        console.warn("Error leyendo tokens de superadmin:", err);
    }
    return Array.from(tokens);
}

async function sendFcmMulticast(tokens, { title, body, url = "/", tag = "revelvo-push", data = {} }) {
    if (!tokens || tokens.length === 0) return { sent: 0 };

    const stringData = {};
    for (const [k, v] of Object.entries({ url, tag, ...data })) {
        if (v !== undefined && v !== null) stringData[k] = String(v);
    }

    try {
        const response = await admin.messaging().sendEachForMulticast({
            tokens,
            notification: { title, body },
            webpush: {
                notification: {
                    title,
                    body,
                    icon: "/icons/icon-192.png",
                    badge: "/icons/favicon-64.png",
                    tag
                },
                fcmOptions: { link: url }
            },
            data: stringData
        });
        return { sent: response.successCount, failed: response.failureCount };
    } catch (err) {
        console.error("Error enviando FCM multicast:", err);
        return { sent: 0, error: err.message };
    }
}

// ============================================================================
// 1. METADATA OPENGRAPH POR LOCAL
// ============================================================================

exports.serveLocalMetadata = onRequest(async (req, res) => {
    const pathParts = req.path.split("/");
    const localId = pathParts[pathParts.length - 1] || req.query.local;

    let title = "SKY GAMES • RevelVO Play";
    let description = "Reserva tu sesión de Pump It Up en nuestros gabinetes profesionales. ¡Únete a la comunidad!";
    let imageUrl = "https://magi-suite.web.app/images/default-share.jpg";

    if (localId && localId.startsWith("biz_")) {
        try {
            const docSnap = await db.collection("piu_businesses").doc(localId).get();
            if (docSnap.exists) {
                const data = docSnap.data();
                title = `${data.name} • Reservaciones`;
                description = `Reserva tu gabinete en ${data.name}. Ubicación: ${data.address || data.city || "Ver ubicación"}. Horarios: ${data.openingTime || "11:00"} - ${data.closingTime || "22:00"}.`;
                if (data.logo) {
                    imageUrl = data.logo;
                } else if (data.imageUrl) {
                    imageUrl = data.imageUrl;
                }
            }
        } catch (err) {
            console.error("Error obteniendo metadatos del local:", err);
        }
    }

    const html = `<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${title}</title>
    <meta property="og:title" content="${title}">
    <meta property="og:description" content="${description}">
    <meta property="og:image" content="${imageUrl}">
    <meta property="og:type" content="website">
    <meta property="og:url" content="https://magi-suite.web.app/local/${localId}">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${title}">
    <meta name="twitter:description" content="${description}">
    <meta name="twitter:image" content="${imageUrl}">
    <script>
        window.location.href = "/?local=${localId}";
    </script>
</head>
<body style="background:#0a0a0f; color:#fff; font-family:sans-serif; display:flex; justify-content:center; align-items:center; height:100vh; margin:0;">
    <div style="text-align:center;">
        <h2>Cargando local...</h2>
        <p>Redirigiendo a la plataforma de reservaciones de SKY GAMES.</p>
    </div>
</body>
</html>`;

    res.status(200).send(html);
});

// ============================================================================
// 2. TRIGGERS FCM SEGMENTADOS POR NIVEL (CLIENT / MANAGER / SUPERADMIN)
// ============================================================================

exports.onReservationCreated = onDocumentCreated("piu_reservations/{reservationId}", async (event) => {
    const resData = event.data?.data();
    if (!resData || !resData.businessId) return;

    // 1. Nivel Locatario (solo encargados de ESTA sucursal)
    const managerTokens = await collectManagersTokensForBusiness(resData.businessId);
    if (managerTokens.length > 0) {
        await sendFcmMulticast(managerTokens, {
            title: "📥 Nueva Solicitud en Tu Sucursal",
            body: `${resData.clientName || "Jugador"} solicitó ${resData.machineName || "gabinete"} el ${resData.date} (${resData.startTime} - ${resData.endTime}).`,
            url: `/?local=${resData.businessId}&view=REQUESTS`,
            tag: `res-new-${event.params.reservationId}`,
            data: {
                type: "RESERVATION_CREATED",
                targetRole: "MANAGER",
                businessId: resData.businessId,
                reservationId: event.params.reservationId
            }
        });
    }

    // 2. Nivel Superadmin (alerta global de red)
    const superTokens = await collectSuperAdminTokens();
    if (superTokens.length > 0) {
        await sendFcmMulticast(superTokens, {
            title: "👑 [Superadmin] Nueva Solicitud en Red",
            body: `${resData.clientName || "Jugador"} en ${resData.businessName || resData.businessId} (${resData.date} • ${resData.startTime}).`,
            url: `/?view=SUPERADMIN`,
            tag: `super-res-new-${event.params.reservationId}`,
            data: {
                type: "RESERVATION_CREATED",
                targetRole: "SUPERADMIN",
                businessId: resData.businessId,
                reservationId: event.params.reservationId
            }
        });
    }
});

exports.onReservationUpdated = onDocumentUpdated("piu_reservations/{reservationId}", async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    if (!before || !after || before.status === after.status) return;

    const targetClientId = after.clientId || after.playerId;

    // 1. Nivel Cliente: notificar al jugador dueño de la reserva
    if (targetClientId) {
        const playerTokens = await collectTokensForUserIds("piu_players", [targetClientId], "CLIENT");
        if (playerTokens.length > 0) {
            let title = "📅 Actualización de tu Reserva";
            let body = `Tu reservación del ${after.date} (${after.startTime}) cambió a: ${after.status}.`;

            if (after.status === "CONFIRMED") {
                title = "✅ ¡Reservación Confirmada!";
                body = `Tu turno en ${after.businessName || "la sucursal"} el ${after.date} a las ${after.startTime} fue confirmado.`;
            } else if (after.status === "REJECTED") {
                title = "❌ Solicitud Rechazada";
                body = `Tu solicitud del ${after.date} (${after.startTime}) fue rechazada${after.rejectionReason ? `: ${after.rejectionReason}` : "."}`;
            } else if (after.status === "CANCELLED") {
                title = "⚠️ Reservación Cancelada";
                body = `Tu reservación del ${after.date} (${after.startTime}) ha sido cancelada.`;
            }

            await sendFcmMulticast(playerTokens, {
                title,
                body,
                url: `/?local=${after.businessId || ""}&view=MY_PROFILE`,
                tag: `res-status-${event.params.reservationId}`,
                data: {
                    type: "RESERVATION_STATUS",
                    targetRole: "CLIENT",
                    targetUserId: targetClientId,
                    businessId: after.businessId || "",
                    status: after.status,
                    reservationId: event.params.reservationId
                }
            });
        }
    }

    // 2. Nivel Locatario: si el cliente canceló, avisar al encargado de esa sucursal
    if (after.status === "CANCELLED" && after.businessId) {
        const managerTokens = await collectManagersTokensForBusiness(after.businessId);
        if (managerTokens.length > 0) {
            await sendFcmMulticast(managerTokens, {
                title: "❌ Turno Cancelado en Tu Sucursal",
                body: `La reserva de ${after.clientName || "un cliente"} del ${after.date} (${after.startTime}) fue cancelada.`,
                url: `/?local=${after.businessId}&view=DAY`,
                tag: `staff-res-cancel-${event.params.reservationId}`,
                data: {
                    type: "RESERVATION_CANCELLED",
                    targetRole: "MANAGER",
                    businessId: after.businessId,
                    reservationId: event.params.reservationId
                }
            });
        }
    }
});

exports.onChallengeWritten = onDocumentWritten("piu_challenges/{challengeId}", async (event) => {
    const before = event.data?.before?.data() || null;
    const after = event.data?.after?.data() || null;
    if (!after) return;

    const statusChanged = !before || before.status !== after.status;
    const turnChanged = before && before.turn !== after.turn;
    if (!statusChanged && !turnChanged) return;

    const challengerId = after.challenger?.id;
    const opponentId = after.opponent?.id;
    const dateStr = after.schedule?.date || after.date || "";
    const timeStr = after.schedule?.startTime || after.startTime || "";
    const localName = after.location?.businessName || after.location?.externalName || "la Sala";

    let targetIds = [];
    let title = "⚔️ Actualización de Reta PVP";
    let body = "Hay novedades en tu reto de Arena Versus.";

    // Retos PVP pertenecen exclusivamente al Nivel Cliente (los jugadores involucrados)
    if (!before && after.status === "PENDING") {
        targetIds = [opponentId];
        title = `⚔️ ¡Nuevo Reto de ${after.challenger?.name || "Rival"}!`;
        body = `Te desafiaron para el ${dateStr} a las ${timeStr} en ${localName}. ¡Entra a responder!`;
    } else if (after.status === "COUNTER_OFFERED") {
        const nextPlayerId = after.turn === challengerId ? challengerId : opponentId;
        const senderName = nextPlayerId === challengerId ? (after.opponent?.name || "Tu rival") : (after.challenger?.name || "Tu rival");
        targetIds = [nextPlayerId];
        title = `🔄 Contrapropuesta de ${senderName}`;
        body = `Propuso nuevo horario: ${dateStr} a las ${timeStr} en ${localName}.`;
    } else if (after.status === "ACCEPTED") {
        targetIds = [challengerId, opponentId];
        title = "🟢 ¡Reto Aceptado!";
        body = `Duelo confirmado para el ${dateStr} a las ${timeStr} en ${localName}. ¡Prepárate!`;
    } else if (after.status === "REJECTED") {
        targetIds = [challengerId];
        title = "❌ Reto Declinado";
        body = `${after.opponent?.name || "Tu rival"} no pudo aceptar el reto del ${dateStr}.`;
    } else {
        return;
    }

    for (const uid of targetIds) {
        if (!uid) continue;
        const tokens = await collectTokensForUserIds("piu_players", [uid], "CLIENT");
        if (tokens.length === 0) continue;
        await sendFcmMulticast(tokens, {
            title,
            body,
            url: `/?view=VERSUS&challenge=${event.params.challengeId}`,
            tag: `challenge-${event.params.challengeId}`,
            data: {
                type: "CHALLENGE_UPDATE",
                targetRole: "CLIENT",
                targetUserId: uid,
                challengeId: event.params.challengeId,
                status: after.status
            }
        });
    }
});

// ============================================================================
// 3. RECORDATORIOS AUTOMÁTICOS (CRON CADA 15 MINUTOS - NIVEL CLIENTE)
// ============================================================================

exports.sendReservationReminders = onSchedule("every 15 minutes", async () => {
    const now = new Date();
    const mxNow = new Date(now.getTime() - 6 * 60 * 60 * 1000);
    const todayKey = mxNow.toISOString().slice(0, 10);
    const currentMinutes = mxNow.getUTCHours() * 60 + mxNow.getUTCMinutes();

    try {
        const snap = await db.collection("piu_reservations")
            .where("date", "==", todayKey)
            .where("status", "==", "CONFIRMED")
            .get();

        for (const docSnap of snap.docs) {
            const res = docSnap.data();
            const targetClientId = res.clientId || res.playerId;
            if (res.reminderSent || !targetClientId || !res.startTime) continue;

            const [hh, mm] = String(res.startTime).split(":").map(Number);
            if (Number.isNaN(hh) || Number.isNaN(mm)) continue;
            const startMinutes = hh * 60 + mm;
            const diff = startMinutes - currentMinutes;

            if (diff >= 15 && diff <= 45) {
                const tokens = await collectTokensForUserIds("piu_players", [targetClientId], "CLIENT");
                if (tokens.length > 0) {
                    await sendFcmMulticast(tokens, {
                        title: "⏰ ¡Tu turno inicia pronto!",
                        body: `Tu sesión de Pump It Up en ${res.businessName || "la sala"} es hoy a las ${res.startTime} (en ~${diff} min).`,
                        url: `/?local=${res.businessId || ""}&view=MY_PROFILE`,
                        tag: `reminder-${docSnap.id}`,
                        data: {
                            type: "RESERVATION_REMINDER",
                            targetRole: "CLIENT",
                            targetUserId: targetClientId,
                            businessId: res.businessId || "",
                            reservationId: docSnap.id
                        }
                    });
                }
                await docSnap.ref.update({
                    reminderSent: true,
                    reminderSentAt: new Date().toISOString()
                });
            }
        }
    } catch (err) {
        console.error("Error en sendReservationReminders:", err);
    }
});

// ============================================================================
// 4. PASARELA DE PAGOS / ANTICIPOS Y WEBHOOK DE CONCILIACIÓN AUTOMÁTICA
// ============================================================================

exports.createPaymentLink = onRequest({ cors: true }, async (req, res) => {
    if (req.method !== "POST") {
        res.status(405).json({ error: "Method not allowed" });
        return;
    }

    try {
        const {
            businessId,
            playerId = null,
            playerName = "Cliente",
            purpose = "DEPOSIT", // 'DEPOSIT' | 'ACCOUNT_SETTLEMENT'
            reservationId = null,
            amount,
            description = "Pago RevelVO Play"
        } = req.body || {};

        const numericAmount = Number(amount);
        if (!businessId || !Number.isFinite(numericAmount) || numericAmount <= 0) {
            res.status(400).json({ error: "businessId y amount (> 0) son obligatorios." });
            return;
        }

        const bizSnap = await db.collection("piu_businesses").doc(businessId).get();
        const business = bizSnap.exists ? bizSnap.data() : {};

        const intentId = `pay_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const referenceCode = `RV-${intentId.slice(-6).toUpperCase()}`;

        let checkoutUrl = business.paymentLinkUrl || null;
        const mpToken = business.mercadoPagoAccessToken || process.env.MERCADOPAGO_ACCESS_TOKEN;

        if (mpToken) {
            try {
                const mpResp = await fetch("https://api.mercadopago.com/checkout/preferences", {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "Authorization": `Bearer ${mpToken}`
                    },
                    body: JSON.stringify({
                        items: [{
                            title: description,
                            quantity: 1,
                            currency_id: business.currency || "MXN",
                            unit_price: numericAmount
                        }],
                        external_reference: intentId,
                        metadata: { intentId, businessId, playerId, purpose, reservationId }
                    })
                });
                if (mpResp.ok) {
                    const mpData = await mpResp.json();
                    checkoutUrl = mpData.init_point || mpData.sandbox_init_point || checkoutUrl;
                }
            } catch (mpErr) {
                console.warn("Error creando preferencia Mercado Pago:", mpErr);
            }
        }

        const intentDoc = {
            id: intentId,
            referenceCode,
            businessId,
            playerId,
            playerName,
            purpose,
            reservationId,
            amount: numericAmount,
            currency: business.currency || "MXN",
            description,
            checkoutUrl,
            status: "PENDING",
            createdAt: new Date().toISOString()
        };

        await db.collection("piu_payment_intents").doc(intentId).set(intentDoc);
        res.status(200).json(intentDoc);
    } catch (err) {
        console.error("Error en createPaymentLink:", err);
        res.status(500).json({ error: err.message });
    }
});

exports.paymentWebhook = onRequest({ cors: true }, async (req, res) => {
    try {
        const body = req.body || {};
        const intentId = body.external_reference || body.intentId || req.query.intentId;
        const status = (body.status || body.action || "approved").toLowerCase();

        if (!intentId) {
            res.status(400).json({ error: "Falta external_reference / intentId" });
            return;
        }

        if (!status.includes("approved") && !status.includes("paid") && !status.includes("succeeded")) {
            res.status(200).json({ ignored: true, status });
            return;
        }

        const intentRef = db.collection("piu_payment_intents").doc(intentId);
        const result = await db.runTransaction(async (tx) => {
            const intentSnap = await tx.get(intentRef);
            if (!intentSnap.exists) {
                throw new Error("Intent de pago no encontrado");
            }
            const intent = intentSnap.data();
            if (intent.status === "PAID") {
                return { alreadyProcessed: true, intentId, intent };
            }

            const nowIso = new Date().toISOString();
            tx.update(intentRef, { status: "PAID", paidAt: nowIso, webhookPayload: body });

            if (intent.purpose === "DEPOSIT" && intent.reservationId) {
                const resRef = db.collection("piu_reservations").doc(intent.reservationId);
                const resSnap = await tx.get(resRef);
                if (resSnap.exists) {
                    const bizSnap = await tx.get(db.collection("piu_businesses").doc(intent.businessId));
                    const autoConfirm = bizSnap.exists && bizSnap.data().autoConfirmOnDeposit === true;
                    const updatePayload = {
                        depositPaid: true,
                        depositPaidAmount: intent.amount,
                        paymentRef: intent.referenceCode,
                        updatedAt: nowIso
                    };
                    if (autoConfirm && resSnap.data().status === "PENDING") {
                        updatePayload.status = "CONFIRMED";
                    }
                    tx.update(resRef, updatePayload);
                }
            } else if (intent.purpose === "ACCOUNT_SETTLEMENT" && intent.playerId) {
                const accountDocId = `${intent.businessId}_${intent.playerId}`;
                const accountRef = db.collection("piu_player_accounts").doc(accountDocId);
                const accountSnap = await tx.get(accountRef);
                const currentDebt = accountSnap.exists ? (Number(accountSnap.data().netDebt) || 0) : 0;
                const newDebt = Math.max(0, currentDebt - Number(intent.amount));

                const abonoId = `pay_webhook_${intentId}`;
                tx.set(db.collection("piu_consumptions").doc(abonoId), {
                    id: abonoId,
                    businessId: intent.businessId,
                    playerId: intent.playerId,
                    playerName: intent.playerName || "Cliente",
                    type: "ABONO",
                    itemType: "otro",
                    concept: `Pago en línea (${intent.referenceCode})`,
                    totalAmount: Number(intent.amount),
                    paymentStatus: "PAID",
                    paymentMethod: "ONLINE",
                    status: "ACTIVE",
                    createdAt: nowIso
                }, { merge: true });

                tx.set(accountRef, {
                    businessId: intent.businessId,
                    playerId: intent.playerId,
                    netDebt: newDebt,
                    updatedAt: nowIso
                }, { merge: true });
            }

            return { processed: true, intentId, intent };
        });

        // Notificar al Locatario de ESA sucursal cuando se acredita un pago en línea
        if (result.processed && result.intent?.businessId) {
            const managerTokens = await collectManagersTokensForBusiness(result.intent.businessId);
            if (managerTokens.length > 0) {
                await sendFcmMulticast(managerTokens, {
                    title: "💳 Pago en Línea Acreditado",
                    body: `${result.intent.playerName || "Cliente"} pagó $${result.intent.amount} (${result.intent.referenceCode}).`,
                    url: `/?local=${result.intent.businessId}&view=ACCOUNTS`,
                    tag: `pay-ok-${intentId}`,
                    data: {
                        type: "PAYMENT_RECEIVED",
                        targetRole: "MANAGER",
                        businessId: result.intent.businessId,
                        intentId
                    }
                });
            }
        }

        res.status(200).json({ ok: true, intentId: result.intentId, alreadyProcessed: !!result.alreadyProcessed });
    } catch (err) {
        console.error("Error en paymentWebhook:", err);
        res.status(500).json({ error: err.message });
    }
});
