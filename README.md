CMS - COURIER MANAGEMENT SYSTEM
===============================

Enterprise Information Systems, Team G08
Master in Industrial Engineering and Management (M.EGI), FEUP, 2026/27

Sprint 2: a dynamic web application with a MySQL database and object-oriented
PHP, built on the Sprint 1 pages.


ARCHITECTURE (3 TIERS)
----------------------

    public_html/            Presentation: HTML, CSS and JavaScript (Leaflet maps)
    public_html/api/        REST endpoints: check the session/role, read the request,
                            call a service and reply in JSON
    php/bll/                Business logic: one service per area (rules, transactions)
    php/dal/                Data access: one DAO per area, PDO prepared statements only
    sql/cms.sql             Database schema (tables, keys, constraints)
    sql/seed.sql            Sample data for the demonstration

The browser never touches the database. Every page calls an endpoint in
public_html/api, which calls a service in php/bll, which calls a DAO in php/dal.


INSTALLING (XAMPP, macOS or Windows)
------------------------------------

1. Put the project inside XAMPP's htdocs folder as "cms" (or create a link:
   ln -s ~/NetBeansProjects/SIEProject /Applications/XAMPP/xamppfiles/htdocs/cms).
   The php folder must stay readable by Apache.

2. Start Apache and MySQL in the XAMPP manager.

3. In phpMyAdmin (http://localhost/phpmyadmin), Import sql/cms.sql and then
   sql/seed.sql. cms.sql creates the "cms" database; seed.sql fills it.
   Importing both again resets all the data.

4. Database settings: the defaults are user "root", no password, database "cms"
   on localhost. If yours differ, create php/dal/config.local.php (see the
   comments in php/dal/Database.php). This file is not in Git.

5. Payments (WP1): php/bll/payment.config.local.php holds the team's
   MockGateway sandbox credentials and is included in the repository, so
   payments work out of the box. (In a real project keys would not be
   committed; payment.config.example.php shows the expected format.)

6. Open http://localhost/cms/public_html/

   If Apache is configured with an alias pointing directly to public_html,
   open http://localhost/cms/ instead.

   Payment return URLs are generated automatically for local Apache
   installations.

cms.sql is the official database script.

php/dal/DatabaseMigration.php automatically upgrades existing databases
with the required schema changes for Sprint 2, including RTO fields,
payment checkout URLs, route constraints and dispatch indexes.

Existing installations are upgraded without requiring users to import
cms.sql and seed.sql again.


DEMO ACCOUNTS (password: demo123)
---------------------------------

- Admin:   admin
- Staff:   rita.almeida
- Courier: diogo.silva (route in progress), ana.martins (route not started),
           pedro.sousa (an order set aside on RTO hold; insurance renewal waiting
           for Staff)
- Client:  marta.ferreira, joana.reis, rui.carvalho (an order on RTO hold)

Pending accounts: tiago.lopes (courier) waits for Staff, joao.costa (staff)
waits for the Admin.


WORK PACKAGES
-------------

WP1 Payments: the client pays each order through the MockGateway API. Only
    paid orders reach couriers.

WP2 Route pooling: on Available Orders a courier ticks one order, or several
    to combine them into one route. The server checks the total weight and volume against the
    vehicle; Leaflet draws the multi-stop road route from OSRM.

WP3 Dispatch: every paid order is offered to the nearest free courier (from
    their last drop-off) who has a valid vehicle able to carry it. The courier
    has 5 minutes to accept or decline; otherwise the next nearest courier
    gets it. The queue runs on each request to the server (no cron needed).

WP4 Re-weighing: the courier records the actual parcel weight in Initiated
    or In Progress. If it exceeds the declared weight, the price is
    recalculated and the order is placed on RTO hold. The client can review
    and pay the additional fee directly from the order details page.
    The payment deadline is configurable by the Admin (7 days by default).
    Unpaid orders expire without a refund; paid orders can resume delivery.


OTHER FEATURES
--------------

- Contact page: messages are saved in the database (contact_message) and the
  Admin reads them on the dashboard ("Contact messages", mark as read).
- Apply as Courier: the application opens the registration form already
  filled in, with the Courier role; Staff then approve the account.
- Cancelling an unpaid order with a checkout already open: the server asks
  MockGateway first. Paid -> the order goes ahead and is not cancelled.
  Still open -> the order is cancelled. If the client still pays that old
  checkout, the order stays cancelled (the client's decision stands) and the
  payment is recorded as "To refund": the client and the Admin are notified.
  The server re-checks open checkouts on cancelled orders whenever the client
  opens My Orders, so a late payment is found even if the client never
  returns from MockGateway. The refund itself is done manually, since the
  project does not use a MockGateway refund call.
- Notifications (bell) are built by the server for each user, including
  "payment confirmed" for clients and "client paid, resume the delivery" for
  couriers; if they can't be loaded, the bell says so.


A FLOW TO TRY
-------------

1. diogo.silva > Active Route: confirm both pickups (any weight up to the
   declared one), then Register Proof of Delivery for each order.
2. The route is finished, so dispatch now offers Diogo the paid orders nearest
   to his last drop-off: Available Orders shows them with a 5-minute
   countdown. Decline one, or tick one or more, choose a vehicle and accept
   them as one route.
3. marta.ferreira > New Order, pay it, and it joins the dispatch queue.
4. rita.almeida > Document Alerts: validate Pedro's new insurance; Pedro can
   then receive offers too.
5. Weigh a parcel above its declared weight to see the RTO hold, the client's
   payment screen and the courier's "Set aside" list.


OPTIONAL RTO BACKGROUND MAINTENANCE (WP4)
----------------------------------------

By default, RTO maintenance runs during authenticated requests
to the CMS, without requiring additional server configuration.

For independent periodic execution, the maintenance script
can be run from the command line:

    php scripts/rto_maintenance.php

The script can be scheduled every minute using Windows Task
Scheduler or cron on macOS/Linux.

MySQL must be running. The existing maintenance lock prevents
simultaneous executions from processing the same orders.

This configuration is optional. The CMS continues to check
RTO deadlines during normal website usage.
