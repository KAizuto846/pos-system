# ADR-0002 — Libro de movimientos de stock como única fuente de verdad

- **Estado:** Aceptado para implementación (2026-12-25).
- **Perfil autor:** ARCH / DATA (revisión POS).
- **Referencias:** `PLAN.md` P1-STOCK-02, P1-FEFO-01, P1-MONEY-01, D-01, D-04;
  `docs/adr/0001-sync-consistency.md`.

## 1. Contexto

- `prisma/schema.prisma` describe `StockMovement` como libro append-only y
  `Product.stock` como caché. Existe `applyStockMovements()` idempotente por
  `idempotencyKey`, pero la ruta de venta (`POST /api/sales`) hace
  `UPDATE products SET stock = stock - ?` directo y no escribe movimientos;
  la ruta de ajuste manual escribe el movimiento a mano y mueve la caché con
  SQL condicional. Hay varios escritores (venta, ajustes, recepción de
  pedidos, lotes, importación, apertura de cajas) y dos verdades potenciales.
- `consumeBatch()` ordena lotes por fecha y consume primero los vencidos
  (P1-FEFO-01).
- Los importes usan `Float` y se redondean en varios sitios (P1-MONEY-01).

## 2. Decisión

### 2.1 Un solo escritor canónico

1. **Toda** variación de existencias se registra como `StockMovement`
   (`delta` entero, `idempotencyKey` único, `reason`, `refType/refId`,
   `deviceId`).
2. `Product.stock` es **caché derivada**: solo se actualiza mediante
   `applyStockMovements(tx, [...])` o, dentro de la misma transacción,
   `tx.$executeRaw` acompañado del movimiento correspondiente. Ninguna ruta
   escribe `stock` sin su movimiento.
3. Invariante de conciliación:
   `sum(StockMovement.delta WHERE productId = P) === Product.stock` (la
   migración `20261213120000_stock_movements` ya insertó la apertura
   `apertura-<id>` para productos existentes; los productos nuevos la reciben
   al crearse).

### 2.2 Venta

Dentro de la transacción de la venta (`POST /api/sales`):

- Para cada línea, se calculan los deltas netos por producto. Si se abre una
  caja, se registran: caja `-1`, pieza `+pieces`, y luego la pieza vendida
  `-quantity`; la venta también descuenta `-quantity` del producto vendido.
- Se llama `applyStockMovements(tx, movements)` con
  `idempotencyKey = "sale:<idempotencyKey>:<productId>:<secuencia>"` (o
  `sale:<saleId>` si no hay key). Si la key ya existe (reintento), el
  movimiento no se reaplica y la venta tampoco se duplica (§2.6 ADR-0001).
- La caché se mueve en la misma transacción: no hay ventana en la que la
  venta exista sin su movimiento ni al revés.
- La política de stock insuficiente se conserva (**D-01 vigente**): la venta
  se permite, el stock puede quedar negativo y se crea `StockAlert` con el
  faltante. Queda pendiente la confirmación del propietario sobre alternativas
  (bloquear / por rol); el cambio de política es una sola condición en la
  ruta.
- El evento `sale` de sync (ADR-0001 §2.4) lleva los deltas y la consumición
  de lotes para que el receptor registre sus propios movimientos.

### 2.3 Lotes y FEFO

- `consumeBatch(tx, productId, qty, { now })`:
  - excluye lotes con `expiresAt < now` (política por defecto **D-04**:
    bloquear la salida de caducados);
  - ordena por `expiresAt ASC` y deja los lotes sin fecha al final;
  - devuelve `{ consumed: [{batchId, quantity}], remainingFree }` para
    auditoría;
  - no toca `Product.stock` (el caller lo hace con su movimiento).
- Los lotes caducados permanecen en inventario hasta un ajuste manual
  (`motivo = caducidad`), que genera su movimiento con `refType = "adjust"`.
  `expiry-checker` y `/api/stock-batches/check-expiry` siguen alertando.
- `addStock` (recepción de pedidos) registra movimiento `RECEPCION` con
  `idempotencyKey` determinista (`receive:<orderId>:<itemId>:<secuencia>`) y
  crea el lote; respeta `finalStock` como hoy. Las rutas de recepción y de
  ajuste se migran a este patrón en la misma tarea de POS si son escritores
  activos de stock.

### 2.4 Dinero

- Se mantiene `Float` en el esquema (D-08: cambiar a centavos enteros o
  `Decimal` exige migración aprobada). Se centraliza el redondeo en
  `src/lib/money.ts`:
  - `toCents(n)`, `fromCents(c)`, `round2(n)`, `roundTaxUp(n)` (ceil al
    entero, comportamiento actual de `tax-pricing.ts`),
  - los cálculos de línea, descuento, impuesto, total, cambio y caja usan
    centavos enteros y convierten una vez al final;
  - `Sale.total = sum(SaleItem.price × quantity) − Sale.discountTotal`
    (snapshot); `CashEntry.amount = Sale.total`; el cambio se recalcula en el
    servidor (`cashReceived − total`, nunca negativo) cuando el método afecta
    caja.
- Pruebas de propiedad (fast-check) verifican la conciliación al centavo con
  porcentajes, descuentos encadenados, múltiples impuestos y redondeo.

## 3. Invariantes verificables

1. Para todo producto: `sum(StockMovement.delta) === Product.stock`.
2. Una venta confirmada deja por cada producto tantos movimientos como
   componentes tenga (venta, apertura de caja, pieza) y todos con
   `idempotencyKey` única.
3. Reintentar el mismo checkout (misma `idempotencyKey`) no crea venta,
   movimiento, lote, caja ni alerta adicionales.
4. `consumeBatch` nunca consume de un lote con `expiresAt < now`.
5. `Sale.total`, `SaleItem.price`, `Sale.discountTotal`, `Sale.taxAmount`,
   `CashEntry.amount` y el cambio son consistentes al centavo.

## 4. Rollback

El libro de movimientos es aditivo: revertir el código deja los movimientos
escritos (no dañan). No se cambia el tipo de dato de dinero ni el esquema de
`Product`/`ProductBatch`, así que no hay migración destructiva que deshacer.

## 5. Riesgos residuales

- El stock negativo permitido (D-01) puede dejar la caché por debajo de la
  suma de lotes si se consume con lotes caducados excluidos; `consumeBatch` no
  falla, simplemente no consume lotes vencidos y el faltante queda como stock
  libre negativo. Documentado para decisión del propietario.
- La conciliación completa (`sum(delta) === stock`) puede fallar en bases
  históricas si alguna ruta antigua movió stock sin movimiento; se añade un
  reporte de conciliación (`/api/products/[id]/movements` ya existe) y una
  prueba de la ruta de ajuste; la corrección de datos históricos es una tarea
  manual aprobada (G-DATA).
