/* =========================================================
   courier-completed-orders.js — LOGIC FOR courier-completed-orders.html
   1. Load completed deliveries from the database (api/pod.php?action=completed)
   2. Summary cards
   3. Table + search
   4. Proof of Delivery pop-up (real signature or photo image)
   ========================================================= */

let completedOrders = [];

// "9" -> "#0009", 1001 -> "#1001"
function formatOrderId(id) {
    return "#" + id.toString().padStart(4, "0");
}

function formatPodType(type) {
    if (type === "signature") {
        return "Signature";
    }
    if (type === "photo") {
        return "Photo";
    }
    return "Not recorded";
}

function displayDate(dateStr) {
    if (!dateStr) {
        return "—";
    }
    return typeof formatDate === "function" ? formatDate(dateStr) : dateStr;
}


/* ---------------------------------------------------------
   1. LOAD COMPLETED DELIVERIES FROM BACKEND
   --------------------------------------------------------- */
async function loadCompletedOrders() {
    const tbody = document.getElementById("orderRows");

    try {
        const response = await fetch("api/pod.php?action=completed", {
            method: "GET",
            credentials: "same-origin",
            headers: { "Accept": "application/json" }
        });

        if (response.status === 401 || response.status === 403) {
            window.location.href = "login.html";
            return;
        }

        const payload = await response.json();

        if (!response.ok || !payload.ok) {
            tbody.innerHTML = "";
            tbody.append(createEmptyRow(8, createEmptyState(
                "ti-alert-circle",
                "Unable to load completed orders",
                payload.error || "Could not load your delivery history.",
                { text: "Retry", onClick: loadCompletedOrders }
            )));
            return;
        }

        completedOrders = Array.isArray(payload.data) ? payload.data : [];

        renderSummary();
        renderTable();

    } catch (error) {
        console.error(error);
        tbody.innerHTML = "";
        tbody.append(createEmptyRow(8, createEmptyState(
            "ti-wifi-off",
            "Connection error",
            "Could not connect to the server to load completed deliveries.",
            { text: "Retry", onClick: loadCompletedOrders }
        )));
    }
}


/* ---------------------------------------------------------
   2. SUMMARY CARDS
   --------------------------------------------------------- */
function renderSummary() {
    const totalWeight = completedOrders.reduce(function (total, order) {
        return total + (Number(order.weightKg) || 0);
    }, 0);

    const formattedWeight = Number.isInteger(totalWeight)
        ? totalWeight + " kg"
        : totalWeight.toFixed(2) + " kg";

    document.getElementById("totalDeliveries").textContent = completedOrders.length;
    document.getElementById("totalWeight").textContent = formattedWeight;
    document.getElementById("lastDelivery").textContent =
        completedOrders.length > 0 ? displayDate(completedOrders[0].deliveredOn) : "—";
}


/* ---------------------------------------------------------
   3. TABLE + SEARCH
   --------------------------------------------------------- */
function createTextCell(text) {
    const cell = document.createElement("td");
    cell.textContent = text;
    return cell;
}

function matchesSearch(order, searchText) {
    if (searchText.length === 0) {
        return true;
    }

    const searchable = [
        formatOrderId(order.id),
        order.id.toString(),
        order.origin,
        order.destination,
        order.vehicle
    ].join(" ").toLowerCase();

    return searchable.includes(searchText.toLowerCase());
}

function renderTable() {
    const searchText = document.getElementById("orderSearch").value.trim();
    const tbody = document.getElementById("orderRows");
    tbody.innerHTML = "";

    const visibleOrders = completedOrders.filter(function (order) {
        return matchesSearch(order, searchText);
    });

    document.getElementById("resultCount").textContent =
        visibleOrders.length + " of " + completedOrders.length + " orders";

    if (completedOrders.length === 0) {
        tbody.append(createEmptyRow(8, createEmptyState(
            "ti-clipboard-list",
            "No completed deliveries yet",
            "Orders you deliver will appear here with their proof of delivery.",
            { text: "See available orders", href: "courier-available-orders.html" }
        )));
        return;
    }

    if (visibleOrders.length === 0) {
        tbody.append(createEmptyRow(8, createEmptyState(
            "ti-search",
            "No orders match “" + searchText + "”",
            "Try another order number or city.",
            {
                text: "Clear search",
                onClick: function () {
                    document.getElementById("orderSearch").value = "";
                    renderTable();
                }
            }
        )));
        return;
    }

    visibleOrders.forEach(function (order) {
        const row = document.createElement("tr");

        // Proof of Delivery badge
        const podCell = document.createElement("td");
        const badge = document.createElement("span");
        badge.classList.add("badge", order.podType ? "badge-success" : "badge-secondary");
        badge.textContent = formatPodType(order.podType);
        podCell.append(badge);

        // "View POD" button
        const actionCell = document.createElement("td");
        const button = document.createElement("button");
        button.setAttribute("type", "button");
        button.classList.add("btn", "btn-primary", "btn-small");
        button.textContent = "View POD";
        button.addEventListener("click", function () {
            openPodDialog(order);
        });
        actionCell.append(button);

        const weightDisplay = Number.isInteger(Number(order.weightKg))
            ? order.weightKg + " kg"
            : Number(order.weightKg).toFixed(2) + " kg";

        row.append(
            createTextCell(formatOrderId(order.id)),
            createTextCell(order.origin),
            createTextCell(order.destination),
            createTextCell(displayDate(order.deliveredOn)),
            createTextCell(order.vehicle),
            createTextCell(
                order.packages +
                (order.packages === 1 ? " package" : " packages") +
                " · " +
                weightDisplay
            ),
            podCell,
            actionCell
        );

        tbody.append(row);
    });
}

document.getElementById("orderSearch").addEventListener("input", renderTable);


/* ---------------------------------------------------------
   4. PROOF OF DELIVERY POP-UP
   --------------------------------------------------------- */
const podDialog = document.getElementById("podDialog");

function setText(id, text) {
    document.getElementById(id).textContent = text;
}

function openPodDialog(order) {
    setText("podOrder", formatOrderId(order.id));
    setText("podRoute", order.origin + " → " + order.destination);
    setText("podDate", displayDate(order.deliveredOn));
    setText("podVehicle", order.vehicle);
    setText("podType", formatPodType(order.podType));

    const preview = document.getElementById("podPreview");
    preview.innerHTML = "";

    if (order.podFilePath) {
        const image = document.createElement("img");
        image.setAttribute("src", order.podFilePath);
        image.setAttribute("alt", "Proof of delivery for order " + formatOrderId(order.id));
        image.style.backgroundColor = "#ffffff";

        // Fallback if a seeded sample row points to a dummy path not present on disk
        image.addEventListener("error", function () {
            preview.innerHTML = "";
            preview.textContent = order.podType === "signature"
                ? "✍️ Signed by the recipient. (Seeded sample: image file not stored on disk.)"
                : "📷 Photo of the delivered package. (Seeded sample: image file not stored on disk.)";
        });

        preview.append(image);
    } else if (order.podType === "signature") {
        preview.textContent = "✍️ Signed by the recipient.";
    } else if (order.podType === "photo") {
        preview.textContent = "📷 Photo of the delivered package.";
    } else {
        preview.textContent = "No Proof of Delivery file was attached to this order.";
    }

    podDialog.showModal();
}

document.getElementById("closePodButton").addEventListener("click", function () {
    podDialog.close();
});


/* ---------------------------------------------------------
   START
   --------------------------------------------------------- */
document.addEventListener("DOMContentLoaded", loadCompletedOrders);