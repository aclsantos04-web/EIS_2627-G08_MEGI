/* =========================================================
   staff_alerts.js — STAFF → DOCUMENT ALERTS
   Everything comes from the server (fleet-api.js):
   - documents in force that expired or expire within 3 days
     -> "Notify" the courier, or "Disapprove" the vehicle
   - renewed documents uploaded by couriers
     -> open the real file, then "Validate" or "Reject"
   ========================================================= */

document.addEventListener("DOMContentLoaded", function () {
    const tableBody = document.getElementById("alertsTableBody");
    const feedback = document.getElementById("staffFeedback");
    const documentAlertsBox = document.getElementById("documentAlerts");
    const documentAlertList = document.getElementById("documentAlertList");

    const docDialog = document.getElementById("docDialog");
    const docDialogDetails = document.getElementById("docDialogDetails");
    const docDialogName = document.getElementById("docDialogName");
    const docDialogFile = document.getElementById("docDialogFile");
    const docDialogLink = document.getElementById("docDialogLink");
    const btnCloseDoc = document.getElementById("btnCloseDoc");
    const btnCloseDocTop = document.getElementById("btnCloseDocTop");
    const btnValidateDoc = document.getElementById("btnValidateDoc");
    const btnRejectDoc = document.getElementById("btnRejectDoc");

    let renewalBeingReviewed = null;
    let feedbackTimer = null;
    let busy = false;

    if (tableBody === null) {
        return;
    }

    const DOCUMENT_NAMES = {
        insurance: "Insurance Policy",
        inspection: "Inspection Certificate"
    };


    /* ---------- Small helpers ---------- */

    function showFeedback(text, isWarning) {
        feedback.textContent = text;
        feedback.className = "alert staff-feedback " + (isWarning ? "alert-danger" : "alert-success");
        feedback.hidden = false;
        clearTimeout(feedbackTimer);
        feedbackTimer = setTimeout(function () {
            feedback.hidden = true;
        }, 6000);
    }

    function createCell(content) {
        const cell = document.createElement("td");
        if (typeof content === "string") {
            cell.textContent = content;
        } else {
            cell.append(content);
        }
        return cell;
    }

    function createBadge(type, text) {
        const badge = document.createElement("span");
        badge.className = "badge badge-" + type;
        badge.textContent = text;
        return badge;
    }

    function createButton(text, className, onClick) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "btn btn-small " + className;
        button.textContent = text;
        button.addEventListener("click", onClick);
        return button;
    }

    function createPlateCell(item) {
        const cell = document.createElement("td");
        const plate = document.createElement("strong");
        plate.textContent = item.license_plate;
        const model = document.createElement("span");
        model.className = "vehicle-model";
        model.textContent = item.model;
        cell.append(plate, model);
        return cell;
    }

    function showTableMessage(text) {
        tableBody.replaceChildren();
        const row = document.createElement("tr");
        const cell = createCell(text);
        cell.colSpan = 6;
        cell.className = "empty-table-msg";
        row.append(cell);
        tableBody.append(row);
    }


    /* ---------- Load and draw ---------- */

    async function loadAlerts() {
        let attention;
        try {
            attention = await fetchDocumentAttention();   // fleet-api.js
        } catch (error) {
            showTableMessage("Could not load document alerts: " + error.message);
            return;
        }

        renderTopWarningBanner(attention.expiring);
        renderTable(attention.expiring, attention.renewals);
    }

    // Yellow box: one line per expired or expiring document
    function renderTopWarningBanner(expiring) {
        documentAlertList.replaceChildren();

        expiring.forEach(function (doc) {
            const item = document.createElement("li");
            const docLabel = doc.doc_type === "insurance" ? "Insurance" : "Inspection";
            const who = doc.license_plate + " (" + doc.courier_name + ")";

            if (doc.state === "expired") {
                item.className = "text-danger";
                item.textContent = docLabel + " for " + who + " expired on " +
                    formatDate(doc.expiry_date) + ". Notify the courier or disapprove the vehicle.";
            } else {
                item.textContent = docLabel + " for " + who + " " +
                    getDocumentState(doc.expiry_date).label.toLowerCase() +
                    " (" + formatDate(doc.expiry_date) + ").";
            }
            documentAlertList.appendChild(item);
        });

        documentAlertsBox.hidden = documentAlertList.children.length === 0;
    }

    function renderTable(expiring, renewals) {
        tableBody.replaceChildren();

        if (expiring.length === 0 && renewals.length === 0) {
            showTableMessage("All documents are valid. There are no pending alerts.");
            return;
        }

        // Expired first, then expiring (the server already sorts by date)
        expiring.forEach(function (doc) {
            const documentName = DOCUMENT_NAMES[doc.doc_type];
            const state = getDocumentState(doc.expiry_date);   // vehicles.js

            const date = document.createElement("span");
            date.textContent = formatDate(doc.expiry_date);
            if (doc.state === "expired") {
                date.className = "text-danger";
            }

            const actions = document.createElement("div");
            actions.className = "approval-actions";

            actions.append(createButton("Notify", "btn-outline", function () {
                notifyCourier(doc, documentName);
            }));

            if (doc.state === "expired") {
                actions.append(createButton("Disapprove", "btn-danger", function () {
                    disapproveVehicle(doc, documentName);
                }));
            }

            const row = document.createElement("tr");
            row.append(
                createPlateCell(doc),
                createCell(doc.courier_name),
                createCell(documentName),
                createCell(date),
                createCell(createBadge(state.type, state.label)),
                createCell(actions)
            );
            tableBody.append(row);
        });

        // New uploads waiting for review
        renewals.forEach(function (doc) {
            const documentName = DOCUMENT_NAMES[doc.doc_type];

            const date = document.createElement("span");
            date.textContent = formatDate(doc.expiry_date) + " (new)";

            const actions = document.createElement("div");
            actions.className = "approval-actions";
            actions.append(createButton("Review", "btn-primary", function () {
                openReviewDialog(doc, documentName);
            }));

            const row = document.createElement("tr");
            row.append(
                createPlateCell(doc),
                createCell(doc.courier_name),
                createCell(documentName),
                createCell(date),
                createCell(createBadge("info", "New upload")),
                createCell(actions)
            );
            tableBody.append(row);
        });
    }


    /* ---------- Actions on expiring documents ---------- */

    async function notifyCourier(doc, documentName) {
        try {
            await remindCourier(doc.document_id);         // fleet-api.js
            showFeedback("Reminder sent to " + doc.courier_name + " to upload a renewed " +
                documentName.toLowerCase() + " for " + doc.license_plate + ".", false);
        } catch (error) {
            showFeedback(error.message, true);
        }
    }

    async function disapproveVehicle(doc, documentName) {
        if (!confirm("Disapprove " + doc.license_plate + "? It cannot be used until a valid " +
                documentName.toLowerCase() + " is approved.")) {
            return;
        }

        try {
            // Same request as Vehicle Approvals, so the decision is
            // recorded in that vehicle's history and the courier is told
            await decideVehicle(                          // fleet-api.js
                doc.vehicle_id,
                "disapproved",
                documentName + " expired on " + formatDate(doc.expiry_date) +
                    " (disapproved from Document Alerts).",
                "approved"
            );
            showFeedback(doc.license_plate + " has been disapproved. " + doc.courier_name + " has been notified.", true);
            loadAlerts();
        } catch (error) {
            showFeedback(error.message, true);
        }
    }


    /* ---------- Reviewing a renewed document ---------- */

    function openReviewDialog(doc, documentName) {
        renewalBeingReviewed = doc;

        const current = doc.current_expiry_date ? formatDate(doc.current_expiry_date) : "none";
        docDialogDetails.textContent =
            "Vehicle: " + doc.license_plate + " (" + doc.model + ") · Courier: " + doc.courier_name +
            " · Current expiry: " + current + " · New expiry: " + formatDate(doc.expiry_date);
        docDialogName.textContent = documentName + " — uploaded by " + doc.courier_name;
        docDialogFile.textContent = "Uploaded " + doc.uploaded_at.slice(0, 16).replace(" ", " at ");
        docDialogLink.href = doc.file_path;

        btnValidateDoc.disabled = false;
        btnRejectDoc.disabled = false;
        docDialog.showModal();
    }

    async function decideRenewal(decision) {
        if (renewalBeingReviewed === null || busy) {
            return;
        }

        const doc = renewalBeingReviewed;
        const name = DOCUMENT_NAMES[doc.doc_type].toLowerCase();

        busy = true;
        btnValidateDoc.disabled = true;
        btnRejectDoc.disabled = true;

        try {
            await reviewDocument(doc.document_id, decision);   // fleet-api.js

            if (decision === "validated") {
                showFeedback("New " + name + " for " + doc.license_plate + " has been validated.", false);
            } else {
                showFeedback("Uploaded " + name + " for " + doc.license_plate +
                    " was rejected, so the previous expiry date still counts. " +
                    doc.courier_name + " has been asked to re-upload.", true);
            }
        } catch (error) {
            showFeedback(error.message, true);
        } finally {
            busy = false;
            renewalBeingReviewed = null;
            docDialog.close();
            loadAlerts();
        }
    }

    btnValidateDoc.addEventListener("click", function () {
        decideRenewal("validated");
    });

    btnRejectDoc.addEventListener("click", function () {
        decideRenewal("rejected");
    });

    btnCloseDoc.addEventListener("click", function () {
        docDialog.close();
    });

    btnCloseDocTop.addEventListener("click", function () {
        docDialog.close();
    });

    loadAlerts();
});
