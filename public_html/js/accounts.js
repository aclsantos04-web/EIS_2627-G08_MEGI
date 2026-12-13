/* =========================================================
   accounts.js — SHARED ACCOUNT HELPERS
   Small helpers used by several pages (Admin › Users, Staff
   approvals). The accounts themselves come from the database
   through the PHP API (api/users.php, api/account_approvals.php,
   api/session.php); nothing is stored in the browser.
   ========================================================= */

// Role names as shown on the pages
const ROLE_NAMES = {
    client: "Client",
    courier: "Courier",
    staff: "Staff",
    admin: "Admin"
};

// "2026-11-14" (or "2026-11-14 10:30:00") -> "14/11/2026"
function formatDateText(dateText) {
    const parts = String(dateText).slice(0, 10).split("-");
    return parts[2] + "/" + parts[1] + "/" + parts[0];
}
