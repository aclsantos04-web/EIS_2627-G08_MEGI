/* =========================================================
   courier-active-route.js — LOGIC FOR courier-active-route.html
   The courier's route comes from the server (fleet-api.js).

   Page layout:
   1. Top: route title, status pill and progress ("1 of 3 delivered")
   2. Map + "Next stop" card: the ONE thing to do now
        - not started -> choose a vehicle and Start Route
        - pickup      -> weigh the parcel and Confirm Pickup (WP4)
        - drop-off    -> Register Proof of Delivery
   3. Bottom: one card per order (same number as its map pins)

   Rules shown here (and checked again by the server):
   - the parcel is weighed only when it is picked up, i.e. after
     the route has started
   - stops can be reordered only before the route starts
   - an order on RTO hold is not delivered until it is resolved
   ========================================================= */

const vehicleSelect = document.getElementById("vehicle");
const routeError = document.getElementById("routeError");
const startButton = document.getElementById("startDelivery");
const cancelButton = document.getElementById("cancelOrder");

let route = null;
let busy = false;
let map = null;             // Leaflet map, redrawn when the stops change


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
            "No active route",
            "Accept an order on Available Orders, or combine several orders in the Route Builder, to see it here."
        );
        return;
    }

    showRoute();
}

// Friendly empty state instead of the route (validation.js)
function showNoRoute(title, text) {
    document.getElementById("routeLayout").hidden = true;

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

// Reloads the route from the server and redraws everything
async function reloadRoute() {
    const chosenVehicle = vehicleSelect.value;
    route = await fetchActiveRoute();

    if (route === null) {
        // The last order was resolved: the route is over
        window.location.href = "courier-completed-orders.html";
        return;
    }

    showRoute();
    if (route.vehicle === null && chosenVehicle !== "") {
        vehicleSelect.value = chosenVehicle;              // keep the courier's choice
        showLoad();
    }
}


/* ---------------------------------------------------------
   2. SMALL HELPERS
   --------------------------------------------------------- */
function el(tag, className, text) {
    const element = document.createElement(tag);
    if (className) {
        element.className = className;
    }
    if (text !== undefined) {
        element.textContent = text;
    }
    return element;
}

function isStarted() {
    return route.status === "in_progress";
}

// Delivered or returned: nothing left to do for this order
function isFinished(stop) {
    return Boolean(stop.delivered_at) || ["completed", "returned"].includes(stop.order_status);
}

// The order's number on this route (the number on its map pins)
function numberOf(stop) {
    return route.stops.indexOf(stop) + 1;
}


/* ---------------------------------------------------------
   3. SHOW THE ROUTE
   --------------------------------------------------------- */
function showRoute() {
    document.getElementById("noActiveOrder").hidden = true;
    document.getElementById("routeLayout").hidden = false;
    routeError.textContent = "";

    const count = route.stops.length;
    document.getElementById("activeOrderTitle").textContent = count === 1
        ? "Order #" + route.stops[0].order_id
        : "Route #" + route.route_id + " · " + count + " orders";

    showStatus();
    showProgress();
    renderVehicles();
    showLoad();
    renderOrders();
    showSavings();
    redrawMap();                                          // also fills "Next stop"
}

// Status pill + which buttons can be used
function showStatus() {
    const pill = document.getElementById("statusPill");
    pill.className = "status-pill " + route.status;
    pill.textContent = isStarted() ? "In progress" : "Not started";

    const hasHold = route.stops.some(function (stop) { return stop.order_status === "rto_hold"; });

    startButton.hidden = isStarted();
    startButton.disabled = busy || hasHold;
    cancelButton.disabled = busy || hasHold;
    cancelButton.textContent = route.stops.length === 1 ? "Cancel Order" : "Cancel Route";
}

// Progress bar at the top: "1 of 3 orders delivered"
function showProgress() {
    const done = route.progress.done;
    const total = route.progress.total;

    document.getElementById("progressText").textContent =
        done + " of " + total + (total === 1 ? " order" : " orders") + " delivered";
    document.getElementById("progressFill").style.width =
        (total === 0 ? 0 : Math.round((done / total) * 100)) + "%";

    const pickedUp = route.stops.filter(function (stop) {
        return stop.picked_up && !isFinished(stop);
    }).length;
    document.getElementById("progressHint").textContent =
        pickedUp > 0 ? pickedUp + " in the vehicle" : "";
}

// The courier's vehicles; ones that can't take this load are disabled
// with the reason the server gave. Once chosen for the route, it is fixed.
function renderVehicles() {
    vehicleSelect.replaceChildren(new Option("Select Vehicle", ""));

    route.vehicles.forEach(function (vehicle) {
        const option = document.createElement("option");
        option.value = vehicle.vehicle_id;
        option.textContent = vehicle.type_name + " - " + vehicle.license_plate +
            (vehicle.problem ? " (" + vehicle.problem + ")" : "");
        option.disabled = vehicle.problem !== "" && !isStarted();
        vehicleSelect.append(option);
    });

    if (route.vehicle !== null) {
        vehicleSelect.value = String(route.vehicle.vehicle_id);
    }
    vehicleSelect.disabled = route.vehicle !== null;
}

// One quiet line: what is still on board / to collect, and how full the vehicle is
function showLoad() {
    const id = route.vehicle !== null ? String(route.vehicle.vehicle_id) : vehicleSelect.value;
    const vehicle = route.vehicles.find(function (v) { return String(v.vehicle_id) === id; });

    let text = "Load: " + route.load.weight_kg + " kg · " + route.load.volume_m3 + " m³";
    if (vehicle) {
        const share = Math.max(
            route.load.weight_kg / vehicle.max_weight_kg,
            route.load.volume_m3 / vehicle.max_vol_m3
        );
        text += " (" + Math.round(share * 100) + "% of the vehicle)";
    }
    document.getElementById("routeLoad").textContent = text;

    // A vehicle that no longer fits (e.g. after re-weighing, WP4)
    if (vehicle && vehicle.problem && isStarted()) {
        routeError.textContent = "The assigned vehicle cannot be used: " + vehicle.problem + ".";
    }
}

// Pooled routes: distance saved compared with one order at a time
function showSavings() {
    const box = document.getElementById("poolSavings");
    box.hidden = route.stops.length < 2;
    if (box.hidden) {
        return;
    }

    box.textContent = "";
    compareWithOneByOne(route.stops)                      // route-map.js
        .then(function (result) {
            box.textContent = Math.abs(result.saved) < 100
                ? "Same distance as delivering one order at a time."
                : result.saved > 0
                ? "Pooling saves " + formatKm(result.saved) + " (" + result.percent + "%) compared with one order at a time."
                : "One order at a time would be " + formatKm(-result.saved) + " shorter.";
        })
        .catch(function () {
            box.hidden = true;
        });
}

// Map through every stop still to do (route-map.js)
function redrawMap() {
    if (map !== null) {
        map.remove();
    }
    const points = routePointsFromStops(route.stops);
    map = drawRouteMap("map", points);
    showNextStop(points);
}


/* ---------------------------------------------------------
   4. NEXT STOP — the one thing to do now
   --------------------------------------------------------- */
function showNextStop(points) {
    const box = document.getElementById("nextStop");
    box.replaceChildren();

    // Not started: choose the vehicle and start
    if (!isStarted()) {
        box.append(
            el("div", "next-kind", "Ready to start"),
            el("p", "next-address",
                "Choose a vehicle and press Start Route. You weigh each parcel when you pick it up.")
        );
        return;
    }

    if (points.length === 0) {
        const onHold = route.stops.filter(function (stop) { return stop.order_status === "rto_hold"; });
        box.append(
            el("div", "next-kind", onHold.length > 0 ? "Waiting for RTO" : "All done"),
            el("p", "next-address", onHold.length > 0
                ? "Order " + onHold.map(numberOf).join(", ") + " is on hold. Do not deliver it until it is resolved."
                : "Every order on this route is finished.")
        );
        return;
    }

    const next = points[0];
    const stop = route.stops.find(function (s) { return s.order_id === next.orderId; });

    box.append(
        el("small", "text-muted", "Next stop"),
        el("div", "next-kind",
            (next.kind === "pickup" ? "Pick up" : "Deliver") + " order " + next.number + " (#" + next.orderId + ")"),
        el("p", "next-address", next.address)
    );

    const navigate = el("a", "btn btn-outline", "Open in Google Maps");
    navigate.href = googleMapsLink(next.coords);          // route-map.js
    navigate.target = "_blank";
    navigate.rel = "noopener";

    if (next.kind === "pickup") {
        box.append(createPickupForm(stop), navigate);
    } else {
        const deliver = el("a", "btn btn-success", "Register Proof of Delivery");
        deliver.href = "courier-proof-delivery.html?route=" + route.route_id + "&order=" + stop.order_id;
        box.append(navigate, deliver);
    }
}

// Pickup = weigh the parcel and confirm (WP4 re-weighing).
// A weight far above the declared one puts the order on RTO hold.
function createPickupForm(stop) {
    const wrapper = el("div");

    const group = el("div", "form-group");
    const label = el("label", "", "Actual weight (kg)");
    label.htmlFor = "actualWeight";

    const input = document.createElement("input");
    input.id = "actualWeight";
    input.type = "number";
    input.min = "0.001";
    input.max = "9999999.999";
    input.step = "0.001";
    input.placeholder = "Declared: " + stop.declared_weight_kg + " kg";

    const error = el("span", "error-message");
    error.setAttribute("role", "status");
    group.append(label, input, error);

    const confirm = el("button", "btn btn-primary", "Confirm Pickup");
    confirm.type = "button";

    input.addEventListener("input", function () {
        error.textContent = "";
    });

    confirm.addEventListener("click", async function () {
        const weight = Number(input.value);
        if (!input.value || !input.checkValidity() || !(weight > 0)) {
            error.textContent = "Please enter the weight you measured.";
            return;
        }
        if (busy) {
            return;
        }

        busy = true;
        confirm.disabled = true;
        try {
            await fleetRequest("api/reweighing.php", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ order_id: stop.order_id, real_weight_kg: weight })
            });
            busy = false;
            await reloadRoute();                          // next stop, map and progress
        } catch (err) {
            error.textContent = err.message;
            confirm.disabled = false;
            busy = false;
        }
    });

    wrapper.append(group, confirm);
    return wrapper;
}


/* ---------------------------------------------------------
   5. ORDER CARDS
   --------------------------------------------------------- */

// One status per order, in words the courier uses
function stageOf(stop) {
    if (stop.delivered_at || stop.order_status === "completed") {
        return { text: "Delivered", badge: "badge-success" };
    }
    if (stop.order_status === "returned") {
        return { text: "Returned to origin", badge: "badge-warning" };
    }
    if (stop.order_status === "rto_hold") {
        return { text: "On hold (weight)", badge: "badge-danger" };
    }
    if (stop.picked_up) {
        return { text: "Picked up", badge: "badge-info" };
    }
    return { text: "To pick up", badge: "badge-warning" };
}

function renderOrders() {
    const list = document.getElementById("routeStops");
    list.replaceChildren();

    const canReorder = !isStarted() && route.stops.length > 1;
    document.getElementById("ordersHint").textContent = canReorder
        ? "Use Earlier / Later to change the delivery order before you start."
        : "The number matches the pins on the map: green = pick up, red = deliver.";

    route.stops.forEach(function (stop, index) {
        const card = el("li", "order-card");
        card.classList.toggle("is-done", isFinished(stop));

        // Number, order and one status pill
        const head = el("div", "order-card-head");
        const stage = stageOf(stop);
        head.append(
            el("span", "order-number", String(index + 1)),
            el("strong", "", "Order #" + stop.order_id + " · " + stop.delivery_type),
            el("span", "badge " + stage.badge, stage.text)
        );
        card.append(head);

        // From / to
        const places = el("div", "order-places");
        const from = el("div");
        from.append(el("span", "", "From"), stop.origin_address);
        const to = el("div");
        to.append(el("span", "", "To"), stop.dest_address);
        places.append(from, to);
        card.append(places);

        // Client and load (actual weight once weighed)
        const weight = stop.real_weight_kg !== null
            ? stop.real_weight_kg + " kg (weighed)"
            : stop.declared_weight_kg + " kg declared";
        card.append(el("div", "order-meta", stop.client_name + " · " + weight + " · " + stop.volume_m3 + " m³"));

        if (stop.notes) {
            card.append(el("div", "order-note", stop.notes));
        }

        // RTO hold details and payment status (WP4)
        if (stop.order_status === "rto_hold") {
            const box = el("div", "rto-box");
            renderRtoPayment(stop, box);
            card.append(box);
        }

        // Before starting, the order of the stops can be changed
        if (canReorder) {
            const move = el("div", "order-move");
            [["Earlier", -1], ["Later", 1]].forEach(function (entry) {
                const button = el("button", "btn btn-outline btn-small", entry[0]);
                button.type = "button";
                button.setAttribute("aria-label", "Move order #" + stop.order_id + " " + entry[0].toLowerCase());
                button.disabled = (entry[1] === -1 && index === 0) ||
                    (entry[1] === 1 && index === route.stops.length - 1);
                button.addEventListener("click", function () {
                    moveStop(index, entry[1]);
                });
                move.append(button);
            });
            card.append(move);
        }

        list.append(card);
    });
}

// Moves one order earlier (-1) or later (+1) and saves the new order
async function moveStop(index, direction) {
    if (busy) {
        return;
    }

    const ids = route.stops.map(function (stop) { return stop.order_id; });
    const target = index + direction;
    [ids[index], ids[target]] = [ids[target], ids[index]];

    busy = true;
    routeError.textContent = "";
    try {
        await reorderRouteStops(route.route_id, ids);     // fleet-api.js
        busy = false;
        await reloadRoute();                              // new map, distance and time
    } catch (error) {
        routeError.textContent = error.message;
        busy = false;
    }
}

/* ---------------------------------------------------------
   6. RTO PAYMENT STATUS (WP4)
   --------------------------------------------------------- */

// Shows the reason for the hold, payment deadline and resolution options
function renderRtoPayment(stop, box) {
    const reason = el("p", "order-meta");
    const fee = el("div");
    const deadline = el("div", "order-meta");
    const paymentStatus = el("span", "badge badge-warning");
    paymentStatus.setAttribute("role", "status");
    const message = el("p", "text-muted", "Do not deliver this order while it is on hold.");

    const checkButton = el("button", "btn btn-outline btn-small", "Check Payment Status");
    checkButton.type = "button";

    const resumeButton = el("button", "btn btn-success btn-small", "Resume Delivery");
    resumeButton.type = "button";
    resumeButton.hidden = true;

    const paymentError = el("span", "error-message");

    box.append(reason, fee, deadline, paymentStatus, message, checkButton, resumeButton, paymentError);

    // Read the latest RTO information from the server
    async function checkPayment() {
        checkButton.disabled = true;
        resumeButton.hidden = true;
        paymentError.textContent = "";
        paymentStatus.className = "badge badge-warning";
        paymentStatus.textContent = "Checking payment...";

        try {
            const result = await fleetRequest(
                "api/rto.php?order_id=" + encodeURIComponent(stop.order_id)
            );

            reason.textContent = result.rto_reason ||
                ("Declared " + result.declared_weight_kg + " kg, weighed " + result.real_weight_kg + " kg.");

            fee.textContent = "Additional fee: €" + Number(result.rto_extra_fee).toFixed(2);

            // Display the payment deadline assigned to this order
            if (result.rto_payment_deadline) {
                const date = new Date(result.rto_payment_deadline.replace(" ", "T"));

                deadline.textContent = "Payment deadline: " + date.toLocaleString("en-GB", {
                    dateStyle: "medium",
                    timeStyle: "short"
                });
            } else {
                deadline.textContent = "";
            }

            if (Number(result.rto_extra_fee) === 0) {
                paymentStatus.className = "badge badge-info";
                paymentStatus.textContent = "No additional payment required";
                message.textContent = "The delivery can be resumed.";
                resumeButton.hidden = false;

            } else if (result.payment_confirmed) {
                paymentStatus.className = "badge badge-success";
                paymentStatus.textContent = "Payment confirmed";
                message.textContent = "Additional fee paid. The delivery can be resumed.";
                resumeButton.hidden = false;

            } else if (result.payment_pending) {
                paymentStatus.className = "badge badge-warning";
                paymentStatus.textContent = "Payment pending";
                message.textContent = "Waiting for payment confirmation.";

            } else if (result.deadline_expired) {
                paymentStatus.className = "badge badge-danger";
                paymentStatus.textContent = "Payment deadline expired";
                message.textContent = "This order is awaiting automatic expiration.";

            } else {
                paymentStatus.className = "badge badge-warning";
                paymentStatus.textContent = "Awaiting payment";
                message.textContent = "Waiting for the client to pay the additional fee.";
            }

        } catch (error) {

            // The order may have expired since the route was loaded
            if (error.status === 404 || error.status === 409) {
                try {
                    const currentRoute = await fetchActiveRoute();

                    if (currentRoute === null || !currentRoute.stops.some(function (currentStop) {
                        return currentStop.order_id === stop.order_id &&
                            currentStop.order_status === "rto_hold";
                    })) {
                        await reloadRoute();
                        return;
                    }
                } catch (reloadError) {
                    paymentError.textContent = reloadError.message;
                }
            }

            paymentStatus.className = "badge badge-danger";
            paymentStatus.textContent = "Payment status unavailable";
            paymentError.textContent = error.message;

        } finally {
            checkButton.disabled = false;
        }
    }

    // Resume the delivery after payment confirmation
    resumeButton.addEventListener("click", async function () {
        if (busy) {
            return;
        }

        busy = true;
        resumeButton.disabled = true;
        checkButton.disabled = true;
        paymentError.textContent = "";

        try {
            await fleetRequest("api/rto.php", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    order_id: stop.order_id,
                    decision: "resume"
                })
            });

            await reloadRoute();

        } catch (error) {
            paymentError.textContent = error.message;

        } finally {
            busy = false;
            resumeButton.disabled = false;
            checkButton.disabled = false;

            if (route !== null) {
                showStatus();
            }
        }
    });

    checkButton.addEventListener("click", checkPayment);
    checkPayment();
}

/* ---------------------------------------------------------
   7. BUTTONS
   --------------------------------------------------------- */

// The load line follows the vehicle the courier picks
vehicleSelect.addEventListener("change", function () {
    routeError.textContent = "";
    showLoad();
});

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
        busy = false;
        await reloadRoute();
    } catch (error) {
        routeError.textContent = error.message;           // e.g. vehicle too small
        busy = false;
        showStatus();
    }
});

// Cancel: the orders not finished go back to Available Orders
cancelButton.addEventListener("click", async function () {
    if (busy) {
        return;
    }

    if (route.stops.some(function (stop) { return stop.order_status === "rto_hold"; })) {
        routeError.textContent = "Resolve the RTO hold before cancelling this route.";
        return;
    }

    const what = route.stops.length === 1
        ? "order #" + route.stops[0].order_id
        : "this route (" + route.stops.length + " orders)";

    if (!confirm("Cancel " + what + "? Orders not yet delivered go back to the list of available orders.")) {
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
