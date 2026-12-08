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

const ORDER_STATUSES = {
    pending_payment: ["Pending Payment", "badge-warning"],
    paid: ["Paid", "badge-success"],
    initiated: ["Initiated", "badge-warning"],
    in_progress: ["In Progress", "badge-info"],
    rto_hold: ["RTO Hold", "badge-danger"],
    completed: ["Completed", "badge-success"],
    returned: ["Returned", "badge-warning"],
    cancelled: ["Cancelled", "badge-danger"]
};

let ordersRequestId = 0;

async function loadOrders() {
    const tableBody = document.getElementById("orderRows");
    const requestId = ++ordersRequestId;

    // Load the orders of the logged-in client from the database
    let orders;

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

        orders = result.data;                // newest first (sorted by the DAO)

    } catch (error) {
        if (requestId !== ordersRequestId) return;

        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 6;
        cell.className = "empty-row";
        cell.textContent = error.message;
        row.append(cell);
        tableBody.replaceChildren(row);
        return;
    }

    // Ignore an older response if a new request has already been made
    if (requestId !== ordersRequestId) return;

    tableBody.replaceChildren();

    // No orders yet: a friendly message with a link to New Order
    if (orders.length === 0) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 6;
        cell.className = "empty-row";
        cell.append("You haven't placed any orders yet. ");
        const link = document.createElement("a");
        link.href = "client_new_order.html";
        link.textContent = "Place your first order";
        cell.append(link);
        row.append(cell);
        tableBody.append(row);
        return;
    }

    orders.forEach(function (order) {
        const row = document.createElement("tr");

        ["#" + order.order_id, order.origin_address, order.dest_address].forEach(function (text) {
            const cell = document.createElement("td");
            cell.textContent = text;
            row.append(cell);
        });

        const statusCell = document.createElement("td");
        const badge = document.createElement("span");
        const status = ORDER_STATUSES[order.status] || [order.status, "badge-info"];
        badge.className = "badge " + status[1];
        badge.textContent = status[0];
        statusCell.append(badge);

        const dateCell = document.createElement("td");
        dateCell.textContent = new Date(order.created_at.replace(" ", "T")).toLocaleDateString("en-GB");

        const actionCell = document.createElement("td");
        const link = document.createElement("a");
        link.href = "client_orders.html?order=" + order.order_id;
        link.className = "btn btn-primary btn-small";
        link.textContent = "View";
        actionCell.append(link);

        row.append(statusCell, dateCell, actionCell);
        tableBody.append(row);
    });
}

// Refresh the order list after a successful payment (payment-panel.js)
document.addEventListener("cms:payment-confirmed", loadOrders);

loadOrders();