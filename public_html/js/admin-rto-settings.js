/* =========================================================
   admin-rto-settings.js — ADMIN RTO CONFIGURATION (WP4)
   Retrieves and updates the RTO payment deadline.
   ========================================================= */

document.addEventListener("DOMContentLoaded", function () {

    if (!getPageUser("admin")) return;

    const form = document.getElementById("rtoSettingsForm");
    const paymentDays = document.getElementById("rtoPaymentDays");
    const currentDeadline = document.getElementById("currentRtoDeadline");
    const resetButton = document.getElementById("resetRtoSettings");
    const saveButton = document.getElementById("saveRtoSettings");
    const message = document.getElementById("rtoSettingsMessage");

    let currentSettings = null;
    let busy = false;


    /* ---------- API communication ---------- */

    async function settingsRequest(options = {}) {

        const response = await fetch("api/rto_settings.php", {
            credentials: "same-origin",
            cache: "no-store",
            ...options
        });

        const result = await response.json();

        if (!response.ok || !result.ok) {
            throw new Error(
                result.error || "Unable to process RTO settings."
            );
        }

        return result.data;
    }


    /* ---------- Feedback messages ---------- */

    function showMessage(text, type = "info") {

        message.textContent = text;
        message.className = type;
    }


    /* ---------- Enable or disable form ---------- */

    function setBusy(value) {

        busy = value;

        paymentDays.disabled = value || !currentSettings;
        resetButton.disabled = value || !currentSettings;
        saveButton.disabled = value || !currentSettings;

        saveButton.textContent = value
            ? "Please wait..."
            : "Save Settings";
    }


    /* ---------- Populate settings form ---------- */

    function fillForm() {

        if (!currentSettings) return;

        const days = Number(currentSettings.payment_days);

        paymentDays.value = days;

        currentDeadline.textContent = "Current configuration: " +
            days + (days === 1 ? " day" : " days");
    }


    /* ---------- Load current settings ---------- */

    async function loadSettings() {

        currentSettings = await settingsRequest();

        fillForm();
    }


    /* ---------- Save RTO settings ---------- */

    form.addEventListener("submit", async function (event) {

        event.preventDefault();

        if (busy || !currentSettings) return;

        const days = Number(paymentDays.value);

        // Validate the payment deadline
        if (
            !Number.isInteger(days) ||
            days < 1 ||
            days > 365 ||
            !paymentDays.checkValidity()
        ) {

            showMessage(
                "Please enter a payment deadline between 1 and 365 days.",
                "error"
            );

            return;
        }

        // Prevent unnecessary updates
        if (days === Number(currentSettings.payment_days)) {

            showMessage(
                "No changes were made to the current settings.",
                "info"
            );

            return;
        }

        const confirmed = confirm(
            "Are you sure you want to update the RTO payment deadline? " +
            "The new deadline will apply only to future RTO cases."
        );

        if (!confirmed) return;

        setBusy(true);

        showMessage("Saving RTO settings...");

        try {

            currentSettings = await settingsRequest({
                method: "PUT",

                headers: {
                    "Content-Type": "application/json"
                },

                body: JSON.stringify({
                    payment_days: days
                })
            });

            fillForm();

            showMessage(
                "RTO settings updated successfully.",
                "success"
            );

        } catch (error) {

            showMessage(error.message, "error");

        } finally {

            setBusy(false);
        }
    });


    /* ---------- Reset unsaved changes ---------- */

    resetButton.addEventListener("click", function () {

        if (busy || !currentSettings) return;

        fillForm();

        showMessage(
            "Unsaved changes have been discarded.",
            "info"
        );
    });


    /* ---------- Initialize RTO settings ---------- */

    async function initialize() {

        setBusy(true);

        try {

            await loadSettings();

            showMessage("");

        } catch (error) {

            currentDeadline.textContent = "Configuration unavailable.";

            showMessage(error.message, "error");

        } finally {

            setBusy(false);
        }
    }

    initialize();

});
