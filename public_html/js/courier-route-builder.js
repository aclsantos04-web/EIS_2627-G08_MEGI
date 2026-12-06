/* =========================================================
   courier-route-builder.js — WP2 ROUTE POOLING
   1. Load the paid orders and the courier's vehicles
   2. Tick orders (in delivery order) and choose a vehicle
   3. See the total weight / volume against the vehicle's limits
      and the multi-stop route on the map
   4. Create the route (the server checks the capacity again)
   ========================================================= */

const ordersBox = document.getElementById("poolOrders");
const vehicleSelect = document.getElementById("poolVehicle");
const buildButton = document.getElementById("buildRoute");
const builderError = document.getElementById("builderError");

let orders = [];            // orders that can be pooled
let vehicles = [];          // the courier's vehicles
let maxOrders = 10;
let selectedIds = [];       // ticked orders, in the order they were ticked
let map = null;             // the Leaflet map, redrawn when the selection changes
let mapTimer = null;
let busy = false;


/* ---------------------------------------------------------
   1. LOAD
   --------------------------------------------------------- */
async function loadBuilder() {
    let data;
    try {
        data = await fetchPoolData();                     // fleet-api.js
    } catch (error) {
        showNotice("Could not load the orders", error.message, null);
        return;
    }

    orders = data.orders;
    vehicles = data.vehicles;
    maxOrders = data.max_orders;

    // One route at a time: finish the current one first
    if (data.has_active_route) {
        showNotice(
            "You already have an active route",
            "Finish or cancel it before building a new one.",
            { text: "Go to Active Route", href: "courier-active-route.html" }
        );
        return;
    }

    if (orders.length === 0) {
        showNotice(
            "No orders to pool",
            "There are no paid orders waiting for a courier right now.",
            { text: "See available orders", href: "courier-available-orders.html" }
        );
        return;
    }

    renderVehicles();
    renderOrders();
    updateSummary();
}

// Replaces the builder with a message (validation.js)
function showNotice(title, text, button) {
    document.getElementById("builderLayout").hidden = true;
    const box = document.getElementById("builderNotice");
    box.replaceChildren();
    box.hidden = false;
    box.className = "card";
    box.append(createEmptyState("ti-route-off", title, text, button || undefined));
}


/* ---------------------------------------------------------
   2. ORDERS AND VEHICLES
   --------------------------------------------------------- */
function renderVehicles() {
    vehicleSelect.replaceChildren(new Option("Select Vehicle", ""));

    vehicles.forEach(function (vehicle) {
        const option = document.createElement("option");
        option.value = vehicle.vehicle_id;
        option.textContent = vehicle.type_name + " - " + vehicle.license_plate +
            " (up to " + vehicle.max_weight_kg + " kg, " + vehicle.max_vol_m3 + " m³)" +
            (vehicle.problem ? " — " + vehicle.problem : "");
        option.disabled = vehicle.problem !== "";
        vehicleSelect.append(option);
    });
}

// One card per order, with a tick box
function renderOrders() {
    ordersBox.replaceChildren();

    orders.forEach(function (order) {
        const card = document.createElement("label");
        card.className = "pool-order";

        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.value = order.order_id;
        checkbox.addEventListener("change", function () {
            toggleOrder(order.order_id, checkbox.checked);
        });

        const info = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = "Order #" + order.order_id + " · " + order.delivery_type;
        const places = document.createElement("span");
        places.textContent = order.origin_address + " → " + order.dest_address;
        const details = document.createElement("small");
        details.className = "text-muted";
        details.textContent = order.weight_kg + " kg · " + order.volume_m3 + " m³ · " +
            order.distance_km + " km · for " + order.client_name;
        info.append(title, document.createElement("br"), places, document.createElement("br"), details);

        // Shows the stop number once ticked
        const number = document.createElement("span");
        number.className = "stop-number";

        card.append(checkbox, info, number);
        card.dataset.orderId = order.order_id;
        ordersBox.append(card);
    });
}

function toggleOrder(orderId, checked) {
    builderError.textContent = "";

    if (checked) {
        if (selectedIds.length >= maxOrders) {
            builderError.textContent = "A route can combine at most " + maxOrders + " orders.";
            ordersBox.querySelector("input[value='" + orderId + "']").checked = false;
            return;
        }
        selectedIds.push(orderId);
    } else {
        selectedIds = selectedIds.filter(function (id) { return id !== orderId; });
    }

    updateSummary();
}

vehicleSelect.addEventListener("change", function () {
    builderError.textContent = "";
    updateSummary();
});


/* ---------------------------------------------------------
   3. TOTALS, CAPACITY AND MAP
   --------------------------------------------------------- */
function getSelectedOrders() {
    return selectedIds.map(function (id) {
        return orders.find(function (order) { return order.order_id === id; });
    });
}

function getSelectedVehicle() {
    return vehicles.find(function (vehicle) {
        return String(vehicle.vehicle_id) === vehicleSelect.value;
    });
}

// Fills one capacity bar: used / limit, red when over the limit
function showCapacity(fillId, textId, used, limit, unit) {
    const fill = document.getElementById(fillId);
    const text = document.getElementById(textId);
    const rounded = Math.round(used * 1000) / 1000;

    if (limit === undefined) {
        text.textContent = rounded + " " + unit;
        fill.style.width = "0";
        fill.classList.remove("over");
        return false;
    }

    text.textContent = rounded + " / " + limit + " " + unit;
    fill.style.width = Math.min(100, (used / limit) * 100) + "%";
    fill.classList.toggle("over", used > limit);
    return used > limit;
}

function updateSummary() {
    const selected = getSelectedOrders();
    const vehicle = getSelectedVehicle();

    // Stop numbers on the cards
    ordersBox.querySelectorAll(".pool-order").forEach(function (card) {
        const position = selectedIds.indexOf(Number(card.dataset.orderId));
        card.classList.toggle("selected", position !== -1);
        card.querySelector(".stop-number").textContent = position === -1 ? "" : "Stop " + (position + 1);
    });

    // Total load of the ticked orders
    let weight = 0;
    let volume = 0;
    selected.forEach(function (order) {
        weight += order.weight_kg;
        volume += order.volume_m3;
    });

    document.getElementById("selectedCount").textContent = selected.length === 0
        ? "No orders selected."
        : selected.length + (selected.length === 1 ? " order selected." : " orders selected.");

    const tooHeavy = showCapacity("weightFill", "weightText", weight, vehicle ? vehicle.max_weight_kg : undefined, "kg");
    const tooBig = showCapacity("volumeFill", "volumeText", volume, vehicle ? vehicle.max_vol_m3 : undefined, "m³");

    if (vehicle && (tooHeavy || tooBig)) {
        builderError.textContent = "These orders don't fit in " + vehicle.license_plate +
            ". Remove an order or choose a bigger vehicle.";
    } else if (builderError.textContent.startsWith("These orders don't fit")) {
        builderError.textContent = "";
    }

    buildButton.disabled = busy || selected.length === 0 || !vehicle || tooHeavy || tooBig;

    scheduleMapRedraw(selected);
}

// The map asks OSRM for the road route, so wait until the courier
// stops clicking before drawing it again
function scheduleMapRedraw(selected) {
    clearTimeout(mapTimer);
    mapTimer = setTimeout(function () {
        if (map !== null) {
            map.remove();                                 // Leaflet: delete the old map
        }
        map = drawRouteMap("map", routePointsFromStops(selected));   // route-map.js
    }, 400);
}


/* ---------------------------------------------------------
   4. CREATE THE ROUTE
   --------------------------------------------------------- */
buildButton.addEventListener("click", async function () {
    if (busy) {
        return;
    }

    busy = true;
    buildButton.disabled = true;
    builderError.textContent = "";

    try {
        await buildPooledRoute(selectedIds, Number(vehicleSelect.value));   // fleet-api.js
        window.location.href = "courier-active-route.html";
    } catch (error) {
        // e.g. another courier took one of the orders meanwhile
        builderError.textContent = error.message;
        busy = false;

        if (error.status === 409) {
            selectedIds = [];
            loadBuilder();                                // show what is still available
        } else {
            updateSummary();
        }
    }
});


/* ---------------------------------------------------------
   START
   --------------------------------------------------------- */
loadBuilder();
