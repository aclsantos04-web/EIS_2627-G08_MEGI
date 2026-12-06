/* =========================================================
   courier-active-route.js — LOGIC FOR courier-active-route.html
   The courier's route comes from the server (fleet-api.js):
   Initiated   -> choose a vehicle -> Start Delivery
   In Progress -> Complete Delivery (Proof of Delivery, one order at a time)
   Cancel      -> the orders go back to Available Orders
   A route can carry one order, or several (pooled route, WP2).
   ========================================================= */

const STATUS_TEXT = {
    initiated: "Initiated",
    in_progress: "In Progress"
};

const vehicleSelect = document.getElementById("vehicle");
const statusField = document.getElementById("status");
const routeError = document.getElementById("routeError");
const startButton = document.getElementById("startDelivery");
const completeButton = document.getElementById("completeDelivery");
const cancelButton = document.getElementById("cancelOrder");

let route = null;
let busy = false;


/* ---------------------------------------------------------
   1. LOAD
   --------------------------------------------------------- */
async function loadRoute() {
    try {
        route = await fetchActiveRoute();                 // fleet-api.js
    } catch (error) {
        showNoRoute("Could not load your route", error.message);
        return;
    }

    if (route === null) {
        showNoRoute(
            "No active order",
            "Accept an order on Available Orders, or combine several orders in the Route Builder, to see it here."
        );
        return;
    }

    showRoute();
}

// Friendly empty state instead of the route (validation.js)
function showNoRoute(title, text) {
    document.getElementById("routeLayout").hidden = true;
    document.getElementById("activeOrderTitle").hidden = true;

    const box = document.getElementById("noActiveOrder");
    box.replaceChildren();
    box.hidden = false;
    box.className = "card";
    box.append(createEmptyState(
        "ti-route-off",
        title,
        text,
        { text: "See available orders", href: "courier-available-orders.html" }
    ));
}


/* ---------------------------------------------------------
   2. SHOW THE ROUTE
   --------------------------------------------------------- */
function showRoute() {
    const stops = route.stops;
    const first = stops[0];

    document.getElementById("activeOrderTitle").textContent =
        stops.length === 1 ? "Active Order #" + first.order_id : "Active Route #" + route.route_id;

    document.getElementById("routeName").textContent = stops.length === 1
        ? first.origin_address + " → " + first.dest_address
        : stops.length + " orders on one route";

    document.getElementById("routeLoad").textContent =
        "Total load: " + route.load.weight_kg + " kg · " + route.load.volume_m3 + " m³";

    // Several orders: the button cancels the whole route
    if (stops.length > 1) {
        cancelButton.textContent = "Cancel Route";
    }

    renderStops(stops);
    renderVehicles();
    showStatus();

    // Map through every stop not yet delivered (route-map.js)
    drawRouteMap("map", routePointsFromStops(stops));
}

// One line per order: where from, where to, load, client and state
function renderStops(stops) {
    const list = document.getElementById("routeStops");
    list.replaceChildren();

    stops.forEach(function (stop) {
        const item = document.createElement("li");

        const title = document.createElement("strong");
        title.textContent = "Order #" + stop.order_id + " · " + stop.delivery_type;

        const places = document.createElement("span");
        places.textContent = stop.origin_address + " → " + stop.dest_address;

        const details = document.createElement("small");
        details.className = "text-muted";
        details.textContent = stop.weight_kg + " kg · " + stop.volume_m3 + " m³ · for " + stop.client_name;

        item.append(title, document.createElement("br"), places, document.createElement("br"), details);

        if (stop.delivered_at) {
            const done = document.createElement("span");
            done.className = "badge badge-success";
            done.textContent = "Delivered";
            item.append(" ", done);
        } else if (stop.order_status === "rto_hold") {
            const hold = document.createElement("span");
            hold.className = "badge badge-danger";
            hold.textContent = "On hold (weight check)";
            item.append(" ", hold);
        }

        // The client's delivery notes
        if (stop.notes) {
            const notes = document.createElement("p");
            notes.className = "order-notes";
            notes.textContent = "Notes: " + stop.notes;
            item.append(notes);
        }

        list.append(item);
    });
}

// The courier's vehicles; ones that can't take this load are disabled
// with the reason the server gave
function renderVehicles() {
    vehicleSelect.replaceChildren(new Option("Select Vehicle", ""));

    route.vehicles.forEach(function (vehicle) {
        const option = document.createElement("option");
        option.value = vehicle.vehicle_id;
        option.textContent = vehicle.type_name + " - " + vehicle.license_plate +
            (vehicle.problem ? " (" + vehicle.problem + ")" : "");
        option.disabled = vehicle.problem !== "";
        vehicleSelect.append(option);
    });

    // A pooled route was built for one vehicle: keep it
    if (route.vehicle !== null) {
        vehicleSelect.value = String(route.vehicle.vehicle_id);
        vehicleSelect.disabled = true;
    }
}

// Buttons for the current status
function showStatus() {
    statusField.value = STATUS_TEXT[route.status];

    const started = route.status === "in_progress";
    startButton.disabled = started;
    completeButton.disabled = !started;
}


/* ---------------------------------------------------------
   3. BUTTONS
   --------------------------------------------------------- */

// Start: Initiated -> In Progress
startButton.addEventListener("click", async function () {
    if (busy) {
        return;
    }
    if (vehicleSelect.value === "") {
        routeError.textContent = "Please select a vehicle first.";
        return;
    }

    routeError.textContent = "";
    busy = true;
    startButton.disabled = true;

    try {
        await startRoute(route.route_id, Number(vehicleSelect.value));   // fleet-api.js
        route = await fetchActiveRoute();
        renderVehicles();
        vehicleSelect.disabled = true;
        showStatus();
    } catch (error) {
        routeError.textContent = error.message;           // e.g. vehicle too small
        startButton.disabled = false;
    } finally {
        busy = false;
    }
});

// Complete: Proof of Delivery for the next order not delivered yet
completeButton.addEventListener("click", function () {
    const next = route.stops.find(function (stop) {
        return !stop.delivered_at && stop.order_status === "in_progress";
    });

    if (next === undefined) {
        routeError.textContent = "There are no orders left to deliver on this route.";
        return;
    }

    window.location.href = "courier-proof-delivery.html?route=" + route.route_id + "&order=" + next.order_id;
});

// Cancel: the orders go back to the list of available orders
cancelButton.addEventListener("click", async function () {
    if (busy) {
        return;
    }

    const what = route.stops.length === 1
        ? "order #" + route.stops[0].order_id
        : "this route (" + route.stops.length + " orders)";

    if (!confirm("Cancel " + what + "? It will go back to the list of available orders.")) {
        return;
    }

    busy = true;
    try {
        await cancelRoute(route.route_id);                // fleet-api.js
        window.location.href = "courier-available-orders.html";
    } catch (error) {
        routeError.textContent = error.message;
        busy = false;
    }
});


/* ---------------------------------------------------------
   START
   --------------------------------------------------------- */
loadRoute();
