# Aura Facturas 3: el sistema de Helen (30-dic-2026)

**Para qué:** que Helen lleve AuraArt y el dinero de la casa en un solo sitio, fácil de anotar desde el teléfono. Aprobado por Eucar; Sombrero Activo sigue igual y AuraSmart Solar sale de aquí porque tiene su propia app.

**Caminos que se pensaron:** (1) ampliar Aura Facturas, elegido: clientes, facturas y usuarios ya están; (2) app aparte: Helen repetiría artículos y pagos; (3) partir de AuraSmart Solar: trae cosas de electricidad que aquí sobran.

**Reglas**
- **Inventario:** la existencia es la suma de los movimientos, nunca un número suelto. Al guardar una factura se descuenta; al cambiarla se corrige; al anularla vuelve. Las cotizaciones no descuentan. Vender sin existencia avisa pero no bloquea. Un producto puede llevar materiales (opcional) y también se descuentan. Las facturas de antes de empezar a contar un artículo no lo descuentan.
- **Dinero:** todo lo que entra o sale queda en `dinero`. Los pagos de facturas, alquileres y deudas entran solos. Borrar un pago lo deshace también en su origen.
- **Fijos:** semanal, quincenal (15 y 30), mensual, trimestral, anual o una sola vez. Al pagar se anota el gasto y pasa a la próxima fecha.
- **Deudas:** "debo" y "me deben". De cada pago se puede decir cuánto fue interés; eso no baja la deuda.
- **Dinero guardado:** una cuenta por persona. Nunca se suma con el dinero propio y no se puede sacar más de lo que hay.
- **Propiedades:** un inquilino a la vez. Cada mes sale su cobro; el pago cubre primero lo más viejo y lo que sobra adelanta meses. Luz, agua o mora se cobran como cargos aparte. El depósito se anota pero no es ingreso, y sigue a la vista hasta devolverlo. Cada propiedad muestra lo cobrado, lo gastado y lo que dejó en el año.
- **Impresoras:** cuidados por días o por uso (contador), con historial. El monitoreo va después, cuando se sepan los modelos.
- **Privacidad:** dinero y propiedades solo los ve quien tenga el permiso; el servidor lo exige. Un usuario nuevo no lo tiene.
- **Avisos:** uno al día, a partir de las 8 a. m., solo si hay algo. El aviso viaja vacío; el texto se pide con la sesión.
- Antes de cambiar la base se guarda `antes-de-v3.db`. AuraSmart Solar queda en "Quitados": se puede recuperar y sus facturas se conservan.
- Montos en centavos. Sin dependencias nuevas.
