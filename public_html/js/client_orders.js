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
            element.textContent = address || '—';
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
    document.getElementById('serviceValue').textContent = order.delivery_type +
        ' · €' + Number(order.price).toFixed(2);

    // Delivery notes written on New Order (only shown if there are any)
    if (order.notes) {
        document.getElementById('notesValue').textContent = order.notes;
        document.getElementById('notesGroup').hidden = false;
    }

    const productsList = document.getElementById('productsList');
    productsList.innerHTML = '';

    // Detailed information about each product included in the order
    order.products.forEach((product) => {
        const item = document.createElement('li');
        const quantity = Number(product.quantity);

        const name = document.createElement('strong');
        name.textContent = product.name;

        const category = document.createElement('small');
        category.className = 'text-muted';
        category.textContent = 'Category: ' + product.category_name;

        const quantityInfo = document.createElement('small');
        quantityInfo.textContent = 'Quantity: ' + quantity + (quantity === 1 ? ' unit' : ' units');

        const weightInfo = document.createElement('small');
        weightInfo.textContent = 'Unit weight: ' + Number(product.weight_kg) + ' kg';

        const volumeInfo = document.createElement('small');
        volumeInfo.textContent = 'Unit volume: ' + Number(product.volume_m3) + ' m³';

        item.append(name, document.createElement('br'), category);

        // Product description is only shown if available
        if (product.description) {
            const description = document.createElement('small');
            description.className = 'text-muted';
            description.textContent = product.description;
            item.append(document.createElement('br'), description);
        }

        item.append(
            document.createElement('br'), quantityInfo,
            document.createElement('br'), weightInfo,
            document.createElement('br'), volumeInfo
        );

        item.style.marginBottom = '12px';

        productsList.append(item);
    });

    // Total declared weight and volume of the order
    const cargoInfo = document.createElement('p');
    cargoInfo.className = 'text-muted';
    cargoInfo.textContent = 'Declared weight: ' + Number(order.declared_weight_kg) +
        ' kg | Volume: ' + Number(order.declared_volume_m3) + ' m³';

    productsList.after(cargoInfo);

    // Actual weight recorded by the courier (WP4)
    if (order.real_weight_kg !== null && order.real_weight_kg !== undefined) {
        const realWeightInfo = document.createElement('p');
        realWeightInfo.className = 'text-muted';
        realWeightInfo.textContent = 'Actual weight: ' + Number(order.real_weight_kg) + ' kg';
        cargoInfo.after(realWeightInfo);
    }

    // Return to Origin reason, additional fee and payment deadline (WP4)
    if (order.rto_reason || order.rto_extra_fee != null ||
        ['rto_hold', 'rto_expired', 'returned'].includes(order.status)) {

        const rtoInfo = document.createElement('div');
        rtoInfo.className = 'info-group';

        const title = document.createElement('p');
        title.className = 'info-label';
        title.textContent = 'Return to Origin';

        const reason = document.createElement('p');
        reason.className = 'info-value';

        // Displays the original weight discrepancy without implying
        // that the order is still on hold after the payment
        if (order.real_weight_kg != null &&
            Number(order.real_weight_kg) > Number(order.declared_weight_kg)) {

            reason.textContent = 'Actual weight (' +
                Number(order.real_weight_kg) + ' kg) exceeds declared weight (' +
                Number(order.declared_weight_kg) + ' kg).';

        } else {
            reason.textContent = order.rto_reason || 'Additional delivery adjustment';
        }

        rtoInfo.append(title, reason);

        // Breakdown of the additional RTO fee
        if (order.rto_extra_fee != null) {

            const originalPrice = document.createElement('p');
            originalPrice.className = 'info-value';
            originalPrice.textContent = 'Original payment: €' + Number(order.price).toFixed(2);

            rtoInfo.append(originalPrice);

            if (order.rto_remaining_fee != null && order.rto_distance_adjustment != null) {

                const weightAdjustment = document.createElement('p');
                weightAdjustment.className = 'info-value';
                weightAdjustment.textContent = 'Weight adjustment: €' +
                    Number(order.rto_remaining_fee).toFixed(2);

                const distanceAdjustment = document.createElement('p');
                distanceAdjustment.className = 'info-value';
                distanceAdjustment.textContent = 'Distance adjustment: €' +
                    Number(order.rto_distance_adjustment).toFixed(2);

                rtoInfo.append(weightAdjustment, distanceAdjustment);
            }

            const fee = document.createElement('p');
            fee.className = 'info-value';

            const feeLabel = document.createElement('strong');
            feeLabel.textContent = 'Additional fee: €' +
                Number(order.rto_extra_fee).toFixed(2);

            fee.append(feeLabel);

            const totalCost = document.createElement('p');
            totalCost.className = 'text-muted';
            totalCost.textContent = 'Total delivery cost after adjustment: €' +
                Number(order.total_delivery_cost).toFixed(2);

            rtoInfo.append(fee, totalCost);
        }

        productsList.parentElement.append(rtoInfo);

        // Payment deadline assigned when the order entered RTO
        const deadlineInfo = document.createElement('p');
        deadlineInfo.className = 'info-value';
        deadlineInfo.hidden = !order.rto_payment_deadline;

        if (order.rto_payment_deadline) {
            const deadline = new Date(order.rto_payment_deadline.replace(' ', 'T'));
            deadlineInfo.textContent = 'Payment deadline: ' + deadline.toLocaleString('en-GB', {
                dateStyle: 'medium',
                timeStyle: 'short'
            });
        }

        rtoInfo.append(deadlineInfo);

        // Status of the additional RTO payment
        const paymentInfo = document.createElement('p');
        paymentInfo.className = 'info-value';
        paymentInfo.textContent = 'Checking payment status...';

        const paymentMessage = document.createElement('p');
        paymentMessage.className = 'text-muted';

        rtoInfo.append(paymentInfo, paymentMessage);

        try {
            const response = await fetch('api/rto_payment.php?order_id=' + encodeURIComponent(orderId), {
                method: 'GET',
                credentials: 'same-origin',
                cache: 'no-store'
            });

            const result = await response.json();

            if (!response.ok || !result.ok) {
                throw new Error(result.error || 'Could not load payment status.');
            }

            // Use the latest order status returned by the server
            if (result.data.order_status) {
                order.status = result.data.order_status;
                status = STATUS_LABELS[order.status] || order.status;
            }

            // Once the order leaves RTO Hold, the deadline is only historical
            if (status !== 'RTO Hold' && status !== 'RTO Expired') {
                deadlineInfo.hidden = true;
            }

            const paymentStatus = result.data.payment_status;
            const deadlineExpired = result.data.deadline_expired === true;
            const badge = document.createElement('span');

            if (status === 'RTO Expired') {
                badge.className = 'badge badge-danger';
                badge.textContent = 'Payment Deadline Expired';
                paymentMessage.textContent = 'The delivery will not continue. The original payment will not be refunded.';

                const expiredAt = result.data.rto_expired_at || order.rto_expired_at;

                if (expiredAt) {
                    const expiredDate = new Date(expiredAt.replace(' ', 'T'));
                    const expirationInfo = document.createElement('p');
                    expirationInfo.className = 'info-value';
                    expirationInfo.textContent = 'RTO expired on: ' + expiredDate.toLocaleString('en-GB', {
                        dateStyle: 'medium',
                        timeStyle: 'short'
                    });
                    rtoInfo.append(expirationInfo);
                }

            } else if (paymentStatus === 'succeeded') {
                badge.className = 'badge badge-success';
                badge.textContent = 'Payment Confirmed';
                paymentMessage.textContent = status === 'RTO Hold'
                    ? 'The additional fee has been paid. The courier can resume the delivery.'
                    : 'The additional fee has been paid.';

            } else if (paymentStatus === 'not_required') {
                badge.className = 'badge badge-info';
                badge.textContent = 'No Additional Payment Required';
                paymentMessage.textContent = status === 'RTO Hold'
                    ? 'The courier can resume the delivery.'
                    : '';

            } else if (paymentStatus === 'pending') {
                badge.className = 'badge badge-warning';
                badge.textContent = 'Payment Pending';
                paymentMessage.textContent = 'Waiting for payment confirmation.';

            } else if (deadlineExpired && status === 'RTO Hold') {
                badge.className = 'badge badge-danger';
                badge.textContent = 'Payment Deadline Expired';
                paymentMessage.textContent = 'The payment deadline has ended. The order is awaiting automatic expiration.';

            } else {
                badge.className = 'badge badge-danger';
                badge.textContent = 'Awaiting Payment';
                paymentMessage.textContent = 'Pay the additional fee before the deadline to continue the delivery.';
            }

            paymentInfo.replaceChildren(badge);

            // New payments are only available before the deadline (WP1/WP4)
            // Existing pending payments can still be checked after the deadline
            if (status === 'RTO Hold' &&
                (paymentStatus === 'pending' ||
                    (paymentStatus === 'unpaid' && !deadlineExpired))) {

                const paymentLink = document.createElement('a');
                paymentLink.href = 'my-orders.html';
                paymentLink.className = 'btn btn-primary btn-small';
                paymentLink.textContent = deadlineExpired
                    ? 'Check Payment Status'
                    : 'Go to Payments';
                rtoInfo.append(paymentLink);
            }

        } catch (error) {
            paymentInfo.textContent = 'Payment status unavailable.';
        }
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
        createRouteMap('map', originCoords, destinationCoords,
            escapeHtml(order.origin_address), escapeHtml(order.dest_address));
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

    } else if (status === 'RTO Hold') {
        steps = [
            { label: 'Paid', state: 'completed', mark: '✓' },
            { label: 'RTO Hold', state: 'cancelled', mark: '!' },
            { label: 'Completed', state: '', mark: '3' }
        ];

        line.style.width = '50%';
        line.style.backgroundColor = 'var(--danger)';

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
            { label: 'Paid', state: 'completed', mark: '✓' },
            { label: 'RTO Hold', state: 'completed', mark: '✓' },
            { label: 'Returned', state: 'completed', mark: '✓' }
        ];

        line.style.width = '100%';
        line.style.backgroundColor = 'var(--danger)';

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