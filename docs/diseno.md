# Aura Facturas: diseño (18-dic-2026)

**Para qué:** que Eucar y su esposa hagan, impriman y envíen facturas rápido para sus negocios.

**Pedido:** datos de los negocios en 8.5x11, sección de negocios, sección de artículos (con artículos escritos a mano en la factura), número general, diseño editable por negocio y uno general, logos, en la web como las otras apps.

**Decisiones del constructor**
- Una sola clave para los dos. El cliente abre solo su factura, con un enlace secreto.
- El número se asigna al guardar. Una factura se anula; solo la anulada se puede borrar, y si era la última su número se reutiliza.
- `public/hoja.js` arma la hoja una vez y de ahí salen pantalla, impresión y PDF.
- El encabezado usa los datos y el diseño actuales del negocio, también en facturas viejas.
- Sin comprobante fiscal (NCF). ITBIS apagado por defecto.
- Node 22 sin dependencias, SQLite integrado. El PDF se hace en el equipo de quien lo pide para no cargar el servidor.
