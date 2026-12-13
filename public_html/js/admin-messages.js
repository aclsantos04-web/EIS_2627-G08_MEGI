/* =========================================================
   admin-messages.js — CONTACT MESSAGES (Admin dashboard)
   Lists the messages visitors sent from the Contact page
   (api/contact.php), unread first. "Mark as read" updates
   the database.
   ========================================================= */

(function () {
    "use strict";

    const list = document.getElementById("inboxList");
    const empty = document.getElementById("inboxEmpty");
    const unreadBadge = document.getElementById("inboxUnread");

    const SUBJECT_NAMES = {
        general: "General enquiry",
        delivery: "Delivery support",
        tracking: "Order tracking",
        account: "Account assistance",
        careers: "Careers",
        other: "Other"
    };

    function element(tag, className, text) {
        const node = document.createElement(tag);
        if (className) {
            node.className = className;
        }
        if (text !== undefined) {
            node.textContent = text;
        }
        return node;
    }

    async function request(options) {
        const response = await fetch("api/contact.php", Object.assign({
            credentials: "same-origin",
            cache: "no-store"
        }, options || {}));
        const result = await response.json();

        if (!response.ok || !result.ok) {
            throw new Error(result.error || "Could not load the messages.");
        }
        return result.data;
    }

    async function load() {
        let data;
        try {
            data = await request();
        } catch (error) {
            empty.textContent = error.message;
            empty.hidden = false;
            return;
        }

        unreadBadge.hidden = data.unread === 0;
        unreadBadge.textContent = data.unread + " unread";

        list.replaceChildren();
        empty.hidden = data.messages.length > 0;
        empty.textContent = "No messages yet.";

        data.messages.forEach(function (msg) {
            const item = element("li", "inbox-item" + (msg.is_read ? "" : " unread"));

            const head = element("div", "inbox-head");
            const who = element("strong", "", msg.name + " · " + (SUBJECT_NAMES[msg.subject] || msg.subject));
            const when = element("small", "text-muted", formatDateText(msg.created_at) + " " + msg.created_at.slice(11, 16));
            head.append(who, when);

            const mail = element("a", "", msg.email);
            mail.href = "mailto:" + encodeURIComponent(msg.email) +
                "?subject=" + encodeURIComponent("Re: " + (SUBJECT_NAMES[msg.subject] || "your message"));

            item.append(head, mail, element("p", "", msg.message));

            if (!msg.is_read) {
                const button = element("button", "btn btn-outline btn-small", "Mark as read");
                button.type = "button";
                button.addEventListener("click", async function () {
                    button.disabled = true;
                    try {
                        await request({
                            method: "PUT",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ message_id: msg.message_id })
                        });
                        load();
                    } catch (error) {
                        button.disabled = false;
                        alert(error.message);
                    }
                });
                item.append(button);
            }

            list.append(item);
        });
    }

    load();
})();
