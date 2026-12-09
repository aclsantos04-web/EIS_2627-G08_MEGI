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
    rto_expired: ["RTO Expired", "badge-danger"],
    completed: ["Completed", "badge-success"],
    returned: ["Returned", "badge-warning"],
    cancelled: ["Cancelled", "badge-danger"]
};

let ordersRequestId = 0;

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
        cell.colSpan = 7;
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
        cell.colSpan = 7;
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

        const idCell = document.createElement("td");
        idCell.className = "order-id";
        idCell.textContent = "#" + order.order_id;

        const dateCell = document.createElement("td");
        dateCell.textContent = new Date(order.created_at.replace(" ", "T")).toLocaleDateString("en-GB");

        const originCell = createAddressCell(order.origin_address);
        const destinationCell = createAddressCell(order.dest_address);
        const productsCell = createProductsCell(order.products);

        const statusCell = document.createElement("td");
        const badge = document.createElement("span");
        const status = ORDER_STATUSES[order.status] || [order.status, "badge-info"];
        badge.className = "badge " + status[1];
        badge.textContent = status[0];
        statusCell.append(badge);

        const actionCell = document.createElement("td");
        const link = document.createElement("a");
        link.href = "client_orders.html?order=" + order.order_id;
        link.className = "btn btn-primary btn-small";
        link.textContent = "View";
        actionCell.append(link);

        row.append(idCell, dateCell, originCell, destinationCell, productsCell, statusCell, actionCell);
        tableBody.append(row);
    });
}

// Refresh the order list after a successful payment (payment-panel.js)
document.addEventListener("cms:payment-confirmed", loadOrders);
document.addEventListener("cms:order-cancelled", loadOrders);

loadOrders();