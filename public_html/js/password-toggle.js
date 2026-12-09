
/* ==========================================
   CMS - PASSWORD VISIBILITY
========================================== */

document.addEventListener("DOMContentLoaded", () => {

    const passwordFields = [
        "password",
        "reg-password",
        "reg-confirm"
    ];

    passwordFields.forEach(id => {

        const input = document.getElementById(id);

        if (!input) return;

        const wrapper = document.createElement("div");

        wrapper.className = "password-wrapper";

        input.parentNode.insertBefore(wrapper, input);

        wrapper.appendChild(input);

        const toggle = document.createElement("button");

        toggle.type = "button";
        toggle.className = "password-toggle";
        toggle.textContent = "Show";

        toggle.setAttribute("aria-controls", id);
        toggle.setAttribute("aria-label", "Show password");

        toggle.addEventListener("click", () => {

            const visible = input.type === "password";

            input.type = visible ? "text" : "password";

            toggle.textContent = visible ? "Hide" : "Show";

            toggle.setAttribute(
                "aria-label",
                visible ? "Hide password" : "Show password"
            );
        });

        wrapper.appendChild(toggle);

        // Preserve the existing registration validation messages

        if (
            id.startsWith("reg-") &&
            !document.getElementById(id + "-error")
        ) {

            const error = document.createElement("small");

            error.id = id + "-error";
            error.className = "register-field-error";

            wrapper.insertAdjacentElement("afterend", error);
        }
    });
});
/* 
 * Click nbfs://nbhost/SystemFileSystem/Templates/Licenses/license-default.txt to change this license
 * Click nbfs://nbhost/SystemFileSystem/Templates/ClientSide/javascript.js to edit this template
 */


