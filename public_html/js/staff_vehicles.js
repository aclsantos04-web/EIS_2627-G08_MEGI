/* =========================================================
   staff_vehicles.js — STAFF → VEHICLE APPROVALS
   - Vehicles, documents and history come from the server (fleet-api.js)
   - Visual expiry badges on every date in the table
   - Certificate verification: "View" opens the real uploaded file
   - Justification required; every decision is kept in the history
   ========================================================= */

document.addEventListener("DOMContentLoaded", function () {
    const tableBody = document.getElementById("vehicleTableBody");
    const vehicleSearch = document.getElementById("vehicleSearch");
    const statusFilter = document.getElementById("statusFilter");

    const pendingCount = document.getElementById("pendingCount");
    const approvedCount = document.getElementById("approvedCount");
    const rejectedCount = document.getElementById("rejectedCount");

    const vehicleDialog = document.getElementById("vehicleDialog");
    const dialogTitle = document.getElementById("dialogTitle");
    const dialogSubTitle = document.getElementById("dialogSubTitle");
    const dialogPlate = document.getElementById("dialogPlate");
    const dialogCourier = document.getElementById("dialogCourier");
    const dialogTypeModel = document.getElementById("dialogTypeModel");
    const dialogCapacity = document.getElementById("dialogCapacity");
    const dialogStatus = document.getElementById("dialogStatus");

    const insFileName = document.getElementById("insFileName");
    const insExpiryBadge = document.getElementById("insExpiryBadge");
    const insExpiryText = document.getElementById("insExpiryText");
    const insVerifiedStatus = document.getElementById("insVerifiedStatus");
    const btnViewInsurance = document.getElementById("btnViewInsurance");

    const inspFileName = document.getElementById("inspFileName");
    const inspExpiryBadge = document.getElementById("inspExpiryBadge");
    const inspExpiryText = document.getElementById("inspExpiryText");
    const inspVerifiedStatus = document.getElementById("inspVerifiedStatus");
    const btnViewInspection = document.getElementById("btnViewInspection");

    const certPreviewBox = document.getElementById("certPreviewBox");

    const decisionHistory = document.getElementById("decisionHistory");
    const historyList = document.getElementById("historyList");
    const decisionMessage = document.getElementById("decisionMessage");
    const decisionReason = document.getElementById("decisionReason");
    const decisionError = document.getElementById("decisionError");

    const dialogApprove = document.getElementById("dialogApprove");
    const dialogReject = document.getElementById("dialogReject");
    const closeDialog = document.getElementById("closeDialog");
    const closeDialogButton = document.getElementById("closeDialogButton");

    let vehicles = [];
    let selectedVehicle = null;
    let verifiedInsurance = false;
    let verifiedInspection = false;
    let saving = false;

    if (!tableBody) return;


    /* ---------- Loading ---------- */

    // All vehicles are loaded once; search and the status filter
    // then work on this list without asking the server again.
    async function loadVehicles() {
        try {
            vehicles = await fetchVehicles("all");        // fleet-api.js
            renderTable();
        } catch (error) {
            showTableMessage("Could not load vehicles: " + error.message);
        }
    }

    function showTableMessage(text) {
        tableBody.replaceChildren();
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 7;
        cell.className = "empty-table-msg";
        cell.textContent = text;
        row.appendChild(cell);
        tableBody.appendChild(row);
    }


    /* ---------- Table ---------- */

    function updateStatistics() {
        let pending = 0, approved = 0, disapproved = 0;
        vehicles.forEach(function (v) {
            if (v.approval_status === "pending") pending++;
            else if (v.approval_status === "approved") approved++;
            else if (v.approval_status === "disapproved") disapproved++;
        });
        pendingCount.textContent = pending;
        approvedCount.textContent = approved;
        rejectedCount.textContent = disapproved;
    }

    function createDateCell(vehicle, docType) {
        const shown = documentToShow(vehicle, docType);  // fleet-api.js
        const cell = document.createElement("td");

        if (!shown.date) {
            cell.textContent = "—";
            return cell;
        }

        const state = getDocumentState(shown.date);      // vehicles.js
        const wrapper = document.createElement("div");
        wrapper.className = "date-with-badge";

        const date = document.createElement("span");
        date.textContent = formatDate(shown.date);

        const badge = document.createElement("span");
        badge.className = "badge badge-" + state.type;
        badge.textContent = state.label;

        wrapper.append(date, badge);
        cell.append(wrapper);
        return cell;
    }

    function createStatusBadge(status) {
        const info = APPROVAL_BADGES[status];             // fleet-api.js
        const badge = document.createElement("span");
        badge.className = "badge badge-" + info.type;
        badge.textContent = info.text;
        return badge;
    }

    function renderTable() {
        updateStatistics();

        const searchVal = vehicleSearch.value.toLowerCase().trim();
        const filterVal = statusFilter.value;

        const filtered = vehicles.filter(function (v) {
            const text = (v.license_plate + " " + v.model + " " + v.courier_name + " " + v.type_name).toLowerCase();
            const statusMatch = filterVal === "all" || v.approval_status === filterVal;
            return text.includes(searchVal) && statusMatch;
        });

        tableBody.replaceChildren();

        if (filtered.length === 0) {
            showTableMessage("No vehicles match the current filter.");
            return;
        }

        filtered.forEach(function (vehicle) {
            const row = document.createElement("tr");

            // Plate + Model
            const plateCell = document.createElement("td");
            const plate = document.createElement("strong");
            plate.textContent = vehicle.license_plate;
            const model = document.createElement("span");
            model.className = "vehicle-model";
            model.textContent = vehicle.model;
            plateCell.append(plate, model);

            const courierCell = document.createElement("td");
            courierCell.textContent = vehicle.courier_name;

            const typeCell = document.createElement("td");
            typeCell.textContent = vehicle.type_name;

            const statusCell = document.createElement("td");
            statusCell.appendChild(createStatusBadge(vehicle.approval_status));

            // Actions: one button opens the review pop-up
            const actionCell = document.createElement("td");
            const actionsDiv = document.createElement("div");
            actionsDiv.className = "approval-actions";

            const isPending = vehicle.approval_status === "pending";
            const viewBtn = document.createElement("button");
            viewBtn.type = "button";
            viewBtn.className = isPending ? "btn btn-small btn-outline" : "btn btn-small btn-secondary";
            viewBtn.textContent = isPending ? "Verify & Decide" : "Review";
            viewBtn.addEventListener("click", function () {
                openVehicleDialog(vehicle);
            });
            actionsDiv.appendChild(viewBtn);
            actionCell.appendChild(actionsDiv);

            row.append(
                plateCell,
                courierCell,
                typeCell,
                createDateCell(vehicle, "insurance"),
                createDateCell(vehicle, "inspection"),
                statusCell,
                actionCell
            );
            tableBody.appendChild(row);
        });
    }


    /* ---------- Review pop-up ---------- */

    function showDocument(docType, fileLabel, badge, dateText) {
        const shown = documentToShow(selectedVehicle, docType);

        if (!shown.date) {
            fileLabel.textContent = "No document";
            dateText.textContent = "—";
            badge.className = "badge badge-danger";
            badge.textContent = "Missing";
            return;
        }

        const state = getDocumentState(shown.date);
        fileLabel.textContent = shown.underReview ? "Submitted, waiting for review" : "Document in force";
        dateText.textContent = formatDate(shown.date);
        badge.className = "badge badge-" + state.type;
        badge.textContent = state.label;
    }

    function openVehicleDialog(vehicle) {
        selectedVehicle = vehicle;

        // Documents of an approved vehicle were already checked
        verifiedInsurance = vehicle.approval_status === "approved";
        verifiedInspection = vehicle.approval_status === "approved";

        dialogPlate.textContent = vehicle.license_plate;
        dialogSubTitle.textContent = "Vehicle " + vehicle.license_plate + " · Owned by " + vehicle.courier_name;
        dialogCourier.textContent = vehicle.courier_name;
        dialogTypeModel.textContent = vehicle.type_name + " — " + vehicle.model;
        dialogCapacity.textContent = vehicle.max_weight_kg + " kg / " + vehicle.max_vol_m3 + " m³";

        showDocument("insurance", insFileName, insExpiryBadge, insExpiryText);
        showDocument("inspection", inspFileName, inspExpiryBadge, inspExpiryText);

        certPreviewBox.hidden = true;                     // real files open in a new tab
        decisionReason.value = "";
        decisionReason.classList.remove("invalid");
        decisionError.textContent = "";

        updateVerificationBadges();
        renderDecisionHistory();
        vehicleDialog.showModal();
    }

    function updateVerificationBadges() {
        insVerifiedStatus.textContent = verifiedInsurance ? "✓ Verified" : "Pending check";
        insVerifiedStatus.className = verifiedInsurance ? "cert-verified-tag" : "cert-unverified-tag";

        inspVerifiedStatus.textContent = verifiedInspection ? "✓ Verified" : "Pending check";
        inspVerifiedStatus.className = verifiedInspection ? "cert-verified-tag" : "cert-unverified-tag";

        updateDialogState();
    }

    // Opens the uploaded certificate in a new tab and marks it as checked
    function viewCertificate(docType) {
        if (!selectedVehicle) return;

        const shown = documentToShow(selectedVehicle, docType);
        if (!shown.file) {
            decisionError.textContent = "This vehicle has no " + docType + " document to view.";
            return;
        }

        window.open(shown.file, "_blank", "noopener");

        if (docType === "insurance") {
            verifiedInsurance = true;
        } else {
            verifiedInspection = true;
        }
        updateVerificationBadges();
    }

    btnViewInsurance.addEventListener("click", function () {
        viewCertificate("insurance");
    });

    btnViewInspection.addEventListener("click", function () {
        viewCertificate("inspection");
    });

    function hasExpiredDocument(vehicle) {
        return ["insurance", "inspection"].some(function (docType) {
            const shown = documentToShow(vehicle, docType);
            return !shown.date || daysUntil(shown.date) < 0;   // vehicles.js
        });
    }

    function updateDialogState() {
        if (!selectedVehicle) return;
        const status = selectedVehicle.approval_status;

        const info = APPROVAL_BADGES[status];
        dialogStatus.className = "badge badge-" + info.type;
        dialogStatus.textContent = info.text;
        dialogTitle.textContent = status === "pending" ? "Vehicle & Certificate Review" : "Review Vehicle Decision";

        if (status === "approved") {
            dialogApprove.disabled = true;
            decisionMessage.textContent =
                "This vehicle is approved. Enter a justification to disapprove it.";
        } else if (hasExpiredDocument(selectedVehicle)) {
            dialogApprove.disabled = true;
            decisionMessage.textContent =
                "Cannot approve: a certificate is expired or missing. Disapprove it or ask the courier to upload valid documents.";
        } else if (!verifiedInsurance || !verifiedInspection) {
            dialogApprove.disabled = true;
            decisionMessage.textContent =
                "Open 'View Insurance' and 'View Inspection' to check both certificates before approving.";
        } else {
            dialogApprove.disabled = false;
            decisionMessage.textContent =
                "Both certificates checked and valid. Provide a justification to confirm your decision.";
        }

        dialogReject.disabled = status === "disapproved";
    }


    /* ---------- Decision history (from the server) ---------- */

    function historyLine(label, value) {
        const p = document.createElement("p");
        const strong = document.createElement("strong");
        strong.textContent = label + " ";
        p.append(strong, value);                          // text only, never HTML
        return p;
    }

    async function renderDecisionHistory() {
        historyList.replaceChildren();
        decisionHistory.hidden = true;

        const vehicleId = selectedVehicle.vehicle_id;
        let history;

        try {
            history = await fetchVehicleHistory(vehicleId);   // fleet-api.js
        } catch (error) {
            return;                                       // the rest of the pop-up still works
        }

        // The pop-up may have moved to another vehicle meanwhile
        if (!selectedVehicle || selectedVehicle.vehicle_id !== vehicleId || history.length === 0) {
            return;
        }

        history.forEach(function (entry) {
            const article = document.createElement("article");
            article.className = "history-entry " + entry.decision;

            const top = document.createElement("div");
            top.className = "history-top";

            const change = document.createElement("span");
            change.className = "history-change";
            change.textContent = APPROVAL_BADGES[entry.previous_status].text + " → " +
                APPROVAL_BADGES[entry.decision].text;

            const date = document.createElement("span");
            date.className = "history-date";
            date.textContent = new Date(entry.decided_at.replace(" ", "T")).toLocaleString("en-GB", {
                day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit"
            });

            top.append(change, date);
            article.append(
                top,
                historyLine("Decided by:", entry.decided_by_name),
                historyLine("Justification:", entry.justification)
            );
            historyList.appendChild(article);
        });

        decisionHistory.hidden = false;
    }


    /* ---------- Approve / disapprove ---------- */

    async function confirmDecision(decision) {
        if (!selectedVehicle || saving) return;

        const justification = decisionReason.value.trim();
        if (!justification) {
            decisionError.textContent = "A justification is required before confirming the decision.";
            decisionReason.classList.add("invalid");
            decisionReason.focus();
            return;
        }

        decisionError.textContent = "";
        decisionReason.classList.remove("invalid");

        const actionWord = decision === "approved" ? "approve" : "disapprove";
        if (!confirm("Are you sure you want to " + actionWord + " vehicle " + selectedVehicle.license_plate + "?")) {
            return;
        }

        saving = true;
        dialogApprove.disabled = true;
        dialogReject.disabled = true;

        try {
            // expected_status = the status this page showed; the server
            // refuses the decision if another Staff member changed it.
            await decideVehicle(
                selectedVehicle.vehicle_id,
                decision,
                justification,
                selectedVehicle.approval_status
            );

            decisionReason.value = "";

            // Reload, then show the same vehicle with its new status
            const vehicleId = selectedVehicle.vehicle_id;
            await loadVehicles();
            const updated = vehicles.find(function (v) { return v.vehicle_id === vehicleId; });
            if (updated) {
                selectedVehicle = updated;
                showDocument("insurance", insFileName, insExpiryBadge, insExpiryText);
                showDocument("inspection", inspFileName, inspExpiryBadge, inspExpiryText);
                updateVerificationBadges();
                renderDecisionHistory();
            }

        } catch (error) {
            decisionError.textContent = error.message;
            if (error.status === 409) {
                loadVehicles();                           // show what changed
            }
            updateDialogState();
        } finally {
            saving = false;
        }
    }

    dialogApprove.addEventListener("click", function () {
        confirmDecision("approved");
    });

    dialogReject.addEventListener("click", function () {
        confirmDecision("disapproved");
    });

    decisionReason.addEventListener("input", function () {
        if (decisionReason.value.trim()) {
            decisionError.textContent = "";
            decisionReason.classList.remove("invalid");
        }
    });

    vehicleSearch.addEventListener("input", renderTable);
    statusFilter.addEventListener("change", renderTable);

    function closeVehicleModal() {
        vehicleDialog.close();
        selectedVehicle = null;
    }

    closeDialog.addEventListener("click", closeVehicleModal);
    closeDialogButton.addEventListener("click", closeVehicleModal);

    loadVehicles();
});
