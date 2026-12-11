/* =========================================================
   route-map.js — MULTI-STOP ROUTE MAP (Leaflet + OSRM)
   Draws a route through several points in order: numbered
   green pins for pickups, red pins for drop-offs, and the
   real road route from OSRM through all of them (WP2).

   points = [
     { coords: [lat, lng], kind: "pickup" | "dropoff", label: "..." },
     ...
   ]   (in the order the courier visits them)

   Used by: courier-active-route.html, courier-available-orders.html

   Also: fetchRouteInfo() (distance/time of any list of points),
   individualPointsFromStops() (the same orders one at a time, to
   compare with the pooled route) and googleMapsLink() (navigation).
   ========================================================= */

const ROUTE_COLOURS = {
    pickup: "#2E9E57",
    dropoff: "#D64545",
    line: "#1B4B91"
};

// A pin with the order's number inside. shift moves it sideways, so two
// pins on the same address (e.g. one drop-off = the next pickup) both show.
function createNumberedIcon(number, kind, shift) {
    shift = shift || 0;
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
        iconAnchor: [15 - shift, 15],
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
        [["pickup", "Pick up"], ["dropoff", "Deliver"], ["line", "Route"]].forEach(function (entry) {
            const row = document.createElement("div");
            const swatch = document.createElement("span");
            swatch.className = "route-legend-swatch route-legend-" + entry[0];
            swatch.style.cssText = "display:inline-block;margin-right:7px;vertical-align:middle;" +
                (entry[0] === "line" ? "width:18px;height:4px;border-radius:4px;" : "width:10px;height:10px;border-radius:50%;") +
                "background:" + ROUTE_COLOURS[entry[0]];
            row.append(swatch, entry[1]);
            box.append(row);
        });
        const note = document.createElement("div");
        note.style.cssText = "margin-top:4px;color:#66758A;";
        note.textContent = "Number = order no.";
        box.append(note);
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

function formatKm(metres) {
    return (metres / 1000).toFixed(1) + " km";
}

function formatMinutes(seconds) {
    const minutes = Math.round(seconds / 60);
    return minutes < 60 ? minutes + " min" : Math.floor(minutes / 60) + " h " + (minutes % 60) + " min";
}

// Asks OSRM for the road route through the points, in that order.
// Resolves to { distance (metres), duration (seconds), geometry }.
function fetchRouteInfo(points) {
    if (points.length < 2) {
        return Promise.resolve({ distance: 0, duration: 0, geometry: null });
    }

    // OSRM wants "longitude,latitude" pairs separated by ";",
    // in the order they are visited (Leaflet uses [latitude, longitude])
    const waypoints = points.map(function (point) {
        return point.coords[1] + "," + point.coords[0];
    }).join(";");

    const url = "https://router.project-osrm.org/route/v1/driving/" + waypoints +
        "?overview=full&geometries=geojson";

    return fetch(url)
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
            return data.routes[0];
        });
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

    // One pin per point. The number is the ORDER's number (the same one the
    // page shows next to each order), so an order has a green pin with its
    // number where it is collected and a red pin where it is delivered.
    const pinsAtPlace = {};
    points.forEach(function (point, index) {
        const number = point.number || (index + 1);
        const place = point.coords[0].toFixed(4) + "," + point.coords[1].toFixed(4);
        const shift = (pinsAtPlace[place] || 0) * 22;
        pinsAtPlace[place] = (pinsAtPlace[place] || 0) + 1;

        const popup = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = (point.kind === "pickup" ? "Pick up" : "Deliver") + " · order " + number;
        popup.append(title, document.createElement("br"), point.label);

        L.marker(point.coords, { icon: createNumberedIcon(number, point.kind, shift) })
            .addTo(map)
            .bindPopup(popup);
    });

    const allCoords = points.map(function (point) { return point.coords; });
    map.fitBounds(L.latLngBounds(allCoords), { padding: [40, 40] });

    fetchRouteInfo(points)
        .then(function (route) {
            // Only one point left (e.g. the last drop-off): nothing to draw
            if (!route.geometry) {
                map.setView(points[0].coords, 14);
                showRouteSummary(formatKm(0), formatMinutes(0));
                return;
            }

            const line = L.geoJSON(route.geometry, {
                style: { color: ROUTE_COLOURS.line, weight: 5, opacity: 0.85 }
            }).addTo(map);

            map.fitBounds(line.getBounds(), { padding: [30, 30] });

            showRouteSummary(formatKm(route.distance), formatMinutes(route.duration));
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

// Turns a route's stops into map points: first the pickups still to do,
// then every drop-off, both in stop order (the courier collects all the
// parcels, then delivers them). A parcel already picked up (weighed,
// WP4) needs no pickup point. Delivered stops are left out.
// Returned, expired and RTO hold orders are also excluded (WP4).
function routePointsFromStops(stops) {
    const remaining = stops.filter(function (stop) {
        return !stop.delivered_at &&
            !["completed", "returned", "cancelled", "rto_hold", "rto_expired"].includes(stop.order_status);
    });

    // number = the order's position on the route (1, 2, 3...), kept even
    // after earlier orders are delivered, so pins match the order list
    function numberOf(stop) {
        return stops.indexOf(stop) + 1;
    }

    const pickups = remaining.filter(function (stop) {
        return !stop.picked_up;
    }).map(function (stop) {
        return { coords: stop.origin, kind: "pickup", orderId: stop.order_id, number: numberOf(stop),
            address: stop.origin_address, label: "Order #" + stop.order_id + " · " + stop.origin_address };
    });

    const dropoffs = remaining.map(function (stop) {
        return { coords: stop.destination, kind: "dropoff", orderId: stop.order_id, number: numberOf(stop),
            address: stop.dest_address, label: "Order #" + stop.order_id + " · " + stop.dest_address };
    });

    return pickups.concat(dropoffs);
}

// The same orders done one at a time, in the same order:
// pickup 1 -> drop-off 1 -> pickup 2 -> drop-off 2 -> ...
// (what the courier would drive without pooling)
function individualPointsFromStops(stops) {
    const points = [];
    stops.forEach(function (stop) {
        points.push({ coords: stop.origin, kind: "pickup" });
        points.push({ coords: stop.destination, kind: "dropoff" });
    });
    return points;
}

// Resolves to { oneByOne, pooled, saved, percent } (metres / %)
function compareWithOneByOne(stops) {
    const pooledPoints = stops.map(function (stop) {
        return { coords: stop.origin, kind: "pickup" };
    }).concat(stops.map(function (stop) {
        return { coords: stop.destination, kind: "dropoff" };
    }));

    return Promise.all([
        fetchRouteInfo(individualPointsFromStops(stops)),
        fetchRouteInfo(pooledPoints)
    ]).then(function (results) {
        const oneByOne = results[0].distance;
        const pooled = results[1].distance;
        const saved = oneByOne - pooled;
        return {
            oneByOne: oneByOne,
            pooled: pooled,
            saved: saved,
            percent: oneByOne > 0 ? Math.round((saved / oneByOne) * 100) : 0
        };
    });
}

// Distance of the pooled route vs. the same orders one at a time.
// Writes the result into the element with the given id ("" when < 2 orders).
function showPoolingSavings(elementId, stops) {
    const box = document.getElementById(elementId);
    if (!box) {
        return;
    }

    box.replaceChildren();
    box.hidden = stops.length < 2;
    if (stops.length < 2) {
        return;
    }

    box.textContent = "Comparing with delivering one order at a time...";

    compareWithOneByOne(stops).then(function (result) {
        const oneByOne = result.oneByOne;
        const pooled = result.pooled;
        const saved = result.saved;
        const percent = result.percent;

        box.replaceChildren();
        const rows = [
            ["One order at a time", formatKm(oneByOne)],
            ["Pooled route", formatKm(pooled)],
            saved >= 0
                ? ["Distance saved", formatKm(saved) + " (" + percent + "% less)"]
                : ["Extra distance", formatKm(-saved) + " (" + Math.abs(percent) + "% more)"]
        ];
        rows.forEach(function (row) {
            const line = document.createElement("div");
            line.className = "savings-row";
            const label = document.createElement("span");
            label.textContent = row[0];
            const value = document.createElement("strong");
            value.textContent = row[1];
            line.append(label, value);
            box.append(line);
        });
        box.classList.toggle("savings-negative", saved < 0);
    }).catch(function () {
        box.textContent = "Distance comparison not available right now.";
    });
}

// Opens a point in Google Maps with driving directions from where the
// courier is now (the phone's location)
function googleMapsLink(coords) {
    return "https://www.google.com/maps/dir/?api=1&destination=" +
        coords[0] + "," + coords[1] + "&travelmode=driving";
}
