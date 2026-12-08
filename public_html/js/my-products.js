
/* MY PRODUCTS - LOAD PRODUCTS FROM API */

(async function () {
    "use strict";

    const tableBody =
        document.getElementById("products-table-body");

    const tableContainer =
        document.querySelector(".products-table-container");

    const noProducts =
        document.getElementById("no-products");

    const details =
        document.getElementById("product-details");

    try {

        // Get the authenticated client's products from the backend
        const response = await fetch("api/products.php", {
            method: "GET",
            credentials: "same-origin"
        });

        const result = await response.json();

        // API returned an error
        if (!response.ok || !result.ok) {
            throw new Error(
                result.error || "Could not load products."
            );
        }

        const products = result.data;

        // Client has no registered products
        if (products.length === 0) {
            tableContainer.hidden = true;
            noProducts.hidden = false;
            return;
        }

        tableBody.replaceChildren();

        // Show the table
        tableContainer.hidden = false;
        noProducts.hidden = true;

        // Create a table row for each product
        products.forEach(function (product) {

            const row = document.createElement("tr");

            const values = [
                product.name,
                product.category_name,
                product.description,
                product.weight_kg + " kg",
                product.volume_m3 + " m³"
            ];

            values.forEach(function (value) {

                const cell = document.createElement("td");

                cell.textContent = value;

                row.appendChild(cell);
            });

            // Actions column
            const actionCell = document.createElement("td");

            const button = document.createElement("button");

            button.type = "button";
            button.className = "btn btn-primary btn-small";
            button.textContent = "View";

            // Show details when View is clicked
            button.addEventListener("click", function () {

                document.getElementById("detail-name").textContent =
                    product.name;

                document.getElementById("detail-category").textContent =
                    product.category_name;

                document.getElementById("detail-description").textContent =
                    product.description;

                document.getElementById("detail-weight").textContent =
                    product.weight_kg + " kg";

                document.getElementById("detail-volume").textContent =
                    product.volume_m3 + " m³";

                details.hidden = false;

                details.scrollIntoView({
                    behavior: "smooth",
                    block: "nearest"
                });
            });

            actionCell.appendChild(button);
            row.appendChild(actionCell);

            tableBody.appendChild(row);
        });

    } catch (error) {

        console.error("Could not load products.", error);

        tableContainer.hidden = true;
        noProducts.hidden = false;
    }

    // Close product details
    document.getElementById("close-details")
        .addEventListener("click", function () {

            details.hidden = true;

        });

})();