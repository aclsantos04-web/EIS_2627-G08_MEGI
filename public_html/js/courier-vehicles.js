/* =========================================================
   courier-vehicles.js — LOGIC FOR courier-vehicles.html
   1. Load the vehicles from the server (fleet-api.js)
   2. Small builders (badge, table cell)
   3. Draw the table
   4. Draw the document warnings
   5. "Update documents" pop-up: open, check, upload
   ========================================================= */


/* ---------------------------------------------------------
   1. LOAD THE VEHICLES
   --------------------------------------------------------- */
let vehicles = [];

// The vehicle the pop-up is updating
let selectedVehicle = null;

async function loadPage() {
    try {
        vehicles = await fetchVehicles();                 // fleet-api.js
        renderPage();

        // The courier is now looking at the documents, so the bell's
        // document notifications count as read (fleet-api.js)
        markAllAlertsRead().catch(function () {});
    } catch (error) {
        showLoadError(error.message);
    }
}

// One row across the table when the vehicles can't be loaded
function showLoadError(message) {
    const tbody = document.getElementById("vehicleRows");
    tbody.replaceChildren();
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 7;
    cell.className = "text-danger";
    cell.textContent = "Could not load your vehicles: " + message;
    row.append(cell);
    tbody.append(row);
}


/* ---------------------------------------------------------
   2. SMALL BUILDERS
   They create elements with createElement() and fill them
   with textContent (safe: text is never read as HTML).
   --------------------------------------------------------- */

// <span class="badge badge-success">Valid</span>
function createBadge(text, type) {
    const badge = document.createElement("span");
    badge.classList.add("badge", "badge-" + type);
    badge.textContent = text;
    return badge;
}

// <td><strong>main</strong><br><span class="text-muted">second line</span></td>
function createCell(mainText, secondLine) {
    const cell = document.createElement("td");

    const main = document.createElement("strong");
    main.textContent = mainText;
    cell.append(main);

    if (secondLine !== undefined) {
        const sub = document.createElement("span");
        sub.classList.add("text-muted");
        sub.textContent = secondLine;
        cell.append(document.createElement("br"), sub);
    }
    return cell;
}

// Expiry cell: the date, a coloured badge, and a note when
// Staff still have to review a document.
function createExpiryCell(vehicle, docType) {
    const shown = documentToShow(vehicle, docType);      // fleet-api.js
    const cell = document.createElement("td");

    if (!shown.date) {
        cell.append(createBadge("Missing document", "danger"));
        return cell;
    }

    const state = getDocumentState(shown.date);          // vehicles.js
    cell.append(formatDate(shown.date), document.createElement("br"), createBadge(state.label, state.type));

    const newDate = renewalDate(vehicle, docType);       // fleet-api.js
    let noteText = null;

    if (shown.underReview) {
        noteText = "Waiting for Staff review";
    } else if (newDate) {
        noteText = "New date " + formatDate(newDate) + " under review";
    }

    if (noteText) {
        const note = document.createElement("small");
        note.className = "pending-note";
        note.textContent = noteText;
        cell.append(document.createElement("br"), note);
    }
    return cell;
}


/* ---------------------------------------------------------
   3. DRAW THE TABLE
   --------------------------------------------------------- */
function renderTable() {
    const tbody = document.getElementById("vehicleRows");
    tbody.replaceChildren();                              // remove old rows

    // No vehicles: a friendly message across all 7 columns (validation.js)
    if (vehicles.length === 0) {
        tbody.append(createEmptyRow(7, createEmptyState(
            "ti-truck-off",
            "No vehicles yet",
            "Register a vehicle with its insurance and inspection documents to start accepting orders.",
            { text: "+ Add Vehicle", href: "courier-add-vehicle.html" }
        )));
        return;
    }

    vehicles.forEach(function (vehicle) {
        const row = document.createElement("tr");
        const approval = APPROVAL_BADGES[vehicle.approval_status];   // fleet-api.js

        const statusCell = document.createElement("td");
        statusCell.append(createBadge(approval.text, approval.type));

        // "Update documents" button for this vehicle
        const actionCell = document.createElement("td");
        const button = document.createElement("button");
        button.setAttribute("type", "button");
        button.classList.add("btn", "btn-secondary", "btn-small");
        button.textContent = "Update documents";
        button.addEventListener("click", function () {
            openDocumentDialog(vehicle);
        });
        actionCell.append(button);

        row.append(
            createCell(vehicle.license_plate, vehicle.model),
            createCell(vehicle.type_name),
            createCell(vehicle.max_weight_kg + " kg", vehicle.max_vol_m3 + " m³"),
            createExpiryCell(vehicle, "insurance"),
            createExpiryCell(vehicle, "inspection"),
            statusCell,
            actionCell
        );
        tbody.append(row);
    });
}


/* ---------------------------------------------------------
   4. DRAW THE DOCUMENT WARNINGS
   One line for every document in force that is expired or
   expires within 3 days. Expired ones are red.
   --------------------------------------------------------- */
function renderAlerts() {
    const list = document.getElementById("documentAlertList");
    list.replaceChildren();

    vehicles.forEach(function (vehicle) {
        ["insurance", "inspection"].forEach(function (docType) {

            const shown = documentToShow(vehicle, docType);
            if (!shown.date || shown.underReview) {
                return;                                   // nothing in force yet
            }

            const state = getDocumentState(shown.date);
            if (state.type === "success") {
                return;                                   // valid: nothing to say
            }

            const name = docType === "insurance" ? "Insurance" : "Inspection";
            const item = document.createElement("li");

            if (renewalDate(vehicle, docType)) {
                // Already uploaded a new one: waiting for Staff
                item.textContent = name + " for " + vehicle.license_plate + " " + state.label.toLowerCase() +
                    " (" + formatDate(shown.date) + "). Your new certificate is waiting for Staff review.";
            } else if (state.type === "danger") {
                item.classList.add("text-danger");
                item.textContent = name + " for " + vehicle.license_plate + " expired on " + formatDate(shown.date) +
                    ". Upload a new certificate or Staff may disapprove this vehicle.";
            } else {
                item.textContent = name + " for " + vehicle.license_plate + " " + state.label.toLowerCase() +
                    " (" + formatDate(shown.date) + "). Upload the renewed certificate.";
            }
            list.append(item);
        });
    });

    // Hide the yellow box when there are no warnings
    document.getElementById("documentAlerts").hidden = list.children.length === 0;
}

function renderPage() {
    renderTable();
    renderAlerts();
}


/* ---------------------------------------------------------
   5. "UPDATE DOCUMENTS" POP-UP
   --------------------------------------------------------- */
const dialog = document.getElementById("documentDialog");
const documentForm = document.getElementById("documentForm");
const uploadButton = documentForm.querySelector("button[type='submit']");

function openDocumentDialog(vehicle) {
    selectedVehicle = vehicle;
    document.getElementById("documentDialogVehicle").textContent =
        vehicle.license_plate + " · " + vehicle.model + ". Staff will review the new document.";
    dialog.showModal();                                   // built-in <dialog> method
}

// Every time the pop-up closes: empty the form and remove old errors
dialog.addEventListener("close", function () {
    documentForm.reset();
    clearAllErrors(documentForm);                         // validation.js
    selectedVehicle = null;
});

document.getElementById("cancelDocumentButton").addEventListener("click", function () {
    dialog.close();
});

clearErrorsWhileTyping(documentForm);                     // validation.js

// Every check runs, so the user sees all the problems at once
function validateDocumentForm() {
    clearAllErrors(documentForm);
    let isValid = true;

    if (!checkRequired("documentType", "Choose which document you are updating.")) {
        isValid = false;
    }
    if (!checkFutureDate("newExpiryDate")) {
        isValid = false;
    }
    if (!checkDocumentFile("newCertificate")) {
        isValid = false;
    }
    return isValid;
}

documentForm.addEventListener("submit", async function (event) {
    event.preventDefault();                               // don't reload the page

    if (!validateDocumentForm()) {
        return;                                           // errors are on screen
    }

    const documentType = document.getElementById("documentType").value;
    const plate = selectedVehicle.license_plate;

    // FormData carries the fields AND the file to the server
    const formData = new FormData();
    formData.append("vehicle_id", selectedVehicle.vehicle_id);
    formData.append("doc_type", documentType);
    formData.append("expiry_date", document.getElementById("newExpiryDate").value);
    formData.append("document", document.getElementById("newCertificate").files[0]);

    uploadButton.disabled = true;                         // no double uploads

    try {
        const result = await uploadVehicleDocument(formData);   // fleet-api.js

        let text = "New " + documentType + " certificate for " + plate +
            " uploaded. The new date counts once Staff approve it.";
        if (result.vehicle_resubmitted) {
            text += " The vehicle was sent back to Staff for approval.";
        }
        showSuccessMessage("successMessage", text);      // validation.js

        dialog.close();
        await loadPage();                                 // show the new state

    } catch (error) {
        // Server checks (e.g. file type) appear under the file field
        showError("newCertificate", error.message);       // validation.js
    } finally {
        uploadButton.disabled = false;
    }
});


/* ---------------------------------------------------------
   START
   --------------------------------------------------------- */
loadPage();
