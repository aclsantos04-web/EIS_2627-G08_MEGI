<?php

/* Responsável pelas validações e regras das encomendas antes de aceder à base de dados. */

/* OrderService
 * OrderService = verifica e prepara os dados da encomenda.
 * OrderDAO = executa as operações SQL.
 */

require_once __DIR__ . '/../dal/OrderDAO.php';
require_once __DIR__ . '/../dal/ProductDAO.php';

class OrderService
{
    private OrderDAO $orderDAO;
    private ProductDAO $productDAO;

    public function __construct()
    {
        $this->orderDAO = new OrderDAO();
        $this->productDAO = new ProductDAO();
    }

    /* ========================================================
       CRIAR ENCOMENDA
       ======================================================== */

    public function createOrder(
        int $clientId,
        int $deliveryTypeId,
        int $tariffId,
        string $originAddress,
        float $originLat,
        float $originLong,
        string $destAddress,
        float $destLat,
        float $destLong,
        float $distanceKm,
        float $price,
        array $products,
        ?string $notes
    ): int {

        // ---------- Origem e destino ----------

        $originAddress = trim($originAddress);
        $destAddress = trim($destAddress);

        if ($originAddress === '') {
            throw new InvalidArgumentException(
                'Origin address is required.',
                422
            );
        }

        if ($destAddress === '') {
            throw new InvalidArgumentException(
                'Destination address is required.',
                422
            );
        }

        if ($originLat < -90 || $originLat > 90) {
            throw new InvalidArgumentException(
                'Invalid origin latitude.',
                422
            );
        }

        if ($originLong < -180 || $originLong > 180) {
            throw new InvalidArgumentException(
                'Invalid origin longitude.',
                422
            );
        }

        if ($destLat < -90 || $destLat > 90) {
            throw new InvalidArgumentException(
                'Invalid destination latitude.',
                422
            );
        }

        if ($destLong < -180 || $destLong > 180) {
            throw new InvalidArgumentException(
                'Invalid destination longitude.',
                422
            );
        }


        // ---------- Distância ----------

        if ($distanceKm <= 0) {
            throw new InvalidArgumentException(
                'Distance must be greater than zero.',
                422
            );
        }


        // ---------- Tipo de entrega ----------

        if ($deliveryTypeId <= 0) {
            throw new InvalidArgumentException(
                'Invalid delivery type.',
                422
            );
        }


        // ---------- Produtos ----------

        if (empty($products)) {
            throw new InvalidArgumentException(
                'At least one product is required.',
                422
            );
        }

        $declaredWeightKg = 0;
        $declaredVolumeM3 = 0;

        foreach ($products as $item) {

            $productId = (int) ($item['product_id'] ?? 0);
            $quantity = (int) ($item['quantity'] ?? 0);

            if ($productId <= 0 || $quantity <= 0) {
                throw new InvalidArgumentException(
                    'Invalid product or quantity.',
                    422
                );
            }

            /*
             * Procura o produto usando também o clientId.
             * Assim um cliente não consegue adicionar à sua encomenda
             * um produto pertencente a outro cliente.
             */
            $product = $this->productDAO->getById(
                $productId,
                $clientId
            );

            if ($product === null) {
                throw new InvalidArgumentException(
                    'Product not found.',
                    404
                );
            }

            // Os totais são calculados através dos valores reais da BD
            $declaredWeightKg +=
                (float) $product['weight_kg'] * $quantity;

            $declaredVolumeM3 +=
                (float) $product['volume_m3'] * $quantity;
        }


        // ---------- Notas ----------

        $notes = $notes !== null
            ? trim($notes)
            : null;

        if ($notes === '') {
            $notes = null;
        }

        if ($notes !== null && strlen($notes) > 500) {
            throw new InvalidArgumentException(
                'Notes cannot exceed 500 characters.',
                422
            );
        }


        // ---------- Criar encomenda ----------

        $orderId = $this->orderDAO->create(
            $clientId,
            $deliveryTypeId,
            $tariffId,
            $originAddress,
            $originLat,
            $originLong,
            $destAddress,
            $destLat,
            $destLong,
            $distanceKm,
            $declaredWeightKg,
            $declaredVolumeM3,
            $price,
            $notes
        );


        // ---------- Associar produtos ----------

        foreach ($products as $item) {

            $this->orderDAO->addProduct(
                $orderId,
                (int) $item['product_id'],
                (int) $item['quantity']
            );
        }

        return $orderId;
    }
}
