
/* =========================================================
   login.js - LOGIN FORM
   Authenticates users through the backend API.
   ========================================================= */

const loginForm = document.getElementById("login-form");
const usernameInput = document.getElementById("username");
const passwordInput = document.getElementById("password");
const usernameError = document.getElementById("username-error");
const passwordError = document.getElementById("password-error");
const loginMessage = document.getElementById("login-message");
const loginButton = loginForm.querySelector("button[type='submit']");

/* ---------- Role navigation ---------- */

const LOGIN_ROLE_HOME = {
    client: "my-orders.html",
    courier: "courier-available-orders.html",
    staff: "staff_courier_approvals.html",
    admin: "admin_dashboard.html"
};

/* ---------- Validation helpers ---------- */

function showFieldError(input, errorElement, text) {
    errorElement.textContent = text;
    input.classList.add("input-error");
}

function clearLoginErrors() {
    usernameError.textContent = "";
    passwordError.textContent = "";

    usernameInput.classList.remove("input-error");
    passwordInput.classList.remove("input-error");

    loginMessage.textContent = "";
    loginMessage.style.display = "none";
}

function showLoginMessage(text) {
    loginMessage.textContent = text;
    loginMessage.style.display = "block";
}

/* Clear errors when the user starts typing */

[usernameInput, passwordInput].forEach(function (input) {
    input.addEventListener("input", clearLoginErrors);
});

/* ---------- Demo account selection ---------- */


/* ---------- Demo account selection ---------- */

document.querySelectorAll(".demo-card[data-username]")
    .forEach(function (card) {

        card.addEventListener("click", function (event) {

            event.preventDefault();

            if (loginButton.disabled) {
                return;
            }

            clearLoginErrors();

            usernameInput.value = card.dataset.username;
            passwordInput.value = "demo123";

            loginForm.requestSubmit();
        });
    });

/* ---------- Coming back from Register ---------- */

const sentUsername = new URLSearchParams(
    window.location.search
).get("user");

if (sentUsername) {
    usernameInput.value = sentUsername;
    passwordInput.focus();
}

/* ---------- Login form submission ---------- */

loginForm.addEventListener("submit", async function (event) {

    event.preventDefault();

    if (loginButton.disabled) {
        return;
    }

    clearLoginErrors();

    let valid = true;

    /* Validate required fields */

    if (usernameInput.value.trim() === "") {

        showFieldError(
            usernameInput,
            usernameError,
            "Email or username is required."
        );

        valid = false;
    }

    if (passwordInput.value.trim() === "") {

        showFieldError(
            passwordInput,
            passwordError,
            "Password is required."
        );

        valid = false;
    }

    if (!valid) {
        return;
    }

    /* Disable the button during authentication */

    const originalText = loginButton.textContent;

    loginButton.disabled = true;
    loginButton.textContent = "Logging in...";

    try {

        /* Send credentials to the backend */

        const response = await fetch("api/login.php", {

            method: "POST",

            credentials: "same-origin",

            headers: {
                "Content-Type": "application/json"
            },

            body: JSON.stringify({
                identifier: usernameInput.value.trim(),
                password: passwordInput.value
            })
        });

        const result = await response.json();

        /* Handle authentication errors */

        if (!response.ok || !result.ok) {

            showLoginMessage(
                result.error || "Unable to log in."
            );

            return;
        }

        /* Retrieve the authenticated user */

        const user = result.data;

        if (!user || !Object.hasOwn(LOGIN_ROLE_HOME, user.role)) {

            showLoginMessage("Invalid account role.");

            return;
        }

        /* Remove the old Sprint 1 simulated session */

        try {
            localStorage.removeItem("cmsSession");
        } catch (error) {
            // Local storage may be unavailable.
        }

        /* Redirect to the authenticated user's area */

        window.location.href = LOGIN_ROLE_HOME[user.role];

    } catch (error) {

        showLoginMessage(
            "Unable to connect to the server. Please try again."
        );

    } finally {

        loginButton.disabled = false;
        loginButton.textContent = originalText;
    }
});
