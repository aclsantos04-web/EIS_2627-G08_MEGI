/* =========================================================
   route-map.js — MULTI-STOP ROUTE MAP (Leaflet + OSRM)
   Draws a route through several points in order: numbered
   green pins for pickups, red pins for drop-offs, and the
   real road route from OSRM through all of them (WP2).

   points = [
     { coords: [lat, lng], kind: "pickup" | "dropoff", label: "..." },
     ...
   ]   (in the order the courier visits them)

   Used by: courier-active-route.html, courier-route-builder.html
   ========================================================= */

const ROUTE_COLOURS = {
    pickup: "#2E9E57",
    dropoff: "#D64545",
    line: "#1B4B91"
};

// A pin with the stop's number inside
function createNumberedIcon(number, kind) {
    const pin = document.createElement("div");
    pin.className = "route-pin route-pin-" + kind;
    pin.style.cssText = "width:30px;height:30px;border-radius:50%;border:2px solid white;" +
        "box-shadow:0 3px 9px rgba(0,0,0,.30);color:white;font:700 13px sans-serif;" +
        "display:flex;align-items:center;justify-content:center;background:" + ROUTE_COLOURS[kind];
    pin.textContent = number;

    return L.divIcon({
        className: "",
        html: pin.outerHTML,
        iconSize: [30, 30],
        iconAnchor: [15, 15],
        popupAnchor: [0, -15]
    });
}

// Small legend in the corner of the map
function addRouteLegend(map) {
    const legend = L.control({ position: "bottomright" });

    legend.onAdd = function () {
        const box = L.DomUtil.create("div", "route-map-legend");
        box.style.cssText = "background:white;padding:9px 12px;border-radius:9px;" +
            "box-shadow:0 3px 10px rgba(0,0,0,.16);font-size:12px;line-height:1.7;color:#25364A;";
        [["pickup", "Pickup"], ["dropoff", "Drop-off"], ["line", "Route"]].forEach(function (entry) {
            const row = document.createElement("div");
            const swatch = document.createElement("span");
            swatch.className = "route-legend-swatch route-legend-" + entry[0];
            swatch.style.cssText = "display:inline-block;margin-right:7px;vertical-align:middle;" +
                (entry[0] === "line" ? "width:18px;height:4px;border-radius:4px;" : "width:10px;height:10px;border-radius:50%;") +
                "background:" + ROUTE_COLOURS[entry[0]];
            row.append(swatch, entry[1]);
            box.append(row);
        });
        return box;
    };

    legend.addTo(map);
}

// Writes the distance and time into the page, if it has those fields
function showRouteSummary(distanceText, durationText) {
    const distance = document.getElementById("routeDistance");
    const duration = document.getElementById("routeDuration");
    if (distance) {
        distance.textContent = distanceText;
    }
    if (duration) {
        duration.textContent = durationText;
    }
}

// Draws the map. Returns the Leaflet map, so a page can redraw it later.
function drawRouteMap(mapId, points) {
    const map = L.map(mapId);

    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: "&copy; OpenStreetMap contributors"
    }).addTo(map);

    addRouteLegend(map);

    if (points.length === 0) {
        map.setView([41.15, -8.61], 11);                  // Porto
        showRouteSummary("—", "—");
        return map;
    }

    // One numbered pin per point, in visiting order
    points.forEach(function (point, index) {
        const popup = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = (index + 1) + ". " + (point.kind === "pickup" ? "Pickup" : "Drop-off");
        popup.append(title, document.createElement("br"), point.label);

        L.marker(point.coords, { icon: createNumberedIcon(index + 1, point.kind) })
            .addTo(map)
            .bindPopup(popup);
    });

    const allCoords = points.map(function (point) { return point.coords; });
    map.fitBounds(L.latLngBounds(allCoords), { padding: [40, 40] });

    // OSRM wants "longitude,latitude" pairs separated by ";",
    // in the order they are visited (Leaflet uses [latitude, longitude])
    const waypoints = points.map(function (point) {
        return point.coords[1] + "," + point.coords[0];
    }).join(";");

    const url = "https://router.project-osrm.org/route/v1/driving/" + waypoints +
        "?overview=full&geometries=geojson";

    fetch(url)
        .then(function (response) {
            if (!response.ok) {
                throw new Error("Route service unavailable");
            }
            return response.json();
        })
        .then(function (data) {
            if (data.code !== "Ok" || !data.routes || data.routes.length === 0) {
                throw new Error("No route found");
            }

            const route = data.routes[0];
            const line = L.geoJSON(route.geometry, {
                style: { color: ROUTE_COLOURS.line, weight: 5, opacity: 0.85 }
            }).addTo(map);

            map.fitBounds(line.getBounds(), { padding: [30, 30] });

            showRouteSummary(
                (route.distance / 1000).toFixed(1) + " km",
                Math.round(route.duration / 60) + " min"
            );
        })
        .catch(function (error) {
            console.error("Error calculating route:", error);
            showRouteSummary("Not available", "Not available");

            // Without the road route, join the stops with a dashed line
            L.polyline(allCoords, {
                color: ROUTE_COLOURS.line,
                weight: 3,
                dashArray: "6 8"
            }).addTo(map);
        });

    return map;
}

// Turns a route's stops into map points: every pickup first, then
// every drop-off, both in stop order (the courier collects all the
// parcels, then delivers them). Delivered stops are left out.
// Returned orders and orders on RTO hold are also excluded (WP4).
function routePointsFromStops(stops) {
    const remaining = stops.filter(function (stop) {
        return !stop.delivered_at &&
            !["completed", "returned", "cancelled", "rto_hold"].includes(stop.order_status);
    });

    const pickups = remaining.map(function (stop) {
        return { coords: stop.origin, kind: "pickup", label: "Order #" + stop.order_id + " · " + stop.origin_address };
    });

    const dropoffs = remaining.map(function (stop) {
        return { coords: stop.destination, kind: "dropoff", label: "Order #" + stop.order_id + " · " + stop.dest_address };
    });

    return pickups.concat(dropoffs);
}