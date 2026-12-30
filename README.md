# Aura Facturas

Facturas rápidas en carta (8.5x11) para varios negocios: datos, logo y diseño de cada uno, clientes, artículos, cotizaciones que pasan a factura, usuarios, guardado automático, imprimir, PDF y enviar por enlace. Desde la versión 3 también lleva inventario, dinero (gastos, fijos, deudas, dinero guardado), propiedades alquiladas e impresoras, con avisos al teléfono. Ver `docs/diseno-v3.md`.

- **Probar en la PC:** Node 22.13 o más nuevo, `npm start` y abrir http://localhost:3500
- **Pruebas:** `npm test`
- **Instalar en el servidor:** ver `deploy/instalar.sh`. Se actualiza solo desde `main` cada 5 minutos.
- **Datos:** en `/var/lib/aura-facturas` (nunca en este repositorio), con respaldo diario de los últimos 14 días en el mismo servidor.
- **Olvidé la clave:** un administrador la cambia en Ajustes > Usuarios. Si es la del administrador, en el servidor vaciar la tabla `usuarios` y entrar con el código de `/etc/aura-facturas.env`.
- **Copia antes de la versión 3:** `/var/lib/aura-facturas/antes-de-v3.db`.
- **Copia antes de la versión 2:** `/var/lib/aura-facturas/antes-de-v2.db`.
