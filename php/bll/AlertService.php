<?php

/*
 * AlertService
 * Business rules for document alerts: who is warned about expired
 * or expiring documents, and reading / clearing notifications.
 */

require_once __DIR__ . '/../dal/Database.php';
require_once __DIR__ . '/../dal/AlertDAO.php';
require_once __DIR__ . '/../dal/VehicleDocumentDAO.php';

class AlertService
{
    // Warn this many days before a document expires (forum answer)
    public const WARNING_DAYS = 3;

    private const DOC_NAMES = [
        'insurance' => 'Insurance',
        'inspection' => 'Inspection'
    ];

    private AlertDAO $alertDAO;
    private VehicleDocumentDAO $documentDAO;

    public function __construct()
    {
        $this->alertDAO = new AlertDAO();
        $this->documentDAO = new VehicleDocumentDAO();
    }


    // Creates the expiry alerts that are due and do not exist yet.
    // Runs every time someone reads their alerts, so alerts appear on
    // the right day without any scheduled job. Creating them only when
    // missing means running it again never sends the same alert twice.
    public function refreshDueAlerts(): void
    {
        $documents = $this->documentDAO->getExpiringInForce(self::WARNING_DAYS);

        foreach ($documents as $document) {

            // The courier already sent a new one: Staff review it instead
            if ((int) $document['has_renewal'] === 1) {
                continue;
            }

            $daysLeft = (int) $document['days_left'];
            $type = $daysLeft < 0 ? 'expired' : 'expiring';
            $name = self::DOC_NAMES[$document['doc_type']];
            $plate = $document['license_plate'];
            $date = date('d/m/Y', strtotime($document['expiry_date']));

            if ($type === 'expired') {
                $courierText = $name . ' of ' . $plate . ' expired on ' . $date
                    . '. Upload a renewed document.';
                $staffText = $name . ' of ' . $plate . ' (' . $document['courier_name']
                    . ') expired on ' . $date . '.';
            } else {
                $when = $daysLeft === 0 ? 'today' : 'in ' . $daysLeft . ($daysLeft === 1 ? ' day' : ' days');
                $courierText = $name . ' of ' . $plate . ' expires ' . $when
                    . ' (' . $date . '). Upload the renewed document.';
                $staffText = $name . ' of ' . $plate . ' (' . $document['courier_name']
                    . ') expires ' . $when . ' (' . $date . ').';
            }

            $documentId = (int) $document['document_id'];

            $this->alertDAO->createIfMissing(
                (int) $document['courier_id'],
                $documentId,
                $type,
                $courierText
            );

            $this->alertDAO->createForStaffIfMissing(
                $documentId,
                $type,
                $staffText
            );
        }
    }


    // The logged-in user's alerts, after creating any that are due
    public function getMyAlerts(array $user): array
    {
        $this->refreshDueAlerts();

        $alerts = array_map(function (array $alert): array {
            return [
                'alert_id' => (int) $alert['alert_id'],
                'document_id' => $alert['document_id'] === null ? null : (int) $alert['document_id'],
                'vehicle_id' => $alert['vehicle_id'] === null ? null : (int) $alert['vehicle_id'],
                'alert_type' => $alert['alert_type'],
                'message' => $alert['message'],
                'is_read' => (bool) $alert['is_read'],
                'created_at' => $alert['created_at']
            ];
        }, $this->alertDAO->getByUser((int) $user['user_id']));

        $unread = count(array_filter($alerts, function (array $alert): bool {
            return !$alert['is_read'];
        }));

        return [
            'alerts' => $alerts,
            'unread' => $unread
        ];
    }


    public function markRead(array $user, int $alertId): void
    {
        if (!$this->alertDAO->markRead($alertId, (int) $user['user_id'])) {
            throw new DomainException('Alert not found.', 404);
        }
    }


    public function markAllRead(array $user): int
    {
        return $this->alertDAO->markAllRead((int) $user['user_id']);
    }


    // Staff ask a courier to upload a renewed document ("Notify" button)
    public function remindCourier(array $staff, int $documentId): array
    {
        $document = $this->documentDAO->getByIdWithVehicle($documentId);

        if ($document === null) {
            throw new DomainException('Document not found.', 404);
        }

        $name = self::DOC_NAMES[$document['doc_type']];

        $message = $staff['name'] . ' (Staff) asks you to upload a renewed '
            . strtolower($name) . ' for ' . $document['license_plate'] . '.';

        $this->alertDAO->create(
            (int) $document['courier_id'],
            $documentId,
            'reminder',
            $message
        );

        return [
            'courier_name' => $document['courier_name'],
            'license_plate' => $document['license_plate'],
            'doc_type' => $document['doc_type']
        ];
    }
}
