/* =========================================================
   courier-active-route.js — LOGIC FOR courier-active-route.html
   The courier's route comes from the server (fleet-api.js):
   Initiated   -> choose a vehicle -> Start Delivery
   In Progress -> Complete Delivery (Proof of Delivery, one order at a time)
   Cancel      -> the orders go back to Available Orders
   A route can carry one order, or several (pooled route, WP2).
   Re-weighing -> record actual weight and check for RTO (WP4).
   Also: progress (X/Y delivered), load vs. vehicle capacity, pickups
   vs. drop-offs, reordering stops before starting, distance saved by
   pooling, and the next stop in Google Maps.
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
let map = null;             // Leaflet map, redrawn after the stops change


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
    showProgress();
    showCapacity();
    showPoolingSavings("poolSavings", stops);         // route-map.js
    redrawMap();
}

// Map through every stop still to do, and the next stop (route-map.js)
function redrawMap() {
    if (map !== null) {
        map.remove();
    }
    const points = routePointsFromStops(route.stops);
    map = drawRouteMap("map", points);
    showNextStop(points);
}

// "2/5 deliveries completed"
function showProgress() {
    const box = document.getElementById("routeProgress");
    const done = route.progress.done;
    const total = route.progress.total;

    box.hidden = false;
    document.getElementById("progressText").textContent =
        done + "/" + total + (total === 1 ? " delivery" : " deliveries") + " completed";
    document.getElementById("progressFill").style.width = (total === 0 ? 0 : (done / total) * 100) + "%";
}

// Remaining load against the vehicle on the route (or the one selected)
function showCapacity() {
    const chosenId = route.vehicle !== null ? String(route.vehicle.vehicle_id) : vehicleSelect.value;
    const vehicle = route.vehicles.find(function (v) { return String(v.vehicle_id) === chosenId; });
    const box = document.getElementById("routeCapacity");

    box.hidden = vehicle === undefined;
    if (!vehicle) {
        return;
    }

    fillCapacity("weightFill", "weightText", route.load.weight_kg, vehicle.max_weight_kg, "kg");
    fillCapacity("volumeFill", "volumeText", route.load.volume_m3, vehicle.max_vol_m3, "m³");
}

function fillCapacity(fillId, textId, used, limit, unit) {
    const percent = Math.round((used / limit) * 100);
    document.getElementById(textId).textContent = used + " / " + limit + " " + unit + " · " + percent + "%";
    const fill = document.getElementById(fillId);
    fill.style.width = Math.min(100, percent) + "%";
    fill.classList.toggle("over", used > limit);
}

// The first point still to visit, with a Google Maps link to it
function showNextStop(points) {
    const box = document.getElementById("nextStop");
    box.hidden = points.length === 0;
    if (points.length === 0) {
        return;
    }

    const next = points[0];
    document.getElementById("nextStopText").textContent =
        (next.kind === "pickup" ? "Pick up · " : "Deliver · ") + next.label;
    document.getElementById("navigateNext").href = googleMapsLink(next.coords);   // route-map.js
}

// Moves one stop up (-1) or down (+1) and saves the new order
async function moveStop(index, direction) {
    if (busy) {
        return;
    }

    const ids = route.stops.map(function (stop) { return stop.order_id; });
    const target = index + direction;
    if (target < 0 || target >= ids.length) {
        return;
    }
    [ids[index], ids[target]] = [ids[target], ids[index]];

    busy = true;
    routeError.textContent = "";
    try {
        await reorderRouteStops(route.route_id, ids);          // fleet-api.js
        const chosenVehicle = vehicleSelect.value;
        route = await fetchActiveRoute();
        busy = false;
        showRoute();                                          // new map, distance and time
        vehicleSelect.value = chosenVehicle;                  // keep the courier's choice
        showCapacity();
        showStatus();
    } catch (error) {
        routeError.textContent = error.message;
        busy = false;
        showStatus();
    }
}

// One line per order: where from, where to, load, client and state
function renderStops(stops) {
    const list = document.getElementById("routeStops");
    list.replaceChildren();

    const canReorder = route.status === "initiated" && stops.length > 1;
    document.getElementById("reorderHint").hidden = !canReorder;

    stops.forEach(function (stop, index) {
        const item = document.createElement("li");

        const title = document.createElement("strong");
        title.textContent = "Order #" + stop.order_id + " · " + stop.delivery_type;

        // Before starting, the stops can be put in another order
        if (canReorder) {
            const move = document.createElement("span");
            move.className = "stop-move";
            [["↑", -1, "Move up"], ["↓", 1, "Move down"]].forEach(function (entry) {
                const button = document.createElement("button");
                button.type = "button";
                button.className = "btn btn-outline btn-small";
                button.textContent = entry[0];
                button.title = entry[2];
                button.setAttribute("aria-label", entry[2] + ": order #" + stop.order_id);
                button.disabled = (entry[1] === -1 && index === 0) ||
                    (entry[1] === 1 && index === stops.length - 1);
                button.addEventListener("click", function () {
                    moveStop(index, entry[1]);
                });
                move.append(button);
            });
            title.append(move);
        }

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
        } else if (["initiated", "in_progress"].includes(stop.order_status)) {
            // Pickup done (parcel weighed) or still to collect
            const stage = document.createElement("span");
            stage.className = stop.picked_up ? "badge badge-info" : "badge badge-warning";
            stage.textContent = stop.picked_up ? "Picked up · to deliver" : "To pick up";
            item.append(" ", stage);
        } else if (stop.order_status === "returned") {
            const returned = document.createElement("span");
            returned.className = "badge badge-warning";
            returned.textContent = "Returned to Origin";
            item.append(" ", returned);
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

        // Actual weight recorded during pickup (WP4)
        if (!stop.delivered_at && stop.order_status !== "returned") {
            renderReweighing(stop, item);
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
    const hasHold = route.stops.some(stop => stop.order_status === "rto_hold");
    const canDeliver = route.stops.some(stop =>
        !stop.delivered_at && stop.order_status === "in_progress" && stop.reweighed_at
    );

    const selectedVehicle = route.vehicles.find(vehicle =>
        String(vehicle.vehicle_id) === String(vehicleSelect.value)
    );

    const vehicleProblem = selectedVehicle && selectedVehicle.problem;

    startButton.disabled = busy || started || hasHold;
    completeButton.disabled = busy || !started || !canDeliver || Boolean(vehicleProblem);
    cancelButton.disabled = busy || hasHold;

    if (hasHold) {
        statusField.value += " · RTO Hold";
    }
    
    // Warn the courier if re-weighing makes the remaining load unsuitable for the assigned vehicle (WP4)
    if (vehicleProblem) {
        routeError.textContent = "The assigned vehicle cannot be used: " + vehicleProblem + ".";
        routeError.hidden = false;
    }
}


/* ---------------------------------------------------------
   3. RE-WEIGHING (WP4)
   --------------------------------------------------------- */

// Shows the weight check for each order on the route
function renderReweighing(stop, item) {
    const box = document.createElement("div");
    box.style.marginTop = "10px";

    // RTO information comes directly from the RTO API
    if (stop.order_status === "rto_hold") {
        renderRtoPayment(stop, box);
        item.append(box);
        return;
    }

    // Declared weight must be provided by the route API
    if (stop.declared_weight_kg === undefined || stop.reweighed_at === undefined) {
        const message = document.createElement("small");
        message.className = "text-muted";
        message.textContent = "Weight information is unavailable.";
        box.append(message);
        item.append(box);
        return;
    }

    const declared = document.createElement("small");
    declared.className = "text-muted";
    declared.textContent = "Declared weight: " + stop.declared_weight_kg + " kg";
    box.append(declared, document.createElement("br"));

    // If already reweighed, show the result instead of another input
    if (stop.reweighed_at !== null) {
        const actual = document.createElement("small");
        actual.textContent = "Actual weight: " + stop.real_weight_kg + " kg";

        box.append(actual, document.createElement("br"));

        const confirmed = document.createElement("span");
        confirmed.className = "badge badge-success";
        confirmed.textContent = "Weight confirmed";
        box.append(confirmed);

        item.append(box);
        return;
    }

    // Re-weighing is available in Initiated or In Progress
    if (!["initiated", "in_progress"].includes(stop.order_status)) {
        return;
    }

    const label = document.createElement("label");
    label.htmlFor = "actualWeight_" + stop.order_id;
    label.textContent = "Actual weight (kg)";

    const weightInput = document.createElement("input");
    weightInput.id = label.htmlFor;
    weightInput.type = "number";
    weightInput.min = "0.001";
    weightInput.max = "9999999.999";
    weightInput.step = "0.001";
    weightInput.placeholder = "Enter actual weight";

    const confirmButton = document.createElement("button");
    confirmButton.type = "button";
    confirmButton.className = "btn btn-primary btn-small";
    confirmButton.textContent = "Confirm Weight";
    confirmButton.style.marginTop = "8px";

    const weightError = document.createElement("span");
    weightError.className = "error-message";
    weightError.setAttribute("role", "status");

    weightInput.addEventListener("input", function () {
        weightError.textContent = "";
    });

    confirmButton.addEventListener("click", async function () {
        if (busy) {
            return;
        }

        const actualWeight = Number(weightInput.value);

        if (!weightInput.value || !weightInput.checkValidity() ||
            !Number.isFinite(actualWeight) || actualWeight <= 0) {
            weightError.textContent = "Please enter a valid actual weight.";
            return;
        }

        weightError.textContent = "";
        busy = true;
        confirmButton.disabled = true;
        weightInput.disabled = true;
        showStatus();

        try {
            await fleetRequest("api/reweighing.php", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    order_id: stop.order_id,
                    real_weight_kg: actualWeight
                })
            });

            // Reload the route to show the updated weight and order status
            window.location.reload();

        } catch (error) {
            weightError.textContent = error.message;
            confirmButton.disabled = false;
            weightInput.disabled = false;
            busy = false;
            showStatus();
        }
    });

    box.append(label, weightInput, confirmButton, weightError);
    item.append(box);
}


/* ---------------------------------------------------------
   4. RTO PAYMENT STATUS (WP4)
   --------------------------------------------------------- */

// Shows the reason for the hold and checks the additional payment
function renderRtoPayment(stop, box) {
    const declared = document.createElement("small");
    declared.className = "text-muted";

    const actual = document.createElement("small");

    const reason = document.createElement("p");
    reason.className = "order-notes";

    const fee = document.createElement("small");

    const paymentStatus = document.createElement("span");
    paymentStatus.className = "badge badge-warning";
    paymentStatus.setAttribute("role", "status");

    const message = document.createElement("p");
    message.className = "text-muted";
    message.textContent = "Do not deliver this order while it is on RTO hold.";

    const checkButton = document.createElement("button");
    checkButton.type = "button";
    checkButton.className = "btn btn-outline btn-small";
    checkButton.textContent = "Check Payment Status";
    checkButton.style.marginTop = "8px";

    const paymentError = document.createElement("span");
    paymentError.className = "error-message";

    box.append(
        declared, document.createElement("br"),
        actual, document.createElement("br"),
        reason, fee, document.createElement("br"),
        paymentStatus, message, checkButton, paymentError
    );

    // Read the latest RTO information from the server
    async function checkPayment() {
        checkButton.disabled = true;
        paymentError.textContent = "";
        paymentStatus.className = "badge badge-warning";
        paymentStatus.textContent = "Checking Payment...";

        try {
            const result = await fleetRequest(
                "api/rto.php?order_id=" + encodeURIComponent(stop.order_id)
            );

            declared.textContent = "Declared weight: " + result.declared_weight_kg + " kg";
            actual.textContent = "Actual weight: " + result.real_weight_kg + " kg";
            reason.textContent = result.rto_reason || "Delivery on hold due to weight discrepancy.";
            fee.textContent = "Additional fee: €" + Number(result.rto_extra_fee).toFixed(2);

            if (Number(result.rto_extra_fee) === 0) {
                paymentStatus.className = "badge badge-info";
                paymentStatus.textContent = "No Additional Payment Required";
                message.textContent = "Awaiting RTO resolution. Do not deliver this order.";

            } else if (result.payment_confirmed) {
                paymentStatus.className = "badge badge-success";
                paymentStatus.textContent = "Payment Confirmed";
                message.textContent = "Additional fee paid. Awaiting RTO resolution.";

            } else {
                paymentStatus.className = "badge badge-warning";
                paymentStatus.textContent = "Awaiting Payment";
                message.textContent = "Waiting for the client to pay the additional fee.";
            }

        } catch (error) {
            paymentStatus.className = "badge badge-danger";
            paymentStatus.textContent = "Payment Status Unavailable";
            paymentError.textContent = error.message;

        } finally {
            checkButton.disabled = false;
        }
    }

    checkButton.addEventListener("click", checkPayment);

    // Check the payment when the route is displayed
    checkPayment();
}


// The capacity bars follow the vehicle the courier picks
vehicleSelect.addEventListener("change", function () {
    routeError.textContent = "";
    showCapacity();
    showStatus();
});


/* ---------------------------------------------------------
   5. BUTTONS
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
        renderStops(route.stops);
        renderVehicles();
        vehicleSelect.disabled = true;
        showCapacity();
    } catch (error) {
        routeError.textContent = error.message;           // e.g. vehicle too small
    } finally {
        busy = false;
        showStatus();
    }
});

// Complete: Proof of Delivery for the next order not delivered yet
completeButton.addEventListener("click", function () {
    if (busy) {
        return;
    }

    const next = route.stops.find(function (stop) {
        return !stop.delivered_at && stop.order_status === "in_progress" && stop.reweighed_at;
    });

    if (next === undefined) {
        routeError.textContent = "There are no weighed orders ready for delivery on this route.";
        return;
    }

    window.location.href = "courier-proof-delivery.html?route=" + route.route_id + "&order=" + next.order_id;
});

// Cancel: the orders go back to the list of available orders
cancelButton.addEventListener("click", async function () {
    if (busy) {
        return;
    }

    if (route.stops.some(stop => stop.order_status === "rto_hold")) {
        routeError.textContent = "Resolve the RTO hold before cancelling this route.";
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
        showStatus();
    }
});


/* ---------------------------------------------------------
   START
   --------------------------------------------------------- */
loadRoute();