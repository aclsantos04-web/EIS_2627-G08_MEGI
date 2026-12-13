/* =========================================================
   fleet-api.js — TALKS TO THE VEHICLE ENDPOINTS
   Every vehicle page calls these functions instead of
   reading localStorage. Each one returns the "data" part of
   the server's reply, or throws an Error with the server's
   message, so the page can show it.
   ========================================================= */


/* ---------------------------------------------------------
   1. ONE REQUEST HELPER
   --------------------------------------------------------- */
async function fleetRequest(url, options = {}) {

    const response = await fetch(url, {
        credentials: "same-origin",          // send the login cookie
        ...options
    });

    let reply;
    try {
        reply = await response.json();
    } catch (error) {
        throw new Error("The server sent an unexpected reply.");
    }

    // Not logged in any more: back to the login page
    if (response.status === 401) {
        window.location.replace("login.html");
    }

    if (!response.ok || !reply.ok) {
        const error = new Error(reply.error || "Request failed.");
        error.status = response.status;     // e.g. 409 = plate already used
        throw error;
    }

    return reply.data;
}


/* ---------------------------------------------------------
   2. VEHICLES
   --------------------------------------------------------- */

// Vehicle types and their capacity limits
function fetchVehicleTypes() {
    return fleetRequest("api/vehicles.php?action=types");
}

// Courier: own vehicles | Staff: all vehicles (status filter)
function fetchVehicles(status) {
    const query = status ? "?status=" + encodeURIComponent(status) : "";
    return fleetRequest("api/vehicles.php" + query);
}

// Staff: decision history of one vehicle
function fetchVehicleHistory(vehicleId) {
    return fleetRequest(
        "api/vehicles.php?action=history&vehicle_id=" + encodeURIComponent(vehicleId)
    );
}

// Courier: register a vehicle. formData holds the fields and
// both files. The browser sets the multipart Content-Type itself.
function registerVehicle(formData) {
    return fleetRequest("api/vehicles.php", {
        method: "POST",
        body: formData
    });
}

// Staff: approve or disapprove
function decideVehicle(vehicleId, decision, justification, expectedStatus) {
    return fleetRequest("api/vehicles.php", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            vehicle_id: vehicleId,
            decision: decision,
            justification: justification,
            expected_status: expectedStatus
        })
    });
}

// Courier: upload a renewed insurance or inspection document
function uploadVehicleDocument(formData) {
    return fleetRequest("api/vehicle_documents.php", {
        method: "POST",
        body: formData
    });
}


/* ---------------------------------------------------------
   3. DOCUMENT ALERTS AND NOTIFICATIONS
   --------------------------------------------------------- */

// Staff: expired / expiring documents and renewals to review
function fetchDocumentAttention() {
    return fleetRequest("api/vehicle_documents.php?view=attention");
}

// Staff: validate or reject a renewed document
function reviewDocument(documentId, decision) {
    return fleetRequest("api/vehicle_documents.php", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ document_id: documentId, decision: decision })
    });
}

// Staff: ask the courier to upload a renewed document
function remindCourier(documentId) {
    return fleetRequest("api/alerts.php", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "remind", document_id: documentId })
    });
}

// The logged-in user's notifications: { alerts: [...], unread: N }
function fetchMyAlerts() {
    return fleetRequest("api/alerts.php");
}

// Marks all of the user's notifications as read
function markAllAlertsRead() {
    return fleetRequest("api/alerts.php", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "read_all" })
    });
}


/* ---------------------------------------------------------
   4. ROUTES (api/routes.php)
   --------------------------------------------------------- */

function routeAction(body) {
    return fleetRequest("api/routes.php", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
    });
}

// The courier's route that has not finished yet, or null
function fetchActiveRoute() {
    return fleetRequest("api/routes.php");
}

// Decline an order dispatch offered: it goes to the next nearest courier (WP3)
function declineOffer(orderId) {
    return routeAction({ action: "decline", order_id: orderId });
}

// The courier's orders on RTO hold from routes that already ended (WP4)
function fetchHeldOrders() {
    return fleetRequest("api/routes.php?view=on_hold");
}

// Accept an order dispatch offered (Available Orders). The vehicle is chosen when starting.
function acceptOrderRoute(orderId) {
    return routeAction({ action: "accept", order_id: orderId });
}

// Initiated -> In Progress with the chosen vehicle
function startRoute(routeId, vehicleId) {
    return routeAction({ action: "start", route_id: routeId, vehicle_id: vehicleId });
}

// The route's orders go back to Available Orders
function cancelRoute(routeId, returnConfirmed = false) {
    return routeAction({
        action: "cancel",
        route_id: routeId,
        return_confirmed: returnConfirmed
    });
}

// New stop order before the route starts (orderIds = every order, in order)
function reorderRouteStops(routeId, orderIds) {
    return routeAction({ action: "reorder", route_id: routeId, order_ids: orderIds });
}

// One order delivered, with its Proof of Delivery (api/pod.php — the only
// place where deliveries are saved). podType = "signature" or "photo";
// image = a PNG/JPG/WEBP Blob or File.
function deliverRouteOrder(orderId, podType, image) {
    const formData = new FormData();
    formData.append("order_id", orderId);
    formData.append("pod_type", podType);
    formData.append("proof_file", image, podType + (image.type === "image/png" ? ".png" : ".jpg"));

    return fleetRequest("api/pod.php", {
        method: "POST",
        body: formData
    });
}

// WP2: orders offered to the courier (pooling candidates) + the courier's vehicles
function fetchPoolData() {
    return fleetRequest("api/route_pool.php");
}

// WP2: one route with several orders (the server checks the capacity)
function buildPooledRoute(orderIds, vehicleId) {
    return fleetRequest("api/route_pool.php", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order_ids: orderIds, vehicle_id: vehicleId })
    });
}


/* ---------------------------------------------------------
   5. READING A VEHICLE'S DOCUMENTS
   The server sends, per document type, the one in force and
   a newer one waiting for Staff (if any).
   --------------------------------------------------------- */

// The date and file to show for one document:
// the one in force, or the submitted one if none is in force yet
// (a vehicle Staff have not reviewed).
function documentToShow(vehicle, docType) {
    const doc = vehicle.documents[docType];

    if (doc.expiry_date) {
        return { date: doc.expiry_date, file: doc.file_path, underReview: false };
    }
    return { date: doc.pending_expiry_date, file: doc.pending_file_path, underReview: true };
}

// The new date of a renewal still waiting for Staff (or null)
function renewalDate(vehicle, docType) {
    const doc = vehicle.documents[docType];
    return doc.expiry_date ? doc.pending_expiry_date : null;
}

// Text and colour for each approval status
const APPROVAL_BADGES = {
    pending:     { text: "Pending",     type: "warning" },
    approved:    { text: "Approved",    type: "success" },
    disapproved: { text: "Disapproved", type: "danger" }
};
