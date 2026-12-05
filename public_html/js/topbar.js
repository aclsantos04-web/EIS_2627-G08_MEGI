/* =========================================================
   topbar.js — TOP BAR WITH NOTIFICATIONS AND THE USER MENU
   One shared script builds the bar, so each page only needs
   ONE line, placed at the end of <body>:

     <script src="js/topbar.js"
             data-name="Diogo Silva"
             data-role="Courier"
             data-username="diogo.silva"
             data-profile="courier_profile.html"></script>

   data-name      name shown in the menu (initials are made from it)
   data-role      Client | Courier | Staff | Admin
   data-username  optional: if this user saved a new name on the
                  profile page, that name is shown instead
   data-profile   the role's profile page

   The bar is added at the top of <main class="app-content">.
   Its styles are in style.css, section 13. The bar's class is
   "app-topbar" ("topbar" is already used by the homepage menu).
   ========================================================= */

/* Everything is inside (function () { ... })(); so the names used
   here (createIcon, getNotifications...) stay private and can't clash
   with functions of the same name in other pages' scripts. */
(function () {

/* document.currentScript = the <script> tag running this file,
   so we can read its data-... attributes (dataset). It is only
   available right now, while the file runs, so we keep it. */
const topbarSettings = document.currentScript.dataset;


// Retrieve the authenticated user from the PHP session.
const pageUser = typeof getPageUser === "function"
    ? getPageUser((topbarSettings.role || "").toLowerCase())
    : null;

// Never fall back to a demo account.
if (!pageUser) {
    return;
}

const topbarName = pageUser.name;



/* ---------------------------------------------------------
   1. NOTIFICATIONS FOR EACH ROLE
   Sample data for Sprint 1, matching the other pages.
   Couriers get real alerts calculated from their vehicles.
   --------------------------------------------------------- */
const ROLE_NOTIFICATIONS = {
    Client: [
        { icon: "ti-truck", text: "Order #1002 is on its way (In Progress).", link: "client_orders.html?order=1002" },
        { icon: "ti-circle-check", text: "Order #1001 was delivered. Proof of delivery available.", link: "client_orders.html?order=1001" }
    ],
    Courier: []
};

// "3 couriers are waiting" / "1 courier is waiting"
function countText(count, singular, plural, verbOne, verbMany) {
    return count + " " + (count === 1 ? singular + " " + verbOne : plural + " " + verbMany);
}

// Staff: counted from accounts.js and vehicles.js when the page
// loads them, so the numbers match the Staff pages exactly.
// (3, 3 and 5 are the sample numbers, for pages that don't.)

// Retrieve the real number of pending account approvals
async function getPendingAccountCount() {

    try {

        const response = await fetch(
            "api/account_approvals.php",
            {
                credentials: "same-origin",
                cache: "no-store"
            }
        );

        const result = await response.json();

        if (!response.ok || !result.ok) {
            throw new Error("Unable to load account approvals.");
        }

        return result.data.filter(
            user => user.account_status === "pending"
        ).length;

    } catch (error) {

        console.error(error);
        return 0;
    }
}

// Reads the "data" of one of our API endpoints, or null if it fails
async function fetchTopbarData(url) {
    try {
        const response = await fetch(url, { credentials: "same-origin" });
        const result = await response.json();
        return response.ok && result.ok ? result.data : null;
    } catch (error) {
        console.error(error);
        return null;
    }
}

// Staff: couriers and vehicles waiting for approval, and vehicle
// documents that need a review (expired, expiring or newly uploaded)
async function getStaffNotifications() {
    const couriers = await getPendingAccountCount();

    const pendingVehicles = await fetchTopbarData("api/vehicles.php?status=pending");
    const vehicles = pendingVehicles ? pendingVehicles.length : 0;

    const attention = await fetchTopbarData("api/vehicle_documents.php?view=attention");
    const documents = attention ? attention.expiring.length + attention.renewals.length : 0;

    const list = [];
    if (couriers > 0) {
        list.push({ icon: "ti-user-check", text: countText(couriers, "courier", "couriers", "is", "are") + " waiting for approval.", link: "staff_courier_approvals.html" });
    }
    if (vehicles > 0) {
        list.push({ icon: "ti-truck", text: countText(vehicles, "vehicle", "vehicles", "is", "are") + " waiting for approval.", link: "staff_vehicle_approvals.html" });
    }
    if (documents > 0) {
        list.push({ icon: "ti-alert-triangle", text: (documents === 1 ? "1 vehicle document needs" : documents + " vehicle documents need") + " a review.", link: "staff_alerts.html" });
    }
    return list;
}

// Admin: staff registrations waiting (accounts.js), 4 in the sample
async function getAdminNotifications() {
    const pending = await getPendingAccountCount();
    if (pending === 0) {
        return [];
    }
    return [{ icon: "ti-user-check", text: countText(pending, "staff registration", "staff registrations", "is", "are") + " waiting for approval.", link: "admin-staff.html" }];
}

// Courier: the unread alerts from the server (expired or expiring
// documents, Staff reminders and decisions about their vehicles).
// They are marked as read when the courier opens My Vehicles.
const ALERT_ICONS = {
    expired: "ti-alert-triangle",
    expiring: "ti-clock",
    reminder: "ti-bell-ringing",
    updated: "ti-info-circle"
};

async function getCourierNotifications() {
    const data = await fetchTopbarData("api/alerts.php");
    if (data === null) {
        return [];
    }
    return data.alerts
        .filter(function (alert) { return !alert.is_read; })
        .map(function (alert) {
            return {
                icon: ALERT_ICONS[alert.alert_type] || "ti-bell",
                text: alert.message,
                link: "courier-vehicles.html"
            };
        });
}

function getNotifications(role) {
    // The sample notifications are about the demo client's orders
    if (role === "Client" && typeof isDemoUser === "function" && !isDemoUser("client")) {
        return [];
    }
    if (role === "Courier") {
        return getCourierNotifications();
    }
    if (role === "Staff") {
        return getStaffNotifications();
    }
    if (role === "Admin") {
        return getAdminNotifications();
    }
    return ROLE_NOTIFICATIONS[role] || [];
}


/* ---------------------------------------------------------
   2. SMALL HELPERS
   --------------------------------------------------------- */

// "Diogo Silva" -> "DS"
function getTopbarInitials(fullName) {
    const words = fullName.trim().split(" ");
    const first = words[0].charAt(0);
    const last = words.length > 1 ? words[words.length - 1].charAt(0) : "";
    return first.concat(last).toUpperCase();
}


// Returns the authenticated user's name from the server.
function getDisplayName() {
    return topbarName || "User";
}



// Returns the profile photo stored in the database.
function getProfilePhoto() {
    return pageUser.profile_photo || null;
}


// Creates an element with a class and (optional) text
function createElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) {
        element.className = className;
    }
    if (text !== undefined) {
        element.textContent = text;
    }
    return element;
}

// <i class="ti ti-bell" aria-hidden="true"></i>
function createIcon(iconName) {
    const icon = createElement("i", "ti " + iconName);
    icon.setAttribute("aria-hidden", "true");
    return icon;
}


/* ---------------------------------------------------------
   3. BUILD THE BAR
   --------------------------------------------------------- */
function buildNotificationsMenu(notifications) {
    const wrapper = createElement("div", "topbar-item");

    const button = createElement("button", "topbar-icon-button");
    button.type = "button";
    button.setAttribute("aria-label", "Notifications (" + notifications.length + ")");
    button.setAttribute("aria-expanded", "false");
    button.append(createIcon("ti-bell"));

    if (notifications.length > 0) {
        button.append(createElement("span", "topbar-badge", String(notifications.length)));
    }

    const panel = createElement("div", "topbar-panel topbar-notifications");
    panel.hidden = true;
    panel.append(createElement("p", "topbar-panel-title", "Notifications"));

    if (notifications.length === 0) {
        // Friendly empty state
        const empty = createElement("div", "topbar-empty");
        empty.append(createIcon("ti-bell-check"), createElement("span", "", "You're all caught up."));
        panel.append(empty);
    } else {
        const list = createElement("ul", "topbar-list");
        notifications.forEach(function (notification) {
            const item = document.createElement("li");
            const link = createElement("a", "topbar-notification");
            link.href = notification.link;
            link.append(createIcon(notification.icon), createElement("span", "", notification.text));
            item.append(link);
            list.append(item);
        });
        panel.append(list);
    }

    wrapper.append(button, panel);
    return { wrapper: wrapper, button: button, panel: panel };
}

function buildUserMenu(name, role) {
    const wrapper = createElement("div", "topbar-item");

    const button = createElement("button", "topbar-user");
    button.type = "button";
    button.setAttribute("aria-label", "Account menu for " + name);
    button.setAttribute("aria-expanded", "false");

    const avatar = createElement("span", "topbar-avatar", getTopbarInitials(name));
    avatar.setAttribute("aria-hidden", "true");

    // If the user added a profile photo, show it instead of the initials
    const photo = getProfilePhoto();
    if (photo !== null) {
        const image = document.createElement("img");
        image.setAttribute("src", photo);
        image.setAttribute("alt", "");
        avatar.replaceChildren(image);
        avatar.classList.add("has-photo");
    }

    const text = createElement("span", "topbar-user-text");
    text.append(createElement("strong", "", name), createElement("small", "", role));

    button.append(avatar, text, createIcon("ti-chevron-down"));

    const panel = createElement("div", "topbar-panel topbar-account");
    panel.hidden = true;

    const header = createElement("div", "topbar-account-header");
    header.append(createElement("strong", "", name), createElement("small", "", role));

    const profileLink = createElement("a", "topbar-menu-link");
    profileLink.href = topbarSettings.profile || "#";
    profileLink.append(createIcon("ti-user"), createElement("span", "", "My profile"));

    const logoutLink = createElement("a", "topbar-menu-link topbar-logout");
    logoutLink.href = "login.html";
    logoutLink.append(createIcon("ti-logout"), createElement("span", "", "Log out"));

    panel.append(header, profileLink, logoutLink);
    wrapper.append(button, panel);
    return { wrapper: wrapper, button: button, panel: panel };
}


/* ---------------------------------------------------------
   4. OPEN AND CLOSE THE MENUS
   Only one menu is open at a time. A click outside, or the
   Esc key, closes it.
   --------------------------------------------------------- */
const topbarMenus = [];

function closeAllTopbarMenus() {
    topbarMenus.forEach(function (menu) {
        menu.panel.hidden = true;
        menu.button.setAttribute("aria-expanded", "false");
    });
}

function connectMenu(menu) {
    topbarMenus.push(menu);
    menu.button.addEventListener("click", function (event) {
        event.stopPropagation();                 // this click shouldn't count as "outside"
        const wasOpen = !menu.panel.hidden;
        closeAllTopbarMenus();
        if (!wasOpen) {
            menu.panel.hidden = false;
            menu.button.setAttribute("aria-expanded", "true");
        }
    });
    menu.panel.addEventListener("click", function (event) {
        event.stopPropagation();                 // clicks inside the panel keep it open
    });
}

document.addEventListener("click", closeAllTopbarMenus);
document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
        closeAllTopbarMenus();
    }
});


/* ---------------------------------------------------------
   5. START: put the bar at the top of the page content
   --------------------------------------------------------- */
async function renderTopbar() {
    const main = document.querySelector(".app-content");
    if (main === null) {
        return;
    }
    const name = getDisplayName();
    const role = topbarSettings.role || "";

    const bar = createElement("header", "app-topbar");
 const notificationsMenu = buildNotificationsMenu(
    await getNotifications(role)
);
    const userMenu = buildUserMenu(name, role);
    connectMenu(notificationsMenu);
    connectMenu(userMenu);

    bar.append(notificationsMenu.wrapper, userMenu.wrapper);
    main.prepend(bar);                           // first thing inside <main>
}

renderTopbar();

})();
