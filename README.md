# Mis Finanzas Personales 1.0.0
Aplicación web en pesos chilenos con autenticación Supabase y publicación en GitHub Pages.

- **Inicio y Movimientos:** ingresos y gastos realizados o proyectados, filtros e indicadores.
- **Cuentas:** saldos iniciales editables y actualización de saldos según movimientos.
- **Tarjetas y líneas:** cupo, uso, fechas de facturación y pago, y archivo sin borrar datos.
- **Deudas y cuotas:** cronograma mensual, abonos acumulados y saldo pendiente. Registra el total pactado, incluidos intereses si corresponde. Los abonos no crean gastos ni modifican el cupo de tarjeta automáticamente.
- **Calendario:** cuotas pendientes, gastos proyectados con vencimiento y avisos de tarjetas.
- **Horas extra y sueldo:** horas por fecha en Chile, agrupadas por tipo y mes. El simulador usa las tarifas que tú indiques; el resultado es una estimación, no una liquidación.
- **Ahorros y reportes:** metas manuales, CSV de movimientos compatible con Excel y respaldo JSON de consulta sin claves.

La migración 1.0 se aplica antes de publicar el código. Las tablas financieras mantienen permisos por usuario. No ingreses números completos de tarjeta ni claves bancarias. Protege los respaldos descargados.

## Pruebas
La suite usa datos ficticios; no necesita una cuenta de producción. Ver `tests/`.

Con Node 22 o superior, ejecuta npm install y npm test dentro de tests/.
