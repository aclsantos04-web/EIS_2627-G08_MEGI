/* =========================================================
   client_orders.js — ORDER DETAILS (client_orders.html)
   The order to show comes from the link, e.g.
       client_orders.html?order=1002
   (the "View" buttons on My Orders link here).
   1. Orders: from the database via api/orders.php
   2. Read which order was asked for
   3. Fill the page: title, status steps, information, map
   4. Proof of Delivery pop-up (<dialog>)
   ========================================================= */

/* ---------------------------------------------------------
   1. THE ORDERS come from api/orders.php, the same
   data as My Orders and the courier pages.
   --------------------------------------------------------- */
const STATUS_STEPS = ["Pending Payment", "Paid", "Initiated", "In Progress", "Completed"];

const STATUS_LABELS = {
    pending_payment: "Pending Payment",
    paid: "Paid",
    initiated: "Initiated",
    in_progress: "In Progress",
    rto_hold: "RTO Hold",
    rto_expired: "RTO Expired",
    completed: "Completed",
    returned: "Returned",
    cancelled: "Cancelled"
};


document.addEventListener('DOMContentLoaded', async () => {

    /* ---------------------------------------------------------
       2. WHICH ORDER? ?order=1002 in the address -> "1002"
       URLSearchParams reads the part of the address after "?".
       --------------------------------------------------------- */
    const parameters = new URLSearchParams(window.location.search);
    const orderId = parameters.get('order');

    const details = document.getElementById('orderDetails');
    const trackerContainer = document.querySelector('.status-tracker-container');

    details.hidden = true;
    trackerContainer.hidden = true;
    document.getElementById('orderTitle').textContent = 'Loading order...';

    let order;
    let errorMessage;

    // The order, but only if it belongs to the logged-in client (PHP session)
    try {
        if (!orderId || !/^[1-9]\d*$/.test(orderId)) {
            throw new Error('Go back to My Orders and choose an order from the list.');
        }

        const response = await fetch('api/orders.php?order_id=' + encodeURIComponent(orderId), {
            method: 'GET',
            credentials: 'same-origin',
            cache: 'no-store'
        });

        const result = await response.json();

        if (!response.ok || !result.ok) {
            throw new Error(result.error || 'Could not load order details.');
        }

        order = result.data;

    } catch (error) {
        errorMessage = error.message;
    }

    // Unknown number or failed request: a clear message instead of a broken page
    if (order === undefined) {
        document.getElementById('orderTitle').textContent = 'Order unavailable';
        details.innerHTML = '';

        const message = document.createElement('p');
        message.className = 'text-muted';
        message.textContent = errorMessage;

        details.append(message);
        details.hidden = false;
        return;
    }

    /* ---------------------------------------------------------
       3. FILL THE PAGE
       --------------------------------------------------------- */
    const originCoords = [Number(order.origin_lat), Number(order.origin_long)];
    const destinationCoords = [Number(order.dest_lat), Number(order.dest_long)];
    const createdDate = new Date(order.created_at.replace(' ', 'T')).toLocaleDateString('en-GB');
    let status = STATUS_LABELS[order.status] || order.status;

    document.title = 'CMS - Order #' + orderId;
    document.getElementById('orderTitle').textContent = 'Order #' + orderId + ' · ' + createdDate;

    // Displays the municipality, detailed address and coordinates
    function renderAddress(elementId, address, coordinates) {
        const element = document.getElementById(elementId);
        const parts = String(address || '').split(' — ');

        element.replaceChildren();

        if (parts.length === 2) {
            const municipality = document.createElement('strong');
            municipality.textContent = parts[0];

            const addressDetails = document.createElement('span');
            addressDetails.textContent = parts[1];

            element.append(municipality, document.createElement('br'), addressDetails);
        } else {
            const location = document.createElement('strong');
            location.textContent = address || '—';

            const addressDetails = document.createElement('span');
            addressDetails.textContent = '—';

            element.append(location, document.createElement('br'), addressDetails);
        }

        const coords = document.createElement('small');
        coords.className = 'text-muted';
        coords.textContent = coordinates.join(' ; ');

        element.append(document.createElement('br'), coords);
    }

    renderAddress('originValue', order.origin_address, originCoords);
    renderAddress('destinationValue', order.dest_address, destinationCoords);

    const courierText = !order.courier_name
        ? (status === 'Cancelled' ? '—' : 'Not assigned yet')
        : order.courier_name + (order.license_plate ? ' (' + order.license_plate + ')' : '');

    document.getElementById('courierValue').textContent = courierText;
    document.getElementById('serviceValue').textContent = order.delivery_type;
    document.getElementById('priceValue').textContent = '€' + Number(order.price).toFixed(2);
    document.getElementById('distanceValue').textContent = Number(order.distance_km).toFixed(2) + ' km';

    // Delivery notes written on New Order (only shown if there are any)
    if (order.notes) {
        document.getElementById('notesValue').textContent = order.notes;
        document.getElementById('notesGroup').hidden = false;
    }

    const productsList = document.getElementById('productsList');
    productsList.innerHTML = '';

    let totalUnits = 0;

    // Detailed information about each product included in the order
    order.products.forEach((product) => {
        const row = document.createElement('tr');
        const quantity = Number(product.quantity);

        totalUnits += quantity;

        const productCell = document.createElement('td');
        const name = document.createElement('strong');
        name.textContent = product.name;

        productCell.append(name);

        // Product description is only shown if available
        if (product.description) {
            const description = document.createElement('small');
            description.className = 'text-muted';
            description.textContent = product.description;
            productCell.append(description);
        }

        row.append(productCell);

        [
            product.category_name || '—',
            quantity,
            Number(product.weight_kg) + ' kg',
            Number(product.volume_m3) + ' m³'
        ].forEach((value) => {
            const cell = document.createElement('td');
            cell.textContent = value;
            row.append(cell);
        });

        productsList.append(row);
    });

    if (order.products.length === 0) {
        const row = document.createElement('tr');
        const cell = document.createElement('td');

        cell.colSpan = 5;
        cell.className = 'text-muted';
        cell.textContent = 'No product details available.';

        row.append(cell);
        productsList.append(row);
    }

    // Total declared weight and volume of the order
    document.getElementById('totalUnits').textContent = totalUnits;
    document.getElementById('declaredWeight').textContent = Number(order.declared_weight_kg) + ' kg';
    document.getElementById('declaredVolume').textContent = Number(order.declared_volume_m3) + ' m³';

    // Actual weight recorded by the courier (WP4)
    if (order.real_weight_kg != null) {
        document.getElementById('actualWeight').textContent = Number(order.real_weight_kg) + ' kg';
        document.getElementById('actualWeightGroup').hidden = false;
    }

    // Return to Origin payment panel (WP4)
    if (order.rto_reason || order.rto_extra_fee != null ||
        ['rto_hold', 'rto_expired', 'returned'].includes(order.status)) {

        status = await renderRtoPanel(order, orderId, status);
    }

    // Initial order payment (WP1)
    if (status === 'Pending Payment') {
        const paymentPanel = document.getElementById('initialPaymentPanel');
        const paymentButton = document.getElementById('initialPaymentButton');
        const paymentMessage = document.getElementById('initialPaymentMessage');

        document.getElementById('priceLabel').textContent = 'Amount due';

        paymentPanel.hidden = false;
        paymentButton.textContent = 'Pay €' + Number(order.price).toFixed(2);

        paymentButton.addEventListener('click', async () => {
            paymentButton.disabled = true;

            try {
                const payment = await CMSPayments.startPayment(
                    Number(orderId),
                    'order'
                );

                if (payment.status === 'succeeded') {
                    window.location.reload();
                }

            } catch (error) {
                paymentMessage.textContent = error.message;
                paymentButton.disabled = false;
            }
        });
    }

    // Draws the tracker using the latest order status
    renderStatusSteps(status);

    details.hidden = false;
    trackerContainer.hidden = false;

    // Proof of Delivery only exists for delivered orders
    const podAction = document.getElementById('podAction');

    if (status !== 'Completed' || !order.pod_type) {
        podAction.innerHTML = '';

        const note = document.createElement('p');
        note.className = 'text-muted';

        if (status === 'Cancelled') {
            note.textContent = 'This order was cancelled, so there is no proof of delivery.';
        } else if (status === 'RTO Expired') {
            note.textContent = 'The RTO payment deadline expired, so there is no proof of delivery.';
        } else if (status === 'Returned') {
            note.textContent = 'This order was returned to its origin.';
        } else if (status === 'Completed') {
            note.textContent = 'No proof of delivery is available.';
        } else {
            note.textContent = 'The proof of delivery will be available once the order is delivered.';
        }

        podAction.append(note);
    }

    document.getElementById('podOrder').textContent = '#' + orderId;
    document.getElementById('podCourier').textContent = order.courier_name || '—';

    // Escapes address text before inserting it into map pop-ups
    function escapeHtml(value) {
        const element = document.createElement('span');
        element.textContent = value;
        return element.innerHTML;
    }

    // Map with the route between the two cities (map.js)
    const mapElement = document.getElementById('map');

    if (mapElement && typeof createRouteMap === 'function') {
        try {
            const map = createRouteMap('map', originCoords, destinationCoords,
                escapeHtml(order.origin_address), escapeHtml(order.dest_address));

            requestAnimationFrame(() => map.invalidateSize());

        } catch (error) {
            mapElement.textContent = 'The delivery map is currently unavailable.';
        }
    }

    /* ---------------------------------------------------------
       4. PROOF OF DELIVERY POP-UP (<dialog>)
       --------------------------------------------------------- */
    const btnViewPod = document.getElementById('btnViewPod');
    const btnClosePod = document.getElementById('btnClosePod');
    const podDialog = document.getElementById('podDialog');
    const signatureContainer = document.getElementById('signaturePlaceholder');

    if (btnViewPod && podDialog) {
        btnViewPod.addEventListener('click', () => {
            // The proof saved by the courier for THIS order
            // (client_pod.php checks that the order belongs to the client)
            signatureContainer.innerHTML = '';

            const image = document.createElement('img');
            image.src = 'api/client_pod.php?order_id=' + encodeURIComponent(orderId);
            image.alt = 'Proof of Delivery';
            image.style.maxWidth = '100%';
            image.style.maxHeight = '140px';
            image.style.objectFit = 'contain';

            image.addEventListener('error', () => {
                signatureContainer.textContent = 'Could not load proof of delivery.';
            });

            signatureContainer.append(image);
            podDialog.showModal();
        });
    }

    if (btnClosePod && podDialog) {
        btnClosePod.addEventListener('click', () => podDialog.close());
    }

    // Close when clicking outside the box (on the dark background)
    if (podDialog) {
        podDialog.addEventListener('click', (event) => {
            if (event.target === podDialog) {
                podDialog.close();
            }
        });
    }
});


/* ---------------------------------------------------------
   Draws the status steps:
   Pending Payment -> Paid -> Initiated -> In Progress -> Completed,
   or Cancelled (in red) for a cancelled order.
   RTO Hold, RTO Expired and Returned are shown separately (WP4).
   --------------------------------------------------------- */
function renderStatusSteps(status) {
    const tracker = document.getElementById('statusTracker');
    const line = document.getElementById('trackerLine');
    line.style.background = '';

    // remove the old steps, keep the line
    tracker.querySelectorAll('.step').forEach((step) => step.remove());

    let steps;

    if (status === 'Cancelled') {
        steps = [
            { label: 'Order Created', state: 'completed', mark: '✓' },
            { label: 'Cancelled', state: 'cancelled', mark: '✕' }
        ];
        line.style.width = '100%';
        line.style.backgroundColor = 'var(--danger)';
        
    } else if (status === 'RTO Resolved') {
        steps = [
            { label: 'Pending Payment', state: 'completed', mark: '✓' },
            { label: 'Paid', state: 'completed', mark: '✓' },
            { label: 'Initiated', state: 'completed', mark: '✓' },
            { label: 'RTO Resolved', state: 'completed', mark: '✓' },
            { label: 'In Progress', state: '', mark: '5' },
            { label: 'Completed', state: '', mark: '6' }
        ];

        line.style.width = '60%';
        line.style.backgroundColor = 'var(--success)';

    } else if (status === 'RTO Hold') {
        steps = [
            { label: 'Pending Payment', state: 'completed', mark: '✓' },
            { label: 'Paid', state: 'completed', mark: '✓' },
            { label: 'Initiated', state: 'completed', mark: '✓' },
            { label: 'RTO Hold', state: 'warning', mark: '!' },
            { label: 'In Progress', state: '', mark: '5' },
            { label: 'Completed', state: '', mark: '6' }
        ];

        line.style.width = '60%';
        line.style.backgroundColor = 'var(--warning)';

    } else if (status === 'RTO Expired') {
        steps = [
            { label: 'Paid', state: 'completed', mark: '✓' },
            { label: 'RTO Hold', state: 'completed', mark: '✓' },
            { label: 'RTO Expired', state: 'cancelled', mark: '✕' }
        ];

        line.style.width = '100%';
        line.style.backgroundColor = 'var(--danger)';

    } else if (status === 'Returned') {
        steps = [
            { label: 'Pending Payment', state: 'completed', mark: '✓' },
            { label: 'Paid', state: 'completed', mark: '✓' },
            { label: 'Initiated', state: 'completed', mark: '✓' },
            { label: 'RTO Hold', state: 'warning', mark: '!' },
            { label: 'Returned', state: 'cancelled', mark: '✕' }
        ];

        line.style.width = '100%';
        line.style.background = 'linear-gradient(to right, var(--success) 50%, var(--warning) 75%, var(--danger) 100%)';

    } else {
        const reached = Math.max(0, STATUS_STEPS.indexOf(status));   // 0, 1, 2, 3 or 4

        steps = STATUS_STEPS.map((label, index) => {
            if (index < reached || status === 'Completed') {
                return { label: label, state: 'completed', mark: '✓' };
            }
            if (index === reached) {
                return { label: label, state: 'current', mark: String(index + 1) };
            }
            return { label: label, state: '', mark: String(index + 1) };
        });

        // the green line goes as far as the current step
        line.style.width = (reached / (STATUS_STEPS.length - 1) * 100) + '%';
        line.style.backgroundColor = '';
    }

    steps.forEach((step) => {
        const element = document.createElement('div');
        element.className = 'step' + (step.state ? ' ' + step.state : '');

        const circle = document.createElement('div');
        circle.className = 'step-circle';
        circle.textContent = step.mark;

        const label = document.createElement('span');
        label.className = 'step-label';
        label.textContent = step.label;

        element.append(circle, label);
        tracker.append(element);
    });
}

/* ---------------------------------------------------------
   RTO PAYMENT PANEL (WP4)
   Displays the weight discrepancy, additional fee breakdown,
   payment deadline and direct payment action.
   --------------------------------------------------------- */
async function renderRtoPanel(order, orderId, status) {
    const panel = document.getElementById('rtoPanel');
    panel.replaceChildren();
    panel.hidden = false;

    function money(value) {
        return '€' + Number(value).toFixed(2);
    }

    function createElement(tag, className, value) {
        const element = document.createElement(tag);

        if (className) {
            element.className = className;
        }

        if (value != null) {
            element.textContent = value;
        }

        return element;
    }

    // Panel heading and payment status
    const heading = createElement('div', 'rto-panel-heading');
    const title = createElement('h3', '', 'Return to Origin');
    const badge = createElement('span', 'badge badge-info', 'Checking payment status...');

    heading.append(title, badge);
    panel.append(heading);

    const grid = createElement('div', 'rto-panel-grid');

    // Weight discrepancy
    const weightSection = createElement('div');
    const declaredWeight = Number(order.declared_weight_kg);
    const actualWeight = order.real_weight_kg != null
        ? Number(order.real_weight_kg)
        : null;

    const difference = actualWeight != null
        ? Number((actualWeight - declaredWeight).toFixed(3))
        : null;

    const reason = createElement(
        'p',
        'rto-reason',
        difference > 0 && order.rto_extra_fee != null
            ? 'This weight discrepancy results in an additional fee of ' +
                money(order.rto_extra_fee) + '.'
            : order.rto_reason || 'Additional delivery adjustment.'
    );

    const weightGrid = createElement('div', 'rto-weight-grid');

    [
        ['Declared', declaredWeight + ' kg'],
        ['Actual', actualWeight != null ? actualWeight + ' kg' : '—'],
        ['Difference', difference != null
            ? (difference > 0 ? '+' : '') + difference + ' kg'
            : '—']
    ].forEach(([label, value]) => {
        const item = createElement('div');

        item.append(
            createElement('span', 'info-label', label),
            createElement('strong', '', value)
        );

        weightGrid.append(item);
    });

    weightSection.append(
        createElement('h4', '', 'Weight Discrepancy'),
        weightGrid,
        reason
    );

    // Additional payment breakdown
    const breakdown = createElement('div', 'rto-breakdown');
    breakdown.append(createElement('h4', '', 'Payment Breakdown'));

    function addBreakdownRow(label, value, total = false) {
        const row = createElement(
            'div',
            'rto-breakdown-row' + (total ? ' rto-breakdown-total' : '')
        );

        row.append(
            createElement('span', '', label),
            createElement('strong', '', value)
        );

        breakdown.append(row);
    }

    addBreakdownRow('Original payment', money(order.price));

    if (Number(order.rto_remaining_fee) > 0) {
        addBreakdownRow('Weight adjustment fee', money(order.rto_remaining_fee));
    }

    if (Number(order.rto_distance_adjustment) > 0) {
        addBreakdownRow('RTO distance charge', money(order.rto_distance_adjustment));
    }

    if (order.rto_extra_fee != null) {
        addBreakdownRow('Additional fee', money(order.rto_extra_fee), true);

        if (order.total_delivery_cost != null) {
            addBreakdownRow('Total delivery cost', money(order.total_delivery_cost));

            breakdown.lastElementChild.classList.add('rto-adjusted-total');
        }
    }

    grid.append(weightSection, breakdown);
    panel.append(grid);

    // Payment deadline and available actions
    const footer = createElement('div', 'rto-panel-footer');
    const paymentDetails = createElement('div');
    const deadlineInfo = createElement('strong');
    const paymentMessage = createElement('p', 'rto-payment-message');
    const paymentButton = createElement('button', 'btn btn-primary');

    paymentButton.type = 'button';
    paymentButton.hidden = true;

    paymentDetails.append(deadlineInfo, paymentMessage);
    footer.append(paymentDetails, paymentButton);
    panel.append(footer);

    try {
        const response = await fetch(
            'api/rto_payment.php?order_id=' + encodeURIComponent(orderId),
            {
                method: 'GET',
                credentials: 'same-origin',
                cache: 'no-store'
            }
        );

        const result = await response.json();

        if (!response.ok || !result.ok) {
            throw new Error(result.error || 'Could not load payment status.');
        }

        // Use the latest order status returned by the server
        if (result.data.order_status) {
            order.status = result.data.order_status;
            status = STATUS_LABELS[order.status] || order.status;
        }

        let paymentStatus = result.data.payment_status;
        const pendingPaymentId = result.data.pending_payment_id;

        // Verify outstanding payments directly with the gateway
        if (status === 'RTO Hold' && paymentStatus === 'pending' && pendingPaymentId) {
            try {
                const verified = await CMSPayments.verifyPayment(
                    Number(pendingPaymentId)
                );

                if (verified.status === 'succeeded') {
                    paymentStatus = 'succeeded';
                } else if (verified.status === 'failed') {
                    window.location.reload();
                    return status;
                }

            } catch (error) {
                console.warn('Could not verify the pending RTO payment.', error);
            }
        }
        
        const deadlineExpired = result.data.deadline_expired === true ||
            Number(result.data.deadline_expired) === 1;

        const deadlineValue = result.data.rto_payment_deadline ||
            order.rto_payment_deadline;

        // Show the payment deadline only when relevant
        if (deadlineValue && status === 'RTO Hold' &&
            !['succeeded', 'not_required'].includes(paymentStatus)) {

            const deadline = new Date(deadlineValue.replace(' ', 'T'));

            deadlineInfo.textContent = 'Payment deadline: ' +
                deadline.toLocaleString('en-GB', {
                    dateStyle: 'medium',
                    timeStyle: 'short'
                });
        }

        // Display the total delivery cost once the additional fee is paid
        if (paymentStatus === 'succeeded' && order.total_delivery_cost != null) {
            document.getElementById('priceLabel').textContent = 'Total delivery cost';
            document.getElementById('priceValue').textContent = money(order.total_delivery_cost);
        }

        // Adapt the panel to the current payment and delivery status
        if (status === 'RTO Expired' || status === 'Returned') {
            panel.classList.add('rto-closed');
            panel.replaceChildren();

            const closedTitle = createElement(
                'h3',
                '',
                status === 'Returned'
                    ? 'Order Returned'
                    : 'RTO Payment Deadline Expired'
            );

            const closedMessage = createElement(
                'p',
                'rto-reason',
                status === 'Returned'
                    ? (Number(order.rto_extra_fee) > 0 && paymentStatus !== 'succeeded'
                        ? 'The shipment was returned to its origin following an unpaid additional fee due to a weight discrepancy.'
                        : 'The shipment was returned to its origin.')
                    : 'The additional fee was not paid within the deadline. The delivery will not continue and the original payment will not be refunded.'
            );

            panel.append(closedTitle, closedMessage);

            return status;

        } else if (paymentStatus === 'succeeded' || paymentStatus === 'not_required') {
            panel.hidden = true;

            if (status === 'RTO Hold') {
                panel.hidden = false;
                panel.classList.add('rto-resolved');
                panel.replaceChildren();

                const resolvedTitle = createElement(
                    'h3',
                    '',
                    paymentStatus === 'succeeded'
                        ? '✓ Additional Payment Confirmed'
                        : '✓ RTO Resolved'
                );

                const resolvedMessage = createElement(
                    'p',
                    'rto-reason',
                    'Awaiting delivery resumption.'
                );

                panel.append(resolvedTitle, resolvedMessage);

                return 'RTO Resolved';
            }

            return status;

        } else if (status === 'RTO Hold' && paymentStatus === 'pending') {
            title.textContent = 'Additional Payment Required';
            badge.className = 'badge badge-warning';
            badge.textContent = 'Payment Pending';

            paymentMessage.textContent = 'An additional payment is awaiting confirmation.';

            paymentButton.textContent = deadlineExpired
                ? 'Check Payment Status'
                : 'Pay ' + money(order.rto_extra_fee);

            paymentButton.hidden = deadlineExpired && !pendingPaymentId;

        } else if (status === 'RTO Hold' && deadlineExpired) {
            title.textContent = 'Return to Origin — Deadline Expired';
            badge.className = 'badge badge-danger';
            badge.textContent = 'Payment Deadline Expired';

            paymentMessage.textContent = 'The payment deadline has ended. The order is awaiting automatic expiration.';

        } else if (status === 'RTO Hold' && paymentStatus === 'unpaid') {
            title.textContent = 'Additional Payment Required';
            badge.className = 'badge badge-warning';
            badge.textContent = 'Awaiting Payment';

            paymentMessage.textContent = 'Pay the additional fee before the deadline to continue the delivery.';

            paymentButton.textContent = 'Pay ' + money(order.rto_extra_fee);
            paymentButton.hidden = false;

        } else {
            badge.className = 'badge badge-info';
            badge.textContent = 'RTO History';
        }

        // Reuse the shared payment system (WP1)
        paymentButton.addEventListener('click', async () => {
            paymentButton.disabled = true;

            try {
                // Check an existing payment without reopening the checkout
                if (deadlineExpired) {
                    if (!pendingPaymentId) {
                        throw new Error('No external payment is available for verification.');
                    }

                    const verified = await CMSPayments.verifyPayment(
                        Number(pendingPaymentId)
                    );

                    if (verified.status === 'pending') {
                        paymentMessage.textContent = 'The payment is still awaiting confirmation.';
                        paymentButton.disabled = false;
                    } else {
                        window.location.reload();
                    }

                    return;
                }

                const payment = await CMSPayments.startPayment(
                    Number(orderId),
                    'rto_adjustment'
                );

                if (payment.status === 'succeeded') {
                    window.location.reload();
                }

            } catch (error) {
                paymentMessage.textContent = error.message;
                paymentButton.disabled = false;
            }
        });

    } catch (error) {
        badge.className = 'badge badge-warning';
        badge.textContent = 'Payment Status Unavailable';
        paymentMessage.textContent = error.message;
    }

    return status;
}