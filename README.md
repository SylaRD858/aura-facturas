# Aura Facturas

Facturas rápidas en carta (8.5x11) para varios negocios: datos, logo y diseño de cada uno, artículos, número general, imprimir, PDF y enviar por enlace.

- **Probar en la PC:** Node 22.13 o más nuevo, `npm start` y abrir http://localhost:3500
- **Pruebas:** `npm test`
- **Instalar en el servidor:** ver `deploy/instalar.sh`. Se actualiza solo desde `main` cada 5 minutos.
- **Datos:** en `/var/lib/aura-facturas` (nunca en este repositorio), con respaldo diario de los últimos 14 días en el mismo servidor.
- **Olvidé la clave:** en el servidor, borrar la fila `clave` de la tabla `ajustes` y entrar con el código de `/etc/aura-facturas.env`.
