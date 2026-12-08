
/* MY PRODUCTS - LOAD AND DELETE PRODUCTS FROM API */
/* Fluxo: my-products.js -> GET/DELETE api/products.php -> ProductService.php 
 * -> ProductDAO.php -> Database.php -> Base de dados cms */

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

            // View button
            const viewButton = document.createElement("button");

            viewButton.type = "button";
            viewButton.className = "btn btn-primary btn-small";
            viewButton.textContent = "View";

            // Show details when View is clicked
            viewButton.addEventListener("click", function () {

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

            // Delete button
            const deleteButton = document.createElement("button");

            deleteButton.type = "button";
            deleteButton.className = "btn btn-small";
            deleteButton.textContent = "Delete";

            // Delete product when Delete is clicked
            deleteButton.addEventListener("click", async function () {

                const confirmed = confirm(
                    "Are you sure you want to delete this product?"
                );

                if (!confirmed) {
                    return;
                }

                try {

                    const deleteResponse = await fetch("api/products.php", {
                        method: "DELETE",
                        headers: {
                            "Content-Type": "application/json"
                        },
                        credentials: "same-origin",
                        body: JSON.stringify({
                            product_id: product.product_id
                        })
                    });

                    const deleteResult = await deleteResponse.json();

                    // API returned an error
                    if (!deleteResponse.ok || !deleteResult.ok) {
                        alert(
                            deleteResult.error ||
                            "Could not delete product."
                        );
                        return;
                    }

                    // Remove product from table
                    row.remove();

                    // Hide details if they were open
                    details.hidden = true;

                    // If there are no products left, show empty state
                    if (tableBody.children.length === 0) {
                        tableContainer.hidden = true;
                        noProducts.hidden = false;
                    }

                } catch (error) {

                    console.error("Could not delete product.", error);

                    alert("Could not connect to the server.");
                }

            });

            actionCell.appendChild(viewButton);
            actionCell.appendChild(deleteButton);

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