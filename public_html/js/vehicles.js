/* =========================================================
   vehicles.js — DATE HELPERS FOR VEHICLE DOCUMENTS
   Since Sprint 2 the vehicles themselves come from the
   database (see fleet-api.js). This file only keeps the
   small date helpers that several pages share.

   Dates are text "YYYY-MM-DD", the same format as
   <input type="date"> and the SQL DATE columns.
   ========================================================= */

// Warn 3 days before a document expires (forum answer).
// The server uses the same number (AlertService::WARNING_DAYS).
const ALERT_WINDOW_DAYS = 3;


// Today + n days, as "YYYY-MM-DD" (negative n = in the past)
function addDays(n) {
    const date = new Date();
    date.setDate(date.getDate() + n);
    return date.toISOString().slice(0, 10);
}

// Days from today until dateText (negative = already passed)
function daysUntil(dateText) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);                       // ignore the time of day
    const target = new Date(dateText + "T00:00:00");
    const millisecondsPerDay = 1000 * 60 * 60 * 24;
    return Math.round((target.getTime() - today.getTime()) / millisecondsPerDay);
}

// "2026-10-15" -> "15/10/2026" (same date format as My Orders)
function formatDate(dateText) {
    const parts = dateText.split("-");
    return parts[2] + "/" + parts[1] + "/" + parts[0];
}

// Is a document valid, expiring soon or expired?
// "type" matches the badge classes of style.css: success / warning / danger
function getDocumentState(dateText) {
    const days = daysUntil(dateText);

    if (days < 0) {
        return { type: "danger", label: "Expired" };
    }
    if (days === 0) {
        return { type: "warning", label: "Expires today" };
    }
    if (days <= ALERT_WINDOW_DAYS) {
        const unit = days === 1 ? " day" : " days";
        return { type: "warning", label: "Expires in " + days + unit };
    }
    return { type: "success", label: "Valid" };
}
