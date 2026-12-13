<?php

/*
 * CsvService
 * Business Logic Layer for CSV Export, Sample Templates, and CSV Import
 * across Users, Staff, Vehicles, and Orders.
 */

require_once __DIR__ . '/../dal/CsvDAO.php';
require_once __DIR__ . '/PricingService.php';
require_once __DIR__ . '/DispatchService.php';

class CsvService
{
    private const ALLOWED_ENTITIES = ['users', 'staff', 'vehicles', 'orders'];

    private CsvDAO $csvDAO;

    public function __construct()
    {
        $this->csvDAO = new CsvDAO();
    }

    private function validateEntity(string $entity): string
    {
        $normalized = strtolower(trim($entity));
        if (!in_array($normalized, self::ALLOWED_ENTITIES, true)) {
            throw new InvalidArgumentException(
                "Invalid entity '{$entity}'. Allowed entities: users, staff, vehicles, orders."
            );
        }
        return $normalized;
    }

    /* =========================================================
       CSV EXPORT & SAMPLE TEMPLATES
       ========================================================= */

    public function generateCsv(string $entity, bool $templateOnly = false): array
    {
        $entity = $this->validateEntity($entity);

        if ($templateOnly) {
            return $this->buildTemplate($entity);
        }

        switch ($entity) {
            case 'users':
                $headers = ['user_id', 'username', 'email', 'name', 'phone', 'nif', 'role', 'account_status', 'created_at'];
                $rows = $this->csvDAO->exportUsers();
                break;

            case 'staff':
                $headers = ['user_id', 'username', 'email', 'name', 'phone', 'nif', 'role', 'account_status', 'created_at'];
                $rows = $this->csvDAO->exportStaff();
                break;

            case 'vehicles':
                $headers = ['vehicle_id', 'courier_username', 'vehicle_type', 'license_plate', 'model', 'max_weight_kg', 'max_vol_m3', 'approval_status', 'created_at'];
                $rows = $this->csvDAO->exportVehicles();
                break;

            case 'orders':
                $headers = [
                    'order_id', 'client_username', 'delivery_type',
                    'origin_address', 'origin_lat', 'origin_long',
                    'dest_address', 'dest_lat', 'dest_long',
                    'distance_km', 'declared_weight_kg', 'declared_volume_m3',
                    'price', 'status', 'notes', 'created_at'
                ];
                $rows = $this->csvDAO->exportOrders();
                break;

            default:
                throw new InvalidArgumentException("Unsupported entity.");
        }

        $filename = 'cms_' . $entity . '_' . date('Ymd_His') . '.csv';
        $content = $this->serializeCsv($headers, $rows);

        return [
            'filename' => $filename,
            'content'  => $content
        ];
    }

    private function buildTemplate(string $entity): array
    {
        switch ($entity) {
            case 'users':
                $headers = ['username', 'email', 'name', 'phone', 'nif', 'role', 'account_status', 'password'];
                $rows = [
                    ['client_demo_csv', 'client.csv@cms.pt', 'Mariana Costa', '912345678', '245678901', 'client', 'active', 'Cms12345!'],
                    ['courier_demo_csv', 'courier.csv@cms.pt', 'Tiago Ferreira', '934567890', '256789012', 'courier', 'active', 'Cms12345!']
                ];
                break;

            case 'staff':
                $headers = ['username', 'email', 'name', 'phone', 'nif', 'account_status', 'password'];
                $rows = [
                    ['staff_demo_csv', 'staff.csv@cms.pt', 'Beatriz Almeida', '961234567', '267890123', 'active', 'Cms12345!']
                ];
                break;

            case 'vehicles':
                $headers = ['courier_username', 'vehicle_type', 'license_plate', 'model', 'max_weight_kg', 'max_vol_m3', 'approval_status'];
                $rows = [
                    ['courier1', 'Van', 'AB-12-CD', 'Peugeot Partner', '650.000', '3.3000', 'pending']
                ];
                break;

            case 'orders':
                $headers = [
                    'client_username', 'delivery_type',
                    'origin_address', 'origin_lat', 'origin_long',
                    'dest_address', 'dest_lat', 'dest_long',
                    'distance_km', 'declared_weight_kg', 'declared_volume_m3',
                    'price', 'status', 'notes'
                ];
                $rows = [
                    [
                        'client1', 'Standard',
                        'Rua de Santa Catarina 120, Porto', '41.148900', '-8.606400',
                        'Avenida da Liberdade 200, Lisboa', '38.720100', '-9.145900',
                        '313.50', '12.500', '0.0800',
                        '', 'pending_payment', 'Imported via CSV'
                    ]
                ];
                break;

            default:
                throw new InvalidArgumentException("Unsupported entity.");
        }

        return [
            'filename' => 'cms_' . $entity . '_template.csv',
            'content'  => $this->serializeCsv($headers, $rows)
        ];
    }

    private function serializeCsv(array $headers, array $rows): string
    {
        $fp = fopen('php://temp', 'r+');
        // UTF-8 BOM so Excel opens Portuguese accents properly
        fwrite($fp, "\xEF\xBB\xBF");
        fputcsv($fp, $headers, ',', '"', '\\');

        foreach ($rows as $row) {
            $ordered = [];
            foreach ($headers as $col) {
                $ordered[] = array_key_exists($col, $row) ? $row[$col] : ($row[array_search($col, $headers, true)] ?? '');
            }
            fputcsv($fp, $ordered, ',', '"', '\\');
        }

        rewind($fp);
        $csv = stream_get_contents($fp);
        fclose($fp);

        return $csv !== false ? $csv : '';
    }

    /* =========================================================
       CSV IMPORT
       ========================================================= */

    public function importCsv(string $entity, string $filePath, int $adminUserId): array
    {
        $entity = $this->validateEntity($entity);

        if (!is_readable($filePath)) {
            throw new InvalidArgumentException("Uploaded CSV file could not be read.");
        }

        $raw = file_get_contents($filePath);
        if ($raw === false || trim($raw) === '') {
            throw new InvalidArgumentException("The uploaded CSV file is empty.");
        }

        // Remove UTF-8 BOM if present
        $raw = preg_replace('/^\xEF\xBB\xBF/', '', $raw);

        // Auto-detect delimiter (comma vs semicolon from Excel)
        $firstLine = strtok($raw, "\r\n");
        $delimiter = substr_count((string) $firstLine, ';') > substr_count((string) $firstLine, ',') ? ';' : ',';

        $fp = fopen('php://temp', 'r+');
        fwrite($fp, $raw);
        rewind($fp);

        $rawHeaders = fgetcsv($fp, 0, $delimiter, '"', '\\');
        if (!is_array($rawHeaders) || count($rawHeaders) === 0) {
            fclose($fp);
            throw new InvalidArgumentException("CSV header row is missing or invalid.");
        }

        $headers = array_map(function ($h) {
            return strtolower(trim((string) $h));
        }, $rawHeaders);

        $inserted = 0;
        $updated  = 0;
        $errors   = [];
        $lineNum  = 1;

        while (($cells = fgetcsv($fp, 0, $delimiter, '"', '\\')) !== false) {
            $lineNum++;

            // Skip completely blank lines
            if (count($cells) === 1 && trim((string) $cells[0]) === '') {
                continue;
            }

            $row = [];
            foreach ($headers as $idx => $colName) {
                if ($colName !== '') {
                    $row[$colName] = isset($cells[$idx]) ? trim((string) $cells[$idx]) : '';
                }
            }

            try {
                $outcome = $this->processRow($entity, $row, $adminUserId);
                if ($outcome === 'inserted') {
                    $inserted++;
                } elseif ($outcome === 'updated') {
                    $updated++;
                }
            } catch (Throwable $e) {
                $errors[] = "Line {$lineNum}: " . $e->getMessage();
            }
        }

        fclose($fp);

        return [
            'entity'   => $entity,
            'inserted' => $inserted,
            'updated'  => $updated,
            'failed'   => count($errors),
            'errors'   => array_slice($errors, 0, 20)
        ];
    }

    private function processRow(string $entity, array $row, int $adminUserId): string
    {
        switch ($entity) {
            case 'users':
                return $this->importUserRow($row, false);
            case 'staff':
                return $this->importUserRow($row, true);
            case 'vehicles':
                return $this->importVehicleRow($row, $adminUserId);
            case 'orders':
                return $this->importOrderRow($row);
            default:
                throw new InvalidArgumentException("Unsupported entity.");
        }
    }

    private function importUserRow(array $row, bool $forceStaff): string
    {
        $username = $row['username'] ?? '';
        $email    = $row['email'] ?? '';
        $name     = $row['name'] ?? '';

        if ($username === '' || $email === '' || $name === '') {
            throw new InvalidArgumentException("Missing required columns (username, email, name).");
        }

        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            throw new InvalidArgumentException("Invalid email '{$email}'.");
        }

        if ($forceStaff) {
            $role = 'staff';
        } else {
            $role = strtolower($row['role'] ?? 'client');
            if (!in_array($role, ['client', 'courier'], true)) {
                throw new InvalidArgumentException("Invalid role '{$role}' for Users import (expected client or courier).");
            }
        }

        $status = strtolower($row['account_status'] ?? 'active');
        if (!in_array($status, ['pending', 'active', 'rejected'], true)) {
            throw new InvalidArgumentException("Invalid account_status '{$status}'.");
        }

        $phone = ($row['phone'] ?? '') !== '' ? $row['phone'] : null;
        $nif   = ($row['nif'] ?? '') !== '' ? $row['nif'] : null;

        if ($nif !== null && !preg_match('/^\d{9}$/', $nif)) {
            throw new InvalidArgumentException("NIF '{$nif}' must have exactly 9 digits.");
        }

        $plainPassword = $row['password'] ?? '';
        $existing = $this->csvDAO->findUserByUsernameOrEmail($username, $email);

        $passwordHash = null;
        if ($plainPassword !== '') {
            $passwordHash = password_hash($plainPassword, PASSWORD_DEFAULT);
        } elseif ($existing === null) {
            $passwordHash = password_hash('Cms12345!', PASSWORD_DEFAULT);
        }

        return $this->csvDAO->upsertUser([
            'username'       => $username,
            'email'          => $email,
            'name'           => $name,
            'phone'          => $phone,
            'nif'            => $nif,
            'role'           => $role,
            'account_status' => $status,
            'password_hash'  => $passwordHash
        ]);
    }

    private function importVehicleRow(array $row, int $adminUserId): string
    {
        $courierIdent = $row['courier_username'] ?? ($row['courier_id'] ?? '');
        $typeIdent    = $row['vehicle_type'] ?? ($row['type_id'] ?? '');
        $plate        = strtoupper(trim($row['license_plate'] ?? ''));
        $model        = $row['model'] ?? '';

        if ($courierIdent === '' || $typeIdent === '' || $plate === '' || $model === '') {
            throw new InvalidArgumentException("Missing required columns (courier_username, vehicle_type, license_plate, model).");
        }

        // Validate the license plate and vehicle model
        if (!preg_match('/^[A-Z0-9]{2}-[A-Z0-9]{2}-[A-Z0-9]{2}$/', $plate)) {
            throw new InvalidArgumentException(
                'License plate must use the format AA-00-AA.'
            );
        }

        if (mb_strlen($model) > 80) {
            throw new InvalidArgumentException(
                'Model cannot exceed 80 characters.'
            );
        }        
        
        $courierId = $this->csvDAO->findCourierId($courierIdent);
        if ($courierId === null) {
            throw new InvalidArgumentException("Courier '{$courierIdent}' not found.");
        }

        $vehicleType = $this->csvDAO->findVehicleType($typeIdent);
        if ($vehicleType === null) {
            throw new InvalidArgumentException("Vehicle type '{$typeIdent}' not found.");
        }

        $typeMaxWeight = (float) $vehicleType['max_weight_kg'];
        $typeMaxVol    = (float) $vehicleType['max_vol_m3'];

        // Validate numeric capacity values when provided
        foreach (['max_weight_kg', 'max_vol_m3'] as $column) {
            if (($row[$column] ?? '') !== '' && !is_numeric($row[$column])) {
                throw new InvalidArgumentException("Invalid {$column}.");
            }
        }

        $maxWeight = ($row['max_weight_kg'] ?? '') !== ''
            ? round((float) $row['max_weight_kg'], 3)
            : $typeMaxWeight;

        $maxVol = ($row['max_vol_m3'] ?? '') !== ''
            ? round((float) $row['max_vol_m3'], 4)
            : $typeMaxVol;

        if (!is_finite($maxWeight) || $maxWeight <= 0 || $maxWeight > $typeMaxWeight) {
            throw new InvalidArgumentException("max_weight_kg ({$maxWeight}) must be > 0 and <= {$typeMaxWeight} kg for {$vehicleType['type_name']}.");
        }

        if (!is_finite($maxVol) || $maxVol <= 0 || $maxVol > $typeMaxVol) {
            throw new InvalidArgumentException("max_vol_m3 ({$maxVol}) must be > 0 and <= {$typeMaxVol} m³ for {$vehicleType['type_name']}.");
        }

        // Imported vehicles must follow the normal Staff approval workflow
        $approvalStatus = 'pending';

        return $this->csvDAO->upsertVehicle([
            'courier_id'      => $courierId,
            'type_id'         => (int) $vehicleType['type_id'],
            'license_plate'   => $plate,
            'model'           => $model,
            'max_weight_kg'   => $maxWeight,
            'max_vol_m3'      => $maxVol,
            'approval_status' => $approvalStatus
        ], $adminUserId);
    }

    private function importOrderRow(array $row): string
    {
        $clientIdent   = $row['client_username'] ?? ($row['client_id'] ?? '');
        $originAddress = $row['origin_address'] ?? '';
        $destAddress   = $row['dest_address'] ?? '';

        if ($clientIdent === '' || $originAddress === '' || $destAddress === '') {
            throw new InvalidArgumentException("Missing required columns (client_username, origin_address, dest_address).");
        }

        // Re-importing an exported file must not duplicate its orders
        if (($row['order_id'] ?? '') !== '' && $this->csvDAO->orderExists((int) $row['order_id'])) {
            throw new InvalidArgumentException("Order #{$row['order_id']} already exists.");
        }

        $clientId = $this->csvDAO->findClientId($clientIdent);
        if ($clientId === null) {
            throw new InvalidArgumentException("Client '{$clientIdent}' not found.");
        }

        $deliveryType = $this->csvDAO->findDeliveryType($row['delivery_type'] ?? ($row['dtype_id'] ?? ''));
        if ($deliveryType === null) {
            throw new InvalidArgumentException("Delivery type not found in database.");
        }

        $tariff = $this->csvDAO->getActiveTariff();
        if ($tariff === null) {
            throw new InvalidArgumentException("No active tariff found in database.");
        }

        // GPS coordinates are required (Leaflet map and WP3 dispatch use them)
        foreach (['origin_lat', 'origin_long', 'dest_lat', 'dest_long'] as $column) {
            if (!is_numeric($row[$column] ?? '')) {
                throw new InvalidArgumentException("Missing or invalid {$column}.");
            }
        }

        $originLat  = (float) $row['origin_lat'];
        $originLong = (float) $row['origin_long'];
        $destLat    = (float) $row['dest_lat'];
        $destLong   = (float) $row['dest_long'];

        if (abs($originLat) > 90 || abs($destLat) > 90 || abs($originLong) > 180 || abs($destLong) > 180) {
            throw new InvalidArgumentException("Coordinates out of range.");
        }

        // Validate numeric shipment measurements
        foreach (['distance_km', 'declared_weight_kg', 'declared_volume_m3'] as $column) {
            if (!is_numeric($row[$column] ?? '')) {
                throw new InvalidArgumentException("Missing or invalid {$column}.");
            }
        }
        
        $distanceKm = round((float) ($row['distance_km'] ?? 0), 2);
        $weightKg   = round((float) ($row['declared_weight_kg'] ?? 0), 3);
        $volumeM3   = round((float) ($row['declared_volume_m3'] ?? 0), 4);
        
        if ($distanceKm <= 0 || $weightKg <= 0 || $volumeM3 <= 0) {
            throw new InvalidArgumentException("distance_km, declared_weight_kg, and declared_volume_m3 must all be > 0.");
        }

        // Validate the distance against the origin and destination
        $straightKm = DispatchService::distanceKm(
            $originLat,
            $originLong,
            $destLat,
            $destLong
        );

        if ($distanceKm < $straightKm * 0.95 || $distanceKm > $straightKm * 3 + 20) {
            throw new InvalidArgumentException(
                'The delivery distance does not match the origin and destination.'
            );
        }        
        
         // Calculate the price using the shared pricing service
        $pricingService = new PricingService();

        $pricing = $pricingService->calculatePrice(
            $distanceKm,
            $weightKg,
            $volumeM3,
            (int) $tariff['tariff_id']
        );

        $price = round(
            $pricing['price'] * (float) $deliveryType['price_multiplier'],
            2
        );

        if (!is_finite($price) || $price <= 0 || $price > 99999999.99) {
            throw new InvalidArgumentException(
                'The calculated price is outside the supported range.'
            );
        }
        
        // Imported orders always start as Pending payment: the client then
        // pays through WP1, so every paid order has a matching payment record
        $status = 'pending_payment';

        $notes = ($row['notes'] ?? '') !== '' ? $row['notes'] : null;

        return $this->csvDAO->insertOrder([
            'client_id'          => $clientId,
            'dtype_id'           => (int) $deliveryType['dtype_id'],
            'tariff_id'          => (int) $tariff['tariff_id'],
            'origin_address'     => $originAddress,
            'origin_lat'         => $originLat,
            'origin_long'        => $originLong,
            'dest_address'       => $destAddress,
            'dest_lat'           => $destLat,
            'dest_long'          => $destLong,
            'distance_km'        => $distanceKm,
            'declared_weight_kg' => $weightKg,
            'declared_volume_m3' => $volumeM3,
            'price'              => $price,
            'notes'              => $notes,
            'status'             => $status
        ]);
    }
}
