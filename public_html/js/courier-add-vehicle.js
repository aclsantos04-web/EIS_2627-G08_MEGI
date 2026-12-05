/* =========================================================
   courier-add-vehicle.js — LOGIC FOR courier-add-vehicle.html
   1. Fill the vehicle types from the server
   2. Check every field (all errors appear at once)
   3. Send the vehicle and both certificates to the server
   ========================================================= */

const vehicleForm = document.getElementById("vehicleForm");
const typeSelect = document.getElementById("vehicleType");
const submitButton = vehicleForm.querySelector("button[type='submit']");

// Vehicle types from the server, e.g. { type_id: 2, type_name: "Moto", max_weight_kg: 30, ... }
let vehicleTypes = [];

// Remove a field's red error as soon as the user edits it (validation.js)
clearErrorsWhileTyping(vehicleForm);


/* ---------------------------------------------------------
   1. VEHICLE TYPES
   The options come from the vehicle_type table, so the value
   sent is the type's ID and the limits are always current.
   --------------------------------------------------------- */
async function loadVehicleTypes() {
    try {
        vehicleTypes = await fetchVehicleTypes();         // fleet-api.js
    } catch (error) {
        showError("vehicleType", "Could not load vehicle types: " + error.message);
        return;
    }

    // Keep only the first "Select a type" option, then add one per type
    typeSelect.replaceChildren(typeSelect.options[0]);

    vehicleTypes.forEach(function (type) {
        const option = document.createElement("option");
        option.value = type.type_id;
        option.textContent = type.type_name + " (up to " + type.max_weight_kg + " kg, " + type.max_vol_m3 + " m³)";
        typeSelect.append(option);
    });
}

// The type currently chosen, or undefined
function getSelectedType() {
    return vehicleTypes.find(function (type) {
        return String(type.type_id) === typeSelect.value;
    });
}


/* ---------------------------------------------------------
   2. CHECKS
   The server checks all of this again; checking here first
   gives the courier instant feedback.
   --------------------------------------------------------- */

// Portuguese plate: 3 pairs of letters/numbers separated by "-"
const PLATE_PATTERN = /^[A-Z0-9]{2}-[A-Z0-9]{2}-[A-Z0-9]{2}$/;

// Text of the plate field in capitals, e.g. "aa-12-bc" -> "AA-12-BC"
function getPlate() {
    return document.getElementById("plate").value.trim().toUpperCase();
}

function checkPlate() {
    const plate = getPlate();

    if (plate.length === 0) {
        showError("plate", "License plate is required.");
        return false;
    }
    if (!PLATE_PATTERN.test(plate)) {
        showError("plate", "Use the format AA-00-AA.");
        return false;
    }
    // Whether the plate is already registered is checked by the
    // server, which can see every courier's vehicles.
    return true;
}

// The capacity can't be above the chosen type's limit
function checkWithinTypeLimit(fieldId, label, limitKey, unit) {
    const type = getSelectedType();
    const value = Number(document.getElementById(fieldId).value);

    if (type !== undefined && value > type[limitKey]) {
        showError(fieldId, label + " for a " + type.type_name + " cannot exceed " + type[limitKey] + " " + unit + ".");
        return false;
    }
    return true;
}

function validateVehicleForm() {
    clearAllErrors(vehicleForm);                          // validation.js
    let isValid = true;

    // Each check runs on its own line, so every error is shown
    if (!checkPlate()) { isValid = false; }
    if (!checkRequired("vehicleType", "Choose a vehicle type.")) { isValid = false; }
    if (!checkRequired("model", "Model is required.")) { isValid = false; }

    if (!checkPositiveNumber("maxWeight", "Max weight")) {
        isValid = false;
    } else if (!checkWithinTypeLimit("maxWeight", "Max weight", "max_weight_kg", "kg")) {
        isValid = false;
    }

    if (!checkPositiveNumber("maxVolume", "Max volume")) {
        isValid = false;
    } else if (!checkWithinTypeLimit("maxVolume", "Max volume", "max_vol_m3", "m³")) {
        isValid = false;
    }

    if (!checkFutureDate("insuranceDate")) { isValid = false; }
    if (!checkDocumentFile("insuranceDoc")) { isValid = false; }
    if (!checkFutureDate("inspectionDate")) { isValid = false; }
    if (!checkDocumentFile("inspectionDoc")) { isValid = false; }

    return isValid;
}

// Puts the cursor on the first field with an error
function focusFirstError() {
    const firstInvalid = vehicleForm.querySelector(".invalid");
    if (firstInvalid !== null) {
        firstInvalid.focus();
    }
}

// Shows a server error under the field it is about
function showServerError(error) {
    const message = error.message;
    const lower = message.toLowerCase();

    if (error.status === 409 || lower.includes("plate")) {
        showError("plate", message);
    } else if (lower.includes("weight")) {
        showError("maxWeight", message);
    } else if (lower.includes("volume")) {
        showError("maxVolume", message);
    } else if (lower.includes("insurance expiry")) {
        showError("insuranceDate", message);
    } else if (lower.includes("inspection expiry")) {
        showError("inspectionDate", message);
    } else if (lower.includes("insurance")) {
        showError("insuranceDoc", message);
    } else if (lower.includes("inspection")) {
        showError("inspectionDoc", message);
    } else if (lower.includes("type")) {
        showError("vehicleType", message);
    } else {
        showError("model", message);
    }
    focusFirstError();
}


/* ---------------------------------------------------------
   3. SUBMIT: SEND, CONFIRM
   --------------------------------------------------------- */
vehicleForm.addEventListener("submit", async function (event) {
    event.preventDefault();                               // don't reload the page

    const message = document.getElementById("successMessage");
    message.hidden = true;

    if (!validateVehicleForm()) {
        focusFirstError();
        return;
    }

    // FormData carries the fields AND the two certificate files.
    // The names match what api/vehicles.php expects.
    const formData = new FormData();
    formData.append("license_plate", getPlate());
    formData.append("type_id", typeSelect.value);
    formData.append("model", document.getElementById("model").value.trim());
    formData.append("max_weight_kg", document.getElementById("maxWeight").value);
    formData.append("max_vol_m3", document.getElementById("maxVolume").value);
    formData.append("insurance_expiry", document.getElementById("insuranceDate").value);
    formData.append("inspection_expiry", document.getElementById("inspectionDate").value);
    formData.append("insurance_file", document.getElementById("insuranceDoc").files[0]);
    formData.append("inspection_file", document.getElementById("inspectionDoc").files[0]);

    submitButton.disabled = true;                         // no double submits

    try {
        const vehicle = await registerVehicle(formData);  // fleet-api.js

        showSuccessMessage("successMessage",              // validation.js
            "Vehicle " + vehicle.license_plate + " submitted. It will be available once Staff approve it.");
        message.scrollIntoView({ behavior: "smooth", block: "center" });

        vehicleForm.reset();

    } catch (error) {
        showServerError(error);
    } finally {
        submitButton.disabled = false;
    }
});


/* ---------------------------------------------------------
   START
   --------------------------------------------------------- */
loadVehicleTypes();
