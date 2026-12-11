/* =========================================================
   courier-route-builder.js — WP2 ROUTE POOLING
   1. Load the orders dispatch offered to the courier (WP3) and
      the courier's vehicles
   2. Tick orders (in delivery order) and choose a vehicle.
      Orders that would overload the vehicle can't be ticked.
   3. See the total weight / volume against the vehicle's limits (%),
      the multi-stop route on the map and the distance saved by
      pooling compared with one order at a time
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
let loadedAt = 0;           // when the offers were loaded (for the countdown)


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
    loadedAt = Date.now();
    selectedIds = [];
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
            "No orders offered to you",
            "Dispatch offers you orders close to where you are. When you get more than one offer, you can combine them here.",
            { text: "See available orders", href: "courier-available-orders.html" }
        );
        return;
    }

    document.getElementById("builderNotice").hidden = true;
    document.getElementById("builderLayout").hidden = false;

    const chosenVehicle = vehicleSelect.value;
    renderVehicles();
    vehicleSelect.value = chosenVehicle;
    renderOrders();
    updateSummary();
    tickOffers();
}

// New offers from dispatch (WP3) arrive while the page is open: reload
// the list every 10 s, but never while the courier is choosing orders
setInterval(function () {
    if (!busy && selectedIds.length === 0) {
        loadBuilder();
    }
}, 10000);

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

        // Time left to accept dispatch's offer (WP3)
        if (order.seconds_left !== null) {
            const timer = document.createElement("small");
            timer.className = "offer-timer";
            info.append(document.createElement("br"), timer);
        }

        // Why the order can't be added (too heavy / too big for the vehicle)
        const reason = document.createElement("small");
        reason.className = "no-fit-reason";
        info.append(reason);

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

    const percent = Math.round((used / limit) * 100);
    text.textContent = rounded + " / " + limit + " " + unit + " · " + percent + "%";
    fill.style.width = Math.min(100, percent) + "%";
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

    markOrdersThatDontFit(vehicle, weight, volume);

    buildButton.disabled = busy || selected.length === 0 || !vehicle || tooHeavy || tooBig;

    scheduleMapRedraw(selected);
}

// With a vehicle chosen, an order that would not fit next to the ones
// already ticked can't be ticked (it is greyed out with the reason)
function markOrdersThatDontFit(vehicle, weight, volume) {
    ordersBox.querySelectorAll(".pool-order").forEach(function (card) {
        const order = orders.find(function (o) { return o.order_id === Number(card.dataset.orderId); });
        const checkbox = card.querySelector("input");
        const reason = card.querySelector(".no-fit-reason");
        let problem = "";

        if (vehicle && !checkbox.checked) {
            const extraKg = weight + order.weight_kg - vehicle.max_weight_kg;
            const extraM3 = volume + order.volume_m3 - vehicle.max_vol_m3;
            if (extraKg > 0) {
                problem = "Doesn't fit: " + (Math.round(extraKg * 1000) / 1000) + " kg over the limit";
            } else if (extraM3 > 0) {
                problem = "Doesn't fit: " + (Math.round(extraM3 * 10000) / 10000) + " m³ over the limit";
            }
        }

        if (card.classList.contains("expired")) {
            problem = "Offer expired";
        }

        reason.textContent = problem;
        card.classList.toggle("no-fit", problem !== "");
        checkbox.disabled = problem !== "" || busy;
    });
}

// Counts down each offer; an expired offer can't be ticked any more
function tickOffers() {
    const elapsed = Math.floor((Date.now() - loadedAt) / 1000);
    let changed = false;

    ordersBox.querySelectorAll(".pool-order").forEach(function (card) {
        const order = orders.find(function (o) { return o.order_id === Number(card.dataset.orderId); });
        const timer = card.querySelector(".offer-timer");
        if (!order || order.seconds_left === null || !timer) {
            return;
        }

        const left = order.seconds_left - elapsed;
        timer.textContent = left > 0 ? "Offer expires in " + left + " s" : "";

        if (left <= 0 && !card.classList.contains("expired")) {
            card.classList.add("expired");
            card.querySelector("input").checked = false;
            selectedIds = selectedIds.filter(function (id) { return id !== order.order_id; });
            changed = true;
        }
    });

    if (changed) {
        updateSummary();
    }
}
setInterval(tickOffers, 1000);

// The map asks OSRM for the road route, so wait until the courier
// stops clicking before drawing it again
function scheduleMapRedraw(selected) {
    clearTimeout(mapTimer);
    mapTimer = setTimeout(function () {
        if (map !== null) {
            map.remove();                                 // Leaflet: delete the old map
        }
        map = drawRouteMap("map", routePointsFromStops(selected));   // route-map.js
        showPoolingSavings("poolSavings", selected);                // route-map.js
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
