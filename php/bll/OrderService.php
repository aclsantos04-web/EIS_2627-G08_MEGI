<?php

/* Responsável pelas validações e regras das encomendas antes de aceder à base de dados. */

/* OrderService
 * OrderService = verifica e prepara os dados da encomenda.
 * OrderDAO = executa as operações SQL.
 */

require_once __DIR__ . '/../dal/OrderDAO.php';
require_once __DIR__ . '/../dal/ProductDAO.php';
require_once __DIR__ . '/../dal/DeliveryTypeDAO.php';
require_once __DIR__ . '/PricingService.php';

class OrderService
{
    private OrderDAO $orderDAO;
    private ProductDAO $productDAO;
    private DeliveryTypeDAO $deliveryTypeDAO;
    private PricingService $pricingService;

    public function __construct()
    {
        $this->orderDAO = new OrderDAO();
        $this->productDAO = new ProductDAO();
        $this->deliveryTypeDAO = new DeliveryTypeDAO();
        $this->pricingService = new PricingService();
    }

    /* ========================================================
       CRIAR ENCOMENDA
       ======================================================== */

    public function createOrder(
        int $clientId,
        int $deliveryTypeId,
        string $originAddress,
        float $originLat,
        float $originLong,
        string $destAddress,
        float $destLat,
        float $destLong,
        float $distanceKm,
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

        if (
            mb_strlen($originAddress) > 255 ||
            mb_strlen($destAddress) > 255
        ) {
            throw new InvalidArgumentException(
                'Addresses cannot exceed 255 characters.',
                422
            );
        }

        if (!is_finite($originLat) || $originLat < -90 || $originLat > 90) {
            throw new InvalidArgumentException(
                'Invalid origin latitude.',
                422
            );
        }

        if (!is_finite($originLong) || $originLong < -180 || $originLong > 180) {
            throw new InvalidArgumentException(
                'Invalid origin longitude.',
                422
            );
        }

        if (!is_finite($destLat) || $destLat < -90 || $destLat > 90) {
            throw new InvalidArgumentException(
                'Invalid destination latitude.',
                422
            );
        }

        if (!is_finite($destLong) || $destLong < -180 || $destLong > 180) {
            throw new InvalidArgumentException(
                'Invalid destination longitude.',
                422
            );
        }


        // ---------- Distância ----------

        if (
            !is_finite($distanceKm) ||
            $distanceKm <= 0 ||
            $distanceKm > 999999.99
        ) {
            throw new InvalidArgumentException(
                'Invalid delivery distance.',
                422
            );
        }

        $distanceKm = round($distanceKm, 2);


        // ---------- Tipo de entrega ----------

        if ($deliveryTypeId <= 0) {
            throw new InvalidArgumentException(
                'Invalid delivery type.',
                422
            );
        }

        // Procura o tipo de entrega na base de dados
        $deliveryType = null;

        foreach ($this->deliveryTypeDAO->getAll() as $type) {

            if ((int) $type['dtype_id'] === $deliveryTypeId) {
                $deliveryType = $type;
                break;
            }
        }

        if ($deliveryType === null) {
            throw new InvalidArgumentException(
                'Delivery type not found.',
                404
            );
        }

        $multiplier = (float) $deliveryType['price_multiplier'];

        if (!is_finite($multiplier) || $multiplier <= 0) {
            throw new RuntimeException(
                'Invalid delivery type price multiplier.'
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

        // Agrupa as quantidades caso o mesmo produto apareça várias vezes
        $productQuantities = [];

        foreach ($products as $item) {

            if (!is_array($item)) {
                throw new InvalidArgumentException(
                    'Invalid product data.',
                    422
                );
            }

            $productId = filter_var(
                $item['product_id'] ?? null,
                FILTER_VALIDATE_INT,
                ['options' => ['min_range' => 1]]
            );

            $quantity = filter_var(
                $item['quantity'] ?? null,
                FILTER_VALIDATE_INT,
                ['options' => [
                    'min_range' => 1,
                    'max_range' => 65535
                ]]
            );

            if ($productId === false || $quantity === false) {
                throw new InvalidArgumentException(
                    'Invalid product or quantity.',
                    422
                );
            }

            $productQuantities[$productId] =
                ($productQuantities[$productId] ?? 0) + $quantity;

            if ($productQuantities[$productId] > 65535) {
                throw new InvalidArgumentException(
                    'Product quantity exceeds the supported limit.',
                    422
                );
            }
        }

        foreach ($productQuantities as $productId => $quantity) {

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

        $declaredWeightKg = round($declaredWeightKg, 3);
        $declaredVolumeM3 = round($declaredVolumeM3, 4);


        // ---------- Notas ----------

        $notes = $notes !== null
            ? trim($notes)
            : null;

        if ($notes === '') {
            $notes = null;
        }

        if ($notes !== null && mb_strlen($notes) > 500) {
            throw new InvalidArgumentException(
                'Notes cannot exceed 500 characters.',
                422
            );
        }


        // ---------- Calcular preço ----------

        // Calcula o preço através da tarifa ativa e dos dados da encomenda
        $pricing = $this->pricingService->calculatePrice(
            $distanceKm,
            $declaredWeightKg,
            $declaredVolumeM3
        );

        $tariffId = $pricing['tariff_id'];

        // Aplica o multiplicador do tipo de entrega selecionado
        $price = round(
            $pricing['price'] * $multiplier,
            2
        );

        if (
            !is_finite($price) ||
            $price < 0 ||
            $price > 99999999.99
        ) {
            throw new InvalidArgumentException(
                'The calculated price is outside the supported range.',
                422
            );
        }


        // ---------- Criar encomenda ----------

        $this->orderDAO->beginTransaction();

        try {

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

            foreach ($productQuantities as $productId => $quantity) {

                $this->orderDAO->addProduct(
                    $orderId,
                    $productId,
                    $quantity
                );
            }


            // Confirma a criação da encomenda e a associação de todos os produtos
            $this->orderDAO->commit();

            return $orderId;

        } catch (Throwable $e) {

            // Anula as alterações caso ocorra um erro
            $this->orderDAO->rollback();

            // Propaga o erro para que possa ser tratado pela API
            throw $e;
        }
    }
}