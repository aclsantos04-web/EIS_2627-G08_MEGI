
/*
 * Payment panel
 *
 * Displays outstanding payments and allows
 * clients to pay or cancel unpaid orders.
 */

document.addEventListener("DOMContentLoaded", async () => {

    const section = document.getElementById("pendingPaymentsSection");
    const tableBody = document.getElementById("pendingPaymentRows");
    const message = document.getElementById("paymentMessage");

    if (!getPageUser("client")) return;

    let busy = false;

    /* ---------- Display feedback ---------- */

    function showMessage(text) {
        message.textContent = text;
        section.hidden = false;
    }

    /* ---------- Retrieve outstanding payments ---------- */

async function loadPayments(recover = false) {
        const response = await fetch("api/payments.php", {
            method: "POST",
            credentials: "same-origin",
            cache: "no-store",

            headers: {
                "Content-Type": "application/json"
            },

            body: JSON.stringify({
                action: "list"
            })
        });

        const result = await response.json();

        if (!response.ok || !result.ok) {
            throw new Error(
                result.error || "Unable to load payments."
            );
        }

        tableBody.replaceChildren();

        const payments = result.data;
        
        if (recover) {

            let changed = false;
            let verificationFailed = false;

            for (const payment of payments) {

                if (!payment.pending_payment_id) {
                    continue;
                }

                try {

                    const verified = await CMSPayments.verifyPayment(
                        Number(payment.pending_payment_id)
                    );

                    if (verified.status !== "pending") {

                        handlePaymentResult(verified);
                        changed = true;
                    }

                } catch (error) {

                    console.warn(
                        "Unable to recover payment:",
                        error
                    );

                    verificationFailed = true;
                }
            }

            if (verificationFailed) {
                showMessage(
                    "Some payments could not be verified. Please try again later."
                );
            }

            if (changed) {
                return loadPayments(false);
            }
        }


        section.hidden =
            payments.length === 0 &&
            !message.textContent;

        payments.forEach(renderPayment);
    }

    /* ---------- Create table cells ---------- */

    function createCell(text) {

        const cell = document.createElement("td");
        cell.textContent = text;

        return cell;
    }

    /* ---------- Format amount ---------- */

    function formatCurrency(amount) {

        return Number(amount).toLocaleString("pt-PT", {
            style: "currency",
            currency: "EUR"
        });
    }

    /* ---------- Render outstanding payment ---------- */

    function renderPayment(payment) {

        const row = document.createElement("tr");

        const type = payment.purpose === "order"
            ? "Order Payment"
            : "RTO Adjustment";

        row.append(
            createCell("#" + payment.order_id),
            createCell(type),
            createCell(formatCurrency(payment.amount))
        );

        const actionCell = document.createElement("td");
        const actions = document.createElement("div");

        actions.className = "pending-payment-actions";

        actionCell.append(actions);

        /* ---------- Pay Now button ---------- */

        const payButton = document.createElement("button");

        payButton.type = "button";
        payButton.className = "btn btn-primary btn-small";
payButton.textContent = "Pay Now";

        payButton.addEventListener("click", async () => {

            if (busy) return;

            busy = true;
            payButton.disabled = true;

            showMessage("Initializing payment...");

            try {

                const result = await CMSPayments.startPayment(
                    Number(payment.order_id),
                    payment.purpose
                );

                if (result.status === "succeeded") {

                    handlePaymentResult(result);

                    await loadPayments();
                }

            } catch (error) {

                showMessage(error.message);

            } finally {

                busy = false;
                payButton.disabled = false;
            }
        });

        actions.append(payButton);

       
        /* ---------- Cancel Order button ---------- */

        if (payment.purpose === "order") {

            const cancelButton = document.createElement("button");

            cancelButton.type = "button";

            cancelButton.className =
                "btn btn-outline btn-small cancel-order-button";

            cancelButton.textContent = "Cancel Order";

            cancelButton.addEventListener("click", async () => {

                if (busy) return;

                if (!window.confirm(
                    "Cancel order #" + payment.order_id + "?"
                )) {
                    return;
                }

                busy = true;
                cancelButton.disabled = true;
                payButton.disabled = true;

                try {

                  
if (payment.pending_payment_id) {

    const result = await CMSPayments.verifyPayment(
        Number(payment.pending_payment_id)
    );

    if (result.status === "succeeded") {

        handlePaymentResult(result);
        await loadPayments();
        return;
    }

    if (result.status === "pending") {

        showMessage(
            "Please complete or cancel the active payment in the payment gateway first."
        );

        return;
    }
}

await CMSPayments.cancelOrder(
    Number(payment.order_id)
);


                    showMessage("Order cancelled successfully.");

                    document.dispatchEvent(
                        new Event("cms:order-cancelled")
                    );

                    await loadPayments();

                } catch (error) {

                    showMessage(error.message);

                } finally {

                    busy = false;
                    cancelButton.disabled = false;
                    payButton.disabled = false;
                }
            });

            actions.append(cancelButton);
        }

        row.append(actionCell);
        tableBody.append(row);
    }

    /* ---------- Handle payment outcome ---------- */

    function handlePaymentResult(payment) {

        if (!payment) return;

        if (payment.status === "succeeded") {

            showMessage("Payment completed successfully.");

            document.dispatchEvent(
                new Event("cms:payment-confirmed")
            );

        } else if (payment.status === "failed") {

            showMessage("Payment failed. Please try again.");

        } else {

            showMessage("Your payment is still pending.");
        }
    }

    /* ---------- Process return from MockGateway ---------- */

    try {

        const returnedPayment = await CMSPayments.handleReturn();

        handlePaymentResult(returnedPayment);

    } catch (error) {

        showMessage(error.message);
    }
/* ---------- Initialize payment panel ---------- */

try {

    await loadPayments(true);

} catch (error) {

    showMessage(error.message);
}
});
