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
   4. READING A VEHICLE'S DOCUMENTS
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
