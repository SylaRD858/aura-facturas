# Aura Facturas: diseño (18-dic-2026)

**Para qué:** que Eucar y su esposa hagan, impriman y envíen facturas rápido para sus negocios.

**Pedido:** datos de los negocios en 8.5x11, sección de negocios, sección de artículos (con artículos escritos a mano en la factura), número general, diseño editable por negocio y uno general, logos, en la web como las otras apps.

**Decisiones del constructor**
- El cliente abre solo su factura, con un enlace secreto.
- El número se asigna al guardar. Una factura se anula; solo la anulada se puede borrar, y si era la última su número se reutiliza.
- `public/hoja.js` arma la hoja una vez y de ahí salen pantalla, impresión y PDF.
- El encabezado usa los datos y el diseño actuales del negocio, también en facturas viejas.
- Sin comprobante fiscal (NCF). ITBIS apagado por defecto.
- Node 22 sin dependencias, SQLite integrado. El PDF se hace en el equipo de quien lo pide para no cargar el servidor.

**Versión 2 (18-dic-2026, pedida por Eucar):** usuario para cada persona (él administra), cotizaciones con número aparte que se convierten en una sola factura, sección de clientes, teléfonos como (829) 340-8040 y guardado automático de lo que está sin terminar, clientes, artículos, negocios y diseño.

**Versión 2.1:** sello del estado en la hoja (se apaga en Diseño), cotizaciones válidas 15 días si no se cambia, paso de factura a cotización y aviso cuando la pestaña bloquea descargas.

**Servicios mensuales (18-dic-2026, pedidos por Eucar):** un artículo se marca como mensual y se le pone a un cliente con fecha, precio y plazo. El servidor crea la factura en su día ("Pago de diciembre 2026") revisando cada 10 minutos; si estuvo apagado, se pone al día. El mismo cliente, negocio y día van en una sola factura. El adelanto hace una factura con los meses cubiertos y mueve el próximo cobro. Anular devuelve solo los meses que no han llegado. Enviar sigue siendo a mano: la lista "Mensualidades por enviar" lo recuerda.
