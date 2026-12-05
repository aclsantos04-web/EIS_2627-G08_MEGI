<?php

/*
 * VehicleDocumentService
 * Business rules for vehicle insurance and inspection documents:
 * checking and storing the uploaded files, couriers uploading a renewed
 * document, and Staff validating or rejecting it (Document Alerts).
 */

require_once __DIR__ . '/../dal/Database.php';
require_once __DIR__ . '/../dal/VehicleDAO.php';
require_once __DIR__ . '/../dal/VehicleDocumentDAO.php';
require_once __DIR__ . '/../dal/AlertDAO.php';
require_once __DIR__ . '/AlertService.php';

class VehicleDocumentService
{
    public const DOC_TYPES = ['insurance', 'inspection'];

    // Accepted files: up to 5 MB, PDF or image
    private const MAX_FILE_BYTES = 5 * 1024 * 1024;
    private const ALLOWED_FILE_TYPES = [
        'application/pdf' => 'pdf',
        'image/jpeg' => 'jpg',
        'image/png' => 'png'
    ];

    private PDO $db;
    private VehicleDAO $vehicleDAO;
    private VehicleDocumentDAO $documentDAO;
    private AlertDAO $alertDAO;

    public function __construct()
    {
        $this->db = Database::getConnection();
        $this->vehicleDAO = new VehicleDAO();
        $this->documentDAO = new VehicleDocumentDAO();
        $this->alertDAO = new AlertDAO();
    }


    /* ========== Renewal (courier) ========== */

    // A courier uploads a new insurance or inspection document.
    // The old document stays in force until Staff validate the new one.
    public function uploadRenewal(
        array $courier,
        int $vehicleId,
        string $docType,
        string $expiryDate,
        ?array $file
    ): array {

        if (!in_array($docType, self::DOC_TYPES, true)) {
            throw new InvalidArgumentException(
                'Choose insurance or inspection.', 422
            );
        }

        $label = ucfirst($docType) . ' document';

        $this->validateFutureDate($expiryDate, 'New expiry date');
        $this->validateFile($file, $label);

        $vehicle = $this->vehicleDAO->getById($vehicleId);

        // Couriers can only update their own vehicles
        if ($vehicle === null ||
            (int) $vehicle['courier_id'] !== (int) $courier['user_id']) {

            throw new DomainException('Vehicle not found.', 404);
        }

        $newPath = null;
        $replacedPaths = [];

        $this->db->beginTransaction();

        try {

            // A newer upload replaces one that Staff have not reviewed yet
            $replacedPaths = $this->documentDAO->deletePendingByVehicleAndType(
                $vehicleId,
                $docType
            );

            $newPath = $this->storeFile(
                $file,
                'vehicle' . $vehicleId . '_' . $docType
            );

            $documentId = $this->documentDAO->create(
                $vehicleId,
                $docType,
                $newPath,
                $expiryDate
            );

            // A disapproved vehicle with a new document goes back to Staff
            $resubmitted = false;
            if ($vehicle['approval_status'] === 'disapproved') {
                $resubmitted = $this->vehicleDAO->resetToPending($vehicleId);
            }

            $this->db->commit();

        } catch (Throwable $error) {

            if ($this->db->inTransaction()) {
                $this->db->rollBack();
            }

            if ($newPath !== null) {
                $this->deleteFile($newPath);
            }

            throw $error;
        }

        // Only now, with the database saved, remove the replaced files
        foreach ($replacedPaths as $path) {
            $this->deleteFile($path);
        }

        // Tell every Staff member there is a new document to review
        $this->alertDAO->createForStaffIfMissing(
            $documentId,
            'updated',
            $courier['name'] . ' uploaded a renewed ' . $docType . ' for '
                . $vehicle['license_plate'] . ' (new expiry '
                . date('d/m/Y', strtotime($expiryDate)) . ').'
        );

        return [
            'document_id' => $documentId,
            'vehicle_id' => $vehicleId,
            'doc_type' => $docType,
            'expiry_date' => $expiryDate,
            'file_path' => $newPath,
            'review_status' => 'pending',
            'vehicle_resubmitted' => $resubmitted
        ];
    }


    /* ========== Document Alerts page (Staff) ========== */

    // Everything Staff must look at: documents in force that have
    // expired or expire within 3 days, and renewals waiting for review
    public function getAttentionList(): array
    {
        // Make sure the matching alerts exist too
        (new AlertService())->refreshDueAlerts();

        $expiring = [];
        foreach ($this->documentDAO->getExpiringInForce(AlertService::WARNING_DAYS) as $doc) {

            // Already renewed: it appears once, as a renewal below
            if ((int) $doc['has_renewal'] === 1) {
                continue;
            }

            $expiring[] = [
                'document_id' => (int) $doc['document_id'],
                'vehicle_id' => (int) $doc['vehicle_id'],
                'license_plate' => $doc['license_plate'],
                'model' => $doc['model'],
                'courier_name' => $doc['courier_name'],
                'doc_type' => $doc['doc_type'],
                'expiry_date' => $doc['expiry_date'],
                'days_left' => (int) $doc['days_left'],
                'state' => (int) $doc['days_left'] < 0 ? 'expired' : 'expiring'
            ];
        }

        $renewals = array_map(function (array $doc): array {
            return [
                'document_id' => (int) $doc['document_id'],
                'vehicle_id' => (int) $doc['vehicle_id'],
                'license_plate' => $doc['license_plate'],
                'model' => $doc['model'],
                'courier_name' => $doc['courier_name'],
                'doc_type' => $doc['doc_type'],
                'expiry_date' => $doc['expiry_date'],
                'current_expiry_date' => $doc['current_expiry_date'],
                'file_path' => $doc['file_path'],
                'uploaded_at' => $doc['uploaded_at']
            ];
        }, $this->documentDAO->getPendingRenewals());

        return [
            'expiring' => $expiring,
            'renewals' => $renewals
        ];
    }


    // Staff validate or reject a renewed document.
    // Validated: its date becomes the one in force.
    // Rejected: the previous document stays in force.
    public function reviewRenewal(
        array $staff,
        int $documentId,
        string $decision
    ): array {

        if (!in_array($decision, ['validated', 'rejected'], true)) {
            throw new InvalidArgumentException(
                'Decision must be validated or rejected.', 422
            );
        }

        $this->db->beginTransaction();

        try {

            $document = $this->documentDAO->getByIdForUpdate($documentId);

            if ($document === null) {
                throw new DomainException('Document not found.', 404);
            }

            if ($document['review_status'] !== 'pending') {
                throw new DomainException(
                    'This document was already reviewed. Please refresh.', 409
                );
            }

            // A first upload is decided together with the vehicle
            if ($document['approval_status'] !== 'approved') {
                throw new DomainException(
                    'This vehicle is waiting for approval. Review it in Vehicle Approvals.',
                    409
                );
            }

            $this->documentDAO->setReviewStatus(
                $documentId,
                $decision,
                (int) $staff['user_id']
            );

            $name = $document['doc_type'] === 'insurance' ? 'insurance' : 'inspection';
            $date = date('d/m/Y', strtotime($document['expiry_date']));

            // Tell the courier the outcome
            if ($decision === 'validated') {
                $this->alertDAO->create(
                    (int) $document['courier_id'],
                    $documentId,
                    'updated',
                    'Your renewed ' . $name . ' for ' . $document['license_plate']
                        . ' was validated. It is now valid until ' . $date . '.'
                );
            } else {
                $this->alertDAO->create(
                    (int) $document['courier_id'],
                    $documentId,
                    'reminder',
                    'Your renewed ' . $name . ' for ' . $document['license_plate']
                        . ' was rejected by Staff. Please upload a valid document.'
                );
            }

            $this->db->commit();

        } catch (Throwable $error) {

            if ($this->db->inTransaction()) {
                $this->db->rollBack();
            }

            throw $error;
        }

        return [
            'document_id' => $documentId,
            'vehicle_id' => (int) $document['vehicle_id'],
            'license_plate' => $document['license_plate'],
            'courier_name' => $document['courier_name'],
            'doc_type' => $document['doc_type'],
            'review_status' => $decision
        ];
    }


    /* ========== Checks shared with VehicleService ========== */

    // Accepts only a real date (YYYY-MM-DD) after today
    public function validateFutureDate(string $value, string $label): string
    {
        $date = DateTime::createFromFormat('!Y-m-d', $value);

        if ($date === false || $date->format('Y-m-d') !== $value) {
            throw new InvalidArgumentException(
                $label . ' is not a valid date.', 422
            );
        }

        if ($date <= new DateTime('today')) {
            throw new InvalidArgumentException(
                $label . ' must be in the future.', 422
            );
        }

        return $value;
    }


    // Checks one uploaded file ($_FILES entry) before anything is saved
    public function validateFile(?array $file, string $label): void
    {
        if ($file === null ||
            ($file['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE) {

            throw new InvalidArgumentException($label . ' is required.', 422);
        }

        if ($file['error'] !== UPLOAD_ERR_OK) {
            throw new InvalidArgumentException(
                $label . ' could not be uploaded.', 422
            );
        }

        if ($file['size'] > self::MAX_FILE_BYTES) {
            throw new InvalidArgumentException(
                $label . ' must be 5 MB or smaller.', 422
            );
        }

        // Check the real content, not the file name the browser sent
        if (!array_key_exists($this->detectType($file), self::ALLOWED_FILE_TYPES)) {
            throw new InvalidArgumentException(
                $label . ' must be a PDF, JPG or PNG file.', 422
            );
        }
    }


    /* ========== File storage ========== */

    // Moves an uploaded file into public_html/uploads/documents.
    // The name keeps the vehicle and document type, plus a random part
    // so nobody can guess the address of another courier's document.
    // Returns the path saved in the database (relative to public_html).
    public function storeFile(array $file, string $prefix): string
    {
        $extension = self::ALLOWED_FILE_TYPES[$this->detectType($file)];
        $fileName = $prefix . '_' . bin2hex(random_bytes(8)) . '.' . $extension;

        $folder = $this->uploadFolder();

        if (!is_dir($folder) && !mkdir($folder, 0775, true)) {
            throw new RuntimeException('Upload folder is not available.');
        }

        if (!move_uploaded_file($file['tmp_name'], $folder . '/' . $fileName)) {
            throw new RuntimeException('Could not save the uploaded file.');
        }

        return 'uploads/documents/' . $fileName;
    }


    // Removes a stored file (when saving fails, or a file was replaced)
    public function deleteFile(string $relativePath): void
    {
        // Only ever touch files inside the documents folder
        if (!str_starts_with($relativePath, 'uploads/documents/')) {
            return;
        }

        $fullPath = dirname(__DIR__, 2) . '/public_html/' . $relativePath;

        if (is_file($fullPath)) {
            unlink($fullPath);
        }
    }


    private function uploadFolder(): string
    {
        return dirname(__DIR__, 2) . '/public_html/uploads/documents';
    }


    private function detectType(array $file): string
    {
        return (string) (new finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']);
    }
}
