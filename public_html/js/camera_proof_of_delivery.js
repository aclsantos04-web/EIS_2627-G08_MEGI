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

/* Outros botões */
const confirmButton = document.getElementById("confirmDelivery");
const cancelButton = document.getElementById("cancelProof");
const closeButton = document.getElementById("closeProof");
const proofError = document.getElementById("proofError");

/* Tipo de prova selecionado */
let proofType = "signature";

/* Câmara ativa */
let cameraStream = null;

/* Fotografia capturada ou escolhida */
let capturedPhoto = null;


/* =====================================================
   WHICH ORDER IS BEING DELIVERED
   The courier's route comes from the server (fleet-api.js).
   The order comes from the link (?route=9&order=9, sent by
   Active Route) or, if the page was opened from the menu,
   it is the next order of the route not delivered yet.
   ===================================================== */
const urlParams = new URLSearchParams(window.location.search);
const proofContainer = document.querySelector(".proof-container");
const noDelivery = document.getElementById("noDelivery");

let activeRoute = null;      // the courier's route
let stop = null;             // the order being delivered
let orderId = "";

function showNoDelivery(icon, title, text, button) {
    proofContainer.hidden = true;
    noDelivery.replaceChildren();
    noDelivery.hidden = false;
    noDelivery.className = "card";
    noDelivery.append(createEmptyState(icon, title, text, button));   // validation.js
}

async function loadDelivery() {
    try {
        activeRoute = await fetchActiveRoute();               // fleet-api.js
    } catch (error) {
        showNoDelivery("ti-alert-triangle", "Could not load your route", error.message,
            { text: "Go to Active Route", href: "courier-active-route.html" });
        return;
    }

    /* No route */
    if (activeRoute === null) {
        showNoDelivery("ti-route-off", "No active order",
            "Accept an order on Available Orders to see its route, choose a vehicle and start the delivery.",
            { text: "See available orders", href: "courier-available-orders.html" });
        return;
    }

    /* The route exists but has not started (vehicle not chosen / not started) */
    if (activeRoute.status !== "in_progress") {
        showNoDelivery("ti-player-play", "Delivery not started",
            "Choose a vehicle and start the delivery on Active Route before registering Proof of Delivery.",
            { text: "Go to Active Route", href: "courier-active-route.html" });
        return;
    }

    /* The order from the link, or the next one still to deliver */
    const wanted = Number(urlParams.get("order"));
    stop = activeRoute.stops.find(function (s) {
        return wanted ? s.order_id === wanted : (!s.delivered_at && s.order_status === "in_progress");
    }) || null;

    if (stop === null || stop.delivered_at || stop.order_status !== "in_progress") {
        window.location.href = "courier-active-route.html";
        return;
    }

    orderId = String(stop.order_id);
    fillSummary();
}

/* Order summary at the top of the page */
function fillSummary() {
    document.getElementById("podOrderNumber").textContent = "#" + stop.order_id;
    document.getElementById("podStatus").textContent = "In Progress";
    document.getElementById("podRoute").textContent = stop.origin_address + " → " + stop.dest_address;
    document.getElementById("podPackages").textContent = stop.volume_m3 + " m³";
    document.getElementById("podWeight").textContent = stop.weight_kg + " kg";
    document.getElementById("podClient").textContent = stop.client_name;
    document.getElementById("podVehicle").textContent = activeRoute.vehicle
        ? activeRoute.vehicle.type_name + " - " + activeRoute.vehicle.license_plate
        : "Not assigned";

    const podProducts = document.getElementById("podProducts");
    podProducts.replaceChildren();
    stop.products.forEach(function (product) {
        const item = document.createElement("li");
        item.textContent = product;                           // e.g. "Laptop × 1"
        podProducts.appendChild(item);
    });
}

loadDelivery();


/* Mostrar assinatura */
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


/* Mostrar fotografia */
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


/* Abrir a câmara */
openCameraButton.addEventListener("click", async function () {
    try {
        cameraStream = await navigator.mediaDevices.getUserMedia({
            video: {
                facingMode: "environment"
            },
            audio: false
        });

        cameraPreview.srcObject = cameraStream;
        cameraPreview.hidden = false;

        captureButton.hidden = false;
        openCameraButton.hidden = true;

        photoPreview.style.display = "none";

        photoText.textContent =
            "Position the camera and capture the delivery photo.";

        proofError.textContent = "";

    } catch (error) {
        console.error(error);

        proofError.textContent =
            "Camera access is not available or permission was denied.";
    }
});


/* Tirar fotografia */
captureButton.addEventListener("click", function () {
    if (!cameraStream) {
        return;
    }

    photoCanvas.width = cameraPreview.videoWidth;
    photoCanvas.height = cameraPreview.videoHeight;

    const context = photoCanvas.getContext("2d");

    context.drawImage(
        cameraPreview,
        0,
        0,
        photoCanvas.width,
        photoCanvas.height
    );

    capturedPhoto = photoCanvas.toDataURL("image/jpeg", 0.8);
    updateConfirmButton();

    photoPreview.src = capturedPhoto;
    photoPreview.style.display = "block";

    photoText.textContent = "Photo captured successfully.";

    stopCamera();

    captureButton.hidden = true;
    openCameraButton.hidden = false;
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

    const reader = new FileReader();

    reader.addEventListener("load", function () {
        capturedPhoto = reader.result;
        updateConfirmButton();

        photoPreview.src = capturedPhoto;
        photoPreview.style.display = "block";

        photoText.textContent = file.name;
        proofError.textContent = "";

        stopCamera();

        cameraPreview.hidden = true;
        captureButton.hidden = true;
        openCameraButton.hidden = false;
    });

    reader.readAsDataURL(file);
});


/* Desligar a câmara */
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


/* Verificar se existe assinatura */
function signatureIsEmpty() {
    const emptyCanvas = document.createElement("canvas");

    emptyCanvas.width = signatureCanvas.width;
    emptyCanvas.height = signatureCanvas.height;

    return signatureCanvas.toDataURL() === emptyCanvas.toDataURL();
}


/* Ativar confirmação quando existe uma prova válida */
function updateConfirmButton() {
    if (proofType === "signature") {
        confirmButton.disabled = signatureIsEmpty();
    } else {
        confirmButton.disabled = !capturedPhoto;
    }
}


/* Atualizar botão depois de desenhar a assinatura */
signatureCanvas.addEventListener("mouseup", updateConfirmButton);
signatureCanvas.addEventListener("mouseleave", updateConfirmButton);
signatureCanvas.addEventListener("touchend", updateConfirmButton);


/* Desativar confirmação depois de limpar a assinatura */
clearSignatureButton.addEventListener("click", function () {
    confirmButton.disabled = true;
});


/* The proof as an image file for the server:
   signature -> PNG from the canvas, photo -> the captured / chosen image */
function getProofImage() {
    if (proofType === "signature") {
        return new Promise(function (resolve) {
            signatureCanvas.toBlob(resolve, "image/png");
        });
    }
    return fetch(capturedPhoto).then(function (response) {    // data URL -> Blob
        return response.blob();
    });
}


/* Confirmar entrega: send the proof, the server completes the order */
confirmButton.addEventListener("click", async function () {
    proofError.textContent = "";

    if (stop === null) {
        return;
    }

    if (proofType === "signature" && signatureIsEmpty()) {
        proofError.textContent = "Please provide a signature before confirming the delivery.";
        return;
    }

    if (proofType === "photo" && !capturedPhoto) {
        proofError.textContent = "Please take or choose a photo before confirming the delivery.";
        return;
    }

    confirmButton.disabled = true;

    try {
        const image = await getProofImage();
        const result = await deliverRouteOrder(              // fleet-api.js
            activeRoute.route_id, stop.order_id, proofType, image);

        stopCamera();

        if (result.route_completed) {
            alert("Order #" + orderId + " delivered. Your route is complete.");
            window.location.href = "courier-completed-orders.html";
        } else {
            alert("Order #" + orderId + " delivered. Continue with the next order on your route.");
            window.location.href = "courier-active-route.html";
        }

    } catch (error) {
        proofError.textContent = error.message;
        confirmButton.disabled = false;
    }
});


/* Voltar à rota ativa */
function returnToActiveRoute() {
    stopCamera();

    window.location.href = "courier-active-route.html";
}


/* Cancelar */
cancelButton.addEventListener("click", returnToActiveRoute);


/* Fechar no X */
if (closeButton) {
    closeButton.addEventListener("click", returnToActiveRoute);
}


/* Desligar a câmara se a página for fechada */
window.addEventListener("beforeunload", function () {
    stopCamera();
});