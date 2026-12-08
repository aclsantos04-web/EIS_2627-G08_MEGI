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
    const btnSearchOrigin = document.getElementById('btnSearchOrigin');
    const btnSearchDest = document.getElementById('btnSearchDest');
    const originSuggestions = document.getElementById('originSuggestions');
    const destSuggestions = document.getElementById('destSuggestions');

    const targetOriginBtn = document.getElementById('targetOriginBtn');
    const targetDestBtn = document.getElementById('targetDestBtn');
    const mapHintText = document.getElementById('mapHintText');
    const legendDistance = document.getElementById('legendDistance');

    // Start with empty location fields
    [originAddrInput, originLatInput, originLongInput, destAddrInput, destLatInput, destLongInput].forEach(el => {
        if (el) el.value = '';
    });

    let clickMode = 'origin';
    let currentRouteKm = 0;

    // Controla o estado do cálculo da rota
    let routeReady = false;
    let routeLoading = false;
    let routeRequestId = 0;
    let routeController = null;

    function setClickMode(mode) {
        clickMode = mode;

        if (mode === 'origin') {
            targetOriginBtn.classList.add('active-origin');
            targetDestBtn.classList.remove('active-dest');
            mapHintText.innerHTML = 'Click on the map to set <strong>Origin</strong>, search an address, or edit coordinates';
        } else {
            targetDestBtn.classList.add('active-dest');
            targetOriginBtn.classList.remove('active-origin');
            mapHintText.innerHTML = 'Click on the map to set <strong>Destination</strong>, search an address, or edit coordinates';
        }
    }

    targetOriginBtn.addEventListener('click', () => setClickMode('origin'));
    targetDestBtn.addEventListener('click', () => setClickMode('destination'));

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
                originMarker = L.marker([oLat, oLng], { icon: greenIcon }).addTo(map).bindPopup('Origin');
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
                destMarker = L.marker([dLat, dLng], { icon: redIcon }).addTo(map).bindPopup('Destination');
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

    map.on('click', (e) => {
        const lat = e.latlng.lat.toFixed(4);
        const lng = e.latlng.lng.toFixed(4);

        if (clickMode === 'origin') {
            originLatInput.value = lat;
            originLongInput.value = lng;
            originAddrInput.value = '';

            clearFieldError('originLatError', originLatInput);
            clearFieldError('originLongError', originLongInput);
            clearFieldError('originAddrError', originAddrInput);

            originSuggestions.innerHTML = '';

            fillAddressFromCoords(lat, lng, originAddrInput);
            updateRouteAndMarkers(false);
            setClickMode('destination');
        } else {
            destLatInput.value = lat;
            destLongInput.value = lng;
            destAddrInput.value = '';

            clearFieldError('destLatError', destLatInput);
            clearFieldError('destLongError', destLongInput);
            clearFieldError('destAddrError', destAddrInput);

            destSuggestions.innerHTML = '';

            fillAddressFromCoords(lat, lng, destAddrInput);
            updateRouteAndMarkers(false);
            setClickMode('origin');
        }
    });

    function searchAddress(query, addrInput, errorId, latField, lngField, suggestionsBox, btnElement) {
        clearFieldError(errorId, addrInput);

        const trimmed = query.trim();

        if (!trimmed) {
            showFieldError(errorId, addrInput, 'Please enter an address to search.');
            return;
        }

        const originalText = btnElement.textContent;
        btnElement.textContent = '...';
        btnElement.disabled = true;
        suggestionsBox.innerHTML = '';

        const url = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&countrycodes=pt&limit=4&q=${encodeURIComponent(trimmed)}`;

        fetch(url)
            .then(res => res.json())
            .then(results => {
                if (addrInput.value.trim() !== trimmed) return;

                if (!results || results.length === 0) {
                    showFieldError(errorId, addrInput, 'No address found in Portugal. Try adding the city (e.g. "Aliados, Porto").');
                    return;
                }

                if (results.length === 1) {
                    selectLocationResult(results[0], addrInput, latField, lngField, suggestionsBox);
                    return;
                }

                results.forEach(place => {
                    const item = document.createElement('div');
                    item.className = 'suggestion-item';
                    item.textContent = place.display_name;

                    item.addEventListener('click', () => {
                        selectLocationResult(place, addrInput, latField, lngField, suggestionsBox);
                    });

                    suggestionsBox.appendChild(item);
                });
            })
            .catch(() => {
                showFieldError(errorId, addrInput, 'Unable to reach the address search service right now.');
            })
            .finally(() => {
                btnElement.textContent = originalText;
                btnElement.disabled = false;
            });
    }

    function selectLocationResult(place, addrInput, latField, lngField, suggestionsBox) {
        latField.value = parseFloat(place.lat).toFixed(4);
        lngField.value = parseFloat(place.lon).toFixed(4);
        addrInput.value = formatAddress(place);
        suggestionsBox.innerHTML = '';

        clearFieldError('originLatError', originLatInput);
        clearFieldError('originLongError', originLongInput);
        clearFieldError('destLatError', destLatInput);
        clearFieldError('destLongError', destLongInput);

        if (addrInput === originAddrInput) {
            clearFieldError('originAddrError', originAddrInput);
        } else {
            clearFieldError('destAddrError', destAddrInput);
        }

        updateRouteAndMarkers(true);
    }

    btnSearchOrigin.addEventListener('click', () => {
        searchAddress(originAddrInput.value, originAddrInput, 'originAddrError', originLatInput, originLongInput, originSuggestions, btnSearchOrigin);
    });

    btnSearchDest.addEventListener('click', () => {
        searchAddress(destAddrInput.value, destAddrInput, 'destAddrError', destLatInput, destLongInput, destSuggestions, btnSearchDest);
    });

    originAddrInput.addEventListener('input', () => {
        clearFieldError('originAddrError', originAddrInput);
        originLatInput.value = '';
        originLongInput.value = '';
        originSuggestions.innerHTML = '';
        updateRouteAndMarkers(false);
    });

    destAddrInput.addEventListener('input', () => {
        clearFieldError('destAddrError', destAddrInput);
        destLatInput.value = '';
        destLongInput.value = '';
        destSuggestions.innerHTML = '';
        updateRouteAndMarkers(false);
    });

    [originAddrInput, destAddrInput].forEach((input, idx) => {
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                if (idx === 0) btnSearchOrigin.click();
                else btnSearchDest.click();
            }
        });
    });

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