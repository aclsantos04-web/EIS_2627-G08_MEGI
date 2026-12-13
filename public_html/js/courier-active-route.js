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
   - the parcel is weighed when it is picked up: before starting the
     route ("Weigh at pickup" on the order card, order Initiated) or
     during it (Next stop card, order In Progress), as WP4 asks
   - stops can be reordered only before the route starts
   - an order on RTO hold (too heavy) is set aside: it stays linked
     to this courier, but the rest of the route goes on and the route
     can end. If the client pays, the courier resumes it: back on this
     route, or (route already ended) as a new order reserved for them
     in Available Orders. Unpaid past the deadline, it expires (WP4).
   ========================================================= */

const vehicleSelect = document.getElementById("vehicle");
const routeError = document.getElementById("routeError");
const startButton = document.getElementById("startDelivery");
const cancelButton = document.getElementById("cancelOrder");

let route = null;
let busy = false;
let map = null;             // Leaflet map, redrawn when the stops change
let heldFilter = "all";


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
            "Accept one or more orders on Available Orders to see your route here."
        );
    } else {
        showRoute();
    }

    loadHeldOrders();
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
        // The route is over (e.g. its last order was set aside on RTO hold)
        showNoRoute(
            "Route finished",
            "Nothing is left to deliver on this route. Find your next orders on Available Orders."
        );
    } else {
        showRoute();
        if (route.vehicle === null && chosenVehicle !== "") {
            vehicleSelect.value = chosenVehicle;          // keep the courier's choice
            showLoad();
        }
    }

    loadHeldOrders();
}

// Orders set aside on RTO hold from routes that already ended (WP4)
async function loadHeldOrders() {
    const section = document.getElementById("heldSection");
    const list = document.getElementById("heldOrders");

    let held = [];
    try {
        held = await fetchHeldOrders();                   // fleet-api.js
    } catch (error) {
        held = [];
    }

    list.replaceChildren();
    section.hidden = held.length === 0;

    held.forEach(function (order) {
        const card = el("li", "order-card");
        card.dataset.payment = order.rto_fee_paid ? "ready" : "waiting";

        const head = el("div", "order-card-head");

        head.append(
            el("strong", "", "Order #" + order.order_id + " · " + order.delivery_type),
            order.rto_fee_paid
                ? el("span", "badge badge-success", "Client paid · resuming")
                : el("span", "badge badge-danger", "Set aside · awaiting payment")
        );

        const places = el("div", "order-places");

        const from = el("div");
        from.append(el("span", "", "From"), order.origin_address);

        const to = el("div");
        to.append(el("span", "", "To"), order.dest_address);

        places.append(from, to);

        const rto = el("div", "rto-box");

        card.append(
            head,
            places,
            el("div", "order-meta", order.client_name),
            rto
        );

        list.append(card);

        renderRtoPayment(order, rto);
    });

    updateHeldFilters();
}

// Update held order filters and their counters
function updateHeldFilters() {
    const cards = Array.from(
        document.querySelectorAll("#heldOrders .order-card")
    );

    const waiting = cards.filter(function (card) {
        return card.dataset.payment === "waiting";
    }).length;

    const ready = cards.filter(function (card) {
        return card.dataset.payment === "ready";
    }).length;

    document.getElementById("heldAllCount").textContent = cards.length;
    document.getElementById("heldWaitingCount").textContent = waiting;
    document.getElementById("heldReadyCount").textContent = ready;

    let visible = 0;

    cards.forEach(function (card) {
        const matches = heldFilter === "all" ||
            card.dataset.payment === heldFilter;

        card.hidden = !matches;

        if (matches) {
            visible++;
        }
    });

    document.getElementById("heldFilterEmpty").hidden = visible !== 0;

    document.querySelectorAll(".held-filter").forEach(function (button) {
        const active = button.dataset.filter === heldFilter;

        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
    });
}


// Filter orders without requesting data from the server again
document.querySelectorAll(".held-filter").forEach(function (button) {
    button.addEventListener("click", function () {
        heldFilter = button.dataset.filter;
        updateHeldFilters();
    });
});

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

    startButton.hidden = isStarted();
    document.getElementById("routeLayout").classList.toggle(
        "route-started", isStarted()
    );
    startButton.disabled = busy;
    cancelButton.textContent = route.stops.length === 1 ? "Cancel Order" : "Cancel Route";
    cancelButton.disabled = busy;
}

// Progress bar based on pickups and deliveries
function showProgress() {
    const total = route.progress.total;

    const activeStops = route.stops.filter(function (stop) {
        return stop.order_status !== "rto_hold";
    });

    const collected = activeStops.filter(function (stop) {
        return stop.picked_up || isFinished(stop);
    }).length;

    const delivered = activeStops.filter(function (stop) {
        return stop.delivered_at || stop.order_status === "completed";
    }).length;

    const done = route.progress.done;

    const progress = total === 0
        ? 0
        : Math.round(((collected + done) / (total * 2)) * 100);

    const pickupText = el("span", "", collected + " of " + total + " collected");
    const pickupIcon = el("i", "ti ti-package");
    pickupText.prepend(pickupIcon);

    const deliveryText = el("span", "", delivered + " of " + total + " delivered");
    const deliveryIcon = el("i", "ti ti-truck");
    deliveryText.prepend(deliveryIcon);

    document.getElementById("progressText").replaceChildren(
        pickupText,
        deliveryText
    );

    document.getElementById("progressFill").style.width = progress + "%";
    document.getElementById("progressPercentage").textContent = progress + "%";

    const hints = [];

    // Orders on RTO hold: still waiting for the client, or already paid
    // and waiting for the courier to resume them (WP4)
    const held = route.stops.filter(function (stop) { return stop.order_status === "rto_hold"; });
    const heldPaid = held.filter(function (stop) { return stop.rto_fee_paid; }).length;

    if (held.length - heldPaid > 0) {
        hints.push((held.length - heldPaid) + " set aside (awaiting payment)");
    }
    if (heldPaid > 0) {
        hints.push(heldPaid + " paid by the client, resuming");
    }

    const returned = activeStops.filter(function (stop) {
        return stop.order_status === "returned";
    }).length;

    if (returned > 0) {
        hints.push(returned + " returned to origin");
    }

    document.getElementById("progressHint").textContent = hints.join(" · ");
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
    // Allow vehicle changes before the route starts
    vehicleSelect.disabled = isStarted();

    // Display the assigned vehicle once the route has started
    const assigned = route.vehicle !== null && isStarted();
    
    const assignedVehicle = document.getElementById("assignedVehicle");

    vehicleSelect.hidden = assigned;
    assignedVehicle.hidden = !assigned;

    if (assigned) {
        document.getElementById("vehicleHeading").textContent =
            "Assigned vehicle";

        assignedVehicle.textContent =
            route.vehicle.type_name + " · " + route.vehicle.license_plate;
    } else {
        const label = el("label", "", "Select vehicle");
        label.htmlFor = "vehicle";

        document.getElementById("vehicleHeading").replaceChildren(label);
        assignedVehicle.textContent = "";
    }
}

// One quiet line: what is still on board / to collect, and how full the vehicle is
function showLoad() {
    const id = isStarted() && route.vehicle !== null
    ? String(route.vehicle.vehicle_id)
    : vehicleSelect.value;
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

    // Not started: review the route and start
    if (!isStarted()) {
        const assigned = route.vehicle !== null;

        box.append(
            el("div", "next-kind",
                assigned ? "Ready to start" : "Prepare your route"),
            el("p", "next-address",
                assigned
                    ? "Review your planned stops before starting."
                    : "Select a vehicle and review your planned stops before starting.")
        );
        return;
    }
    
    if (points.length === 0) {
        const onHold = route.stops.filter(function (stop) { return stop.order_status === "rto_hold"; });
        box.append(
            el("div", "next-kind", "All done"),
            el("p", "next-address", onHold.length > 0
                ? "Every other order is finished. Order " + onHold.map(numberOf).join(", ") +
                  (onHold.every(function (stop) { return stop.rto_fee_paid; })
                      ? " was paid by the client and is being resumed."
                      : " is set aside until the client pays.")
                : "Every order on this route is finished.")
        );
        return;
    }

    const next = points[0];
    const stop = route.stops.find(function (s) {
        return s.order_id === next.orderId;
    });

    // Navigation to the next stop
    const navigationRow = el("div", "stop-navigation");
    const stopInfo = el("div", "stop-information");

    stopInfo.append(
        el("small", "stop-label",
            next.kind === "pickup" ? "NEXT STOP · PICKUP" : "NEXT STOP · DELIVERY"),
        el("div", "next-kind", "Order #" + next.orderId),
        el("p", "next-address", next.address)
    );

    const navigate = el("a", "btn btn-outline",
        next.kind === "pickup" ? "Navigate to pickup" : "Navigate to delivery");

    navigate.href = googleMapsLink(next.coords);          // route-map.js
    navigate.target = "_blank";
    navigate.rel = "noopener";

    const navigationIcon = el("i", "ti ti-navigation");
    navigationIcon.setAttribute("aria-hidden", "true");
    navigate.prepend(navigationIcon);

    navigationRow.append(stopInfo, navigate);

    // Actions to perform once the courier arrives
    const arrivalRow = el("div", "stop-arrival");
    const arrivalInfo = el("div", "arrival-information");

    arrivalInfo.append(
        el("strong", "", "Once you arrive"),
        el("p", "text-muted",
            next.kind === "pickup"
                ? "Weigh the parcel and confirm its collection."
                : "Hand over the parcel and register proof of delivery.")
    );

    arrivalRow.append(arrivalInfo);

    if (next.kind === "pickup") {
        arrivalRow.append(createPickupForm(stop));
    } else {
        const deliver = el("a", "btn btn-success", "Register Proof of Delivery");
        deliver.href = "courier-proof-delivery.html?route=" + route.route_id + "&order=" + stop.order_id;
        arrivalRow.append(deliver);
    }

    box.append(navigationRow, arrivalRow);
}

// Pickup = weigh the parcel and confirm (WP4 re-weighing).
// A weight far above the declared one puts the order on RTO hold.
function createPickupForm(stop) {
    const wrapper = el("div", "pickup-controls");

    const group = el("div", "form-group");
    const label = el("label", "", "Actual weight (kg)");
    label.htmlFor = "actualWeight-" + stop.order_id;

    const input = document.createElement("input");
    input.id = "actualWeight-" + stop.order_id;
    input.className = "actual-weight";
    input.type = "number";
    input.min = "0.001";
    input.max = "9999999.999";
    input.step = "0.001";
    input.placeholder = "Declared: " + stop.declared_weight_kg + " kg";
    // Preserve the previously recorded weight after route cancellation
    if (stop.reweighed_at !== null && !stop.picked_up) {
        input.value = stop.real_weight_kg;
        input.readOnly = true;
    }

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
        return stop.rto_fee_paid
            ? { text: "Client paid · resuming", badge: "badge-success" }
            : { text: "Set aside · awaiting payment", badge: "badge-danger" };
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
    document.getElementById("ordersTitle").textContent = isStarted()
        ? "Orders on this route"
        : "Planned stop sequence";

    document.getElementById("ordersHint").textContent = !isStarted()
        ? (canReorder
            ? "Review or adjust your planned stops."
            : "Review your planned stop.")
        : "Follow the numbered stops on the map.";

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
        if (stop.order_status === "rto_hold") {
            card.append(el("div", "order-meta", stop.client_name + " · " + stop.volume_m3 + " m³"));
        } else {
            card.append(el("div", "order-meta", stop.client_name + " · " + weight + " · " + stop.volume_m3 + " m³"));
        }

        if (stop.notes) {
            card.append(el("div", "order-note", stop.notes));
        }

        // RTO hold details and payment status (WP4)
        if (stop.order_status === "rto_hold") {
            const box = el("div", "rto-box");
            renderRtoPayment(stop, box);
            card.append(box);
        }

        // Before starting, the courier may already weigh a parcel they
        // collected (WP4 allows weighing while the order is Initiated)
        if (!isStarted() && !stop.picked_up && stop.order_status === "initiated") {
            const weighButton = el("button", "btn btn-outline btn-small early-pickup", "Confirm early pickup");
            weighButton.title = "Use only if you have already collected this parcel.";
            weighButton.type = "button";
            weighButton.setAttribute("aria-label", "Weigh order #" + stop.order_id + " at pickup");
            weighButton.addEventListener("click", function () {
                weighButton.replaceWith(createPickupForm(stop));
            });
            card.append(weighButton);
        }

        // Before starting, the order of the stops can be changed
        if (canReorder) {
            const move = el("div", "order-move");
            [["↑ Move up", -1], ["↓ Move down", 1]].forEach(function (entry) {
                const button = el("button", "btn btn-outline btn-small", entry[0]);
                button.type = "button";
                button.setAttribute("aria-label",
                    "Move order #" + stop.order_id +
                    (entry[1] === -1 ? " up" : " down"));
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

// Creates a labelled detail inside an RTO card
function createRtoDetail(label, value, extraClass) {
    const detail = el("div", "rto-detail");
    const content = el(
        "span",
        "rto-detail-value" + (extraClass ? " " + extraClass : ""),
        value
    );

    detail.append(
        el("span", "rto-detail-label", label),
        content
    );

    return { element: detail, value: content };
}


// Shows the weight discrepancy, additional fee and resolution options
function renderRtoPayment(stop, box) {

    // Weight discrepancy
    const weightRow = el("div", "rto-details-row");

    const declared = createRtoDetail(
        "Declared weight",
        Number(stop.declared_weight_kg) + " kg"
    );

    const actual = createRtoDetail(
        "Actual weight",
        Number(stop.real_weight_kg) + " kg",
        "rto-weight-actual"
    );

    weightRow.append(declared.element, actual.element);


    // Additional fee and payment deadline
    const paymentRow = el("div", "rto-details-row");

    const fee = createRtoDetail(
        "Additional fee",
        "€" + Number(stop.rto_extra_fee).toFixed(2)
    );

    const deadline = createRtoDetail(
        "Payment deadline",
        ""
    );

    paymentRow.append(fee.element, deadline.element);


    // Format the payment deadline
    function showDeadline(value) {
        if (value) {
            const date = new Date(value.replace(" ", "T"));

            deadline.value.textContent = date.toLocaleString("en-GB", {
                dateStyle: "medium",
                timeStyle: "short"
            });
        } else {
            deadline.value.textContent = "—";
        }
    }

    showDeadline(stop.rto_payment_deadline);


    // Payment actions
    const actions = el("div", "rto-actions");

    const resumeButton = el(
        "button",
        "btn btn-success btn-small",
        "Resume Delivery"
    );
    resumeButton.type = "button";
    resumeButton.hidden = true;

    actions.append(resumeButton);


    // Only display extra messages when necessary
    const paymentNotice = el("p", "order-meta");
    paymentNotice.setAttribute("role", "status");
    paymentNotice.hidden = true;

    const paymentError = el("span", "error-message");
    paymentError.setAttribute("role", "alert");
    paymentError.hidden = true;

    box.append(
        weightRow,
        paymentRow,
        paymentNotice,
        actions,
        paymentError
    );

    let checkingPayment = false;

    // Read the latest RTO information from the server
    async function checkPayment() {
        // Avoid overlapping checks or interrupting a delivery action
        if (checkingPayment || busy || !box.isConnected) {
            return;
        }

        checkingPayment = true;

        paymentError.textContent = "";
        paymentError.hidden = true;

        paymentNotice.textContent = "";
        paymentNotice.hidden = true;

        try {
            const result = await fleetRequest(
                "api/rto.php?order_id=" + encodeURIComponent(stop.order_id)
            );

            declared.value.textContent =
                Number(result.declared_weight_kg) + " kg";

            actual.value.textContent =
                Number(result.real_weight_kg) + " kg";

            fee.value.textContent =
                "€" + Number(result.rto_extra_fee).toFixed(2);

            showDeadline(result.rto_payment_deadline);

            const paid = Number(result.rto_extra_fee) === 0 ||
                result.payment_confirmed;

            stop.rto_fee_paid = paid;

            // Update the original badge in the top-right corner
            const card = box.closest(".order-card");

            if (card) {
                const badge = card.querySelector(".order-card-head .badge");

                if (badge) {
                    badge.className = paid
                        ? "badge badge-success"
                        : "badge badge-danger";

                    badge.textContent = paid
                        ? "Client paid · resuming"
                        : "Set aside · awaiting payment";
                }

                // Update the filters for orders from previous routes
                if (card.closest("#heldOrders")) {
                    card.dataset.payment = paid ? "ready" : "waiting";
                    updateHeldFilters();
                }
            }

            // Paid: the server resumes the order by itself (back onto this
            // route, or as a reserved offer on Available Orders), so there
            // is nothing to press. Reload to show where it went.
            deadline.element.hidden = paid;
            resumeButton.hidden = true;

            if (paid) {
                paymentNotice.hidden = false;
                paymentNotice.textContent = "The client paid the extra fee: the order is resumed automatically " +
                    "(back on your route, or on Available Orders if the route has ended or the vehicle is full).";
                setTimeout(reloadRoute, 3000);
            }

            // Keep exceptional payment information visible
            if (!paid && result.deadline_expired) {
                paymentNotice.hidden = false;

                paymentNotice.textContent = result.payment_pending
                    ? "Payment deadline expired. Awaiting payment confirmation."
                    : "Payment deadline expired. Awaiting automatic expiration.";
            }

        } catch (error) {

            // The order may have expired since the route was loaded
            if (error.status === 404 || error.status === 409) {
                try {
                    const currentRoute = await fetchActiveRoute();
                    const held = await fetchHeldOrders();

                    const stillHeld = held.some(function (order) {
                        return order.order_id === stop.order_id;
                    }) || (
                        currentRoute !== null &&
                        currentRoute.stops.some(function (currentStop) {
                            return currentStop.order_id === stop.order_id &&
                                currentStop.order_status === "rto_hold";
                        })
                    );

                    if (!stillHeld) {
                        await reloadRoute();
                        return;
                    }

                } catch (reloadError) {
                    paymentError.textContent = reloadError.message;
                    paymentError.hidden = false;
                }
            }

            resumeButton.hidden = true;

            paymentError.textContent = error.message;
            paymentError.hidden = false;

        } finally {
            checkingPayment = false;
        }
    }


    // Resume the delivery after payment confirmation
    resumeButton.addEventListener("click", async function () {
        if (busy || checkingPayment) {
            return;
        }

        busy = true;
        resumeButton.disabled = true;

        paymentError.textContent = "";
        paymentError.hidden = true;

        try {
            const result = await fleetRequest("api/rto.php", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    order_id: stop.order_id,
                    decision: "resume"
                })
            });

            // Route already ended: the order is now reserved for this
            // courier on Available Orders
            if (result && result.route_finished) {
                alert("Order #" + stop.order_id + " is waiting for you on Available Orders.");
            }

            await reloadRoute();

        } catch (error) {
            paymentError.textContent = error.message;
            paymentError.hidden = false;

        } finally {
            busy = false;
            resumeButton.disabled = false;

            if (route !== null) {
                showStatus();
            }
        }
    });

    // Automatically refresh the payment status every 30 seconds
    async function refreshPaymentStatus() {
        if (!box.isConnected) {
            return;
        }

        if (!document.hidden) {
            await checkPayment();
        }

        // Stop checking when the card is removed or replaced
        if (box.isConnected) {
            setTimeout(refreshPaymentStatus, 30000);
        }
    }

    // Initial check after the card has been added to the page
    setTimeout(refreshPaymentStatus, 0);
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

    const what = route.stops.length === 1
        ? "order #" + route.stops[0].order_id
        : "this route (" + route.stops.length + " orders)";

    if (!confirm("Cancel " + what + "? Orders not yet delivered go back to the list of available orders. " +
            "Orders set aside on RTO hold stay with you until the client pays.")) {
        return;
    }

        const hasCollectedOrders = route.stops.some(function (stop) {
        return stop.picked_up &&
            !isFinished(stop) &&
            ["initiated", "in_progress"].includes(stop.order_status);
    });

    let returnConfirmed = false;

    if (hasCollectedOrders) {
        returnConfirmed = confirm(
            "You have already collected parcels.\n\n" +
            "Confirm that all collected and undelivered parcels " +
            "have been returned to their original pickup locations."
        );

        if (!returnConfirmed) {
            return;
        }
    }
    busy = true;
    try {
        await cancelRoute(route.route_id, returnConfirmed);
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
