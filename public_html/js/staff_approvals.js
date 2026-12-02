
/* =========================================================
   staff_approvals.js — STAFF → COURIER APPROVALS
   Handles courier approvals, filters and decision history
   through the PHP backend.
   ========================================================= */

document.addEventListener("DOMContentLoaded", function () {

    const tableBody = document.getElementById("courierTableBody");
    const courierSearch = document.getElementById("courierSearch");
    const statusFilter = document.getElementById("statusFilter");

    const pendingCount = document.getElementById("pendingCount");
    const approvedCount = document.getElementById("approvedCount");
    const rejectedCount = document.getElementById("rejectedCount");

    const courierDialog = document.getElementById("courierDialog");
    const dialogTitle = document.getElementById("dialogTitle");
    const dialogRequestId = document.getElementById("dialogRequestId");
    const dialogName = document.getElementById("dialogName");
    const dialogAvatar = document.getElementById("dialogAvatar");
    const dialogUsername = document.getElementById("dialogUsername");
    const dialogEmail = document.getElementById("dialogEmail");
    const dialogDate = document.getElementById("dialogDate");
    const dialogStatus = document.getElementById("dialogStatus");

    const decisionHistory = document.getElementById("decisionHistory");
    const historyList = document.getElementById("historyList");
    const decisionMessage = document.getElementById("decisionMessage");
    const decisionReason = document.getElementById("decisionReason");
    const decisionError = document.getElementById("decisionError");

    const dialogApprove = document.getElementById("dialogApprove");
    const dialogReject = document.getElementById("dialogReject");
    const closeDialog = document.getElementById("closeDialog");
    const closeDialogButton = document.getElementById("closeDialogButton");

    let selectedCourier = null;
    let couriers = [];
    let decisionInProgress = false;
    let historyVersion = 0;

    if (!tableBody || !getPageUser("staff")) return;


    /* ---------- API communication ---------- */

    async function approvalRequest(url, options = {}) {

        const response = await fetch(url, {
            credentials: "same-origin",
            cache: "no-store",
            ...options
        });

        const result = await response.json();

        if (!response.ok || !result.ok) {

            const error = new Error(
                result.error || "Unable to process request."
            );

            error.status = response.status;

            throw error;
        }

        return result.data;
    }


    /* ---------- Load courier accounts ---------- */

    function getAllCouriers() {
        return couriers;
    }

    async function loadCouriers() {

        try {

            const data = await approvalRequest(
                "api/account_approvals.php"
            );

            couriers = data.map(user => ({
                ...user,

                requestId: "COUR-" +
                    String(user.user_id).padStart(3, "0"),

                registered: user.created_at.slice(0, 10),

                status: user.account_status === "active"
                    ? "approved"
                    : user.account_status
            }));

            renderTable();

        } catch (error) {

            couriers = [];

            updateStatistics(couriers);
            tableBody.replaceChildren();

            const row = document.createElement("tr");
            const cell = document.createElement("td");

            cell.colSpan = 5;
            cell.className = "empty-table-msg";
            cell.textContent = error.message;

            row.appendChild(cell);
            tableBody.appendChild(row);
        }
    }


    /* ---------- Auxiliary functions ---------- */

    function getInitials(name) {

        const parts = name.trim().split(" ");

        return (parts[0]?.charAt(0) || "") +
            (parts[parts.length - 1]?.charAt(0) || "");
    }


    /* ---------- Update statistics ---------- */

    function updateStatistics(couriers) {

        let pending = 0;
        let approved = 0;
        let rejected = 0;

        couriers.forEach(function (c) {

            if (c.status === "pending") pending++;
            else if (c.status === "approved") approved++;
            else if (c.status === "rejected") rejected++;

        });

        pendingCount.textContent = pending;
        approvedCount.textContent = approved;
        rejectedCount.textContent = rejected;
    }


    /* ---------- Render courier table ---------- */

    function renderTable() {

        const couriers = getAllCouriers();

        updateStatistics(couriers);

        const searchVal = courierSearch.value
            .toLowerCase().trim();

        const filterVal = statusFilter.value;

        const filtered = couriers.filter(function (c) {

            const textMatch = (
                c.name + " " +
                c.email + " " +
                c.username + " " +
                c.requestId
            ).toLowerCase().includes(searchVal);

            const statusMatch =
                filterVal === "all" ||
                c.status === filterVal;

            return textMatch && statusMatch;
        });

        tableBody.replaceChildren();

        if (filtered.length === 0) {

            const row = document.createElement("tr");
            const cell = document.createElement("td");

            cell.colSpan = 5;
            cell.className = "empty-table-msg";

            cell.textContent =
                "No courier requests match the current filter.";

            row.appendChild(cell);
            tableBody.appendChild(row);

            return;
        }

        filtered.forEach(function (courier) {

            const row = document.createElement("tr");


            // Name and avatar

            const userCell = document.createElement("td");

            const userDiv = document.createElement("div");
            userDiv.className = "staff-user";

            const avatar = document.createElement("span");
            avatar.className = "staff-avatar";
            avatar.textContent = getInitials(courier.name);

            const strong = document.createElement("strong");
            strong.textContent = courier.name;

            userDiv.append(avatar, strong);
            userCell.appendChild(userDiv);


            // Email

            const emailCell = document.createElement("td");
            emailCell.textContent = courier.email;


            // Registration date

            const dateCell = document.createElement("td");

            dateCell.textContent =
                typeof formatDateText === "function"
                    ? formatDateText(courier.registered)
                    : courier.registered;


            // Account status

            const statusCell = document.createElement("td");
            const badge = document.createElement("span");

            badge.className = "badge";

            if (courier.status === "pending") {

                badge.classList.add("badge-warning");
                badge.textContent = "Pending";

            } else if (courier.status === "approved") {

                badge.classList.add("badge-success");
                badge.textContent = "Approved";

            } else {

                badge.classList.add("badge-danger");
                badge.textContent = "Rejected";
            }

            statusCell.appendChild(badge);


            // Actions

            const actionCell = document.createElement("td");

            const actionsDiv = document.createElement("div");
            actionsDiv.className = "approval-actions";

            const viewBtn = document.createElement("button");

            viewBtn.type = "button";

            viewBtn.className = courier.status === "pending"
                ? "btn btn-small btn-outline"
                : "btn btn-small btn-secondary";

            viewBtn.textContent = courier.status === "pending"
                ? "View"
                : "Review";

            viewBtn.addEventListener("click", function () {

                openCourierDialog(courier);

            });

            actionsDiv.appendChild(viewBtn);

            if (courier.status === "pending") {

                const appBtn = document.createElement("button");

                appBtn.type = "button";
                appBtn.className = "btn btn-small btn-success";
                appBtn.textContent = "Approve";

                appBtn.addEventListener("click", function () {

                    openCourierDialog(courier);
                    decisionReason.focus();

                });

                const rejBtn = document.createElement("button");

                rejBtn.type = "button";
                rejBtn.className = "btn btn-small btn-danger";
                rejBtn.textContent = "Reject";

                rejBtn.addEventListener("click", function () {

                    openCourierDialog(courier);
                    decisionReason.focus();

                });

                actionsDiv.append(appBtn, rejBtn);
            }

            actionCell.appendChild(actionsDiv);

            row.append(
                userCell,
                emailCell,
                dateCell,
                statusCell,
                actionCell
            );

            tableBody.appendChild(row);
        });
    }


    /* ---------- Open courier details ---------- */

    function openCourierDialog(courier) {

        if (decisionInProgress) return;

        selectedCourier = courier;

        dialogName.textContent = courier.name;

        dialogRequestId.textContent =
            "Request " + courier.requestId;

        dialogUsername.textContent = courier.username;
        dialogEmail.textContent = courier.email;

        dialogDate.textContent =
            typeof formatDateText === "function"
                ? formatDateText(courier.registered)
                : courier.registered;

        dialogAvatar.textContent =
            getInitials(courier.name);

        decisionReason.value = "";
        decisionReason.classList.remove("invalid");
        decisionError.textContent = "";

        updateDialogState();

        courierDialog.showModal();
    }


    /* ---------- Update dialog state ---------- */

    function updateDialogState() {

        const status = selectedCourier.status;

        dialogStatus.className = "badge";

        if (status === "pending") {

            dialogStatus.classList.add("badge-warning");
            dialogStatus.textContent = "Pending";

            dialogTitle.textContent =
                "Courier Registration Request";

            decisionMessage.textContent =
                "Review the account information and justify the decision before approving or rejecting.";

            dialogApprove.disabled = false;
            dialogReject.disabled = false;

        } else if (status === "approved") {

            dialogStatus.classList.add("badge-success");
            dialogStatus.textContent = "Approved";

            dialogTitle.textContent = "Review Decision";

            decisionMessage.textContent =
                "This courier is currently approved. A new justification is required to change the decision.";

            dialogApprove.disabled = true;
            dialogReject.disabled = false;

        } else {

            dialogStatus.classList.add("badge-danger");
            dialogStatus.textContent = "Rejected";

            dialogTitle.textContent = "Review Decision";

            decisionMessage.textContent =
                "This courier is currently rejected. A new justification is required to change the decision.";

            dialogApprove.disabled = false;
            dialogReject.disabled = true;
        }

        renderDecisionHistory();
    }


    /* ---------- Load decision history ---------- */

    async function renderDecisionHistory() {

        const courier = selectedCourier;
        const version = ++historyVersion;

        historyList.replaceChildren();
        decisionHistory.hidden = true;

        if (!courier) return;

        try {

            const history = await approvalRequest(
                "api/account_approvals.php?user_id=" +
                encodeURIComponent(courier.user_id)
            );

            if (selectedCourier !== courier ||
                version !== historyVersion) {

                return;
            }

            if (history.length === 0) return;

            history.forEach(entry => {

                const article =
                    document.createElement("article");

                article.className =
                    "history-entry " + entry.decision;

                const previous =
                    entry.previous_status === "active"
                        ? "approved"
                        : entry.previous_status;

                const capitalize = value =>
                    value.charAt(0).toUpperCase() +
                    value.slice(1);

                // Insert database values as text, never as HTML.

                article.innerHTML = `
                    <div class="history-top">
                        <span class="history-change"></span>
                        <span class="history-date"></span>
                    </div>

                    <p>
                        <strong>Decided by:</strong>
                        <span class="history-reviewer"></span>
                    </p>

                    <p>
                        <strong>Justification:</strong>
                        <span class="history-reason"></span>
                    </p>

                    <p>
                        <strong>Consequence:</strong>
                        <span class="history-consequence"></span>
                    </p>
                `;

                article.querySelector(".history-change")
                    .textContent =
                    capitalize(previous) + " → " +
                    capitalize(entry.decision);

                article.querySelector(".history-date")
                    .textContent = entry.decided_at;

                article.querySelector(".history-reviewer")
                    .textContent = entry.decided_by_name;

                article.querySelector(".history-reason")
                    .textContent = entry.justification || "";

                article.querySelector(".history-consequence")
                    .textContent =
                    entry.decision === "approved"
                        ? "Courier account activated. Login is allowed."
                        : "Courier access denied. Login is blocked.";

                historyList.appendChild(article);
            });

            decisionHistory.hidden = false;

        } catch (error) {

            if (selectedCourier !== courier ||
                version !== historyVersion) {

                return;
            }

            const message = document.createElement("p");

            message.textContent = error.message;

            historyList.appendChild(message);
            decisionHistory.hidden = false;
        }
    }


    /* ---------- Save approval or rejection ---------- */

    async function confirmDecision(newStatus) {

        if (!selectedCourier || decisionInProgress) {
            return;
        }

        const courier = selectedCourier;

        const justification =
            decisionReason.value.trim();

        if (!justification || justification.length > 500) {

            decisionError.textContent =
                "A justification between 1 and 500 characters is required.";

            decisionReason.classList.add("invalid");
            decisionReason.focus();

            return;
        }

        decisionError.textContent = "";
        decisionReason.classList.remove("invalid");

        const actionWord = newStatus === "approved"
            ? "approve"
            : "reject";

        if (!confirm(
            `Are you sure you want to ${actionWord} the Courier account of ${courier.name}?`
        )) {

            return;
        }

        decisionInProgress = true;

        dialogApprove.disabled = true;
        dialogReject.disabled = true;
        decisionReason.disabled = true;

        try {

            const result = await approvalRequest(
                "api/account_approvals.php",
                {
                    method: "POST",

                    headers: {
                        "Content-Type": "application/json"
                    },

                    body: JSON.stringify({
                        user_id: courier.user_id,
                        decision: newStatus,
                        justification: justification,
                        expected_status: courier.account_status
                    })
                }
            );

            // Update the account using the confirmed server status.

            courier.account_status = result.account_status;

            courier.status =
                result.account_status === "active"
                    ? "approved"
                    : result.account_status;

            await loadCouriers();

            if (selectedCourier === courier &&
                courierDialog.open) {

                selectedCourier = couriers.find(user =>
                    Number(user.user_id) ===
                    Number(courier.user_id)
                ) || courier;

                decisionReason.value = "";
            }

        } catch (error) {

            if (error.status === 409) {

                closeCourierModal();

                await loadCouriers();

                alert(error.message);

            } else if (selectedCourier === courier &&
                       courierDialog.open) {

                decisionError.textContent = error.message;

            } else {

                alert(error.message);
            }

        } finally {

            decisionInProgress = false;
            decisionReason.disabled = false;

            if (selectedCourier && courierDialog.open) {

                updateDialogState();
            }
        }
    }


    /* ---------- Decision buttons ---------- */

    dialogApprove.addEventListener("click", function () {

        confirmDecision("approved");

    });

    dialogReject.addEventListener("click", function () {

        confirmDecision("rejected");

    });

    decisionReason.addEventListener("input", function () {

        if (decisionReason.value.trim()) {

            decisionError.textContent = "";
            decisionReason.classList.remove("invalid");
        }

    });


    /* ---------- Search and filters ---------- */

    courierSearch.addEventListener("input", renderTable);

    statusFilter.addEventListener("change", renderTable);


    /* ---------- Close dialog ---------- */

    function closeCourierModal() {

        courierDialog.close();
        selectedCourier = null;
    }

    closeDialog.addEventListener(
        "click",
        closeCourierModal
    );

    closeDialogButton.addEventListener(
        "click",
        closeCourierModal
    );

    courierDialog.addEventListener("close", function () {

        if (!courierDialog.open) {

            selectedCourier = null;
            historyVersion++;
        }

    });


    /* ---------- Initialize page ---------- */

    loadCouriers();

});
