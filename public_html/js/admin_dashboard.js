/* =========================================================
   admin_dashboard.js — ADMIN DASHBOARD, ANALYTICS & CSV
   ========================================================= */

let statusChartInstance = null;
let weeklyChartInstance = null;
let vehiclesChartInstance = null;
let revenueChartInstance = null;


/* ---------------------------------------------------------
   1. FORMATTING & CALCULATIONS
   --------------------------------------------------------- */
function sumValues(object) {
    return Object.values(object).reduce(function (total, value) {
        return total + (Number(value) || 0);
    }, 0);
}

function toPercent(fraction) {
    return Math.round(fraction * 100).toString().concat("%");
}

function formatEuro(amount) {
    return "€" + (Number(amount) || 0).toFixed(2);
}

function getActiveOrders(orders) {
    return (Number(orders.paid) || 0) +
           (Number(orders.initiated) || 0) +
           (Number(orders.inProgress) || 0) +
           (Number(orders.rtoHold) || 0);
}

function getCompletionRate(orders) {
    const completed = Number(orders.completed) || 0;
    const unsuccessful = (Number(orders.cancelled) || 0) +
        (Number(orders.returned) || 0) +
        (Number(orders.rtoExpired) || 0);
    const finished = completed + unsuccessful;
    if (finished === 0) {
        return 0;
    }
    return completed / finished;
}

function describeLoad(load) {
    if (load < 0.5) {
        return "under-utilized";
    }
    if (load > 0.9) {
        return "close to full capacity";
    }
    return "good utilization";
}

function plural(count, word) {
    return count === 1 ? count + " " + word : count + " " + word + "s";
}


/* ---------------------------------------------------------
   2. FILL THE NUMBER CARDS
   --------------------------------------------------------- */
function setText(id, text) {
    const el = document.getElementById(id);
    if (el) {
        el.textContent = text;
    }
}

function renderKpis(data) {
    const orders = data.orders || {};
    const analytics = data.analytics || {};
    const revenue = data.revenue || {};
    const vehicles = data.vehiclesByType || [];

    const totalOperationalOrders =
        (Number(orders.paid) || 0) +
        (Number(orders.initiated) || 0) +
        (Number(orders.inProgress) || 0) +
        (Number(orders.rtoHold) || 0) +
        (Number(orders.rtoExpired) || 0) +
        (Number(orders.completed) || 0) +
        (Number(orders.returned) || 0) +
        (Number(orders.cancelled) || 0);

    const activeOrders = getActiveOrders(orders);
    const completionRate = getCompletionRate(orders);
    const expiringTotal = sumValues(data.expiringDocuments || {});
    const totalVehicles = vehicles.reduce(function (sum, item) {
        return sum + (Number(item.count) || 0);
    }, 0);

    setText("periodLabel", data.periodLabel || "Live operational overview");

    // Row 1: Users, Routes, Monthly Revenue
    setText("kpiClients", data.users.clients);
    setText("kpiCouriers", data.users.couriers);
    setText("kpiCouriersNote", (data.users.couriersOnRoute || 0) + " currently on route");

    setText("kpiStaff", data.users.staff);
    const pendingLink = document.getElementById("kpiPendingStaff");
    if (pendingLink) {
        if (data.users.pendingStaff > 0) {
            pendingLink.textContent = data.users.pendingStaff + " waiting for approval";
        } else {
            pendingLink.style.display = "none";
        }
    }

    setText("kpiActiveRoutes", data.routes.active);
    setText("kpiCompletedRoutes", plural(data.routes.completed, "route") + " completed");

    setText("kpiMonthlyRevenue", formatEuro(revenue.currentMonthTotal));
    setText("kpiMonthlyRevenueNote", formatEuro(revenue.allTimeTotal) + " all-time revenue");

    // Row 3: Orders & Delivery Speed / RTO Analytics
    setText("kpiActiveOrders", activeOrders);
    setText("kpiActiveOrdersNote", "of " + totalOperationalOrders + " paid/active orders");

    setText("kpiCompletion", toPercent(completionRate));
    const finishedCount =
        (Number(orders.completed) || 0) +
        (Number(orders.cancelled) || 0) +
        (Number(orders.returned) || 0) +
        (Number(orders.rtoExpired) || 0);
    setText(
        "kpiCompletionNote",
        finishedCount > 0
            ? toPercent(1 - completionRate) + " cancelled, returned or expired"
            : "no finished orders yet"
    );

    const avgHours = Number(analytics.avgHours) || 0;
    const avgDays = Number(analytics.avgDays) || 0;
    const avgSpeed = Number(analytics.avgSpeedKmh) || 0;
    setText("kpiDeliverySpeed", avgHours.toFixed(1) + " h");
    setText(
        "kpiDeliverySpeedNote",
        avgDays.toFixed(1) + " days avg" + (avgSpeed > 0 ? " (" + avgSpeed.toFixed(1) + " km/h)" : "")
    );

    const rtoRate = Number(analytics.rtoRate) || 0;
    setText("kpiRtoRate", toPercent(rtoRate));
    setText(
        "kpiRtoRateNote",
        (analytics.rtoOrders || 0) + " of " + (analytics.eligibleOrders || 0) +
        " orders (" + (analytics.rtoHoldCount || 0) + " hold, " +
        (analytics.rtoExpiredCount || 0) + " expired, " +
        (analytics.returnedCount || 0) + " returned)"
    );

    // Row 4: Fleet, RTO Fees, Expiring Documents, Load Utilization
    setText("kpiApprovedVehicles", totalVehicles);
    const vehicleBreakdown = vehicles
        .filter(function (v) { return v.count > 0; })
        .map(function (v) { return v.count + " " + v.typeName; })
        .join(", ");
    setText("kpiApprovedVehiclesNote", vehicleBreakdown || "no approved vehicles");

    setText("kpiRtoRevenue", formatEuro(revenue.currentMonthRto));
    setText("kpiRtoRevenueNote", formatEuro(revenue.currentMonthOrders) + " from standard orders");

    setText("kpiExpiring", expiringTotal);
    setText(
        "kpiExpiringNote",
        data.expiringDocuments.insurance + " insurance, " +
        data.expiringDocuments.inspection + " inspection"
    );

    const avgLoad = Number(data.averageLoad) || 0;
    setText("kpiLoad", toPercent(avgLoad));
    setText("kpiLoadNote", describeLoad(avgLoad));
}


/* ---------------------------------------------------------
   3. CHARTS (Chart.js)
   --------------------------------------------------------- */
const COLORS = {
    paid: "#7CA5E8",
    initiated: "#4A7FD4",
    inProgress: "#F5D547",
    rtoHold: "#F59E0B",
    rtoExpired: "#9333EA",
    completed: "#86B97D",
    returned: "#B91C1C",
    cancelled: "#F0646A",
    bar: "#1B4B91",
    revenueBar: "#1E6F5C",
    fleet: ["#1B4B91", "#4A7FD4", "#86B97D", "#F5D547", "#F59E0B", "#6B7280"]
};

function drawStatusChart(orders) {
    const items = [
        { label: "Paid",        value: Number(orders.paid) || 0,       color: COLORS.paid },
        { label: "Initiated",   value: Number(orders.initiated) || 0,  color: COLORS.initiated },
        { label: "In Progress", value: Number(orders.inProgress) || 0, color: COLORS.inProgress },
        { label: "RTO Hold",    value: Number(orders.rtoHold) || 0,    color: COLORS.rtoHold },
        { label: "RTO Expired", value: Number(orders.rtoExpired) || 0, color: COLORS.rtoExpired },
        { label: "Completed",   value: Number(orders.completed) || 0,  color: COLORS.completed },
        { label: "Returned",    value: Number(orders.returned) || 0,   color: COLORS.returned },
        { label: "Cancelled",   value: Number(orders.cancelled) || 0,  color: COLORS.cancelled }
    ].filter(function (item) {
        return item.value > 0;
    });

    const total = items.reduce(function (sum, item) { return sum + item.value; }, 0);
    const labels = items.map(function (item) {
        const pct = total > 0 ? toPercent(item.value / total) : "0%";
        return item.label + ": " + item.value + " (" + pct + ")";
    });

    if (statusChartInstance) {
        statusChartInstance.destroy();
    }

    statusChartInstance = new Chart(document.getElementById("statusChart"), {
        type: "doughnut",
        data: {
            labels: labels,
            datasets: [{
                data: items.map(function (item) { return item.value; }),
                backgroundColor: items.map(function (item) { return item.color; }),
                borderWidth: 2
            }]
        },
        options: {
            maintainAspectRatio: false,
            cutout: "55%",
            plugins: {
                legend: { position: "right" }
            }
        }
    });
}

function drawWeeklyChart(weeks) {
    if (weeklyChartInstance) {
        weeklyChartInstance.destroy();
    }

    weeklyChartInstance = new Chart(document.getElementById("weeklyChart"), {
        type: "bar",
        data: {
            labels: weeks.map(function (w) { return w.week; }),
            datasets: [{
                label: "Orders",
                data: weeks.map(function (w) { return Number(w.orders) || 0; }),
                backgroundColor: COLORS.bar,
                borderRadius: 6
            }]
        },
        options: {
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false }
            },
            scales: {
                y: {
                    beginAtZero: true,
                    ticks: { precision: 0 }
                }
            }
        }
    });
}

function drawVehiclesChart(vehiclesByType) {
    if (vehiclesChartInstance) {
        vehiclesChartInstance.destroy();
    }

    const total = vehiclesByType.reduce(function (sum, v) { return sum + (Number(v.count) || 0); }, 0);
    const labels = vehiclesByType.map(function (v) {
        const count = Number(v.count) || 0;
        const pct = total > 0 ? toPercent(count / total) : "0%";
        return v.typeName + ": " + count + " (" + pct + ")";
    });

    vehiclesChartInstance = new Chart(document.getElementById("vehiclesChart"), {
        type: "doughnut",
        data: {
            labels: labels,
            datasets: [{
                data: vehiclesByType.map(function (v) { return Number(v.count) || 0; }),
                backgroundColor: COLORS.fleet.slice(0, vehiclesByType.length),
                borderWidth: 2
            }]
        },
        options: {
            maintainAspectRatio: false,
            cutout: "55%",
            plugins: {
                legend: { position: "right" }
            }
        }
    });
}

function drawRevenueChart(months) {
    if (revenueChartInstance) {
        revenueChartInstance.destroy();
    }

    revenueChartInstance = new Chart(document.getElementById("revenueChart"), {
        type: "bar",
        data: {
            labels: months.map(function (m) { return m.month; }),
            datasets: [{
                label: "Revenue (€)",
                data: months.map(function (m) { return Number(m.revenue) || 0; }),
                backgroundColor: COLORS.revenueBar,
                borderRadius: 6
            }]
        },
        options: {
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false }
            },
            scales: {
                y: {
                    beginAtZero: true,
                    ticks: {
                        callback: function (value) {
                            return "€" + value;
                        }
                    }
                }
            }
        }
    });
}

function showChartError(message) {
    document.querySelectorAll(".chart-box").forEach(function (box) {
        box.innerHTML = "<p class='chart-error'>" + message + "</p>";
    });
}


/* ---------------------------------------------------------
   4. LOAD DATA FROM DATABASE ON START
   --------------------------------------------------------- */
async function loadAdminDashboard() {
    try {
        const response = await fetch("api/admin_dashboard.php", {
            method: "GET",
            credentials: "same-origin",
            headers: { "Accept": "application/json" }
        });

        if (response.status === 401 || response.status === 403) {
            window.location.href = "login.html";
            return;
        }

        const payload = await response.json();

        if (!response.ok || !payload.ok || !payload.data) {
            setText("periodLabel", payload.error || "Unable to load dashboard statistics.");
            showChartError(payload.error || "Unable to load chart data.");
            return;
        }

        const data = payload.data;
        renderKpis(data);

        if (typeof Chart === "undefined") {
            showChartError("Chart unavailable (Chart.js could not be loaded).");
        } else {
            drawStatusChart(data.orders || {});
            drawWeeklyChart(data.ordersPerWeek || []);
            drawVehiclesChart(data.vehiclesByType || []);
            drawRevenueChart((data.revenue && data.revenue.lastSixMonths) || []);
        }

    } catch (error) {
        console.error(error);
        setText("periodLabel", "Connection error while loading statistics.");
        showChartError("Connection error while loading chart data.");
    }
}


/* ---------------------------------------------------------
   5. CSV EXPORT & IMPORT HANDLERS
   --------------------------------------------------------- */
function showCsvFeedback(type, title, detailsList) {
    const box = document.getElementById("csvFeedback");
    if (!box) return;

    box.className = "csv-feedback " + type;
    box.replaceChildren();

    const strong = document.createElement("strong");
    strong.textContent = title;
    box.appendChild(strong);

    if (Array.isArray(detailsList) && detailsList.length > 0) {
        const ul = document.createElement("ul");
        detailsList.forEach(function (msg) {
            const li = document.createElement("li");
            li.textContent = msg;
            ul.appendChild(li);
        });
        box.appendChild(ul);
    }

    box.hidden = false;
}

function initCsvControls() {
    const entitySelect = document.getElementById("csvEntitySelect");
    const btnExport    = document.getElementById("btnCsvExport");
    const btnTemplate  = document.getElementById("btnCsvTemplate");
    const importForm   = document.getElementById("csvImportForm");
    const fileInput    = document.getElementById("csvFileInput");
    const btnImport    = document.getElementById("btnCsvImport");

    if (!entitySelect || !btnExport || !btnTemplate || !importForm) {
        return;
    }

    btnExport.addEventListener("click", function () {
        const entity = encodeURIComponent(entitySelect.value);
        window.location.href = "api/csv_export.php?entity=" + entity;
    });

    btnTemplate.addEventListener("click", function () {
        const entity = encodeURIComponent(entitySelect.value);
        window.location.href = "api/csv_export.php?entity=" + entity + "&template=1";
    });

    importForm.addEventListener("submit", async function (event) {
        event.preventDefault();

        if (!fileInput.files || fileInput.files.length === 0) {
            showCsvFeedback("error", "Please choose a .csv file first.");
            return;
        }

        const formData = new FormData();
        formData.append("entity", entitySelect.value);
        formData.append("csv_file", fileInput.files[0]);

        btnImport.disabled = true;
        btnImport.textContent = "Importing...";

        try {
            const response = await fetch("api/csv_import.php", {
                method: "POST",
                credentials: "same-origin",
                body: formData
            });

            const payload = await response.json();

            if (!response.ok || !payload.ok || !payload.data) {
                showCsvFeedback("error", payload.error || "CSV import failed.");
                return;
            }

            const res = payload.data;
            const summary =
                `CSV import for "${res.entity}" finished: ` +
                `${res.inserted} inserted, ${res.updated} updated, ${res.failed} failed.`;

            showCsvFeedback(
                res.failed > 0 && res.inserted === 0 && res.updated === 0 ? "error" : "success",
                summary,
                res.errors || []
            );

            fileInput.value = "";
            // Refresh dashboard KPIs & charts immediately to reflect imported records
            await loadAdminDashboard();

        } catch (error) {
            console.error(error);
            showCsvFeedback("error", "Connection error during CSV upload.");
        } finally {
            btnImport.disabled = false;
            btnImport.textContent = "Import CSV";
        }
    });
}

document.addEventListener("DOMContentLoaded", function () {
    loadAdminDashboard();
    initCsvControls();
});