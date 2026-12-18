"""Physical stock reconciliation shared by the dashboard and detailed report."""

# Legacy order_release rows only released reservations; they did not receive stock.
LOT_BALANCES_SQL = """
    SELECT il.id AS lot_id, il.lot_no, il.variant_id, il.sku_id,
           ws.sku AS sku_code, ws.name AS sku_name,
           il.qty_on_hand,
           COALESCE(SUM(sm.qty_delta), 0)::int AS movements_sum,
           (SELECT sm2.reason FROM stock_movements sm2
             WHERE sm2.lot_id = il.id
             ORDER BY sm2.created_at DESC LIMIT 1) AS last_reason,
           (SELECT sm3.note FROM stock_movements sm3
             WHERE sm3.lot_id = il.id
             ORDER BY sm3.created_at DESC LIMIT 1) AS last_note,
           (SELECT sm4.created_at FROM stock_movements sm4
             WHERE sm4.lot_id = il.id
             ORDER BY sm4.created_at DESC LIMIT 1) AS last_at
    FROM inventory_lots il
    JOIN warehouse_skus ws ON ws.id = il.sku_id
    LEFT JOIN stock_movements sm ON sm.lot_id = il.id AND sm.reason <> 'order_release'
    WHERE NOT EXISTS (
        SELECT 1 FROM admin_archives aa
        WHERE (aa.resource_kind = 'lots' AND aa.resource_id = il.id)
           OR (aa.resource_kind = 'skus' AND aa.resource_id = il.sku_id)
    )
    GROUP BY il.id, il.lot_no, il.variant_id, il.sku_id, ws.sku, ws.name, il.qty_on_hand
"""
