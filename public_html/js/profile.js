
/* =========================================================
   profile.js - SHARED USER PROFILE
   Connects the four profile pages to the backend API.
   ========================================================= */

(function () {

    const profileForm = document.getElementById("profileForm");
    const profileUser = getSessionAccount();

    if (!profileForm || !profileUser) {
        return;
    }

    const field = id => document.getElementById(id);

    const photoInput = field("photoInput");
    const removePhotoButton = field("removePhotoButton");
    const saveButton = profileForm.querySelector(
        "button[type='submit']"
    );

    /* ---------- Profile information ---------- */

    function fillProfile(user) {

        field("username").value = user.username;
        field("fullName").value = user.name;
        field("email").value = user.email;
        field("phone").value = user.phone || "";
        field("nif").value = user.nif || "";
        field("profileName").textContent = user.name;

        const memberText = document.querySelector(
            ".profile-header .text-muted"
        );

        if (memberText && user.created_at) {

            const date = user.created_at
                .substring(0, 10)
                .split("-")
                .reverse()
                .join("/");

            memberText.textContent =
                memberText.textContent.replace(
                    /Member since [0-9/]+/,
                    "Member since " + date
                );
        }
    }

    /* ---------- Form validation ---------- */

    function validateProfileForm() {

        clearAllErrors(profileForm);

        let valid = true;

        function invalidate(id, message) {
            showError(id, message);
            valid = false;
        }

        const name = field("fullName").value.trim();
        const email = field("email").value.trim();
        const phone = field("phone").value.trim();
        const nif = field("nif").value.trim();

        const current = field("currentPassword").value;
        const password = field("newPassword").value;
        const confirm = field("confirmPassword").value;

        if (name.length < 2 || name.length > 120) {
            invalidate("fullName",
                "Please enter a valid full name.");
        }

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
            || email.length > 120) {

            invalidate("email",
                "Please enter a valid email address.");
        }

        if (!/^[29][0-9]{8}$/.test(phone)) {
            invalidate("phone",
                "Phone must have 9 digits and start with 2 or 9.");
        }

        if (!/^[1-9][0-9]{8}$/.test(nif)) {
            invalidate("nif",
                "Please enter a valid Portuguese NIF.");
        }

        // Password change is optional.
        if (current || password || confirm) {

            if (!current) {
                invalidate("currentPassword",
                    "Enter your current password.");
            }

            if (password.length < 8 ||
                new TextEncoder().encode(password).length > 72) {

                invalidate("newPassword",
                    "Password must contain at least 8 characters and no more than 72 bytes.");

            } else if (password === current) {

                invalidate("newPassword",
                    "The new password must be different from the current one.");
            }

            if (!confirm || password !== confirm) {
                invalidate("confirmPassword",
                    "Passwords do not match.");
            }
        }

        return valid;
    }

    /* ---------- Backend error messages ---------- */

    function handleProfileError(message) {

        const text = message.toLowerCase();

        if (text.includes("current password")) {
            showError("currentPassword", message);

        } else if (text.includes("passwords do not match")) {
            showError("confirmPassword", message);

        } else if (text.includes("password")) {
            showError("newPassword", message);

        } else if (text.includes("email")) {
            showError("email", message);

        } else if (text.includes("nif")) {
            showError("nif", message);

        } else if (text.includes("phone")) {
            showError("phone", message);

        } else if (text.includes("full name")) {
            showError("fullName", message);

        } else {
            alert(message);
        }
    }

    /* ---------- Save profile ---------- */

    clearErrorsWhileTyping(profileForm);

    profileForm.addEventListener("submit", async function (event) {

        event.preventDefault();

        field("successMessage").hidden = true;

        if (saveButton.disabled || !validateProfileForm()) {
            return;
        }

        const originalText = saveButton.textContent;

        saveButton.disabled = true;
        saveButton.textContent = "Saving...";

        const data = {

            name: field("fullName").value.trim(),
            email: field("email").value.trim(),
            phone: field("phone").value.trim(),
            nif: field("nif").value.trim(),

            current_password: field("currentPassword").value,
            new_password: field("newPassword").value,
            confirm_password: field("confirmPassword").value
        };

        try {

            const response = await fetch("api/profile.php", {

                method: "PUT",

                credentials: "same-origin",

                headers: {
                    "Content-Type": "application/json"
                },

                body: JSON.stringify(data)
            });

            const result = await response.json();

            if (response.status === 401) {
                window.location.replace("login.html");
                return;
            }

            if (!response.ok || !result.ok) {

                handleProfileError(
                    result.error || "Unable to update profile."
                );

                return;
            }

            // Update the current session account.
            Object.assign(profileUser, result.data);

            fillProfile(profileUser);
            refreshAvatars();

            document.querySelectorAll(
                ".topbar-user-text strong, .topbar-account-header strong"
            ).forEach(function (element) {
                element.textContent = profileUser.name;
            });

            showSuccessMessage(
                "successMessage",
                data.new_password
                    ? "Profile and password updated successfully!"
                    : "Profile updated successfully!"
            );

            field("currentPassword").value = "";
            field("newPassword").value = "";
            field("confirmPassword").value = "";

        } catch (error) {

            alert("Unable to connect to the server. Please try again.");

        } finally {

            saveButton.disabled = false;
            saveButton.textContent = originalText;
        }
    });

    /* ---------- Profile avatars ---------- */

    function getInitials(name) {

        const words = name.trim().split(/\s+/);

        const first = words[0].charAt(0);

        const last = words.length > 1
            ? words[words.length - 1].charAt(0)
            : "";

        return (first + last).toUpperCase();
    }

    function showAvatar(avatar, initials, photo) {

        avatar.replaceChildren();

        if (!photo) {

            avatar.textContent = initials;
            avatar.classList.remove("has-photo");

        } else {

            const image = document.createElement("img");

            image.src = photo;
            image.alt = "";

            avatar.append(image);
            avatar.classList.add("has-photo");
        }
    }

    function refreshAvatars() {

        const initials = getInitials(profileUser.name);
        const photo = profileUser.profile_photo || null;

        showAvatar(
            field("profileInitials"),
            initials,
            photo
        );

        document.querySelectorAll(".topbar-avatar")
            .forEach(function (avatar) {
                showAvatar(avatar, initials, photo);
            });

        removePhotoButton.hidden = !photo;
    }

    /* ---------- Profile photo ---------- */

    let photoRequestInProgress = false;

    async function updatePhoto(file = null) {

        if (photoRequestInProgress) {
            return;
        }

        photoRequestInProgress = true;

        try {

            const options = {
                method: file ? "POST" : "DELETE",
                credentials: "same-origin"
            };

            if (file) {

                const formData = new FormData();

                formData.append("photo", file);

                options.body = formData;
            }

            const response = await fetch(
                "api/profile_photo.php",
                options
            );

            const result = await response.json();

            if (response.status === 401) {
                window.location.replace("login.html");
                return;
            }

            if (!response.ok || !result.ok) {

                showError(
                    "photoInput",
                    result.error || "Unable to update photo."
                );

                return;
            }

            profileUser.profile_photo =
                result.data.profile_photo;

            refreshAvatars();

            showSuccessMessage(
                "successMessage",
                file
                    ? "Profile photo updated!"
                    : "Profile photo removed."
            );

        } catch (error) {

            showError(
                "photoInput",
                "Unable to connect to the server."
            );

        } finally {

            photoRequestInProgress = false;
        }
    }

    field("changePhotoButton")
        .addEventListener("click", function () {
            photoInput.click();
        });

    field("choosePhotoLink")
        .addEventListener("click", function () {
            photoInput.click();
        });

    photoInput.addEventListener("change", function () {

        clearError("photoInput");

        const file = photoInput.files[0];

        photoInput.value = "";

        if (!file) {
            return;
        }

        const allowedTypes = [
            "image/jpeg",
            "image/png",
            "image/webp"
        ];

        if (!allowedTypes.includes(file.type)) {

            showError("photoInput",
                "Please choose a JPG, PNG or WEBP image.");

            return;
        }

        if (file.size > 5 * 1024 * 1024) {

            showError("photoInput",
                "The image must be smaller than 5 MB.");

            return;
        }

        updatePhoto(file);
    });

    removePhotoButton.addEventListener("click", function () {

        clearError("photoInput");

        updatePhoto();
    });

    /* ---------- Initialize profile ---------- */

    fillProfile(profileUser);
    refreshAvatars();

})();
