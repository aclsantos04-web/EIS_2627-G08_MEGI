const usersTable = document.getElementById("usersTable");
const userSearch = document.getElementById("userSearch");
const typeFilter = document.getElementById("typeFilter");

const userDialog = document.getElementById("userDialog");
const userDialogForm = document.getElementById("userDialogForm");
const userDialogTitle = document.getElementById("userDialogTitle");
const userDialogAvatar = document.getElementById("userDialogAvatar");
const userDialogNameTitle = document.getElementById("userDialogNameTitle");
const userDialogRole = document.getElementById("userDialogRole");
const userDialogName = document.getElementById("userDialogName");
const userDialogEmail = document.getElementById("userDialogEmail");
const userDialogUsername = document.getElementById("userDialogUsername");
const userDialogType = document.getElementById("userDialogType");
const userDialogDate = document.getElementById("userDialogDate");
const userDialogSave = document.getElementById("userDialogSave");
const closeUserDialog = document.getElementById("closeUserDialog");
const closeUserDialogButton = document.getElementById("closeUserDialogButton");
const userNameError = document.getElementById("userDialogName-error");
const userEmailError = document.getElementById("userDialogEmail-error");


let selectedUser = null;


/* Approved users, with their latest details.
   getAllAccounts() (accounts.js) already includes every change made
   on a Profile page or here, because both save to the same place. */

let adminUsers = [];

function getUsers() {
    return adminUsers;
}

// Retrieves registered users from the backend
async function loadUsers() {

    try {

        const response = await fetch("api/users.php", {
            credentials: "same-origin",
            cache: "no-store"
        });

        const result = await response.json();

        if (!response.ok || !result.ok) {
            throw new Error(
                result.error || "Unable to load users."
            );
        }

        adminUsers = result.data.map(function (user) {
            return {
                ...user,
                registered: user.created_at.slice(0, 10)
            };
        });

        renderUsers();

    } catch (error) {

        usersTable.replaceChildren();

        const row = document.createElement("tr");
        const cell = document.createElement("td");

        cell.colSpan = 5;
        cell.textContent = error.message;

        row.appendChild(cell);
        usersTable.appendChild(row);
    }
}



/* Obter iniciais do nome */
function getInitials(name) {
    const parts = name.trim().split(" ");

    return (
        parts[0].charAt(0) +
        parts[parts.length - 1].charAt(0)
    ).toUpperCase();
}


/* Criar botão de ação */
function createActionButton(text, className, action) {
    const button = document.createElement("button");

    button.type = "button";
    button.className = className;
    button.textContent = text;

    button.addEventListener("click", action);

    return button;
}


/* Limpar erros do modal */
function clearDialogErrors() {
    userDialogName.classList.remove("invalid");
    userDialogEmail.classList.remove("invalid");

    userNameError.textContent = "";
    userEmailError.textContent = "";
}


/* Abrir modal em modo View ou Edit */
function openUserDialog(account, editMode) {
    selectedUser = account;

    clearDialogErrors();

    userDialogTitle.textContent =
        editMode ? "Edit User" : "User Details";

    userDialogAvatar.textContent =
        getInitials(account.name);

    userDialogNameTitle.textContent =
        account.name;

    userDialogRole.textContent =
        ROLE_NAMES[account.role];

    userDialogName.value =
        account.name;

    userDialogEmail.value =
        account.email;

    userDialogUsername.textContent =
        account.username || "—";

    userDialogType.textContent =
        ROLE_NAMES[account.role];

    userDialogDate.textContent =
        formatDateText(account.registered);

    userDialogName.readOnly =
        !editMode;

    userDialogEmail.readOnly =
        !editMode;

    userDialogSave.hidden =
        !editMode;

    userDialog.showModal();
}


/* Ver informação do utilizador */
function viewUser(account) {
    openUserDialog(account, false);
}


/* Editar informação do utilizador */
function editUser(account) {
    openUserDialog(account, true);
}


/* Guardar edição feita no modal */

/* ---------- Save user changes ---------- */

let userSaveInProgress = false;

userDialogForm.addEventListener("submit", async function (event) {

    event.preventDefault();

    if (!selectedUser ||
        userDialogSave.hidden ||
        userSaveInProgress) {
        return;
    }

    clearDialogErrors();

    const account = selectedUser;
    const name = userDialogName.value.trim();
    const email = userDialogEmail.value.trim();

    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    let isValid = true;

    if (name.length < 2 || name.length > 120) {

        userDialogName.classList.add("invalid");
        userNameError.textContent =
            "Please enter a valid full name.";

        isValid = false;
    }

    if (!emailPattern.test(email) || email.length > 120) {

        userDialogEmail.classList.add("invalid");
        userEmailError.textContent =
            "Please enter a valid email address.";

        isValid = false;
    }

    if (!isValid) {
        userDialogForm.querySelector(".invalid").focus();
        return;
    }

    userSaveInProgress = true;
    userDialogSave.disabled = true;

    try {

        const response = await fetch("api/users.php", {
            method: "PUT",
            credentials: "same-origin",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                user_id: account.user_id,
                name: name,
                email: email
            })
        });

        const result = await response.json();

        if (response.status === 409) {

            if (selectedUser === account) {
                userDialogEmail.classList.add("invalid");
                userEmailError.textContent = result.error;
            } else {
                alert(result.error);
            }

            return;
        }

        if (!response.ok || !result.ok) {
            throw new Error(
                result.error || "Unable to update user."
            );
        }

        if (selectedUser === account) {
            userDialog.close();
        }

        // Refresh the topbar if the admin edited their own account
        const currentUser = getSessionAccount();

        if (currentUser &&
            Number(currentUser.user_id) === Number(account.user_id)) {

            window.location.reload();
            return;
        }

        await loadUsers();

    } catch (error) {

        alert(error.message);

    } finally {

        userSaveInProgress = false;
        userDialogSave.disabled = false;
    }
});


/* Fechar modal */
closeUserDialog.addEventListener(
    "click",
    function () {
        userDialog.close();
    }
);

closeUserDialogButton.addEventListener(
    "click",
    function () {
        userDialog.close();
    }
);

userDialog.addEventListener(
    "close",
    function () {
        selectedUser = null;
        clearDialogErrors();
    }
);


/* Criar linha da tabela */
function createUserRow(account) {
    const row = document.createElement("tr");

    row.dataset.type = account.role;


    /* Name */
    const nameCell = document.createElement("td");

    const userCell = document.createElement("div");
    userCell.className = "user-cell";

    const avatar = document.createElement("div");
    avatar.className = "user-avatar";
    avatar.textContent = getInitials(account.name);

    const name = document.createElement("strong");
    name.textContent = account.name;

    userCell.append(avatar, name);
    nameCell.appendChild(userCell);


    /* Email */
    const emailCell = document.createElement("td");
    emailCell.textContent = account.email;


    /* Registration Date */
    const dateCell = document.createElement("td");
    dateCell.textContent =
        formatDateText(account.registered);


    /* Type */
    const roleCell = document.createElement("td");

    const roleBadge = document.createElement("span");

    roleBadge.className =
        "badge badge-info";

    roleBadge.textContent =
        ROLE_NAMES[account.role];

    roleCell.appendChild(roleBadge);


    /* Actions */
    const actionsCell =
        document.createElement("td");

    const actions =
        document.createElement("div");

    actions.className =
        "user-actions";


    const viewButton =
        createActionButton(
            "View",
            "btn btn-secondary btn-sm",
            function () {
                viewUser(account);
            }
        );


    const editButton =
        createActionButton(
            "Edit",
            "btn btn-primary btn-sm",
            function () {
                editUser(account);
            }
        );


    actions.append(
        viewButton,
        editButton
    );

    actionsCell.appendChild(actions);


    row.append(
        nameCell,
        emailCell,
        dateCell,
        roleCell,
        actionsCell
    );

    return row;
}


/* Mostrar utilizadores */
function renderUsers() {
    const search =
        userSearch.value
            .trim()
            .toLowerCase();

    const selectedType =
        typeFilter.value;

    const accounts =
        getUsers().filter(
            function (account) {

                const matchesSearch =
                    account.name
                        .toLowerCase()
                        .includes(search) ||

                    account.email
                        .toLowerCase()
                        .includes(search);

                const matchesType =
                    selectedType === "all" ||
                    account.role === selectedType;

                return (
                    matchesSearch &&
                    matchesType
                );
            }
        );


    usersTable.replaceChildren();


    accounts.forEach(
        function (account) {

            usersTable.appendChild(
                createUserRow(account)
            );

        }
    );


    if (accounts.length === 0) {

        const row =
            document.createElement("tr");

        const cell =
            document.createElement("td");

        cell.colSpan = 5;
        cell.className = "text-muted";
        cell.textContent =
            "No users found.";

        row.appendChild(cell);

        usersTable.appendChild(row);
    }
}


/* Pesquisa e filtro */
userSearch.addEventListener(
    "input",
    renderUsers
);

typeFilter.addEventListener(
    "change",
    renderUsers
);


/* ---------- Load registered users ---------- */
loadUsers();