
/* =========================================================
   session.js - AUTHENTICATED USER SESSION
   Retrieves the authenticated user from the PHP backend.
   ========================================================= */

const SESSION_ROLE_HOME = {
    client: "my-orders.html",
    courier: "courier-available-orders.html",
    staff: "staff_courier_approvals.html",
    admin: "admin_dashboard.html"
};

// Demo usernames are retained only for legacy sample data.
// They are never used as a fallback for authentication.
const DEMO_USERNAMES = {
    client: "marta.ferreira",
    courier: "diogo.silva",
    staff: "rita.almeida",
    admin: "admin"
};

const PAGE_ROLES = {
    "my-orders.html": "client",
    "my-products.html": "client",
    "new-product.html": "client",
    "client_new_order.html": "client",
    "client_orders.html": "client",
    "client_profile.html": "client",

    "courier-available-orders.html": "courier",
    "courier-active-route.html": "courier",
    "courier-route-builder.html": "courier",
    "courier-completed-orders.html": "courier",
    "courier-proof-delivery.html": "courier",
    "courier-vehicles.html": "courier",
    "courier-add-vehicle.html": "courier",
    "courier_profile.html": "courier",

    "staff_courier_approvals.html": "staff",
    "staff_vehicle_approvals.html": "staff",
    "staff_alerts.html": "staff",
    "staff_profile.html": "staff",

    "admin_dashboard.html": "admin",
    "admin-users.html": "admin",
    "admin-staff.html": "admin",
    "admin_profile.html": "admin",
"admin-pricing.html": "admin"
};

let sessionAccount = null;


/* ---------- Retrieve the current session ---------- */

function loadSession() {

    try {

        // Synchronous request for compatibility with the
        // existing Sprint 1 page initialization scripts.
        const request = new XMLHttpRequest();

        request.open("GET", "api/session.php", false);
        request.send();

        if (request.status !== 200) {
            return null;
        }

        const result = JSON.parse(request.responseText);

        if (!result.ok || !result.data) {
            return null;
        }

        const user = result.data;

        if (
            user.account_status !== "active" ||
            !Object.hasOwn(SESSION_ROLE_HOME, user.role) ||
            !user.user_id
        ) {
            return null;
        }

        return user;

    } catch (error) {

        console.error("Unable to retrieve session.", error);

        return null;
    }
}


/* ---------- Session account ---------- */

function getSessionAccount() {
    return sessionAccount;
}


/* ---------- Authenticated user of the page ---------- */

function getPageUser(role) {

    const account = getSessionAccount();

    if (account && account.role === role) {
        return account;
    }

    return null;
}


/* ---------- Legacy sample data compatibility ---------- */

function isDemoUser(role) {

    const user = getPageUser(role);

    return user !== null &&
        user.username === DEMO_USERNAMES[role];
}

function userStorageKey(baseKey, role) {

    const user = getPageUser(role);

    if (!user) {
        throw new Error("No authenticated user for this role.");
    }

    return isDemoUser(role)
        ? baseKey
        : baseKey + "_" + user.username;
}


/* ---------- Logout ---------- */

async function endSession() {

    const response = await fetch("api/logout.php", {
        method: "POST",
        credentials: "same-origin"
    });

    const result = await response.json();

    if (!response.ok || !result.ok) {
        throw new Error(result.error || "Logout failed.");
    }

    sessionAccount = null;

    try {
        localStorage.removeItem("cmsSession");
    } catch (error) {
        // Old simulated session may not exist.
    }

    window.location.replace("login.html");
}



/* ---------- Handle all logout links ---------- */

let logoutInProgress = false;

document.addEventListener("click", async function (event) {

    const link = event.target.closest(
        "a.logout, a.topbar-logout"
    );

    if (!link) {
        return;
    }

    event.preventDefault();

    if (logoutInProgress) {
        return;
    }

    logoutInProgress = true;

    try {

        await endSession();

    } catch (error) {

        alert("Unable to log out. Please try again.");

    } finally {

        logoutInProgress = false;
    }

}, true);



/* ---------- Access denied popup ---------- */

function showAccessDenied(account) {

    let denied;

    try {
        denied = JSON.parse(
            sessionStorage.getItem("cmsAccessDenied")
        );

        sessionStorage.removeItem("cmsAccessDenied");

    } catch (error) {
        return;
    }

    if (!denied ||
        denied.userId !== account.user_id ||
        denied.role !== account.role) {
        return;
    }

    const formatRole = role =>
        role.charAt(0).toUpperCase() + role.slice(1);

    const currentRole = formatRole(account.role);
    const requiredRole = formatRole(denied.requiredRole);

    const pageName = denied.page
        .replace(/\.html$/, "")
        .replace(/[-_]/g, " ")
        .replace(/\b\w/g, char => char.toUpperCase());

    function renderPopup() {

        const dialog = document.createElement("dialog");

        dialog.style.cssText = `
            border: none;
            border-radius: 16px;
            padding: 32px;
            width: 420px;
            max-width: 90vw;
            box-sizing: border-box;
            text-align: center;
            background: white;
            color: #172033;
            font-family: inherit;
            box-shadow: 0 15px 50px rgba(0,0,0,0.2);
        `;

        dialog.innerHTML = `
            <div style="
                color: #dc2626;
                background: #fee2e2;
                width: 64px;
                height: 64px;
                line-height: 64px;
                border-radius: 50%;
                font-size: 32px;
                margin: 0 auto 16px;
            ">!</div>

            <h2 style="margin: 0 0 20px;">
                Access Denied
            </h2>

            <p id="denied-current-role"></p>

            <p id="denied-page"
               style="line-height: 1.6;"></p>

            <p id="denied-redirect"
               style="font-size: 14px; margin: 20px 0;">
            </p>

            <button type="button" style="
                background: #244f86;
                color: white;
                border: none;
                border-radius: 8px;
                padding: 14px;
                width: 100%;
                font-size: 15px;
                font-weight: 600;
                cursor: pointer;
            ">OK, Understood</button>
        `;

        dialog.querySelector("#denied-current-role")
            .textContent =
            `You are currently logged in as a ${currentRole}.`;

        dialog.querySelector("#denied-page")
            .textContent =
            `You do not have permission to access the ${pageName}, which is restricted to ${requiredRole} users.`;

        dialog.querySelector("#denied-redirect")
            .textContent =
            `You have been redirected to your ${currentRole} area.`;

        dialog.querySelector("button")
            .addEventListener("click", function () {
                dialog.close();
            });

        dialog.addEventListener("close", function () {
            dialog.remove();
        });

        document.body.appendChild(dialog);

        dialog.showModal();
    }

    if (document.readyState === "loading") {
        document.addEventListener(
            "DOMContentLoaded",
            renderPopup,
            { once: true }
        );
    } else {
        renderPopup();
    }
}


/* ---------- Protect application pages ---------- */

(function () {

    const page = window.location.pathname
        .split("/")
        .pop();

    const requiredRole = PAGE_ROLES[page];

    // Public pages do not require authentication.
    if (!requiredRole) {
        return;
    }

    sessionAccount = loadSession();

    // Unauthenticated users return to Login.
    if (!sessionAccount) {

        document.documentElement.style.display = "none";

        window.location.replace("login.html");

        return;
    }

    // Users cannot enter another role's area.
    if (sessionAccount.role !== requiredRole) {

        const destination =
            SESSION_ROLE_HOME[sessionAccount.role];

        // Save access denied information for the popup.
        try {

            sessionStorage.setItem(
                "cmsAccessDenied",
                JSON.stringify({
                    userId: sessionAccount.user_id,
                    role: sessionAccount.role,
                    requiredRole: requiredRole,
                    page: page
                })
            );

        } catch (error) {
            // Access remains blocked if storage is unavailable.
        }

        sessionAccount = null;

        document.documentElement.style.display = "none";

        window.location.replace(destination || "login.html");

        return;
    }

    // Display the popup after a restricted access attempt.
    showAccessDenied(sessionAccount);

})();

/* ---------- Revalidate pages restored by the browser ---------- */

window.addEventListener("pageshow", function (event) {

    if (event.persisted) {
        window.location.reload();
    }
});
