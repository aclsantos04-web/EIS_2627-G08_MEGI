<?php

/*
 * NotificationService
 * Builds the list shown under the bell (top right of every page),
 * for the logged-in user only, from the current state of the data:
 *
 * - Client:  their own orders (to pay, accepted, on the way, on hold,
 *            delivered / returned in the last few days)
 * - Courier: orders offered to them, orders on hold on their route,
 *            vehicles and documents waiting for Staff, documents
 *            expired or expiring within 3 days, and unread messages
 *            from Staff (reminders and decisions)
 * - Staff:   exactly what the three Staff pages list (couriers to
 *            approve, vehicles to approve, documents to act on)
 * - Admin:   staff registrations to approve and unread contact messages
 *
 * Each item: { icon, text, link } — link = the page that shows it.
 */

require_once __DIR__ . '/../dal/NotificationDAO.php';
require_once __DIR__ . '/../dal/AlertDAO.php';
require_once __DIR__ . '/../dal/DispatchProposalDAO.php';
require_once __DIR__ . '/AlertService.php';
require_once __DIR__ . '/VehicleService.php';
require_once __DIR__ . '/VehicleDocumentService.php';
require_once __DIR__ . '/AccountApprovalService.php';
require_once __DIR__ . '/../dal/ContactMessageDAO.php';

class NotificationService
{
    // Delivered / returned orders stay in the client's bell this long
    private const RECENT_DAYS = 3;

    private const DOC_NAMES = [
        'insurance' => 'Insurance',
        'inspection' => 'Inspection'
    ];

    private NotificationDAO $notificationDAO;

    public function __construct()
    {
        $this->notificationDAO = new NotificationDAO();
    }


    public function forUser(array $user): array
    {
        switch ($user['role']) {
            case 'client':
                return $this->forClient($user);
            case 'courier':
                return $this->forCourier($user);
            case 'staff':
                return $this->forStaff($user);
            case 'admin':
                return $this->forAdmin($user);
            default:
                return [];
        }
    }


    /* ========== Client ========== */

    private function forClient(array $client): array
    {
        $list = [];

        // Paid after cancelling (a checkout left open): to be refunded
        foreach ($this->notificationDAO->getRefundsDue((int) $client['user_id']) as $refund) {
            $list[] = $this->item(
                'ti-receipt-refund',
                'Your payment of €' . $refund['amount'] . ' for cancelled order #' . $refund['order_id']
                    . ' arrived after the cancellation: it will be refunded.',
                'my-orders.html'
            );
        }

        $rows = $this->notificationDAO->getClientOrderUpdates(
            (int) $client['user_id'],
            self::RECENT_DAYS
        );

        foreach ($rows as $order) {
            $id = (int) $order['order_id'];
            $link = 'client_orders.html?order=' . $id;

            switch ($order['status']) {
                case 'pending_payment':
                    $list[] = $this->item('ti-credit-card', 'Order #' . $id . ' is waiting for your payment.', $link);
                    break;
                case 'rto_hold':
                    $list[] = (int) $order['rto_fee_paid'] === 1 || (float) $order['rto_extra_fee'] == 0
                        ? $this->item('ti-circle-check', 'Extra fee for order #' . $id . ' paid: the courier will resume the delivery.', $link)
                        : $this->item('ti-alert-triangle', 'Order #' . $id . ' is on hold: pay the extra fee of €'
                            . number_format((float) $order['rto_extra_fee'], 2) . ' to continue.', $link);
                    break;
                case 'paid':
                    // The initial payment went through (WP1). An order that
                    // was already on a route is back in the queue after a
                    // cancelled route: it is waiting for a courier again
                    $list[] = (int) $order['on_route'] === 1
                        ? $this->item('ti-clock', 'Order #' . $id . ' is waiting for a new courier.', $link)
                        : $this->item('ti-credit-card', 'Payment for order #' . $id . ' confirmed: we are finding a courier.', $link);
                    break;
                case 'initiated':
                    $list[] = $this->item('ti-user-check', 'A courier accepted order #' . $id . '.', $link);
                    break;
                case 'in_progress':
                    $list[] = $this->item('ti-truck', 'Order #' . $id . ' is on its way.', $link);
                    break;
                case 'completed':
                    $list[] = $this->item('ti-circle-check', 'Order #' . $id . ' was delivered. Proof of delivery available.', $link);
                    break;
                case 'rto_expired':
                    $list[] = $this->item('ti-clock-x', 'Order #' . $id . ' expired: the extra fee was not paid by the deadline (no refund).', $link);
                    break;
                case 'returned':
                    $list[] = $this->item('ti-arrow-back-up', 'Order #' . $id . ' was returned to the origin.', $link);
                    break;
            }
        }

        return $list;
    }


    /* ========== Courier ========== */

    private function forCourier(array $courier): array
    {
        $courierId = (int) $courier['user_id'];
        $list = [];

        // Orders dispatch offered (WP3)
        $offers = count((new DispatchProposalDAO())->getOpenOrdersForCourier($courierId));
        if ($offers > 0) {
            $list[] = $this->item(
                'ti-package',
                $offers === 1 ? '1 order was offered to you.' : $offers . ' orders were offered to you.',
                'courier-available-orders.html'
            );
        }

        // Orders on hold on the active route (WP4)
        foreach ($this->notificationDAO->getCourierHeldOrders($courierId) as $held) {
            $orderId = (int) $held['order_id'];
            $list[] = (int) $held['rto_fee_paid'] === 1
                ? $this->item(
                    'ti-circle-check',
                    'The client paid the extra fee for order #' . $orderId . ': it will be resumed automatically.',
                    'courier-active-route.html'
                )
                : $this->item(
                    'ti-alert-triangle',
                    'Order #' . $orderId . ' is set aside (weight check) until the client pays.',
                    'courier-active-route.html'
                );
        }

        // Vehicles and documents
        $today = new DateTimeImmutable('today');

        foreach ((new VehicleService())->getCourierVehicles($courier) as $vehicle) {
            $plate = $vehicle['license_plate'];

            if ($vehicle['approval_status'] === 'pending') {
                $list[] = $this->item('ti-hourglass', 'Vehicle ' . $plate . ' is waiting for Staff approval.', 'courier-vehicles.html');
                continue;
            }

            if ($vehicle['approval_status'] !== 'approved') {
                continue;                                  // disapproved: told by a Staff message
            }

            foreach (self::DOC_NAMES as $type => $name) {
                $doc = $vehicle['documents'][$type];

                // A renewal was sent: Staff must review it
                if ($doc['pending_document_id'] !== null) {
                    $list[] = $this->item('ti-hourglass', 'Your new ' . strtolower($name) . ' for ' . $plate
                        . ' is waiting for Staff review.', 'courier-vehicles.html');
                    continue;
                }

                if ($doc['expiry_date'] === null) {
                    continue;
                }

                $days = (int) $today->diff(new DateTimeImmutable($doc['expiry_date']))->format('%r%a');
                $date = date('d/m/Y', strtotime($doc['expiry_date']));

                if ($days < 0) {
                    $list[] = $this->item('ti-alert-triangle', $name . ' of ' . $plate . ' expired on ' . $date
                        . '. Upload a renewed document.', 'courier-vehicles.html');
                } elseif ($days <= AlertService::WARNING_DAYS) {
                    $when = $days === 0 ? 'today' : 'in ' . $days . ($days === 1 ? ' day' : ' days');
                    $list[] = $this->item('ti-clock', $name . ' of ' . $plate . ' expires ' . $when . ' (' . $date
                        . '). Upload the renewed document.', 'courier-vehicles.html');
                }
            }
        }

        // Unread messages from Staff: reminders and decisions about vehicles
        // (expiry alerts are already covered above, from the documents)
        foreach ((new AlertDAO())->getByUser($courierId) as $alert) {
            if (!(bool) $alert['is_read'] && in_array($alert['alert_type'], ['reminder', 'updated'], true)) {
                $list[] = $this->item(
                    $alert['alert_type'] === 'reminder' ? 'ti-bell-ringing' : 'ti-info-circle',
                    $alert['message'],
                    'courier-vehicles.html'
                );
            }
        }

        return $list;
    }


    /* ========== Staff ========== */

    // The same lists the Staff pages show, so the numbers always match
    private function forStaff(array $staff): array
    {
        $list = [];

        $couriers = count(array_filter(
            (new AccountApprovalService())->getAccounts($staff),
            function (array $user): bool {
                return $user['account_status'] === 'pending';
            }
        ));
        if ($couriers > 0) {
            $list[] = $this->item('ti-user-check', $this->count($couriers, 'courier registration', 'courier registrations')
                . ' waiting for approval.', 'staff_courier_approvals.html');
        }

        $vehicles = count((new VehicleService())->getAllVehicles('pending'));
        if ($vehicles > 0) {
            $list[] = $this->item('ti-truck', $this->count($vehicles, 'vehicle', 'vehicles')
                . ' waiting for approval.', 'staff_vehicle_approvals.html');
        }

        $attention = (new VehicleDocumentService())->getAttentionList();

        $expired = count(array_filter($attention['expiring'], function (array $doc): bool {
            return $doc['state'] === 'expired';
        }));
        $expiring = count($attention['expiring']) - $expired;
        $renewals = count($attention['renewals']);

        if ($expired > 0) {
            $list[] = $this->item('ti-alert-triangle', $this->count($expired, 'vehicle document', 'vehicle documents')
                . ($expired === 1 ? ' has' : ' have') . ' expired.', 'staff_alerts.html');
        }
        if ($expiring > 0) {
            $list[] = $this->item('ti-clock', $this->count($expiring, 'vehicle document', 'vehicle documents')
                . ' ' . ($expiring === 1 ? 'expires' : 'expire') . ' within ' . AlertService::WARNING_DAYS . ' days.', 'staff_alerts.html');
        }
        if ($renewals > 0) {
            $list[] = $this->item('ti-file-upload', $this->count($renewals, 'renewed document', 'renewed documents')
                . ' waiting for your review.', 'staff_alerts.html');
        }

        return $list;
    }


    /* ========== Admin ========== */

    private function forAdmin(array $admin): array
    {
        $pending = count(array_filter(
            (new AccountApprovalService())->getAccounts($admin),
            function (array $user): bool {
                return $user['account_status'] === 'pending';
            }
        ));

        $list = [];

        if ($pending > 0) {
            $list[] = $this->item(
                'ti-user-check',
                $this->count($pending, 'staff registration', 'staff registrations')
                    . ' waiting for approval.',
                'admin-staff.html'
            );
        }

        // Payments completed after the order was cancelled: the money has
        // to be returned to the client through MockGateway
        foreach ($this->notificationDAO->getRefundsDue(null) as $refund) {
            $list[] = $this->item(
                'ti-receipt-refund',
                'Refund €' . $refund['amount'] . ' to the client: order #' . $refund['order_id']
                    . ' was paid after it was cancelled.',
                'admin_dashboard.html'
            );
        }

        // Unread messages from the public contact form
        $unread = (new ContactMessageDAO())->countUnread();

        if ($unread > 0) {
            $list[] = $this->item(
                'ti-mail',
                $this->count($unread, 'unread contact message', 'unread contact messages') . '.',
                'admin_dashboard.html#inboxList'
            );
        }

        return $list;
    }


    /* ========== Helpers ========== */

    private function item(string $icon, string $text, string $link): array
    {
        return ['icon' => $icon, 'text' => $text, 'link' => $link];
    }

    // "1 vehicle" / "3 vehicles"
    private function count(int $n, string $singular, string $plural): string
    {
        return $n . ' ' . ($n === 1 ? $singular : $plural);
    }
}
