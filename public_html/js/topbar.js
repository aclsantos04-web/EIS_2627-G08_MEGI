/* =========================================================
   topbar.js — TOP BAR WITH NOTIFICATIONS AND THE USER MENU
   One shared script builds the bar, so each page only needs
   ONE line, placed at the end of <body>:

     <script src="js/topbar.js"
             data-role="Courier"
             data-profile="courier_profile.html"></script>

   data-role      Client | Courier | Staff | Admin (the page's role)
   data-profile   the role's profile page
   The name and photo come from the logged-in user (api/session.php).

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
   1. NOTIFICATIONS
   The server builds them for the logged-in user only
   (api/notifications.php -> NotificationService), from the
   current data, so they match what the pages show:
   Client  -> their own orders
   Courier -> offers, orders on hold, vehicles and documents
   Staff   -> what the three Staff pages list
   Admin   -> staff registrations to approve
   --------------------------------------------------------- */
// Returns the list, or null when it could not be loaded (server down,
// session expired...), so the bell can say so instead of "all caught up"
async function getNotifications() {
    try {
        const response = await fetch("api/notifications.php", {
            credentials: "same-origin",
            cache: "no-store"
        });
        const result = await response.json();
        return response.ok && result.ok ? result.data : null;
    } catch (error) {
        return null;
    }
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
function buildNotificationsMenu() {
    const wrapper = createElement("div", "topbar-item");

    const button = createElement("button", "topbar-icon-button");
    button.type = "button";
    button.setAttribute("aria-expanded", "false");
    button.append(createIcon("ti-bell"));

    const panel = createElement("div", "topbar-panel topbar-notifications");
    panel.hidden = true;

    wrapper.append(button, panel);
    return { wrapper: wrapper, button: button, panel: panel };
}

// Puts the notifications in the bell (badge = how many there are)
function fillNotifications(menu, notifications) {
    const oldBadge = menu.button.querySelector(".topbar-badge");
    if (oldBadge) {
        oldBadge.remove();
    }

    // Could not load: say so (no badge) and keep trying every minute
    if (notifications === null) {
        menu.button.setAttribute("aria-label", "Notifications (unavailable)");
        menu.panel.replaceChildren(createElement("p", "topbar-panel-title", "Notifications"));
        const failed = createElement("div", "topbar-empty");
        failed.append(
            createIcon("ti-wifi-off"),
            createElement("span", "", "Notifications could not be loaded. Check your connection or log in again.")
        );
        menu.panel.append(failed);
        return;
    }

    menu.button.setAttribute("aria-label", "Notifications (" + notifications.length + ")");
    if (notifications.length > 0) {
        menu.button.append(createElement("span", "topbar-badge", String(notifications.length)));
    }

    menu.panel.replaceChildren(createElement("p", "topbar-panel-title", "Notifications"));

    if (notifications.length === 0) {
        // Friendly empty state
        const empty = createElement("div", "topbar-empty");
        empty.append(createIcon("ti-bell-check"), createElement("span", "", "You're all caught up."));
        menu.panel.append(empty);
        return;
    }

    const list = createElement("ul", "topbar-list");
    notifications.forEach(function (notification) {
        const item = document.createElement("li");
        const link = createElement("a", "topbar-notification");
        link.href = notification.link;
        link.append(createIcon(notification.icon), createElement("span", "", notification.text));
        item.append(link);
        list.append(item);
    });
    menu.panel.append(list);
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
    const notificationsMenu = buildNotificationsMenu();
    const userMenu = buildUserMenu(name, role);
    connectMenu(notificationsMenu);
    connectMenu(userMenu);

    bar.append(notificationsMenu.wrapper, userMenu.wrapper);
    main.prepend(bar);                           // first thing inside <main>

    // Load now, again every time the bell is opened (so it reflects what
    // was just done on the page) and every minute
    async function refresh() {
        fillNotifications(notificationsMenu, await getNotifications());
    }
    notificationsMenu.button.addEventListener("click", function () {
        if (!notificationsMenu.panel.hidden) {
            refresh();
        }
    });
    setInterval(refresh, 60000);
    await refresh();
}

renderTopbar();

})();
