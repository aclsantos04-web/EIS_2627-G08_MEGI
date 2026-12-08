document.addEventListener('DOMContentLoaded', () => {

    /* =========================================================
       HELPER FUNCTIONS FOR INLINE ERROR MESSAGES (NO ALERTS)
       ========================================================= */

    function showFieldError(errorId, inputEl, message) {
        const errorEl = document.getElementById(errorId);

        if (errorEl) {
            errorEl.textContent = message;
            errorEl.style.display = 'block';
        }
        if (inputEl) {
            inputEl.classList.add('invalid');
        }
    }

    function clearFieldError(errorId, inputEl) {
        const errorEl = document.getElementById(errorId);

        if (errorEl) {
            errorEl.textContent = '';
            errorEl.style.display = 'none';
        }
        if (inputEl) {
            inputEl.classList.remove('invalid');
        }
    }


    /* =========================================================
       1. INTERACTIVE MAP + ADDRESS SEARCH + ROUTE DISTANCE
       ========================================================= */

    const originLatInput = document.getElementById('originLat');
    const originLongInput = document.getElementById('originLong');
    const destLatInput = document.getElementById('destLat');
    const destLongInput = document.getElementById('destLong');

    const originAddrInput = document.getElementById('originAddress');
    const destAddrInput = document.getElementById('destAddress');
    const originSuggestions = document.getElementById('originSuggestions');
    const destSuggestions = document.getElementById('destSuggestions');
    const legendDistance = document.getElementById('legendDistance');

    // Start with empty location fields
    [originAddrInput, originLatInput, originLongInput, destAddrInput, destLatInput, destLongInput].forEach(el => {
        if (el) el.value = '';
    });

    let currentRouteKm = 0;

    // Controla o estado do cálculo da rota
    let routeReady = false;
    let routeLoading = false;
    let routeRequestId = 0;
    let routeController = null;

    const greenIcon = new L.Icon({
        iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-green.png',
        shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
        iconSize: [25, 41],
        iconAnchor: [12, 41],
        popupAnchor: [1, -34],
        shadowSize: [41, 41]
    });

    const redIcon = new L.Icon({
        iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-red.png',
        shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
        iconSize: [25, 41],
        iconAnchor: [12, 41],
        popupAnchor: [1, -34],
        shadowSize: [41, 41]
    });

    // Center map on Porto / FEUP without pre-placed markers
    const map = L.map('map').setView([41.1780, -8.5980], 13);

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map);

    let originMarker = null;
    let destMarker = null;
    let routeLayer = null;

    // Verifica se as coordenadas são válidas
    function validCoordinates(lat, lng) {
        return Number.isFinite(lat) && Number.isFinite(lng) &&
               lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
    }

    function updateRouteAndMarkers(fitMap = true) {
        const oLat = parseFloat(originLatInput.value);
        const oLng = parseFloat(originLongInput.value);
        const dLat = parseFloat(destLatInput.value);
        const dLng = parseFloat(destLongInput.value);

        const hasOrigin = validCoordinates(oLat, oLng);
        const hasDest = validCoordinates(dLat, dLng);

        // Identifica o pedido atual e cancela pedidos anteriores
        const requestId = ++routeRequestId;

        if (routeController) {
            routeController.abort();
            routeController = null;
        }

        currentRouteKm = 0;
        routeReady = false;
        routeLoading = false;

        // ---------- Origin marker ----------

        if (hasOrigin) {
            if (!originMarker) {
                // Draggable: the client can drag the pin to fine-tune the point
                originMarker = L.marker([oLat, oLng], { icon: greenIcon, draggable: true, title: 'Origin (drag to adjust)' })
                    .addTo(map)
                    .bindPopup('Origin');
                originMarker.on('dragend', () => {
                    const point = originMarker.getLatLng();
                    setMapPoint('origin', point.lat, point.lng);
                });
            } else {
                originMarker.setLatLng([oLat, oLng]);
            }
        } else if (originMarker) {
            map.removeLayer(originMarker);
            originMarker = null;
        }

        // ---------- Destination marker ----------

        if (hasDest) {
            if (!destMarker) {
                destMarker = L.marker([dLat, dLng], { icon: redIcon, draggable: true, title: 'Destination (drag to adjust)' })
                    .addTo(map)
                    .bindPopup('Destination');
                destMarker.on('dragend', () => {
                    const point = destMarker.getLatLng();
                    setMapPoint('destination', point.lat, point.lng);
                });
            } else {
                destMarker.setLatLng([dLat, dLng]);
            }
        } else if (destMarker) {
            map.removeLayer(destMarker);
            destMarker = null;
        }

        // Remove a rota anterior
        if (routeLayer) {
            map.removeLayer(routeLayer);
            routeLayer = null;
        }

        if (!hasOrigin || !hasDest) {
            if (legendDistance) legendDistance.textContent = '-- km';
            if (fitMap && hasOrigin) map.setView([oLat, oLng], 14);
            if (fitMap && hasDest) map.setView([dLat, dLng], 14);

            updateServicePricing();
            return;
        }

        const oCoords = [oLat, oLng];
        const dCoords = [dLat, dLng];

        routeLoading = true;

        if (legendDistance) legendDistance.textContent = 'Calculating...';

        updateServicePricing();

        routeController = new AbortController();

        const routeURL = `https://router.project-osrm.org/route/v1/driving/${oLng},${oLat};${dLng},${dLat}?overview=full&geometries=geojson`;

        fetch(routeURL, { signal: routeController.signal })
            .then(res => {
                if (!res.ok) {
                    throw new Error('Could not calculate route.');
                }
                return res.json();
            })
            .then(data => {
                // Ignora respostas de pedidos anteriores
                if (requestId !== routeRequestId) return;

                if (data.code !== 'Ok' || !data.routes || data.routes.length === 0) {
                    throw new Error('No road route found.');
                }

                const distanceKm = data.routes[0].distance / 1000;

                if (!Number.isFinite(distanceKm) || distanceKm <= 0) {
                    throw new Error('Invalid route distance.');
                }

                routeLayer = L.geoJSON(data.routes[0].geometry, {
                    style: { color: '#1B4B91', weight: 5, opacity: 0.85 }
                }).addTo(map);

                // Guarda a distância rodoviária com duas casas decimais
                currentRouteKm = Math.round(distanceKm * 100) / 100;
                routeReady = currentRouteKm > 0;
                routeLoading = false;

                if (legendDistance) legendDistance.textContent = `${currentRouteKm.toFixed(2)} km`;

                updateServicePricing();

                if (fitMap) {
                    map.fitBounds(routeLayer.getBounds(), { padding: [35, 35] });
                }
            })
            .catch(error => {
                if (error.name === 'AbortError' || requestId !== routeRequestId) return;

                currentRouteKm = 0;
                routeReady = false;
                routeLoading = false;

                if (routeLayer) map.removeLayer(routeLayer);

                // Linha indicativa quando não existe uma rota disponível
                routeLayer = L.polyline([oCoords, dCoords], {
                    color: '#1B4B91', weight: 4, dashArray: '8, 8'
                }).addTo(map);

                if (legendDistance) legendDistance.textContent = 'Route unavailable';

                updateServicePricing();

                if (fitMap) {
                    map.fitBounds(routeLayer.getBounds(), { padding: [35, 35] });
                }
            });
    }

    // Organiza a morada com o concelho primeiro e mantém os restantes detalhes
    function formatAddress(place) {
        const address = place.address || {};
        const municipality = address.municipality || address.county || '';
        const fullAddress = place.display_name || '';

        if (!municipality) return fullAddress;

        const parts = fullAddress.split(',').map(part => part.trim()).filter(Boolean);
        const details = parts.filter(part => part.toLowerCase() !== municipality.toLowerCase());

        return details.length > 0 ? municipality + ' — ' + details.join(', ') : municipality;
    }

    function fillAddressFromCoords(lat, lng, targetInput) {
        const originalValue = targetInput.value;

        fetch(`https://nominatim.openstreetmap.org/reverse?format=json&addressdetails=1&lat=${lat}&lon=${lng}`)
            .then(res => res.json())
            .then(data => {
                const latField = targetInput === originAddrInput ? originLatInput : destLatInput;
                const lngField = targetInput === originAddrInput ? originLongInput : destLongInput;

                // Evita preencher uma morada associada a coordenadas antigas
                if (Number(latField.value) !== Number(lat) ||
                    Number(lngField.value) !== Number(lng) ||
                    targetInput.value !== originalValue) {
                    return;
                }

                if (data && data.display_name) {
                    targetInput.value = formatAddress(data);
                }
            })
            .catch(() => {});
    }

    /* ---------- Choosing a point on the map ----------
       Clicking the map opens a small pop-up at that spot with two
       buttons: "Set as origin" / "Set as destination". The pins can
       also be dragged to fine-tune the point. */

    // Puts a point into the origin or destination fields and redraws the route
    function setMapPoint(kind, lat, lng) {
        const isOrigin = kind === 'origin';
        const latField = isOrigin ? originLatInput : destLatInput;
        const lngField = isOrigin ? originLongInput : destLongInput;
        const addrField = isOrigin ? originAddrInput : destAddrInput;
        const prefix = isOrigin ? 'origin' : 'dest';

        latField.value = Number(lat).toFixed(4);
        lngField.value = Number(lng).toFixed(4);
        addrField.value = '';

        clearFieldError(prefix + 'LatError', latField);
        clearFieldError(prefix + 'LongError', lngField);
        clearFieldError(prefix + 'AddrError', addrField);
        (isOrigin ? originSuggestions : destSuggestions).replaceChildren();

        // Fill the address box with the name of the place (reverse geocoding)
        fillAddressFromCoords(latField.value, lngField.value, addrField);

        map.closePopup();
        updateRouteAndMarkers(false);
    }

    // One button of the map pop-up
    function createPickButton(kind, latlng) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'map-pick-btn map-pick-' + kind;

        const dot = document.createElement('span');
        dot.className = 'dot ' + (kind === 'origin' ? 'dot-green' : 'dot-red');

        button.append(dot, kind === 'origin' ? 'Set as origin' : 'Set as destination');
        button.addEventListener('click', () => setMapPoint(kind, latlng.lat, latlng.lng));
        return button;
    }

    map.on('click', (e) => {
        const box = document.createElement('div');
        box.className = 'map-pick';

        const title = document.createElement('p');
        title.className = 'map-pick-title';
        title.textContent = 'Use this point as:';

        box.append(
            title,
            createPickButton('origin', e.latlng),
            createPickButton('destination', e.latlng)
        );

        L.popup({ closeButton: true, className: 'map-pick-popup' })
            .setLatLng(e.latlng)
            .setContent(box)
            .openOn(map);
    });


    /* ---------- Address autocomplete ----------
       Suggestions appear while typing, like Google Maps.
       They come from Photon (OpenStreetMap data, made for
       search-as-you-type), limited to Portugal. Arrow keys move
       through the list, Enter picks one, Esc closes it. */

    const PHOTON_URL = 'https://photon.komoot.io/api/';
    const PORTUGAL_BBOX = '-9.6,36.9,-6.1,42.2';   // west, south, east, north
    const MIN_CHARACTERS = 3;

    // Main line + details line of a suggestion, e.g. "FEUP" / "Rua Dr. Roberto Frias, Porto"
    function placeLabel(feature) {
        const p = feature.properties;
        const street = p.street ? p.street + (p.housenumber ? ' ' + p.housenumber : '') : '';
        const main = p.name || street || p.city || p.county || '';

        const details = [];
        if (street && street !== main) details.push(street);
        if (p.postcode) details.push(p.postcode);
        const place = p.city || p.district || p.county;
        if (place && place !== main) details.push(place);

        // Guarda o concelho primeiro e mantém os restantes detalhes da morada
        const municipality = p.county || '';
        const addressParts = [...new Set([main, street, p.district, p.city, p.postcode].filter(
            value => value && value !== municipality
        ))];

        const full = municipality && addressParts.length > 0
            ? municipality + ' — ' + addressParts.join(', ')
            : [...new Set([main, ...details].filter(Boolean))].join(', ');

        return {
            main: main,
            details: details.join(', '),
            full: full
        };
    }

    // The main line with the typed text in bold
    function highlightMatch(text, typed) {
        const fragment = document.createDocumentFragment();
        const start = text.toLowerCase().indexOf(typed.toLowerCase());

        if (start === -1 || typed === '') {
            fragment.append(text);
            return fragment;
        }

        const bold = document.createElement('strong');
        bold.textContent = text.slice(start, start + typed.length);
        fragment.append(text.slice(0, start), bold, text.slice(start + typed.length));
        return fragment;
    }

    function setupAutocomplete(input, box, latField, lngField, errorId) {
        let results = [];
        let activeIndex = -1;
        let timer = null;
        let controller = null;

        // Accessibility: screen readers announce it as a list of suggestions
        input.setAttribute('role', 'combobox');
        input.setAttribute('aria-autocomplete', 'list');
        input.setAttribute('aria-expanded', 'false');
        input.setAttribute('aria-controls', box.id);
        box.setAttribute('role', 'listbox');

        function close() {
            results = [];
            activeIndex = -1;
            box.replaceChildren();
            box.hidden = true;
            input.setAttribute('aria-expanded', 'false');
        }

        function showMessage(text) {
            box.replaceChildren();
            const item = document.createElement('div');
            item.className = 'suggestion-item suggestion-empty';
            item.textContent = text;
            box.append(item);
            box.hidden = false;
        }

        function render(typed) {
            box.replaceChildren();

            results.forEach((feature, index) => {
                const label = placeLabel(feature);
                const item = document.createElement('div');
                item.className = 'suggestion-item';
                item.id = box.id + '-' + index;
                item.setAttribute('role', 'option');

                const icon = document.createElement('i');
                icon.className = 'ti ti-map-pin suggestion-icon';
                icon.setAttribute('aria-hidden', 'true');

                const text = document.createElement('div');
                const main = document.createElement('div');
                main.className = 'suggestion-main';
                main.append(highlightMatch(label.main, typed));
                text.append(main);

                if (label.details) {
                    const details = document.createElement('div');
                    details.className = 'suggestion-details';
                    details.textContent = label.details;
                    text.append(details);
                }

                item.append(icon, text);

                // mousedown (not click) runs before the input loses focus
                item.addEventListener('mousedown', (e) => {
                    e.preventDefault();
                    choose(index);
                });
                item.addEventListener('mousemove', () => setActive(index));

                box.append(item);
            });

            box.hidden = false;
            input.setAttribute('aria-expanded', 'true');
        }

        function setActive(index) {
            activeIndex = index;
            Array.from(box.children).forEach((item, i) => {
                item.classList.toggle('active', i === index);
            });
            if (index >= 0) {
                input.setAttribute('aria-activedescendant', box.id + '-' + index);
            }
        }

        function choose(index) {
            const feature = results[index];
            if (!feature) return;

            // GeoJSON gives [longitude, latitude]
            const lng = feature.geometry.coordinates[0];
            const lat = feature.geometry.coordinates[1];

            latField.value = lat.toFixed(4);
            lngField.value = lng.toFixed(4);
            input.value = placeLabel(feature).full;

            close();
            clearFieldError(errorId, input);
            clearFieldError(latField.id + 'Error', latField);
            clearFieldError(lngField.id + 'Error', lngField);

            updateRouteAndMarkers(true);
        }

        function fetchSuggestions(typed) {
            if (controller) controller.abort();
            controller = new AbortController();

            const url = PHOTON_URL + '?q=' + encodeURIComponent(typed) +
                '&limit=5&lang=en&bbox=' + PORTUGAL_BBOX;

            fetch(url, { signal: controller.signal })
                .then(res => {
                    if (!res.ok) throw new Error('Search unavailable');
                    return res.json();
                })
                .then(data => {
                    if (input.value.trim() !== typed) return;    // the text changed meanwhile

                    results = (data.features || []).filter(f => placeLabel(f).main !== '');
                    activeIndex = -1;

                    if (results.length === 0) {
                        showMessage('No matching address in Portugal. Try adding the city (e.g. "Aliados, Porto").');
                        return;
                    }
                    render(typed);
                })
                .catch(error => {
                    if (error.name === 'AbortError') return;
                    showMessage('The address search is unavailable right now. You can click the map instead.');
                });
        }

        // Typing: the old point no longer matches, so clear it and suggest new ones
        input.addEventListener('input', () => {
            clearFieldError(errorId, input);
            latField.value = '';
            lngField.value = '';
            updateRouteAndMarkers(false);

            clearTimeout(timer);
            const typed = input.value.trim();

            if (typed.length < MIN_CHARACTERS) {
                if (controller) controller.abort();
                close();
                return;
            }

            // Wait until the user pauses typing (fewer requests to the service)
            timer = setTimeout(() => fetchSuggestions(typed), 300);
        });

        input.addEventListener('keydown', (e) => {
            const open = !box.hidden && results.length > 0;

            if (e.key === 'ArrowDown' && open) {
                e.preventDefault();
                setActive((activeIndex + 1) % results.length);
            } else if (e.key === 'ArrowUp' && open) {
                e.preventDefault();
                setActive(activeIndex <= 0 ? results.length - 1 : activeIndex - 1);
            } else if (e.key === 'Enter') {
                e.preventDefault();                               // never submit the order form
                if (open) choose(activeIndex >= 0 ? activeIndex : 0);
            } else if (e.key === 'Escape') {
                close();
            }
        });

        // Clicking elsewhere closes the list
        input.addEventListener('blur', () => setTimeout(close, 150));

        close();
    }

    setupAutocomplete(originAddrInput, originSuggestions, originLatInput, originLongInput, 'originAddrError');
    setupAutocomplete(destAddrInput, destSuggestions, destLatInput, destLongInput, 'destAddrError');


    let coordinateTimer = null;

    [originLatInput, originLongInput, destLatInput, destLongInput].forEach(input => {
        input.addEventListener('change', () => {
            clearTimeout(coordinateTimer);

            const isOrigin = input === originLatInput || input === originLongInput;
            const latField = isOrigin ? originLatInput : destLatInput;
            const lngField = isOrigin ? originLongInput : destLongInput;
            const addrField = isOrigin ? originAddrInput : destAddrInput;

            if (validCoordinates(parseFloat(latField.value), parseFloat(lngField.value))) {
                fillAddressFromCoords(latField.value, lngField.value, addrField);
            }

            updateRouteAndMarkers(true);
        });

        input.addEventListener('input', () => {
            clearFieldError(input.id + 'Error', input);

            const isOrigin = input === originLatInput || input === originLongInput;

            if (isOrigin) {
                originAddrInput.value = '';
            } else {
                destAddrInput.value = '';
            }

            // Invalida a rota anterior enquanto as coordenadas são editadas
            routeRequestId++;

            if (routeController) {
                routeController.abort();
                routeController = null;
            }

            routeReady = false;
            routeLoading = false;
            currentRouteKm = 0;

            if (routeLayer) {
                map.removeLayer(routeLayer);
                routeLayer = null;
            }

            if (legendDistance) legendDistance.textContent = '-- km';

            updateServicePricing();

            // Evita pedidos sucessivos enquanto o utilizador escreve
            clearTimeout(coordinateTimer);
            coordinateTimer = setTimeout(() => updateRouteAndMarkers(false), 400);
        });
    });


    /* =========================================================
       2. PACKAGE PRODUCTS MANAGEMENT
       ========================================================= */

    const btnAddProduct = document.getElementById('btnAddProduct');
    const productSelect = document.getElementById('productSelect');
    const productQty = document.getElementById('productQty');
    const selectedProductsList = document.getElementById('selectedProductsList');
    const totalWeightDisplay = document.getElementById('totalWeightDisplay');
    const totalVolumeDisplay = document.getElementById('totalVolumeDisplay');

    // Função assíncrona porque precisa de esperar pela resposta da API antes de preencher o select
    async function loadProductsIntoSelect() {
        if (!productSelect) return;

        try {
            const response = await fetch('api/products.php', {
                method: 'GET',
                credentials: 'same-origin'
            });

            const result = await response.json();

            if (!response.ok || !result.ok) {
                throw new Error(result.error || 'Could not load products.');
            }

            // Limpa as opções existentes
            productSelect.replaceChildren();

            // Opção inicial
            const defaultOption = document.createElement('option');
            defaultOption.value = '';
            defaultOption.textContent = 'Select Products';
            defaultOption.disabled = true;
            defaultOption.selected = true;
            productSelect.appendChild(defaultOption);

            // Adiciona os produtos do cliente vindos da base de dados
            result.data.forEach(product => {
                const option = document.createElement('option');

                option.value = product.product_id;
                option.setAttribute('data-name', product.name);
                option.setAttribute('data-weight', product.weight_kg);
                option.setAttribute('data-vol', product.volume_m3);
                option.textContent = `${product.name} (${product.weight_kg} kg | ${product.volume_m3} m³)`;

                productSelect.appendChild(option);
            });

        } catch (error) {
            console.error('Could not load products.', error);
            showFieldError('productError', productSelect, 'Could not load your products.');
        }
    }

    // Start with an empty product list
    let orderItems = [];

    function getCargoTotals() {
        let totalWeight = 0;
        let totalVol = 0;

        orderItems.forEach(item => {
            totalWeight += item.weight * item.quantity;
            totalVol += item.vol * item.quantity;
        });

        return {
            totalWeight: Math.round(totalWeight * 1000) / 1000,
            totalVol: Math.round(totalVol * 10000) / 10000
        };
    }

    function renderProductList() {
        selectedProductsList.innerHTML = '';

        if (orderItems.length === 0) {
            const emptyMsg = document.createElement('p');
            emptyMsg.className = 'text-muted';
            emptyMsg.style.fontSize = '13px';
            emptyMsg.style.margin = '4px 0 8px';
            emptyMsg.textContent = 'No products added yet. Select a product above and click Add.';

            selectedProductsList.appendChild(emptyMsg);

        } else {
            orderItems.forEach((item, index) => {
                const chip = document.createElement('div');
                chip.className = 'product-chip';

                // Utiliza textContent para apresentar os dados do produto
                const productInfo = document.createElement('span');
                productInfo.textContent = `${item.name} | ${item.weight} kg | ${item.vol} m³`;

                const actions = document.createElement('div');

                const quantityBadge = document.createElement('span');
                quantityBadge.className = 'product-qty-badge';
                quantityBadge.textContent = item.quantity;

                const removeButton = document.createElement('button');
                removeButton.type = 'button';
                removeButton.className = 'btn-remove-item';
                removeButton.title = 'Remove';
                removeButton.textContent = '✕';

                removeButton.addEventListener('click', () => {
                    orderItems.splice(index, 1);
                    renderProductList();
                    updateServicePricing();
                });

                actions.appendChild(quantityBadge);
                actions.appendChild(removeButton);
                chip.appendChild(productInfo);
                chip.appendChild(actions);
                selectedProductsList.appendChild(chip);
            });
        }

        const { totalWeight, totalVol } = getCargoTotals();

        if (totalWeightDisplay) totalWeightDisplay.textContent = `${totalWeight.toFixed(3)} kg`;
        if (totalVolumeDisplay) totalVolumeDisplay.textContent = `${totalVol.toFixed(4)} m³`;

        if (orderItems.length > 0) {
            clearFieldError('productError', productSelect);
        }
    }

    btnAddProduct.addEventListener('click', () => {
        clearFieldError('productError', productSelect);
        clearFieldError('productError', productQty);

        const selectedOption = productSelect.options[productSelect.selectedIndex];

        if (!selectedOption || !selectedOption.value) {
            showFieldError('productError', productSelect, 'Please select a product from the list.');
            return;
        }

        const productId = Number(selectedOption.value);
        const productName = selectedOption.getAttribute('data-name');
        const weight = Number(selectedOption.getAttribute('data-weight'));
        const volume = Number(selectedOption.getAttribute('data-vol'));
        const qty = Number(productQty.value);

        if (!Number.isInteger(productId) || productId <= 0) {
            showFieldError('productError', productSelect, 'Please select a valid product.');
            return;
        }

        if (!Number.isInteger(qty) || qty <= 0 || qty > 65535) {
            showFieldError('productError', productQty, 'Quantity must be an integer between 1 and 65535.');
            return;
        }

        if (!Number.isFinite(weight) || weight <= 0 || !Number.isFinite(volume) || volume <= 0) {
            showFieldError('productError', productSelect, 'Invalid product weight or volume.');
            return;
        }

        // Se o produto já estiver na encomenda, aumenta a quantidade
        const existingProduct = orderItems.find(item => item.productId === productId);

        if (existingProduct) {
            if (existingProduct.quantity + qty > 65535) {
                showFieldError('productError', productQty, 'Product quantity exceeds the supported limit.');
                return;
            }

            existingProduct.quantity += qty;

        } else {
            orderItems.push({
                productId: productId,
                name: productName,
                weight: weight,
                vol: volume,
                quantity: qty
            });
        }

        renderProductList();
        updateServicePricing();

        productSelect.selectedIndex = 0;
        productQty.value = 1;
    });

    productSelect.addEventListener('change', () => clearFieldError('productError', productSelect));
    productQty.addEventListener('input', () => clearFieldError('productError', productQty));


    /* =========================================================
       3. DELIVERY SERVICE SELECTION (NO PRE-SELECTED SERVICE)
       ========================================================= */

    const serviceCards = document.querySelectorAll('.service-option-card');
    const serviceButtons = document.querySelectorAll('.service-select-btn');
    const serviceOptionsGrid = document.getElementById('serviceOptionsGrid');
    const serviceLockedHint = document.getElementById('serviceLockedHint');

    const priceStandardEl = document.getElementById('priceStandard');
    const priceExpressEl = document.getElementById('priceExpress');
    const priceSameDayEl = document.getElementById('priceSameDay');

    const summaryDistanceEl = document.getElementById('summaryDistance');
    const summaryEtaEl = document.getElementById('summaryEta');
    const summaryPriceEl = document.getElementById('summaryPrice');

    // Start with no service pre-selected
    let selectedService = null;

    // Tipos de entrega carregados da base de dados
    const SERVICE_CONFIG = {};

    // Tarifa ativa carregada da base de dados
    let currentTariff = null;
    let tariffLoadFailed = false;
    let deliveryTypesLoadFailed = false;

    // Carrega os tipos de entrega através da API
    async function loadDeliveryTypes() {
        try {
            const response = await fetch('api/delivery-types.php', {
                method: 'GET',
                credentials: 'same-origin'
            });

            const result = await response.json();

            if (!response.ok || !result.ok) {
                throw new Error(result.error || 'Could not load delivery types.');
            }

            result.data.forEach(deliveryType => {
                // Liga cada serviço ao elemento onde o preço é apresentado
                let priceElement = null;

                if (deliveryType.name === 'Standard') {
                    priceElement = priceStandardEl;
                } else if (deliveryType.name === 'Express') {
                    priceElement = priceExpressEl;
                } else if (deliveryType.name === 'Same Day') {
                    priceElement = priceSameDayEl;
                }

                // Ignora tipos de entrega que não possuem cartão no frontend
                if (!priceElement) return;

                const id = Number(deliveryType.dtype_id);
                const multiplier = Number(deliveryType.price_multiplier);

                if (!Number.isInteger(id) || id <= 0 || !Number.isFinite(multiplier) || multiplier <= 0) {
                    return;
                }

                // Guarda os dados recebidos da base de dados
                SERVICE_CONFIG[deliveryType.name] = {
                    id: id,
                    multiplier: multiplier,
                    eta: deliveryType.estimated_time,
                    priceEl: priceElement
                };

                // Atualiza o estimated time apresentado no cartão
                serviceCards.forEach(card => {
                    if (card.getAttribute('data-service') === deliveryType.name) {
                        card.setAttribute('data-dtype-id', deliveryType.dtype_id);

                        const etaElement = card.querySelector('.service-eta strong');

                        if (etaElement) {
                            etaElement.textContent = deliveryType.estimated_time;
                        }
                    }
                });
            });

            if (Object.keys(SERVICE_CONFIG).length === 0) {
                throw new Error('No delivery services available.');
            }

            deliveryTypesLoadFailed = false;
            updateServicePricing();

        } catch (error) {
            console.error('Could not load delivery types.', error);
            deliveryTypesLoadFailed = true;
            updateServicePricing();
        }
    }

    // Carrega a tarifa atualmente ativa através da API
    async function loadCurrentTariff() {
        try {
            const response = await fetch('api/tariffs.php?action=current', {
                method: 'GET',
                credentials: 'same-origin',
                cache: 'no-store'
            });

            const result = await response.json();

            if (!response.ok || !result.ok) {
                throw new Error(result.error || 'Could not load current tariff.');
            }

            const tariff = result.data;
            const baseFee = Number(tariff.base_fee);
            const rateKm = Number(tariff.rate_km);
            const rateKg = Number(tariff.rate_kg);
            const volumetricFactor = Number(tariff.volumetric_factor);

            if (!Number.isFinite(baseFee) || baseFee < 0 ||
                !Number.isFinite(rateKm) || rateKm < 0 ||
                !Number.isFinite(rateKg) || rateKg < 0 ||
                !Number.isFinite(volumetricFactor) || volumetricFactor <= 0) {
                throw new Error('Invalid tariff data.');
            }

            currentTariff = {
                baseFee: baseFee,
                rateKm: rateKm,
                rateKg: rateKg,
                volumetricFactor: volumetricFactor
            };

            tariffLoadFailed = false;
            updateServicePricing();

        } catch (error) {
            console.error('Could not load tariff.', error);
            currentTariff = null;
            tariffLoadFailed = true;
            updateServicePricing();
        }
    }

    function hasValidInputsForPricing() {
        const oLat = parseFloat(originLatInput.value);
        const oLng = parseFloat(originLongInput.value);
        const dLat = parseFloat(destLatInput.value);
        const dLng = parseFloat(destLongInput.value);

        return Object.keys(SERVICE_CONFIG).length > 0 &&
               currentTariff !== null &&
               orderItems.length > 0 &&
               routeReady && !routeLoading &&
               currentRouteKm > 0 &&
               validCoordinates(oLat, oLng) &&
               validCoordinates(dLat, dLng);
    }

    // Calcula o preço estimado de acordo com a fórmula do backend
    function calculateServicePrice(serviceName) {
        if (!currentTariff || !SERVICE_CONFIG[serviceName] || !routeReady) {
            return null;
        }

        const { totalWeight, totalVol } = getCargoTotals();

        const volumetricWeight = totalVol * currentTariff.volumetricFactor;
        const chargeableWeight = Math.max(totalWeight, volumetricWeight);
        const distanceCharge = currentRouteKm * currentTariff.rateKm;
        const weightCharge = chargeableWeight * currentTariff.rateKg;

        // Preço base de acordo com o PricingService
        const standardPrice = Math.round(
            (currentTariff.baseFee + distanceCharge + weightCharge + Number.EPSILON) * 100
        ) / 100;

        // Aplica o multiplicador do tipo de entrega
        const finalPrice = Math.round(
            (standardPrice * SERVICE_CONFIG[serviceName].multiplier + Number.EPSILON) * 100
        ) / 100;

        return finalPrice;
    }

    function updateServicePricing() {
        if (!hasValidInputsForPricing()) {
            if (serviceOptionsGrid) serviceOptionsGrid.classList.add('is-disabled');

            if (serviceLockedHint) {
                serviceLockedHint.hidden = false;

                if (deliveryTypesLoadFailed) {
                    serviceLockedHint.textContent = 'Could not load delivery services.';
                } else if (tariffLoadFailed) {
                    serviceLockedHint.textContent = 'Could not load current pricing rates.';
                } else if (routeLoading) {
                    serviceLockedHint.textContent = 'Calculating delivery route...';
                } else if (!currentTariff) {
                    serviceLockedHint.textContent = 'Loading current pricing rates...';
                } else if (orderItems.length === 0) {
                    serviceLockedHint.textContent = 'Add at least one product to calculate prices.';
                } else {
                    serviceLockedHint.textContent = 'Set a valid origin and destination to calculate delivery prices.';
                }
            }

            if (priceStandardEl) priceStandardEl.textContent = '€--.--';
            if (priceExpressEl) priceExpressEl.textContent = '€--.--';
            if (priceSameDayEl) priceSameDayEl.textContent = '€--.--';
            if (summaryDistanceEl) summaryDistanceEl.textContent = routeReady ? `${currentRouteKm.toFixed(2)} km` : '-- km';
            if (summaryEtaEl) summaryEtaEl.textContent = '--';
            if (summaryPriceEl) summaryPriceEl.textContent = '€--.--';

            return;
        }

        if (serviceOptionsGrid) serviceOptionsGrid.classList.remove('is-disabled');
        if (serviceLockedHint) serviceLockedHint.hidden = true;

        const prices = {};

        Object.keys(SERVICE_CONFIG).forEach(name => {
            const calculated = calculateServicePrice(name);
            prices[name] = calculated;

            if (SERVICE_CONFIG[name].priceEl) {
                SERVICE_CONFIG[name].priceEl.textContent = `€${calculated.toFixed(2)}`;
            }
        });

        if (summaryDistanceEl) {
            summaryDistanceEl.textContent = `${currentRouteKm.toFixed(2)} km`;
        }

        if (selectedService && SERVICE_CONFIG[selectedService]) {
            if (summaryEtaEl) summaryEtaEl.textContent = SERVICE_CONFIG[selectedService].eta;
            if (summaryPriceEl) summaryPriceEl.textContent = `€${prices[selectedService].toFixed(2)}`;
        } else {
            if (summaryEtaEl) summaryEtaEl.textContent = 'Select a service';
            if (summaryPriceEl) summaryPriceEl.textContent = '€--.--';
        }
    }

    function selectDeliveryService(serviceName) {
        if (!hasValidInputsForPricing() || !SERVICE_CONFIG[serviceName]) return;

        selectedService = serviceName;
        clearFieldError('serviceError', null);

        serviceCards.forEach(card => {
            const isMatch = card.getAttribute('data-service') === serviceName;
            card.classList.toggle('selected', isMatch);
        });

        serviceButtons.forEach(btn => {
            const isMatch = btn.getAttribute('data-service') === serviceName;
            btn.textContent = isMatch ? '✓ Selected' : 'Select';
            btn.classList.toggle('is-selected', isMatch);
        });

        updateServicePricing();
    }

    // Ensure no card starts visually selected
    serviceCards.forEach(card => {
        card.classList.remove('selected');

        card.addEventListener('click', () => {
            selectDeliveryService(card.getAttribute('data-service'));
        });
    });

    serviceButtons.forEach(btn => {
        btn.textContent = 'Select';
        btn.classList.remove('is-selected');
    });


    /* =========================================================
       4. FORM SUBMISSION & INLINE VALIDATIONS (NO ALERTS)
       ========================================================= */

    const orderForm = document.getElementById('orderForm');
    const submitButton = orderForm.querySelector('button[type="submit"]');
    const orderNotes = document.getElementById('orderNotes');

    // Impede a submissão repetida da mesma encomenda
    let isSubmitting = false;

    // Função assíncrona porque precisa de esperar pela resposta da API ao criar a encomenda
    orderForm.addEventListener('submit', async (e) => {
        e.preventDefault();

        if (isSubmitting) return;

        let isValid = true;

        clearFieldError('productError', productSelect);
        clearFieldError('originAddrError', originAddrInput);
        clearFieldError('destAddrError', destAddrInput);
        clearFieldError('originLatError', originLatInput);
        clearFieldError('originLongError', originLongInput);
        clearFieldError('destLatError', destLatInput);
        clearFieldError('destLongError', destLongInput);
        clearFieldError('serviceError', null);

        // ---------- Produtos ----------

        if (orderItems.length === 0) {
            showFieldError('productError', productSelect, 'Please add at least one product to the order.');
            isValid = false;
        }

        // ---------- Moradas ----------

        const originAddress = originAddrInput.value.trim();
        const destAddress = destAddrInput.value.trim();

        if (!originAddress || originAddress.length > 255) {
            showFieldError('originAddrError', originAddrInput, 'Please enter a valid origin address.');
            isValid = false;
        }

        if (!destAddress || destAddress.length > 255) {
            showFieldError('destAddrError', destAddrInput, 'Please enter a valid destination address.');
            isValid = false;
        }

        // ---------- Coordenadas ----------

        const originLat = originLatInput.value.trim();
        const originLong = originLongInput.value.trim();
        const destLat = destLatInput.value.trim();
        const destLong = destLongInput.value.trim();

        const latRegex = /^[-+]?([1-8]?\d(\.\d+)?|90(\.0+)?)$/;
        const longRegex = /^[-+]?(180(\.0+)?|((1[0-7]\d)|([1-9]?\d))(\.\d+)?)$/;

        if (!originLat) {
            showFieldError('originLatError', originLatInput, 'Origin latitude is required.');
            isValid = false;
        } else if (!latRegex.test(originLat)) {
            showFieldError('originLatError', originLatInput, 'Latitude must be between -90 and 90.');
            isValid = false;
        }

        if (!originLong) {
            showFieldError('originLongError', originLongInput, 'Origin longitude is required.');
            isValid = false;
        } else if (!longRegex.test(originLong)) {
            showFieldError('originLongError', originLongInput, 'Longitude must be between -180 and 180.');
            isValid = false;
        }

        if (!destLat) {
            showFieldError('destLatError', destLatInput, 'Destination latitude is required.');
            isValid = false;
        } else if (!latRegex.test(destLat)) {
            showFieldError('destLatError', destLatInput, 'Latitude must be between -90 and 90.');
            isValid = false;
        }

        if (!destLong) {
            showFieldError('destLongError', destLongInput, 'Destination longitude is required.');
            isValid = false;
        } else if (!longRegex.test(destLong)) {
            showFieldError('destLongError', destLongInput, 'Longitude must be between -180 and 180.');
            isValid = false;
        }

        // ---------- Rota e tipo de entrega ----------

        if (routeLoading) {
            showFieldError('serviceError', null, 'Please wait until the route is calculated.');
            isValid = false;
        } else if (!routeReady || currentRouteKm <= 0) {
            showFieldError('serviceError', null, 'A valid road route is required.');
            isValid = false;
        } else if (!currentTariff) {
            showFieldError('serviceError', null, 'Current pricing rates are unavailable.');
            isValid = false;
        } else if (!selectedService || !SERVICE_CONFIG[selectedService]) {
            showFieldError('serviceError', null, 'Please select a delivery service.');
            isValid = false;
        }

        // ---------- Notas ----------

        const notes = orderNotes.value.trim();

        if (Array.from(notes).length > 500) {
            showFieldError('serviceError', null, 'Notes cannot exceed 500 characters.');
            isValid = false;
        }

        if (!isValid) return;

        // ---------- Criar encomenda ----------

        isSubmitting = true;

        const originalButtonText = submitButton.textContent;
        submitButton.disabled = true;
        submitButton.textContent = 'Creating order...';

        let orderCreated = false;

        try {
            const response = await fetch('api/orders.php', {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    'Content-Type': 'application/json'
                },

                /*
                 * O preço, a tarifa, o peso e o volume totais
                 * são calculados pelo backend.
                 */
                body: JSON.stringify({
                    delivery_type_id: SERVICE_CONFIG[selectedService].id,
                    origin_address: originAddress,
                    origin_lat: Number(originLat),
                    origin_long: Number(originLong),
                    dest_address: destAddress,
                    dest_lat: Number(destLat),
                    dest_long: Number(destLong),
                    distance_km: currentRouteKm,
                    products: orderItems.map(item => ({
                        product_id: item.productId,
                        quantity: item.quantity
                    })),
                    notes: notes
                })
            });

            const result = await response.json();

            if (!response.ok || !result.ok) {
                throw new Error(result.error || 'Could not create order.');
            }

            orderCreated = true;
            window.location.href = 'my-orders.html';

        } catch (error) {
            console.error('Could not create order.', error);
            showFieldError('serviceError', null, error.message);

        } finally {
            // Permite tentar novamente caso a criação tenha falhado
            if (!orderCreated) {
                isSubmitting = false;
                submitButton.disabled = false;
                submitButton.textContent = originalButtonText;
            }
        }
    });


    /* =========================================================
       INITIAL STATE
       ========================================================= */
    loadProductsIntoSelect();
    loadDeliveryTypes();
    loadCurrentTariff();

    renderProductList();
    updateRouteAndMarkers(false);
});