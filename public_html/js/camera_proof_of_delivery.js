/* Elementos dos separadores */
const signatureTab = document.getElementById("signatureTab");
const photoTab = document.getElementById("photoTab");
const signaturePanel = document.getElementById("signaturePanel");
const photoPanel = document.getElementById("photoPanel");

/* Elementos da assinatura */
const signatureCanvas = document.getElementById("signatureCanvas");
const clearSignatureButton = document.getElementById("btnClearSignature");

/* Elementos da fotografia */
const openCameraButton = document.getElementById("openCamera");
const captureButton = document.getElementById("capturePhoto");
const cameraPreview = document.getElementById("cameraPreview");
const photoCanvas = document.getElementById("photoCanvas");
const photoInput = document.getElementById("deliveryPhoto");
const photoPreview = document.getElementById("photoPreview");
const photoText = document.getElementById("photoText");

/* Outros botões e mensagens */
const confirmButton = document.getElementById("confirmDelivery");
const cancelButton = document.getElementById("cancelProof");
const closeButton = document.getElementById("closeProof");
const proofError = document.getElementById("proofError");
const proofContainer = document.querySelector(".proof-container");
const noDelivery = document.getElementById("noDelivery");

/* Estado da página */
let proofType = "signature";
let cameraStream = null;
let capturedPhotoBlob = null;
let activeOrder = null;

const urlParams = new URLSearchParams(window.location.search);
const requestedOrderId = urlParams.get("order") || urlParams.get("order_id") || "";

/* Mostrar estado vazio quando não há entrega pronta para POD */
function showEmptyPodState(icon, title, message, linkText, linkHref) {
    if (proofContainer) {
        proofContainer.hidden = true;
    }

    if (noDelivery) {
        noDelivery.hidden = false;
        noDelivery.className = "card";
        noDelivery.innerHTML = "";

        if (typeof createEmptyState === "function") {
            noDelivery.append(
                createEmptyState(icon, title, message, {
                    text: linkText,
                    href: linkHref
                })
            );
        } else {
            noDelivery.textContent = title + " — " + message;
        }
    }
}

/* Carregar dados reais da encomenda ativa a partir do backend */
async function loadActiveOrderForPod() {
    try {
        const query = requestedOrderId
            ? "?order_id=" + encodeURIComponent(requestedOrderId)
            : "";

        const response = await fetch("api/pod.php" + query, {
            method: "GET",
            credentials: "same-origin",
            headers: { "Accept": "application/json" }
        });

        if (response.status === 401 || response.status === 403) {
            window.location.href = "login.html";
            return;
        }

        const payload = await response.json();

        if (!response.ok || !payload.ok) {
            showEmptyPodState(
                "ti-alert-circle",
                "Unable to load delivery",
                payload.error || "Could not load active order details.",
                "Go to Active Route",
                "courier-active-route.html"
            );
            return;
        }
        
        // WP4 allows re-weighing in both Initiated and In Progress, 
        // as pooled routes may involve pickups after the route starts.
        // Proof of Delivery requires prior weight confirmation and resolution of any RTO hold. 
        if (!payload.data || !payload.data.has_active_order || !payload.data.order) {

            const activeRoute = await fetchActiveRoute();

            if (activeRoute && activeRoute.stops.length > 0) {

                const stops = requestedOrderId
                    ? activeRoute.stops.filter(stop => Number(stop.order_id) === Number(requestedOrderId))
                    : activeRoute.stops;

                if (stops.some(stop => stop.order_status === "rto_hold")) {
                    showEmptyPodState(
                        "ti-alert-triangle",
                        "Order on RTO Hold",
                        "This order is on hold due to a weight discrepancy. Resolve the RTO hold on Active Route before completing delivery.",
                        "Go to Active Route",
                        "courier-active-route.html"
                    );
                    return;
                }

                if (stops.length > 0 && activeRoute.status === "initiated") {
                    showEmptyPodState(
                        "ti-player-play",
                        "Delivery not started",
                        "Start the delivery on Active Route before registering Proof of Delivery.",
                        "Go to Active Route",
                        "courier-active-route.html"
                    );
                    return;
                }

                if (stops.some(stop =>
                    stop.order_status === "in_progress" && !stop.reweighed_at
                )) {
                    showEmptyPodState(
                        "ti-scale",
                        "Weight confirmation required",
                        "Confirm the actual weight of the order on Active Route before registering Proof of Delivery.",
                        "Go to Active Route",
                        "courier-active-route.html"
                    );
                    return;
                }
            }

            showEmptyPodState(
                "ti-route-off",
                "No active order",
                "Accept an order on Available Orders to see its route, choose a vehicle and start the delivery.",
                "See available orders",
                "courier-available-orders.html"
            );
            return;
        }

        const order = payload.data.order;

        if (order.status !== "in_progress") {
            showEmptyPodState(
                "ti-player-play",
                "Delivery not started",
                "Start the delivery on Active Route before registering Proof of Delivery.",
                "Go to Active Route",
                "courier-active-route.html"
            );
            return;
        }

        activeOrder = order;
        renderOrderSummary(order);

    } catch (error) {
        console.error(error);
        showEmptyPodState(
            "ti-wifi-off",
            "Connection error",
            "Could not connect to the server to load Proof of Delivery.",
            "Go to Active Route",
            "courier-active-route.html"
        );
    }
}

/* Preencher o cartão de resumo da encomenda */
function renderOrderSummary(order) {
    if (proofContainer) {
        proofContainer.hidden = false;
    }
    if (noDelivery) {
        noDelivery.hidden = true;
    }

    const podOrderNumber = document.getElementById("podOrderNumber");
    const podStatus = document.getElementById("podStatus");
    const podRoute = document.getElementById("podRoute");
    const podPackages = document.getElementById("podPackages");
    const podWeight = document.getElementById("podWeight");
    const podClient = document.getElementById("podClient");
    const podVehicle = document.getElementById("podVehicle");
    const podProducts = document.getElementById("podProducts");

    if (podOrderNumber) {
        podOrderNumber.textContent = "#" + order.order_id;
    }

    if (podStatus) {
        podStatus.textContent = "In Progress";
    }

    if (podRoute) {
        podRoute.textContent = order.origin_address + " → " + order.dest_address;
    }

    if (podPackages) {
        const count = Number(order.package_count) || 1;
        podPackages.textContent = count + (count === 1 ? " package" : " packages");
    }

    if (podWeight) {
        podWeight.textContent = order.weight_kg + " kg";
    }

    if (podClient) {
        podClient.textContent = order.client_name || "Not available";
    }

    if (podVehicle) {
        podVehicle.textContent = order.vehicle_label || "Not assigned";
    }

    if (podProducts) {
        podProducts.innerHTML = "";
        (order.products || []).forEach(function (product) {
            const item = document.createElement("li");
            item.textContent = product.name + " × " + product.quantity;
            podProducts.appendChild(item);
        });
    }
}

/* Mostrar separador Assinatura */
signatureTab.addEventListener("click", function () {
    proofType = "signature";

    signatureTab.classList.add("active");
    photoTab.classList.remove("active");

    signaturePanel.hidden = false;
    photoPanel.hidden = true;

    clearSignatureButton.hidden = false;
    proofError.textContent = "";

    stopCamera();
    updateConfirmButton();
});

/* Mostrar separador Fotografia */
photoTab.addEventListener("click", function () {
    proofType = "photo";

    photoTab.classList.add("active");
    signatureTab.classList.remove("active");

    signaturePanel.hidden = true;
    photoPanel.hidden = false;

    clearSignatureButton.hidden = true;
    proofError.textContent = "";

    updateConfirmButton();
});

/* Abrir câmara */
openCameraButton.addEventListener("click", async function () {
    try {
        cameraStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: "environment" },
            audio: false
        });

        cameraPreview.srcObject = cameraStream;
        cameraPreview.hidden = false;

        captureButton.hidden = false;
        openCameraButton.hidden = true;

        photoPreview.style.display = "none";
        photoText.textContent = "Position the camera and capture the delivery photo.";
        proofError.textContent = "";

    } catch (error) {
        console.error(error);
        proofError.textContent = "Camera access is not available or permission was denied.";
    }
});

/* Capturar foto da câmara como Blob JPEG */
captureButton.addEventListener("click", function () {
    if (!cameraStream) {
        return;
    }

    photoCanvas.width = cameraPreview.videoWidth;
    photoCanvas.height = cameraPreview.videoHeight;

    const context = photoCanvas.getContext("2d");
    context.drawImage(cameraPreview, 0, 0, photoCanvas.width, photoCanvas.height);

    photoCanvas.toBlob(function (blob) {
        if (!blob) {
            proofError.textContent = "Could not capture the photo.";
            return;
        }

        capturedPhotoBlob = blob;
        updateConfirmButton();

        photoPreview.src = URL.createObjectURL(blob);
        photoPreview.style.display = "block";
        photoText.textContent = "Photo captured successfully.";

        stopCamera();
        captureButton.hidden = true;
        openCameraButton.hidden = false;
    }, "image/jpeg", 0.85);
});

/* Escolher fotografia do computador */
photoInput.addEventListener("change", function () {
    const file = photoInput.files[0];

    if (!file) {
        return;
    }

    if (!file.type.startsWith("image/")) {
        proofError.textContent = "Please select a valid image.";
        photoInput.value = "";
        return;
    }

    capturedPhotoBlob = file;
    updateConfirmButton();

    photoPreview.src = URL.createObjectURL(file);
    photoPreview.style.display = "block";
    photoText.textContent = file.name;
    proofError.textContent = "";

    stopCamera();
    cameraPreview.hidden = true;
    captureButton.hidden = true;
    openCameraButton.hidden = false;
});

/* Desligar câmara */
function stopCamera() {
    if (cameraStream) {
        cameraStream.getTracks().forEach(function (track) {
            track.stop();
        });
        cameraStream = null;
    }

    cameraPreview.srcObject = null;
    cameraPreview.hidden = true;
}

/* Verificar se o canvas de assinatura está em branco */
function signatureIsEmpty() {
    const emptyCanvas = document.createElement("canvas");
    emptyCanvas.width = signatureCanvas.width;
    emptyCanvas.height = signatureCanvas.height;

    return signatureCanvas.toDataURL() === emptyCanvas.toDataURL();
}

/* Converter canvas de assinatura para Blob PNG */
function getSignatureBlob() {
    return new Promise(function (resolve) {
        signatureCanvas.toBlob(function (blob) {
            resolve(blob);
        }, "image/png");
    });
}

/* Ativar/desativar botão Confirm Delivery */
function updateConfirmButton() {
    if (!activeOrder) {
        confirmButton.disabled = true;
        return;
    }

    if (proofType === "signature") {
        confirmButton.disabled = signatureIsEmpty();
    } else {
        confirmButton.disabled = !capturedPhotoBlob;
    }
}

signatureCanvas.addEventListener("mouseup", updateConfirmButton);
signatureCanvas.addEventListener("mouseleave", updateConfirmButton);
signatureCanvas.addEventListener("touchend", updateConfirmButton);

clearSignatureButton.addEventListener("click", function () {
    confirmButton.disabled = true;
});

/* Submeter POD real para a base de dados (POST api/pod.php) */
confirmButton.addEventListener("click", async function () {
    if (!activeOrder) {
        return;
    }

    proofError.textContent = "";
    let proofBlob = null;
    let fileName = "";

    if (proofType === "signature") {
        if (signatureIsEmpty()) {
            proofError.textContent = "Please provide a signature before confirming the delivery.";
            return;
        }
        proofBlob = await getSignatureBlob();
        fileName = "signature_" + activeOrder.order_id + ".png";
    } else {
        if (!capturedPhotoBlob) {
            proofError.textContent = "Please take or choose a photo before confirming the delivery.";
            return;
        }
        proofBlob = capturedPhotoBlob;
        fileName = capturedPhotoBlob.name || ("photo_" + activeOrder.order_id + ".jpg");
    }

    if (!proofBlob) {
        proofError.textContent = "Could not prepare the proof image.";
        return;
    }

    const formData = new FormData();
    formData.append("order_id", String(activeOrder.order_id));
    formData.append("pod_type", proofType);
    formData.append("proof_file", proofBlob, fileName);

    confirmButton.disabled = true;

    try {
        const response = await fetch("api/pod.php", {
            method: "POST",
            credentials: "same-origin",
            body: formData
        });

        const payload = await response.json();

        if (!response.ok || !payload.ok) {
            proofError.textContent = payload.error || "Could not save Proof of Delivery.";
            updateConfirmButton();
            return;
        }

        stopCamera();

        alert("Order #" + activeOrder.order_id + " completed successfully.");

        // More orders left on the route: back to Active Route (its progress
        // shows the new count). Last order: the route is done.
        window.location.href = payload.data.route_completed
            ? "courier-completed-orders.html"
            : "courier-active-route.html";

    } catch (error) {
        console.error(error);
        proofError.textContent = "Network error while saving Proof of Delivery.";
        updateConfirmButton();
    }
});

/* Voltar à rota ativa */
function returnToActiveRoute() {
    stopCamera();

    const suffix = activeOrder ? "?order=" + encodeURIComponent(activeOrder.order_id) : "";
    window.location.href = "courier-active-route.html" + suffix;
}

cancelButton.addEventListener("click", returnToActiveRoute);

if (closeButton) {
    closeButton.addEventListener("click", returnToActiveRoute);
}

window.addEventListener("beforeunload", function () {
    stopCamera();
});

/* Arrancar ao abrir a página */
document.addEventListener("DOMContentLoaded", loadActiveOrderForPod);
