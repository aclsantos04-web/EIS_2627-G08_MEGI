/* =========================================================
   my-orders.js — CLIENT → MY ORDERS
   Lists the orders of the logged-in client (session.js),
   from the database via api/orders.php, newest first.
   A new client starts with no orders.
   "View" opens client_orders.html?order=ID.
   An order made on New Order, or accepted / delivered by a
   courier, shows its new status here when the page loads.
   The list is also updated after a successful payment.
   ========================================================= */

// [name shown to the client, badge colour, short explanation]
// Same names as the Order Details page (client_orders.js)
const ORDER_STATUSES = {
    pending_payment: ["Awaiting Payment", "badge-warning", "Pay to send it to a courier"],
    paid: ["Paid", "badge-success", "Finding a courier"],
    initiated: ["Courier Assigned", "badge-info", "Pickup coming soon"],
    in_progress: ["On the Way", "badge-info", "Your parcel is travelling"],
    rto_hold: ["Extra Fee Due", "badge-warning", "Heavier than declared: on hold"],
    rto_resolved: ["Extra Fee Paid", "badge-success", "Delivery will resume"],
    rto_expired: ["Not Delivered", "badge-danger", "Extra fee not paid in time"],
    completed: ["Delivered", "badge-success", ""],
    returned: ["Returned to Sender", "badge-warning", ""],
    cancelled: ["Cancelled", "badge-danger", ""]
};

let ordersRequestId = 0;
let allOrders = [];
let outstandingPayments = null;
let activeFilter = "all";

// Displays the address using its stored order
function createAddressCell(address) {
    const cell = document.createElement("td");
    cell.className = "order-address";

    const fullAddress = String(address || "").trim();
    const parts = fullAddress.split(" — ");

    let place = "";
    let addressDetails = "";

    // New addresses contain the municipality followed by the detailed address
    if (parts.length === 2) {
        place = parts[0];
        addressDetails = parts[1];
    } else {
        // Older addresses may contain a street followed by a locality
        const legacyParts = fullAddress.split(",").map(part => part.trim()).filter(Boolean);
        const streetPattern = /^(rua|avenida|av\.|travessa|praça|largo|estrada|alameda|rotunda|caminho)\s/i;

        if (legacyParts.length === 2 &&
            streetPattern.test(legacyParts[0]) &&
            /^[\p{L}\s.'-]+$/u.test(legacyParts[1]) &&
            !streetPattern.test(legacyParts[1])) {

            place = legacyParts[1];
            addressDetails = legacyParts[0];
        }
    }

    if (place) {
        const municipality = document.createElement("strong");
        municipality.className = "address-place";
        municipality.textContent = place;

        const details = document.createElement("small");
        details.className = "text-muted address-details";
        details.textContent = addressDetails;

        cell.append(municipality, details);
    } else {
        // Older addresses are displayed without assuming their municipality
        cell.textContent = fullAddress || "—";
    }

    return cell;
}

// Shows a compact summary of the products included in the order
function createProductsCell(products) {
    const cell = document.createElement("td");
    cell.className = "order-products";

    if (!products || products.length === 0) {
        cell.textContent = "—";
        return cell;
    }

    products.slice(0, 2).forEach(function (product) {
        const line = document.createElement("div");
        line.textContent = Number(product.quantity) + " × " + product.name;
        cell.append(line);
    });

    if (products.length > 2) {
        const extra = document.createElement("small");
        extra.className = "text-muted";
        const remaining = products.length - 2;
        extra.textContent = "+" + remaining + (remaining === 1 ? " more product" : " more products");
        cell.append(extra);
    }

    return cell;
}

// Retrieves the outstanding payment associated with an order
function getOutstandingPayment(order) {
    if (!outstandingPayments) return null;

    return outstandingPayments.find(item =>
        Number(item.payment.order_id) === Number(order.order_id) &&
        (
            (order.status === "pending_payment" && item.payment.purpose === "order") ||
            (order.status === "rto_hold" && item.payment.purpose === "rto_adjustment")
        )
    ) || null;
}


// Updates the selected order filter
function selectOrderFilter(filter) {
    activeFilter = filter;

    document.querySelectorAll(".order-filter").forEach(button => {
        const selected = button.dataset.filter === filter;

        button.classList.toggle("active", selected);
        button.setAttribute("aria-pressed", String(selected));
    });

    renderOrders();
}

// Checks whether the additional RTO fee has been settled
function isRtoResolved(order) {
    return order.status === "rto_hold" &&
        (
            Number(order.rto_payment_confirmed) === 1 ||
            (order.rto_extra_fee !== null && Number(order.rto_extra_fee) === 0)
        );
}

// Checks whether an order belongs to the selected filter
function matchesFilter(order) {
    switch (activeFilter) {
        case "required":
            return getOutstandingPayment(order) !== null;

        case "active":
            return ["paid", "initiated", "in_progress"].includes(order.status) ||
                isRtoResolved(order);

        case "finished":
            return ["completed", "returned", "cancelled", "rto_expired"].includes(order.status);

        case "returned":
            return order.status === "returned";

        default:
            return true;
    }
}


// Updates the outstanding payments summary
function updateOrdersSummary() {
    if (outstandingPayments === null) return;

    const count = outstandingPayments.length;

    const total = outstandingPayments.reduce((sum, item) => {
        return sum + Math.round(Number(item.payment.amount) * 100);
    }, 0) / 100;

    document.getElementById("paymentsRequiredCount").textContent = count;
    document.getElementById("totalOutstanding").textContent = "€" + total.toFixed(2);
    document.getElementById("actionRequiredFilter").textContent =
        "Action Required (" + count + ")";
}


// Draws the orders using the selected filter
function renderOrders() {
    const tableBody = document.getElementById("orderRows");
    tableBody.replaceChildren();

    const orders = allOrders.filter(matchesFilter);

    if (orders.length === 0) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");

        cell.colSpan = 7;
        cell.className = "empty-row";

        if (activeFilter === "required" && outstandingPayments === null) {
            cell.textContent = "Payment information is not available yet.";
        } else if (allOrders.length === 0) {
            cell.append("You haven't placed any orders yet. ");

            const link = document.createElement("a");
            link.href = "client_new_order.html";
            link.textContent = "Place your first order";
            cell.append(link);
        } else {
            cell.textContent = "No orders match this filter.";
        }

        row.append(cell);
        tableBody.append(row);
        return;
    }

    orders.forEach(function (order) {
        const row = document.createElement("tr");
        const outstanding = getOutstandingPayment(order);

        const idCell = document.createElement("td");
        idCell.className = "order-id";
        idCell.textContent = "#" + order.order_id;

        const dateCell = document.createElement("td");
        dateCell.textContent = new Date(
            order.created_at.replace(" ", "T")
        ).toLocaleDateString("en-GB");

        const originCell = createAddressCell(order.origin_address);
        const destinationCell = createAddressCell(order.dest_address);
        const productsCell = createProductsCell(order.products);

        // Order status and outstanding amount
        const statusCell = document.createElement("td");
        const badge = document.createElement("span");

        const displayStatus = isRtoResolved(order)
            ? "rto_resolved"
            : order.status;

        const status = ORDER_STATUSES[displayStatus] ||
            [order.status, "badge-info"];

        badge.className = "badge " + status[1];
        badge.textContent = status[0];

        statusCell.append(badge);

        // One short line saying what the status means for the client
        if (status[2] && !outstanding) {
            const hint = document.createElement("small");
            hint.className = "order-status-hint";
            hint.textContent = status[2];
            statusCell.append(hint);
        }

        if (outstanding) {
            const amount = document.createElement("small");
            amount.className = "order-amount-due";
            amount.textContent = "€" +
                Number(outstanding.payment.amount).toFixed(2) + " due";

            statusCell.append(amount);
        }

        // Available actions for this order
        const actionCell = document.createElement("td");
        const actions = document.createElement("div");

        actions.className = "order-actions";

        // Every action is a button of the same size, in the same order:
        // pay (main action), View Details, then Cancel (destructive) last
        let cancelButton = null;

        if (outstanding) {
            cancelButton = outstanding.actions.querySelector(".cancel-order-button");
            actions.append(...Array.from(outstanding.actions.children)
                .filter(function (button) { return button !== cancelButton; }));
        }

        const link = document.createElement("a");
        link.href = "client_orders.html?order=" + order.order_id;
        link.className = "btn btn-outline btn-small";
        link.textContent = "View Details";

        // "Pay Extra Fee" already opens Order Details
        if (!outstanding ||
            outstanding.payment.purpose !== "rto_adjustment" ||
            Number(outstanding.payment.deadline_expired) === 1) {

            actions.append(link);
        }

        if (cancelButton) {
            actions.append(cancelButton);
        }

        actionCell.append(actions);

        row.append(idCell, dateCell, originCell, destinationCell, productsCell, statusCell, actionCell);
        tableBody.append(row);
    });
}


// Loads the orders of the logged-in client
async function loadOrders() {
    const tableBody = document.getElementById("orderRows");
    const requestId = ++ordersRequestId;

    try {
        const response = await fetch("api/orders.php", {
            method: "GET",
            credentials: "same-origin",
            cache: "no-store"
        });

        const result = await response.json();

        if (!response.ok || !result.ok) {
            throw new Error(result.error || "Could not load orders.");
        }

        if (requestId !== ordersRequestId) return;

        allOrders = result.data;
        renderOrders();

    } catch (error) {
        if (requestId !== ordersRequestId) return;

        const row = document.createElement("tr");
        const cell = document.createElement("td");

        cell.colSpan = 7;
        cell.className = "empty-row";
        cell.textContent = error.message;

        row.append(cell);
        tableBody.replaceChildren(row);
    }
}


// Filter buttons
document.querySelectorAll(".order-filter").forEach(button => {
    button.addEventListener("click", () => {
        selectOrderFilter(button.dataset.filter);
    });
});

document.getElementById("paymentsRequiredCard").addEventListener("click", () => {
    selectOrderFilter("required");
});


// Receives the outstanding payments and actions from payment-panel.js
document.addEventListener("cms:outstanding-payments", event => {
    outstandingPayments = event.detail;

    updateOrdersSummary();
    loadOrders();
});

loadOrders();