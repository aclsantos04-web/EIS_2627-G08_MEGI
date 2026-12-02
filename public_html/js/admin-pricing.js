/* 

/* =========================================================
   admin-pricing.js - ADMIN PRICING MANAGEMENT
   Retrieves and updates pricing tariffs through the PHP API.
   ========================================================= */

document.addEventListener("DOMContentLoaded", function () {

    if (!getPageUser("admin")) return;

    const form = document.getElementById("pricingForm");

    const baseFee = document.getElementById("baseFee");
    const rateKm = document.getElementById("rateKm");
    const rateKg = document.getElementById("rateKg");

    const currentBaseFee =
        document.getElementById("currentBaseFee");

    const currentRateKm =
        document.getElementById("currentRateKm");

    const currentRateKg =
        document.getElementById("currentRateKg");

    const volumetricFactor =
        document.getElementById("volumetricFactor");

    const saveButton = document.getElementById("savePricing");
    const resetButton = document.getElementById("resetPricing");

    const message = document.getElementById("pricingMessage");

    const historyBody =
        document.getElementById("tariffHistoryBody");

    let currentTariff = null;
    let busy = false;


    /* ---------- API communication ---------- */

    async function tariffRequest(action = "", options = {}) {

        const response = await fetch(
            "api/tariffs.php" + action,
            {
                credentials: "same-origin",
                cache: "no-store",
                ...options
            }
        );

        const result = await response.json();

        if (!response.ok || !result.ok) {

            const error = new Error(
                result.error || "Unable to process request."
            );

            error.status = response.status;

            throw error;
        }

        return result.data;
    }


    /* ---------- Format values ---------- */

    function formatCurrency(value) {

        return new Intl.NumberFormat("en-IE", {
            style: "currency",
            currency: "EUR"
        }).format(Number(value));
    }

    function formatDate(value) {

        if (!value) return "—";

        const parts = value.slice(0, 10).split("-");
        const time = value.slice(11, 19);

        return parts.reverse().join("/") +
            (time ? " " + time : "");
    }


    /* ---------- Feedback messages ---------- */

    function showMessage(text, type = "info") {

        message.textContent = text;
        message.className = type;
    }


    /* ---------- Enable or disable form ---------- */

    function setBusy(value) {

        busy = value;

        saveButton.disabled =
            value || !currentTariff;

        resetButton.disabled =
            value || !currentTariff;

        baseFee.disabled = value;
        rateKm.disabled = value;
        rateKg.disabled = value;

        saveButton.textContent = value
            ? "Please wait..."
            : "Save Pricing";
    }


    /* ---------- Populate pricing form ---------- */

    function fillForm() {

        if (!currentTariff) return;

        baseFee.value =
            Number(currentTariff.base_fee).toFixed(2);

        rateKm.value =
            Number(currentTariff.rate_km).toFixed(2);

        rateKg.value =
            Number(currentTariff.rate_kg).toFixed(2);

        volumetricFactor.value =
            currentTariff.volumetric_factor;
    }


    /* ---------- Update pricing summary ---------- */

    function renderCurrentTariff() {

        if (!currentTariff) return;

        currentBaseFee.textContent =
            formatCurrency(currentTariff.base_fee);

        currentRateKm.textContent =
            formatCurrency(currentTariff.rate_km);

        currentRateKg.textContent =
            formatCurrency(currentTariff.rate_kg);

        fillForm();
    }


    /* ---------- Load current pricing ---------- */

    async function loadCurrentTariff() {

        currentTariff = await tariffRequest();

        renderCurrentTariff();
    }


    /* ---------- History table messages ---------- */

    function showHistoryMessage(text) {

        historyBody.replaceChildren();

        const row = document.createElement("tr");
        const cell = document.createElement("td");

        cell.colSpan = 7;
        cell.textContent = text;

        row.appendChild(cell);
        historyBody.appendChild(row);
    }


    /* ---------- Render tariff history ---------- */

    function renderHistory(tariffs) {

        historyBody.replaceChildren();

        if (tariffs.length === 0) {

            showHistoryMessage(
                "No tariff history available."
            );

            return;
        }

        tariffs.forEach(function (tariff) {

            const row = document.createElement("tr");

            const values = [
                formatCurrency(tariff.base_fee),
                formatCurrency(tariff.rate_km),
                formatCurrency(tariff.rate_kg),
                formatDate(tariff.valid_from),
                formatDate(tariff.valid_to),
                tariff.created_by_name || "System"
            ];

            values.forEach(function (value) {

                const cell = document.createElement("td");

                cell.textContent = value;

                row.appendChild(cell);
            });

            const statusCell =
                document.createElement("td");

            const badge =
                document.createElement("span");

            const isActive = tariff.valid_to === null;

            badge.className = isActive
                ? "badge badge-success"
                : "badge badge-archived";

            badge.textContent = isActive
                ? "Active"
                : "Archived";

            statusCell.appendChild(badge);
            row.appendChild(statusCell);

            historyBody.appendChild(row);
        });
    }


    /* ---------- Load tariff history ---------- */

    async function loadHistory() {

        try {

            const tariffs = await tariffRequest(
                "?action=history"
            );

            renderHistory(tariffs);

        } catch (error) {

            showHistoryMessage(error.message);
        }
    }


    /* ---------- Validate pricing values ---------- */

    function validRate(input) {

        const value = Number(input.value);

        return input.value.trim() !== "" &&
            Number.isFinite(value) &&
            value >= 0 &&
            value <= 999999.99 &&
            input.checkValidity();
    }


    /* ---------- Save new pricing ---------- */

    form.addEventListener("submit", async function (event) {

        event.preventDefault();

        if (busy || !currentTariff) return;

        if (
            !validRate(baseFee) ||
            !validRate(rateKm) ||
            !validRate(rateKg)
        ) {

            showMessage(
                "Please enter valid, non-negative pricing values.",
                "error"
            );

            return;
        }

        const newBaseFee = Number(baseFee.value);
        const newRateKm = Number(rateKm.value);
        const newRateKg = Number(rateKg.value);

        // Prevent unnecessary tariff updates

        if (
            newBaseFee === Number(currentTariff.base_fee) &&
            newRateKm === Number(currentTariff.rate_km) &&
            newRateKg === Number(currentTariff.rate_kg)
        ) {

            showMessage(
                "No changes were made to the current tariff.",
                "info"
            );

            return;
        }

        const confirmed = confirm(
            "Are you sure you want to update the pricing rates? " +
            "The new tariff will apply to future orders."
        );

        if (!confirmed) return;

        setBusy(true);

        showMessage("Saving new pricing rates...");

        try {

            const updatedTariff = await tariffRequest(
                "",
                {
                    method: "PUT",

                    headers: {
                        "Content-Type": "application/json"
                    },

                    body: JSON.stringify({
                        expected_tariff_id:
                            currentTariff.tariff_id,

                        base_fee: newBaseFee,
                        rate_km: newRateKm,
                        rate_kg: newRateKg
                    })
                }
            );

            currentTariff = updatedTariff;

            renderCurrentTariff();

            showMessage(
                "Pricing rates updated successfully.",
                "success"
            );

            await loadHistory();

        } catch (error) {

            if (error.status === 409) {

                try {

                    await loadCurrentTariff();
                    await loadHistory();

                } catch (refreshError) {

                    currentTariff = null;

                    showMessage(
                        "Unable to refresh pricing. Please reload the page.",
                        "error"
                    );

                    return;
                }
            }

            showMessage(error.message, "error");

        } finally {

            setBusy(false);
        }
    });


    /* ---------- Reset unsaved changes ---------- */

    resetButton.addEventListener("click", function () {

        if (busy || !currentTariff) return;

        fillForm();

        showMessage(
            "Unsaved changes have been discarded.",
            "info"
        );
    });


    /* ---------- Initialize pricing page ---------- */

    async function initialize() {

        setBusy(true);

        showMessage("Loading current pricing rates...");

        try {

            await loadCurrentTariff();

            showMessage("");

            await loadHistory();

        } catch (error) {

            showMessage(error.message, "error");

            showHistoryMessage(
                "Unable to load tariff information."
            );

        } finally {

            setBusy(false);
        }
    }

    initialize();

});
