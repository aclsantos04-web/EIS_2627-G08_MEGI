<?php

/*
 * VehicleService
 * Business rules for courier vehicles: registration with documents,
 * capacity limits per vehicle type and Staff approval decisions.
 */

require_once __DIR__ . '/../dal/Database.php';
require_once __DIR__ . '/../dal/VehicleDAO.php';
require_once __DIR__ . '/../dal/VehicleDocumentDAO.php';
require_once __DIR__ . '/../dal/VehicleDecisionDAO.php';

class VehicleService
{
    // Portuguese plate: three pairs of letters/numbers, e.g. AA-12-BC
    private const PLATE_PATTERN = '/^[A-Z0-9]{2}-[A-Z0-9]{2}-[A-Z0-9]{2}$/';

    // Accepted document files: up to 5 MB, PDF or image
    private const MAX_FILE_BYTES = 5 * 1024 * 1024;
    private const ALLOWED_FILE_TYPES = [
        'application/pdf' => 'pdf',
        'image/jpeg' => 'jpg',
        'image/png' => 'png'
    ];

    private const STATUSES = ['pending', 'approved', 'disapproved'];
    private const DECISIONS = ['approved', 'disapproved'];
    private const DOC_TYPES = ['insurance', 'inspection'];

    private PDO $db;
    private VehicleDAO $vehicleDAO;
    private VehicleDocumentDAO $documentDAO;
    private VehicleDecisionDAO $decisionDAO;

    public function __construct()
    {
        $this->db = Database::getConnection();
        $this->vehicleDAO = new VehicleDAO();
        $this->documentDAO = new VehicleDocumentDAO();
        $this->decisionDAO = new VehicleDecisionDAO();
    }


    /* ========== Reading ========== */

    // Vehicle types with their capacity limits (for the "add vehicle" form)
    public function getTypes(): array
    {
        return array_map(function (array $type): array {
            return [
                'type_id' => (int) $type['type_id'],
                'type_name' => $type['type_name'],
                'max_weight_kg' => (float) $type['max_weight_kg'],
                'max_vol_m3' => (float) $type['max_vol_m3']
            ];
        }, $this->vehicleDAO->getTypes());
    }


    // The logged-in courier's own vehicles, with their documents
    public function getCourierVehicles(array $courier): array
    {
        $vehicles = $this->vehicleDAO->getByCourier(
            (int) $courier['user_id']
        );

        return $this->formatVehicles($vehicles);
    }


    // Every vehicle, for Staff (status = pending, approved, disapproved or all)
    public function getAllVehicles(string $status): array
    {
        if ($status !== 'all' &&
            !in_array($status, self::STATUSES, true)) {

            throw new InvalidArgumentException(
                'Invalid status filter.', 422
            );
        }

        $vehicles = $this->vehicleDAO->getAll(
            $status === 'all' ? null : $status
        );

        return $this->formatVehicles($vehicles);
    }


    // Decision history of one vehicle (Staff)
    public function getHistory(int $vehicleId): array
    {
        if ($this->vehicleDAO->getById($vehicleId) === null) {
            throw new DomainException('Vehicle not found.', 404);
        }

        return $this->decisionDAO->getByVehicleId($vehicleId);
    }


    /* ========== Registration (courier) ========== */

    // Registers a vehicle with its insurance and inspection documents.
    // $data = form fields, $files = the two uploaded files from $_FILES.
    public function register(
        array $courier,
        array $data,
        array $files
    ): array {

        // 1. Validate the fields
        $plate = strtoupper(trim((string) ($data['license_plate'] ?? '')));
        $model = trim((string) ($data['model'] ?? ''));
        $typeId = (int) ($data['type_id'] ?? 0);
        $maxWeight = (float) ($data['max_weight_kg'] ?? 0);
        $maxVolume = (float) ($data['max_vol_m3'] ?? 0);

        if (!preg_match(self::PLATE_PATTERN, $plate)) {
            throw new InvalidArgumentException(
                'License plate must use the format AA-00-AA.', 422
            );
        }

        if ($model === '' || mb_strlen($model) > 80) {
            throw new InvalidArgumentException(
                'Model is required (up to 80 characters).', 422
            );
        }

        // 2. The vehicle cannot carry more than its type allows
        $type = $this->vehicleDAO->getTypeById($typeId);

        if ($type === null) {
            throw new InvalidArgumentException(
                'Choose a valid vehicle type.', 422
            );
        }

        $this->validateCapacity(
            $maxWeight,
            (float) $type['max_weight_kg'],
            'Maximum weight',
            'kg',
            $type['type_name']
        );

        $this->validateCapacity(
            $maxVolume,
            (float) $type['max_vol_m3'],
            'Maximum volume',
            'm³',
            $type['type_name']
        );

        // 3. Both documents need a future expiry date and a valid file
        $expiry = [];
        foreach (self::DOC_TYPES as $docType) {
            $expiry[$docType] = $this->validateFutureDate(
                (string) ($data[$docType . '_expiry'] ?? ''),
                ucfirst($docType) . ' expiry date'
            );
            $this->validateUploadedFile(
                $files[$docType . '_file'] ?? null,
                ucfirst($docType) . ' document'
            );
        }

        // 4. A license plate identifies one real vehicle
        if ($this->vehicleDAO->plateExists($plate)) {
            throw new DomainException(
                'This license plate is already registered.', 409
            );
        }

        // 5. Save the vehicle and both documents together
        $savedFiles = [];
        $this->db->beginTransaction();

        try {

            $vehicleId = $this->vehicleDAO->create(
                (int) $courier['user_id'],
                $typeId,
                $plate,
                $model,
                round($maxWeight, 3),
                round($maxVolume, 4)
            );

            foreach (self::DOC_TYPES as $docType) {

                $path = $this->storeFile(
                    $files[$docType . '_file'],
                    'vehicle' . $vehicleId . '_' . $docType
                );
                $savedFiles[] = $path;

                $this->documentDAO->create(
                    $vehicleId,
                    $docType,
                    $path,
                    $expiry[$docType]
                );
            }

            $this->db->commit();

        } catch (Throwable $error) {

            if ($this->db->inTransaction()) {
                $this->db->rollBack();
            }

            // Nothing was saved in the database, so remove the files too
            foreach ($savedFiles as $path) {
                $this->deleteFile($path);
            }

            // Two couriers registering the same plate at the same moment
            if ($error instanceof PDOException &&
                $error->getCode() === '23000') {

                throw new DomainException(
                    'This license plate is already registered.', 409
                );
            }

            throw $error;
        }

        return $this->formatVehicles([
            $this->vehicleDAO->getById($vehicleId)
        ])[0];
    }


    /* ========== Approval (Staff) ========== */

    // Approves or disapproves a vehicle and records the decision
    public function decide(
        array $staff,
        int $vehicleId,
        string $decision,
        string $justification,
        string $expectedStatus
    ): array {

        $justification = trim($justification);

        if (!in_array($decision, self::DECISIONS, true)) {
            throw new InvalidArgumentException(
                'Invalid vehicle decision.', 422
            );
        }

        if ($justification === '' ||
            mb_strlen($justification) > 500) {

            throw new InvalidArgumentException(
                'A justification between 1 and 500 characters is required.',
                422
            );
        }

        if (!in_array($expectedStatus, self::STATUSES, true)) {
            throw new InvalidArgumentException(
                'Invalid vehicle status.', 422
            );
        }

        $this->db->beginTransaction();

        try {

            // Lock the vehicle while deciding
            $vehicle = $this->vehicleDAO->getByIdForUpdate($vehicleId);

            if ($vehicle === null) {
                throw new DomainException('Vehicle not found.', 404);
            }

            $previousStatus = $vehicle['approval_status'];

            // Someone else decided in the meantime
            if ($previousStatus !== $expectedStatus) {
                throw new DomainException(
                    'The vehicle status has changed. Please refresh and try again.',
                    409
                );
            }

            if ($previousStatus === $decision) {
                throw new DomainException(
                    'This vehicle already has the selected status.', 409
                );
            }

            // A vehicle out on a delivery cannot be taken off the road mid-route
            if ($decision === 'disapproved' &&
                $this->vehicleDAO->hasActiveRoute($vehicleId)) {

                throw new DomainException(
                    'This vehicle is on an active route. Disapprove it after the route ends.',
                    409
                );
            }

            $this->vehicleDAO->updateApprovalStatus(
                $vehicleId,
                $previousStatus,
                $decision,
                (int) $staff['user_id']
            );

            // On the first review, the submitted documents get the same outcome
            if ($previousStatus === 'pending') {
                $this->documentDAO->reviewPendingByVehicle(
                    $vehicleId,
                    $decision === 'approved' ? 'validated' : 'rejected',
                    (int) $staff['user_id']
                );
            }

            $decisionId = $this->decisionDAO->create(
                $vehicleId,
                (int) $staff['user_id'],
                $previousStatus,
                $decision,
                $justification
            );

            $this->db->commit();

        } catch (Throwable $error) {

            if ($this->db->inTransaction()) {
                $this->db->rollBack();
            }

            throw $error;
        }

        return [
            'vehicle_id' => $vehicleId,
            'decision_id' => $decisionId,
            'previous_status' => $previousStatus,
            'approval_status' => $decision
        ];
    }


    /* ========== Validation helpers ========== */

    // Capacity must be positive and not above the vehicle type's limit
    private function validateCapacity(
        float $value,
        float $typeLimit,
        string $label,
        string $unit,
        string $typeName
    ): void {

        if (!is_finite($value) || $value <= 0) {
            throw new InvalidArgumentException(
                $label . ' must be greater than 0.', 422
            );
        }

        if ($value > $typeLimit) {
            throw new InvalidArgumentException(
                $label . ' for a ' . $typeName . ' cannot exceed '
                . $typeLimit . ' ' . $unit . '.',
                422
            );
        }
    }


    // Accepts only a real date (YYYY-MM-DD) after today
    private function validateFutureDate(string $value, string $label): string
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


    // Checks one uploaded file before anything is saved
    private function validateUploadedFile(?array $file, string $label): void
    {
        if ($file === null || ($file['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE) {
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
        $mime = (new finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']);

        if (!array_key_exists($mime, self::ALLOWED_FILE_TYPES)) {
            throw new InvalidArgumentException(
                $label . ' must be a PDF, JPG or PNG file.', 422
            );
        }
    }


    /* ========== File storage ========== */

    // Folder where documents are kept: public_html/uploads/documents
    private function uploadFolder(): string
    {
        return dirname(__DIR__, 2) . '/public_html/uploads/documents';
    }


    // Moves an uploaded file into the documents folder under a random name.
    // Returns the path saved in the database, relative to public_html.
    private function storeFile(array $file, string $prefix): string
    {
        $mime = (new finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']);
        $extension = self::ALLOWED_FILE_TYPES[$mime];

        // Random part: nobody can guess another courier's file name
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


    // Removes a stored file (used when saving fails halfway)
    private function deleteFile(string $relativePath): void
    {
        $fullPath = dirname(__DIR__, 2) . '/public_html/' . $relativePath;

        if (is_file($fullPath)) {
            unlink($fullPath);
        }
    }


    /* ========== Output ========== */

    // Turns database rows into the JSON the pages receive:
    // numbers as numbers, plus each vehicle's current documents
    private function formatVehicles(array $vehicles): array
    {
        $ids = array_map(function (array $vehicle): int {
            return (int) $vehicle['vehicle_id'];
        }, $vehicles);

        // Group the documents by vehicle
        $documentsByVehicle = [];
        foreach ($this->documentDAO->getByVehicleIds($ids) as $document) {
            $documentsByVehicle[(int) $document['vehicle_id']][] = $document;
        }

        return array_map(function (array $vehicle) use ($documentsByVehicle): array {

            $vehicleId = (int) $vehicle['vehicle_id'];

            return [
                'vehicle_id' => $vehicleId,
                'courier_id' => (int) $vehicle['courier_id'],
                'courier_name' => $vehicle['courier_name'],
                'courier_username' => $vehicle['courier_username'],
                'type_id' => (int) $vehicle['type_id'],
                'type_name' => $vehicle['type_name'],
                'license_plate' => $vehicle['license_plate'],
                'model' => $vehicle['model'],
                'max_weight_kg' => (float) $vehicle['max_weight_kg'],
                'max_vol_m3' => (float) $vehicle['max_vol_m3'],
                'approval_status' => $vehicle['approval_status'],
                'approved_by_name' => $vehicle['approved_by_name'],
                'approved_at' => $vehicle['approved_at'],
                'created_at' => $vehicle['created_at'],
                'documents' => $this->summariseDocuments(
                    $documentsByVehicle[$vehicleId] ?? []
                )
            ];

        }, $vehicles);
    }


    // For each document type: the one in force (latest validated)
    // and a newer upload still waiting for Staff, if there is one.
    private function summariseDocuments(array $documents): array
    {
        $summary = [];

        foreach (self::DOC_TYPES as $docType) {

            $inForce = null;
            $pending = null;

            // $documents is newest first, so the first match is the latest
            foreach ($documents as $document) {
                if ($document['doc_type'] !== $docType) {
                    continue;
                }
                if ($inForce === null && $document['review_status'] === 'validated') {
                    $inForce = $document;
                }
                if ($pending === null && $document['review_status'] === 'pending') {
                    $pending = $document;
                }
            }

            $summary[$docType] = [
                'expiry_date' => $inForce['expiry_date'] ?? null,
                'file_path' => $inForce['file_path'] ?? null,
                'pending_document_id' => isset($pending['document_id'])
                    ? (int) $pending['document_id'] : null,
                'pending_expiry_date' => $pending['expiry_date'] ?? null,
                'pending_file_path' => $pending['file_path'] ?? null
            ];
        }

        return $summary;
    }
}
