/* CREATE NEW PRODUCT - VALIDATION AND API */

/* Fluxo categorias: new-product.js -> GET api/categories.php -> CategoryDAO.php -> Database.php -> Base de dados cms */
/* Fluxo produto: new-product.js -> POST api/products.php -> ProductService.php -> ProductDAO.php -> Database.php -> Base de dados cms */


// Load categories from the database
async function loadCategories() {

    const category = document.getElementById("product-category");
    const message = document.getElementById("product-message");

    category.disabled = true;

    try {

        const response = await fetch("api/categories.php", {
            method: "GET",
            credentials: "same-origin"
        });

        const result = await response.json();

        // API returned an error
        if (!response.ok || !result.ok) {
            throw new Error(
                result.error || "Could not load product categories."
            );
        }

        // Remove previous options
        category.replaceChildren();

        // Default option
        const defaultOption = document.createElement("option");

        defaultOption.value = "";
        defaultOption.textContent = "Select category";

        category.appendChild(defaultOption);

        // Add categories received from the database
        result.data.forEach(function(categoryData) {

            const option = document.createElement("option");

            option.value = categoryData.category_id;
            option.textContent = categoryData.name;

            category.appendChild(option);
        });

        category.disabled = false;

    } catch (error) {

        console.error("Could not load product categories.", error);

        message.textContent = "Could not load product categories.";
        message.style.display = "block";
    }
}


// Load categories when the page opens
loadCategories();


document.getElementById("product-form").addEventListener("submit", async function(event) {

    event.preventDefault();

    let valid = true;

    // Get form fields
    let name = document.getElementById("product-name");
    let description = document.getElementById("product-description");
    let category = document.getElementById("product-category");
    let weight = document.getElementById("product-weight");
    let volume = document.getElementById("product-volume");

    let fields = [name, description, category, weight, volume];

    // Clear previous errors
    fields.forEach(function(field) {

        let error = document.getElementById(field.id + "-error");

        if (!error) {
            error = document.createElement("small");
            error.id = field.id + "-error";
            field.insertAdjacentElement("afterend", error);
        }

        error.classList.add("product-field-error");
        error.textContent = "";

        field.classList.remove("product-invalid");
    });

    let message = document.getElementById("product-message");
    message.style.display = "none";
    message.textContent = "";

    // Function to show errors
    function showError(field, text) {

        document.getElementById(field.id + "-error").textContent = text;

        field.classList.add("product-invalid");

        valid = false;
    }

    // Product Name
    if (name.value.trim() === "") {
        showError(name, "Product name is required.");
    }

    // Product Description
    if (description.value.trim() === "") {
        showError(description, "Product description is required.");
    }

    // Product Category
    if (category.value === "") {
        showError(category, "Product category is required.");
    }

    // Weight
    if (weight.value.trim() === "") {
        showError(weight, "Weight is required.");
    } else if (!Number.isFinite(Number(weight.value)) ||
               Number(weight.value) <= 0) {
        showError(weight, "Weight must be greater than zero.");
    }

    // Volume
    if (volume.value.trim() === "") {
        showError(volume, "Volume is required.");
    } else if (!Number.isFinite(Number(volume.value)) ||
               Number(volume.value) <= 0) {
        showError(volume, "Volume must be greater than zero.");
    }

    // Stop if there are errors
    if (!valid) {
        return;
    }

    // Data sent to the products API
    let product = {
        category_id: Number(category.value),
        name: name.value.trim(),
        description: description.value.trim(),
        weight_kg: Number(weight.value),
        volume_m3: Number(volume.value)
    };

    try {

        // Send the new product to the backend
        const response = await fetch("api/products.php", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            credentials: "same-origin",
            body: JSON.stringify(product)
        });

        const result = await response.json();

        // API returned an error
        if (!response.ok || !result.ok) {
            message.textContent = result.error || "Could not register product.";
            message.style.display = "block";
            return;
        }

        // Success message
        message.textContent = "Product registered successfully!";
        message.style.display = "block";

        // Clear form
        document.getElementById("product-form").reset();

    } catch (error) {

        // Error communicating with the server
        message.textContent = "Could not connect to the server.";
        message.style.display = "block";
    }

});