
/*
 * Payment panel
 *
 * Displays outstanding initial and RTO payments
 * using the real CMS database.
 */

document.addEventListener("DOMContentLoaded", async () => {

    const section = document.getElementById(
        "pendingPaymentsSection"
    );

    const tableBody = document.getElementById(
        "pendingPaymentRows"
    );

    const message = document.getElementById(
        "paymentMessage"
    );

    if (!getPageUser("client")) return;

    let busy = false;


    /* ---------- Display feedback ---------- */

    function showMessage(text) {

        message.textContent = text;
        section.hidden = false;
    }


    /* ---------- Retrieve outstanding payments ---------- */

    async function loadPayments() {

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

        const actions = document.createElement("td");

        const payButton = document.createElement("button");

        payButton.type = "button";
        payButton.className = "btn btn-primary btn-small";

        payButton.textContent = payment.pending_payment_id
            ? "Resume Payment"
            : "Pay Now";


        /* ---------- Start payment ---------- */

        payButton.addEventListener("click", async () => {

            if (busy) return;

            busy = true;
            payButton.disabled = true;

            showMessage("Initializing payment...");

            try {

                const result =
                    await CMSPayments.startPayment(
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


        /* ---------- Verify existing payment ---------- */

        if (payment.pending_payment_id) {

            const verifyButton =
                document.createElement("button");

            verifyButton.type = "button";

            verifyButton.className =
                "btn btn-outline btn-small";

            verifyButton.textContent = "Check Status";

            verifyButton.style.marginLeft = "8px";

            verifyButton.addEventListener(
                "click",
                async () => {

                    if (busy) return;

                    busy = true;
                    verifyButton.disabled = true;

                    try {

                        const result =
                            await CMSPayments.verifyPayment(
                                Number(
                                    payment.pending_payment_id
                                )
                            );

                        handlePaymentResult(result);

                        await loadPayments();

                    } catch (error) {

                        showMessage(error.message);

                    } finally {

                        busy = false;
                        verifyButton.disabled = false;
                    }
                }
            );

            actions.append(verifyButton);
        }

        row.append(actions);
        tableBody.append(row);
    }


    /* ---------- Handle verified payment outcome ---------- */

    function handlePaymentResult(payment) {

        if (!payment) return;

        if (payment.status === "succeeded") {

            showMessage(
                "Payment completed successfully."
            );

            // Refresh My Orders after a successful payment
            document.dispatchEvent(
                new Event("cms:payment-confirmed")
            );

        } else if (payment.status === "failed") {

            showMessage(
                "Payment failed. Please try again."
            );

        } else {

            showMessage(
                "Your payment is still pending."
            );
        }
    }


    /* ---------- Process return from MockGateway ---------- */

    try {

        const returnedPayment =
            await CMSPayments.handleReturn();

        handlePaymentResult(returnedPayment);

    } catch (error) {

        showMessage(error.message);
    }


    /* ---------- Initialize payment panel ---------- */

    try {

        await loadPayments();

    } catch (error) {

        showMessage(error.message);
    }

});
/*
 * Click nbfs://nbhost/SystemFileSystem/Templates/Licenses/license-default.txt to change this license
 * Click nbfs://nbhost/SystemFileSystem/Templates/ClientSide/javascript.js to edit this template
 */
