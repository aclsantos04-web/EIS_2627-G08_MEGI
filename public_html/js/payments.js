
/*
 * CMS Payments
 *
 * Shared payment functions for initial order
 * payments and RTO adjustment payments.
 */

window.CMSPayments = (() => {

    "use strict";

    let busy = false;

    /* ---------- Authenticated client storage ---------- */

    function storageKey(suffix) {

        const user = getPageUser("client");

        if (!user) {
            throw new Error("Authentication required.");
        }

        return `cmsPayment_${user.user_id}_${suffix}`;
    }


    /* ---------- Communicate with the payment API ---------- */

    async function request(payload) {

        const response = await fetch("api/payments.php", {

            method: "POST",
            credentials: "same-origin",
            cache: "no-store",

            headers: {
                "Content-Type": "application/json",
                "Accept": "application/json"
            },

            body: JSON.stringify(payload)
        });

        const result = await response.json();

        if (!response.ok || !result.ok) {

            throw new Error(
                result.error || "Payment request failed."
            );
        }

        return result.data;
    }


    /* ---------- Validate checkout URL ---------- */

    function validateCheckoutUrl(value) {

        if (!value) return null;

        try {

            const url = new URL(value);

            if (
                url.protocol === "https:" &&
                url.hostname === "mockgateway.com"
            ) {
                return url.href;
            }

        } catch (error) {
            return null;
        }

        return null;
    }


    /* ---------- Start a payment ---------- */

    async function startPayment(
        orderId,
        purpose = "order"
    ) {

        if (busy) {

            throw new Error(
                "A payment request is already in progress."
            );
        }

        busy = true;

        try {

            const payment = await request({

                action: "start",
                order_id: orderId,
                purpose: purpose
            });

            const checkoutKey = storageKey(
                `checkout_${payment.payment_id}`
            );

            if (payment.status === "succeeded") {

                sessionStorage.removeItem(checkoutKey);

                return payment;
            }

            if (payment.status === "failed") {

                sessionStorage.removeItem(checkoutKey);

                throw new Error(
                    "Payment failed. Please try again."
                );
            }

            let checkoutUrl = validateCheckoutUrl(
                payment.checkout_url
            );

            // Recover an existing checkout URL if available

            if (!checkoutUrl) {

                checkoutUrl = validateCheckoutUrl(
                    sessionStorage.getItem(checkoutKey)
                );
            }

            // Remember the payment before leaving the CMS

            sessionStorage.setItem(
                storageKey("active"),
                String(payment.payment_id)
            );

            if (!checkoutUrl) {

                throw new Error(
                    "Payment is pending but the checkout " +
                    "URL is unavailable. Please verify " +
                    "the payment status."
                );
            }

            sessionStorage.setItem(
                checkoutKey,
                checkoutUrl
            );

            // Redirect to the hosted payment page

            window.location.assign(checkoutUrl);

            return payment;

        } finally {

            busy = false;
        }
    }


    /* ---------- Verify payment status ---------- */

    async function verifyPayment(paymentId) {

        const payment = await request({

            action: "verify",
            payment_id: paymentId
        });

        if (payment.status !== "pending") {

            sessionStorage.removeItem(
                storageKey(`checkout_${paymentId}`)
            );

            const activePayment = sessionStorage.getItem(
                storageKey("active")
            );

            if (activePayment === String(paymentId)) {

                sessionStorage.removeItem(
                    storageKey("active")
                );
            }
        }

        return payment;
    }


    /* ---------- Recover payment after redirect ---------- */

    async function handleReturn() {

        const url = new URL(window.location.href);

       const returnedFromGateway =
    url.searchParams.has("payment_id") ||
    url.searchParams.has("status") ||
    url.searchParams.has("token") ||
    url.searchParams.has("PayerID");

        if (!returnedFromGateway) {
            return null;
        }

        const paymentId = sessionStorage.getItem(
            storageKey("active")
        );

        if (!paymentId) {
            return null;
        }

        // Never trust the status received in the URL.
        // Confirm the payment through the PHP backend.

        const payment = await verifyPayment(
            Number(paymentId)
        );

        // Remove gateway parameters from the browser URL

        [
            "payment_id",
            "status",
            "token",
            "PayerID"
        ].forEach(parameter => {

            url.searchParams.delete(parameter);
        });

        window.history.replaceState(
            {},
            document.title,
            url.href
        );

        return payment;
    }


    /* ---------- Verify the last pending payment ---------- */

    async function verifyPendingPayment() {

        const paymentId = sessionStorage.getItem(
            storageKey("active")
        );

        if (!paymentId) {
            return null;
        }

        return verifyPayment(Number(paymentId));
    }

    async function cancelOrder(orderId) {

        return request({
            action: "cancel_order",
            order_id: orderId
        });
    }


    /* ---------- Public interface ---------- */

 
    return {
        startPayment,
        cancelOrder,
        verifyPayment,
        handleReturn,
        verifyPendingPayment
    };


})();
