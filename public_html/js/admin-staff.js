
/* =========================================================
   admin-staff.js - ADMIN STAFF APPROVALS
   Retrieves staff accounts and manages approval decisions
   through the PHP backend.
   ========================================================= */

document.addEventListener("DOMContentLoaded", function () {

    const staffTable = document.getElementById("staffTable");
    const staffSearch = document.getElementById("staffSearch");
    const statusFilter = document.getElementById("statusFilter");

    const pendingCount = document.getElementById("pendingCount");
    const approvedCount = document.getElementById("approvedCount");
    const rejectedCount = document.getElementById("rejectedCount");

    const staffDialog = document.getElementById("staffDialog");
    const dialogTitle = document.getElementById("dialogTitle");
    const dialogRequestId = document.getElementById("dialogRequestId");
    const dialogName = document.getElementById("dialogName");
    const dialogAvatar = document.getElementById("dialogAvatar");
    const dialogUsername = document.getElementById("dialogUsername");
    const dialogEmail = document.getElementById("dialogEmail");
    const dialogNif = document.getElementById("dialogNif");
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

    let staffAccounts = [];
    let selectedStaff = null;
    let decisionInProgress = false;
    let historyVersion = 0;

    // Protect the page against unauthorized users
    if (!staffTable || !getPageUser("admin")) {
        return;
    }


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


    /* ---------- Auxiliary functions ---------- */

    function displayStatus(status) {

        return status === "active"
            ? "approved"
            : status;
    }

    function capitalize(value) {

        return value.charAt(0).toUpperCase() +
            value.slice(1);
    }

    function getInitials(name) {

        const names = name.trim().split(/\s+/);

        return (names[0]?.charAt(0) || "") +
            (names[names.length - 1]?.charAt(0) || "");
    }

    function formatDate(value) {

        const date = value.slice(0, 10).split("-");

        return date.reverse().join("/");
    }

    function updateBadge(badge, status) {

        badge.className = "badge";

        if (status === "pending") {

            badge.classList.add("badge-warning");
            badge.textContent = "Pending";

        } else if (status === "approved") {

            badge.classList.add("badge-success");
            badge.textContent = "Approved";

        } else {

            badge.classList.add("badge-danger");
            badge.textContent = "Rejected";
        }
    }


    /* ---------- Load staff accounts ---------- */

    async function loadStaffAccounts() {

        try {

            const data = await approvalRequest(
                "api/account_approvals.php"
            );

            staffAccounts = data.map(user => ({
                ...user,

                requestId: "STAFF-" +
                    String(user.user_id).padStart(3, "0"),

                status: displayStatus(user.account_status)
            }));

            renderTable();

        } catch (error) {

            staffAccounts = [];

            updateStatistics();
            showTableMessage(error.message);
        }
    }


    /* ---------- Table messages ---------- */

    function showTableMessage(message) {

        staffTable.replaceChildren();

        const row = document.createElement("tr");
        const cell = document.createElement("td");

        cell.colSpan = 5;
        cell.className = "empty-table-msg";
        cell.textContent = message;

        row.appendChild(cell);
        staffTable.appendChild(row);
    }


    /* ---------- Update statistics ---------- */

    function updateStatistics() {

        pendingCount.textContent =
            staffAccounts.filter(
                user => user.status === "pending"
            ).length;

        approvedCount.textContent =
            staffAccounts.filter(
                user => user.status === "approved"
            ).length;

        rejectedCount.textContent =
            staffAccounts.filter(
                user => user.status === "rejected"
            ).length;
    }


    /* ---------- Render staff accounts ---------- */

    function renderTable() {

        updateStatistics();

        const search = staffSearch.value
            .trim().toLowerCase();

        const filter = statusFilter.value;

        const filtered = staffAccounts.filter(user => {

            const searchable = [
                user.name,
                user.username,
                user.email,
                user.nif,
                user.requestId
            ].join(" ").toLowerCase();

            return searchable.includes(search) &&
                (
                    filter === "all" ||
                    user.status === filter
                );
        });

        staffTable.replaceChildren();

        if (filtered.length === 0) {

            showTableMessage(
                "No staff requests match the current filter."
            );

            return;
        }

        filtered.forEach(user => {

            const row = document.createElement("tr");

            // Staff name and avatar

            const nameCell = document.createElement("td");

            const userDiv = document.createElement("div");
            userDiv.className = "staff-user";

            const avatar = document.createElement("span");
            avatar.className = "staff-avatar";
            avatar.textContent = getInitials(user.name);

            const name = document.createElement("strong");
            name.textContent = user.name;

            userDiv.append(avatar, name);
            nameCell.appendChild(userDiv);


            // Email and registration date

            const emailCell = document.createElement("td");
            emailCell.textContent = user.email;

            const dateCell = document.createElement("td");
            dateCell.textContent = formatDate(user.created_at);


            // Account status

            const statusCell = document.createElement("td");

            const badge = document.createElement("span");

            updateBadge(badge, user.status);

            statusCell.appendChild(badge);


            // Available actions

            const actionsCell = document.createElement("td");

            const actions = document.createElement("div");
            actions.className = "approval-actions";

            const viewButton = document.createElement("button");

            viewButton.type = "button";

            viewButton.className = user.status === "pending"
                ? "btn btn-small btn-outline"
                : "btn btn-small btn-secondary";

            viewButton.textContent = user.status === "pending"
                ? "View"
                : "Review";

            viewButton.addEventListener("click", function () {

                openStaffDialog(user);

            });

            actions.appendChild(viewButton);

            if (user.status === "pending") {

                const approveButton =
                    document.createElement("button");

                approveButton.type = "button";
                approveButton.className = "btn btn-small btn-success";
                approveButton.textContent = "Approve";

                approveButton.addEventListener("click", function () {

                    openStaffDialog(user);
                    decisionReason.focus();

                });

                const rejectButton =
                    document.createElement("button");

                rejectButton.type = "button";
                rejectButton.className = "btn btn-small btn-danger";
                rejectButton.textContent = "Reject";

                rejectButton.addEventListener("click", function () {

                    openStaffDialog(user);
                    decisionReason.focus();

                });

                actions.append(approveButton, rejectButton);
            }

            actionsCell.appendChild(actions);

            row.append(
                nameCell,
                emailCell,
                dateCell,
                statusCell,
                actionsCell
            );

            staffTable.appendChild(row);
        });
    }


    /* ---------- Open staff details ---------- */

    function openStaffDialog(user) {

        if (decisionInProgress) return;

        selectedStaff = user;

        dialogName.textContent = user.name;

        dialogRequestId.textContent =
            "Request " + user.requestId;

        dialogUsername.textContent = user.username;
        dialogEmail.textContent = user.email;
        dialogNif.textContent = user.nif || "Not provided";

        dialogDate.textContent =
            formatDate(user.created_at);

        dialogAvatar.textContent =
            getInitials(user.name);

        decisionReason.value = "";
        decisionReason.classList.remove("invalid");
        decisionError.textContent = "";

        updateDialog();

        staffDialog.showModal();
    }


    /* ---------- Update dialog ---------- */

    function updateDialog() {

        if (!selectedStaff) return;

        const status = selectedStaff.status;

        updateBadge(dialogStatus, status);

        if (status === "pending") {

            dialogTitle.textContent = "Staff Access Request";

            decisionMessage.textContent =
                "Review the account information and justify the decision before approving or rejecting this Staff request.";

        } else {

            dialogTitle.textContent = "Review Decision";

            decisionMessage.textContent =
                "This request is currently " + status +
                ". A new justification is required to change the decision.";
        }

        dialogApprove.disabled =
            decisionInProgress || status === "approved";

        dialogReject.disabled =
            decisionInProgress || status === "rejected";

        renderDecisionHistory();
    }


    /* ---------- Decision history ---------- */

    async function renderDecisionHistory() {

        const user = selectedStaff;
        const version = ++historyVersion;

        historyList.replaceChildren();
        decisionHistory.hidden = true;

        if (!user) return;

        try {

            const history = await approvalRequest(
                "api/account_approvals.php?user_id=" +
                encodeURIComponent(user.user_id)
            );

            if (selectedStaff !== user ||
                version !== historyVersion) {

                return;
            }

            if (history.length === 0) return;

            history.forEach(entry => {

                const article =
                    document.createElement("article");

                article.className =
                    "history-entry " + entry.decision;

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
                    capitalize(
                        displayStatus(entry.previous_status)
                    ) +
                    " → " +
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
                        ? "Staff access granted to Courier Approvals, Vehicle Approvals and Document Alerts."
                        : "Staff Panel access denied. Login is blocked.";

                historyList.appendChild(article);
            });

            decisionHistory.hidden = false;

        } catch (error) {

            if (selectedStaff !== user ||
                version !== historyVersion) {

                return;
            }

            const message = document.createElement("p");

            message.textContent = error.message;

            historyList.appendChild(message);
            decisionHistory.hidden = false;
        }
    }


    /* ---------- Process account decisions ---------- */

    async function confirmDecision(newStatus) {

        if (!selectedStaff || decisionInProgress) {

            return;
        }

        const user = selectedStaff;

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

        const action = newStatus === "approved"
            ? "approve"
            : "reject";

        if (!confirm(
            `Are you sure you want to ${action} the Staff account of ${user.name}?`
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
                        user_id: user.user_id,
                        decision: newStatus,
                        justification: justification,
                        expected_status: user.account_status
                    })
                }
            );

            // Use the status confirmed by the backend

            user.account_status = result.account_status;

            user.status =
                displayStatus(result.account_status);

            renderTable();

            decisionReason.value = "";

        } catch (error) {

            if (error.status === 409) {

                staffDialog.close();

                selectedStaff = null;

                await loadStaffAccounts();

                alert(error.message);

            } else {

                decisionError.textContent = error.message;
            }

        } finally {

            decisionInProgress = false;
            decisionReason.disabled = false;

            if (selectedStaff && staffDialog.open) {

                updateDialog();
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

        decisionError.textContent = "";
        decisionReason.classList.remove("invalid");

    });


    /* ---------- Search and filters ---------- */

    staffSearch.addEventListener("input", renderTable);

    statusFilter.addEventListener("change", renderTable);


    /* ---------- Close dialog ---------- */

    function closeStaffDialog() {

        if (decisionInProgress) return;

        staffDialog.close();
    }

    closeDialog.addEventListener("click", closeStaffDialog);

    closeDialogButton.addEventListener(
        "click",
        closeStaffDialog
    );

    staffDialog.addEventListener("cancel", function (event) {

        if (decisionInProgress) {

            event.preventDefault();
        }
    });

    staffDialog.addEventListener("close", function () {

        if (!staffDialog.open) {

            selectedStaff = null;

            historyVersion++;

            decisionReason.value = "";
            decisionError.textContent = "";
            decisionReason.classList.remove("invalid");
        }
    });


    /* ---------- Initialize page ---------- */

    showTableMessage("Loading staff accounts...");

    loadStaffAccounts();

});
