# Contexto del Proyecto: Microservicio Check-in / Check-out (Equipo 11)

## Descripción General
Microservicio de **Recepción (Check-in y Check-out)** para el ecosistema del crucero **Sierra Madre Resort & Casino** (`PR11`).
- **Repositorio Activo (Integración Real):** `https://github.com`
- **Repositorio de Respaldo (Congelado con Mocks):** `https://github.com`
- **URL de Producción (Render):** `https://onrender.com`
- **Documentación Swagger:** `/docs` (`docs/swagger.json` v1.2.0)
- **Health Check:** `/health`

---

## Arquitectura y Stack Tecnológico
- **Runtime & Framework:** Node.js 20 (ESM) + Express (`src/app.js`, `src/index.js`).
- **Arquitectura en Capas:**
  - `src/routes/`: Definición de endpoints REST (`/health`, `/api/check-in/*`).
  - `src/controllers/`: Manejo de peticiones HTTP, respuestas estandarizadas y validación de entrada con **Zod** (`src/validators/`).
  - `src/services/checkin.service.js`: Lógica de negocio, transacciones SQL y cliente HTTP saliente (`fetchExternalService` con trazabilidad `[OUTBOUND REQUEST]` / `[INBOUND RESPONSE]`).
  - `src/db/`: Cliente PostgreSQL (`client.js` usando `pg.Pool`) y script de creación de tablas (`migrate.js`).
  - `public/index.html`: Interfaz web de Recepción y Gerente conectada directamente a los endpoints reales (sin datos ficticios ni *mocks*).
- **Contenerización y CI/CD:**
  - `Dockerfile`: Imagen multi-etapa `node:20-slim`. Ejecuta `npm run migrate && npm start` al arrancar (sin `seed`).
  - `render.yaml`: Configuración de despliegue en Render (`sync: false` para secretos y URLs externas).
  - `.github/workflows/ci.yml`: Ejecuta `npm run lint` y `npm run test` (Vitest + Supertest) en cada `push` o `pull_request`.

---

## Base de Datos (PostgreSQL)
Migrado completamente de SQLite (`@libsql/client`) a **PostgreSQL (`pg`)**. Se eliminó `src/db/seed.js` para operar únicamente con datos reales.
- **Tablas definidas en `src/db/migrate.js`:**
  1. `check_in_groups` (`id`, `group_code`, `status`, `created_at`)
  2. `passengers` (`id`, `group_id`, `first_name`, `last_name`, `document_number`, `birth_date`, `is_vip`)
  3. `cabins` (`id`, `cabin_number`, `deck`, `capacity`, `occupied`) — se sincroniza dinámicamente mediante `ON CONFLICT (id) DO UPDATE` al consultar disponibilidad real.
  4. `check_ins` (`id`, `passenger_id`, `cabin_id`, `status`, `qr_payload`, `updated_at`)
  5. `payments` (`id`, `check_in_id`, `external_transaction_id`, `amount_cents`, `concept`, `status`, `created_at`)
  6. `luggage` (`id`, `check_in_id`, `bag_count`, `total_weight_kg`, `extra_fee_cents`, `created_at`)

---

## Variables de Entorno (`src/config/env.js`)
Validadas al arrancar mediante Zod:
- `PORT`: Puerto del servidor (default `3000`).
- `NODE_ENV`: `development` | `production` | `test`.
- `DATABASE_URL`: Cadena de conexión a PostgreSQL (`postgresql://...`).
- `PUBLIC_URL`: URL pública del servicio para generar el enlace del QR (`https://onrender.com`).
- `RESERVATIONS_URL`: Endpoint `POST` del microservicio de Reservaciones.
- `BANK_URL`: Endpoint `POST` del microservicio de Banco.
- `CABIN_AVAILABILITY_URL`: Endpoint `GET` base de disponibilidad de Cabinas (`/:cabinId`).
- `CABIN_CHECKOUT_URL`: Endpoint `GET` base de reporte de daños/cargos de Cabinas (`/:cabinId`).

---

## Endpoints Expuestos (`/api/check-in`)
- `POST /api/check-in/initiate` — Inicia check-in validando grupo y regla de mayoría de edad (`ST01`).
- `POST /api/check-in/confirm-reservation` — Envía solicitud de confirmación a Reservaciones (`ST05`).
- `POST /api/check-in/pay` — Envía cargo al microservicio de Banco y registra pago (`ST04`).
- `GET /api/check-in/cabins` — Lista cabinas registradas localmente.
- `POST /api/check-in/cabin` — Consulta disponibilidad al microservicio de Cabinas y asigna (`ST06`).
- `POST /api/check-in/luggage` — Registra maletas y valida límites de peso/piezas (`ST07`).
- `POST /api/check-in/checkout` — Consulta reporte de daños a Cabinas y liquida cargos extra con Banco (`ST08`-`ST12`).
- `GET /api/check-in/boarding-pass/:id` — Renderiza vista HTML del pase de abordar.
- `GET /api/check-in/:id/qr` — Genera código QR en Base64 (`SU02`).

---

## Estado Actual y Próximos Pasos
- **Completado:** Eliminación total de `/api/mock` y `seed.js`; migración a `pg`; limpieza de `public/index.html`; pipeline de CI/CD en verde (`7/7` tests pasando).
- **Pendiente:**
  1. Crear la instancia de PostgreSQL en Render y configurar `DATABASE_URL` en el panel **Environment** del servicio web.
  2. Crear endpoint receptor (ej. `POST /api/check-in/reservations`) para registrar en `check_in_groups` y `passengers` las reservaciones reales enviadas por el equipo de Reservaciones.
  3. Integrar envío saliente hacia el microservicio de **Embarque** (`DATOS_PASAJERO`) al finalizar el check-in.

## Estado Actual de Integración (Sin Mocks)
- **Rutas eliminadas:** Se eliminó `src/routes/mock.route.js` y se removió `/api/mock` de `src/app.js` (el respaldo con mocks quedó congelado en `brian-adib/Check-In-Sierra-Madre`).
- **Servicios actualizados (`src/services/checkin.service.js`):** Se reemplazaron las URLs locales por `process.env.RESERVATIONS_URL`, `BANK_URL`, `CABIN_AVAILABILITY_URL` y `CABIN_CHECKOUT_URL` con helper `fetchExternalService` (logs `[OUTBOUND REQUEST]` / `[INBOUND RESPONSE]`).
- **Pendiente:** Revisar `src/config/env.js` y `public/index.html` para limpiar cualquier referencia a `/api/mock`.

## Actualización de Configuración (`src/config/env.js`)
- Se agregaron al esquema de validación Zod en `src/config/env.js` las variables `RESERVATIONS_URL`, `BANK_URL`, `CABIN_AVAILABILITY_URL` y `CABIN_CHECKOUT_URL` con URLs por defecto para evitar que el servidor falle si falta alguna en producción.
- **Siguiente paso:** Revisar el código fuente de `public/index.html` y la carpeta `tests/` para asegurar que ninguna prueba o botón llame a `/api/mock`.


## Actualización de Pruebas Automatizadas (`tests/integration.test.js`)
- Se actualizó `vi.stubGlobal('fetch')` en `tests/integration.test.js` para eliminar referencias a `/api/mock/...` y adaptar el stub al formato `response.text()` de `fetchExternalService`.
- **Estado:** Listo para despliegue en Render y conexión en vivo mediante variables de entorno (`RESERVATIONS_URL`, `BANK_URL`, `CABIN_AVAILABILITY_URL`, `CABIN_CHECKOUT_URL`).

## Corrección de Ruta `/pay` y URL de Pase de Abordar (QR)
- **`src/services/checkin.service.js`:** Se corrigió la URL generada en `generateQR` para apuntar correctamente a `${baseUrl}/api/check-in/boarding-pass/${checkInId}` (usando `process.env.PUBLIC_URL` o `https://onrender.com`).
- **`src/routes/checkin.route.js`:** Se conectó el endpoint `POST /api/check-in/pay` al controlador `pay` existente.

## Soporte para Turso (BD en la Nube) y Actualización de Swagger
- **`src/config/env.js` y `src/db/client.js`:** Se agregó soporte para `DATABASE_AUTH_TOKEN` y `PUBLIC_URL`, permitiendo conectar `@libsql/client` tanto a `file:local.db` en desarrollo como a una base de datos Turso persistente en Render.
- **`docs/swagger.json`:** Actualizado a v1.2.0 sin referencias a mocks y documentando todos los endpoints reales (`/initiate`, `/confirm-reservation`, `/pay`, `/cabins`, `/cabin`, `/luggage`, `/checkout`, `/boarding-pass/{id}`, `/{id}/qr`).

## Limpieza de Seed y Preparación para PostgreSQL (`Dockerfile` y `render.yaml`)
- **`Dockerfile`:** Se eliminó `npm run seed` del comando de arranque (`CMD`) para evitar la carga de datos ficticios (`FAM-001` a `FAM-010`) en producción.
- **`render.yaml`:** Se reemplazó `DATABASE_URL: "file:local.db"` por `sync: false` junto con las URLs de los microservicios externos para gestionar la conexión real a PostgreSQL desde el panel de Render.
- **Siguiente paso:** Revisar `package.json` y migrar la capa de base de datos (`src/db/client.js`, `src/db/migrate.js` y consultas en `checkin.service.js`) de `@libsql/client` (SQLite) a `pg` (PostgreSQL).

## Migración Completa de Lógica a PostgreSQL (`checkin.service.js` y `tests/`)
- **`src/services/checkin.service.js`:** Todas las consultas SQL y transacciones (`BEGIN`, `COMMIT`, `ROLLBACK`) fueron migradas a `pg` (`pool.query` con parámetros `$1, $2...`). Se agregó `ON CONFLICT (id) DO UPDATE` en `assignCabin` para registrar cabinas reales conforme lleguen del microservicio de Cabinas sin depender de datos pre-cargados.
- **`tests/integration.test.js`:** Se añadieron stubs de `pool.query` y `pool.connect` para ejecutar pruebas automatizadas sin requerir una base de datos PostgreSQL levantada.
- **Siguiente paso:** Crear la instancia de PostgreSQL (en Render o Neon) y configurar `DATABASE_URL` en el panel Environment de Render.

## Actualización de CI/CD en GitHub Actions (`.github/workflows/ci.yml`)
- Se eliminaron los pasos `npm run migrate` y `npm run seed` del pipeline de CI (ya que las migraciones reales corren al arrancar el contenedor en Render contra PostgreSQL).
- Se actualizó `DATABASE_URL` en el `.env` temporal del CI al formato `postgresql://...` para cumplir con la validación de Zod en `env.js`.

## Limpieza de Frontend (`public/index.html`)
- Se eliminaron las reservaciones ficticias (`FAM-001` a `FAM-010`) y las cabinas simuladas en `catch()`.
- Se conectó el dashboard al flujo real de Check-in (`POST /api/check-in/initiate`, `/confirm-reservation`, `/cabin`, `/luggage`, `/{id}/qr`) y al endpoint real de Check-out (`POST /api/check-in/checkout`).

## Base de Datos Oficial (PostgreSQL en Neon - 16 Tablas PR11)
Implementado exactamente según el Modelo Relacional y Diccionario de Datos oficial del Equipo 11:
- **Check-in (10 tablas):** `Pasajero`, `Cabina`, `Reservacion`, `Registro_checkin`, `solicitud_correcion`, `decision_excepcion`, `Solicitud_cabina`, `Envio_equipaje`, `Pieza_equipaje`, `reporte_error_equipaje`.
- **Check-out y Pagos (6 tablas):** `reporte_estado`, `cuenta`, `cargo`, `cobro`, `deposito`, `comprobante`.
- **Pendiente inmediato:** Adaptar `src/services/checkin.service.js`, `src/validators/checkin.validator.js` y `tests/integration.test.js` para consultar e insertar directamente sobre estas 16 tablas oficiales.

## Adaptador Tolerante (ACL) y Conexión Completa a las 16 Tablas Oficiales
- **Esquema PostgreSQL (`src/db/migrate.js`):** Se agregaron columnas `payload_externo JSONB` en `Reservacion`, `Cabina`, `reporte_estado` y `deposito` para conservar el JSON crudo recibido de otros equipos sin perder compatibilidad con las 16 tablas del modelo relacional.
- **Endpoint Receptor (`POST /api/check-in/reservations`):** Implementado con Lector Tolerante (Zod `.passthrough()`) capaz de recibir pasajeros individuales o familias completas (`pasajeros` / `passengers`) con variantes de campos en español o inglés y registrarlos automáticamente en `Cabina`, `Pasajero` y `Reservacion`.
- **Servicios y Pruebas (`checkin.service.js`, `tests/integration.test.js`):** Todo el flujo de Check-in, Equipaje, Pagos, QR y Check-out opera ahora directamente sobre las 16 tablas oficiales (`Registro_checkin`, `Solicitud_cabina`, `Envio_equipaje`, `Pieza_equipaje`, `reporte_estado`, `cuenta`, `cargo`, `cobro`, `deposito`, `comprobante`).


## Documentación Swagger Actualizada (`docs/swagger.json` v1.3.0)
- Se documentó el endpoint receptor `POST /api/check-in/reservations` con esquema de ejemplo para familias completas (`pasajeros`) y campos tolerantes.
- Se actualizaron los tipos y ejemplos de `checkInId` a enteros (`SERIAL`) en `/confirm-reservation`, `/pay`, `/cabin`, `/luggage`, `/checkout`, `/boarding-pass/{id}` y `/{id}/qr`.

## Base de Datos en la Nube (Neon) y Despliegue en Vivo (Render)
- **Base de Datos PostgreSQL en Neon (`cruceroE11-db`):** Conectada mediante `DATABASE_URL` en el panel **Environment** de Render. Al iniciar el contenedor, `npm run migrate` creó exitosamente las **16 tablas oficiales PR11** con soporte de columnas tolerantes `payload_externo JSONB`.
- **Despliegue en Render:** Servicio activo y en línea en `https://onrender.com` (`Deploy succeeded | Live`).
- **Documentación Swagger (`docs/swagger.json` v1.3.0):** Actualizado con el endpoint receptor `POST /api/check-in/reservations` (Adaptador Tolerante ACL), ejemplos con IDs enteros reales y configurado con `https://onrender.com` como servidor principal por defecto.
- **Pruebas Automatizadas:** Suite completa de `8/8` tests pasando en verde (`tests/health.test.js` y `tests/integration.test.js`).

# Contexto del Proyecto: Microservicio Check-in / Check-out (Equipo 11)

## Descripción General
Microservicio de **Recepción (Check-in y Check-out)** para el ecosistema del crucero **Sierra Madre Resort & Casino** (`PR11`).
- **Repositorio Activo (Integración Real):** `https://github.com`
- **Repositorio de Respaldo (Congelado con Mocks):** `https://github.com`
- **URL de Producción (Render):** `https://onrender.com` (`Deploy succeeded | Live`)
- **Documentación Swagger:** `https://onrender.com/docs` (`docs/swagger.json` v1.3.0)
- **Health Check:** `https://onrender.com/health`

---

## Arquitectura y Stack Tecnológico
- **Runtime & Framework:** Node.js 20 (ESM) + Express (`src/app.js`, `src/index.js`).
- **Arquitectura en Capas + Anti-Corruption Layer (ACL):**
  - `src/routes/checkin.route.js`: Endpoints REST bajo `/api/check-in`.
  - `src/controllers/checkin.controller.js`: Manejo HTTP y respuestas estandarizadas.
  - `src/validators/checkin.validator.js`: Validación tolerante con **Zod** (`.passthrough()` para aceptar campos adicionales de otros microservicios sin rechazar peticiones).
  - `src/services/checkin.service.js`: Lógica de negocio, transacciones SQL y cliente HTTP saliente (`fetchExternalService` con trazabilidad `[OUTBOUND REQUEST]` / `[INBOUND RESPONSE]`).
  - `src/db/`: Cliente PostgreSQL (`client.js` usando `pg.Pool` con SSL) y script de creación de tablas (`migrate.js`).
  - `public/index.html`: Interfaz web de Recepción y Gerente conectada directamente a los endpoints reales (sin datos ficticios ni *mocks*).
- **Contenerización y CI/CD:**
  - `Dockerfile`: Imagen multi-etapa `node:20-slim`. Ejecuta `npm run migrate && npm start` al arrancar (sin `seed`).
  - `render.yaml`: Configuración de despliegue en Render (`sync: false` para secretos y URLs externas).
  - `.github/workflows/ci.yml`: Ejecuta `npm run lint` y `npm run test` (Vitest + Supertest, `8/8` pruebas pasando en verde).

---

## Base de Datos Oficial (PostgreSQL en Neon - 16 Tablas PR11)
Alojada en **Neon** (`cruceroE11-db`, región Oregon) y conectada vía `DATABASE_URL` en Render. Implementada según el Modelo Relacional y Diccionario de Datos oficial del Equipo 11:
- **Check-in (10 tablas):** `Pasajero`, `Cabina`, `Reservacion`, `Registro_checkin`, `solicitud_correcion`, `decision_excepcion`, `Solicitud_cabina`, `Envio_equipaje`, `Pieza_equipaje`, `reporte_error_equipaje`.
- **Check-out y Pagos (6 tablas):** `reporte_estado`, `cuenta`, `cargo`, `cobro`, `deposito`, `comprobante`.
- **Soporte ACL (`JSONB`):** Las tablas `Reservacion`, `Cabina`, `reporte_estado` y `deposito` incluyen la columna `payload_externo JSONB` para conservar intactos los JSON enviados por otros equipos.
- **Estado de Datos:** Verificada en vivo mediante Swagger (`POST /api/check-in/reservations` -> `201 Created`) y posteriormente limpiada mediante `TRUNCATE TABLE ... RESTART IDENTITY CASCADE` (las 16 tablas están en cero e IDs reiniciados a `1`, listas para recibir datos reales en clase).

---

## Variables de Entorno (`src/config/env.js`)
- `PORT`: Puerto del servidor (`3000`).
- `NODE_ENV`: `development` | `production` | `test`.
- `DATABASE_URL`: Cadena de conexión a PostgreSQL en Neon.
- `PUBLIC_URL`: `https://onrender.com` (usada para generar la URL del QR).
- `RESERVATIONS_URL`: Endpoint `POST` del microservicio de Reservaciones.
- `BANK_URL`: Endpoint `POST` del microservicio de Banco.
- `CABIN_AVAILABILITY_URL`: Endpoint `GET` base de disponibilidad de Cabinas (`/:cabinId`).
- `CABIN_CHECKOUT_URL`: Endpoint `GET` base de reporte de daños/cargos de Cabinas (`/:cabinId`).

---

## Endpoints Expuestos (`/api/check-in`)
- `POST /api/check-in/reservations` — **Receptor ACL:** Recibe pasajeros individuales o familias completas desde Reservaciones y los guarda en `Cabina`, `Pasajero` y `Reservacion`.
- `POST /api/check-in/initiate` — Inicia check-in validando reserva y regla de mayoría de edad (`ST01`).
- `POST /api/check-in/confirm-reservation` — Envía solicitud de confirmación a Reservaciones (`ST05`).
- `POST /api/check-in/pay` — Envía cargo al microservicio de Banco y registra en `cargo`, `cobro`, `deposito` y `comprobante` (`ST04`).
- `GET /api/check-in/cabins` — Lista cabinas registradas localmente.
- `POST /api/check-in/cabin` — Consulta disponibilidad a Cabinas, registra en `Solicitud_cabina` y asigna (`ST06`).
- `POST /api/check-in/luggage` — Registra maletas en `Envio_equipaje` y `Pieza_equipaje` (`ST07`).
- `POST /api/check-in/checkout` — Consulta reporte de daños a Cabinas (`reporte_estado`), cobra cargos extra con Banco y cierra `cuenta` (`ST08`-`ST12`).
- `GET /api/check-in/boarding-pass/:id` — Renderiza vista HTML del pase de abordar.
- `GET /api/check-in/:id/qr` — Genera código QR en Base64 (`SU02`).

---

## Pendientes para Próxima Sesión
1. Agregar variable `BOARDING_URL` e integrar envío saliente hacia el microservicio de **Embarque (`CHK-EMB`)** con la interfaz `DATOS_PASAJERO` al completar el check-in / generar QR.
2. Configurar en **Render -> Environment** las URLs reales (`RESERVATIONS_URL`, `BANK_URL`, `CABIN_AVAILABILITY_URL`, `CABIN_CHECKOUT_URL`, `BOARDING_URL`) en cuanto los demás equipos compartan sus enlaces.

## Listado de Reservaciones y Conexión Saliente a Embarque (`CHK-EMB`)
- **Variables de Entorno (`src/config/env.js`, `.env.example`, `render.yaml`):** Se agregó `BOARDING_URL` para apuntar al microservicio de Embarque.
- **Nuevo Endpoint (`GET /api/check-in/reservations`):** Devuelve las reservaciones y pasajeros registrados en PostgreSQL (`Reservacion`, `Pasajero`, `Cabina`, `Registro_checkin`) para poblar dinámicamente el Dashboard del frontend.
- **Integración Embarque (`generateQR` en `checkin.service.js`):** Al generar el código QR (`SU02`), el backend consulta los datos completos del pasajero y su equipaje y envía el payload `DATOS_PASAJERO` (`noCabina`, `horaRecepcion`, `noReservacion`, `nombreCompleto`, `tipoEquipaje`, `estado`) hacia `BOARDING_URL` de forma tolerante (no bloquea la entrega del QR si Embarque aún no está en línea).
- **Pruebas (`tests/integration.test.js`):** Ampliadas a `9/9` pruebas pasando en verde cubriendo `GET /reservations` y el envío saliente hacia Embarque.

## Listado de Reservaciones (`GET /reservations`) y Envío a Embarque (`CHK-EMB`)
- **`src/config/env.js`, `.env.example`, `render.yaml`:** Agregada variable `BOARDING_URL` para conectar con el microservicio de Embarque.
- **Nuevo Endpoint (`GET /api/check-in/reservations`):** Consulta `Reservacion`, `Pasajero`, `Cabina` y `Registro_checkin` para mostrar en el Dashboard las reservaciones reales recibidas.
- **Envío a Embarque (`generateQR` en `checkin.service.js`):** Al generar el pase QR (`SU02`), envía `DATOS_PASAJERO` (`noCabina`, `horaRecepcion`, `noReservacion`, `nombreCompleto`, `tipoEquipaje`, `estado`) hacia `BOARDING_URL` de forma tolerante.


### Actualización de Servicios, Integración con Embarque y Pruebas (Paso 1 Completado)
- **`src/services/checkin.service.js`:**
  - Implementado `getAllReservations()` consultando `Reservacion`, `Pasajero`, `Cabina` y `Registro_checkin` en Neon para alimentar `GET /api/check-in/reservations`.
  - Actualizado `generateQR(checkInId)` con envío saliente HTTP `POST` tolerante a fallos (`try/catch`) hacia `BOARDING_URL` con el contrato oficial `DATOS_PASAJERO` (`evento`, `noCabina`, `horaRecepcion`, `noReservacion`, `nombreCompleto`, `tipoEquipaje`, `estado`).
- **`tests/integration.test.js`:**
  - Suite actualizada en Vitest (9 tests totales en verde junto con `health.test.js`), validando `GET /api/check-in/reservations` y la notificación saliente hacia `BOARDING_URL`.

  ### Actualización de Dashboard Web y Documentación OpenAPI (Pasos 2 y 3 Completados)
- **`public/index.html`:**
  - Conectado el Dashboard de Recepción a `GET /api/check-in/reservations` para listar en tiempo real las reservaciones almacenadas en PostgreSQL (Neon) con botón de inicio/continuación rápida de Check-in en un clic.
  - Garantizado que `currentCheckInId` almacene siempre un entero `SERIAL` limpio (`Number(ids[0])`) para los endpoints `/confirm-reservation`, `/cabin`, `/luggage`, `/{id}/qr` y `/checkout`.
  - Agregada traza de sincronización con Embarque (`CHK-EMB`) en el panel flotante de tráfico de microservicios al generar el QR.
- **`docs/swagger.json`:**
  - Documentado el endpoint `GET /api/check-in/reservations` y la notificación saliente `DATOS_PASAJERO` hacia `BOARDING_URL` en `GET /api/check-in/{id}/qr`.

  ### Tolerancia a Fallos / Patrón Fallback en Microservicios Externos
- **`src/services/checkin.service.js`:**
  - Implementado manejo de contingencia (*Fallback*) cuando los servicios vecinos (`RESERVATIONS_URL`, `CABIN_AVAILABILITY_URL`, `CABIN_CHECKOUT_URL`, `BANK_URL`) están caídos o inaccesibles, diferenciando fallos de red (`fetch failed`) de rechazos reales de negocio (`400`, `402`, `409`).
  - Cuando **Banco** no responde, el pago se registra en `deposito` con estado `Pendiente` (y `cuenta` como `Pendiente de cobro` en Check-out), notificando el adeudo pendiente sin interrumpir la operación.
  - Cuando **Reservaciones** o **Cabinas** no responden, se aprueba localmente en modo contingencia (`PENDING_SYNC` / `Asignada (Pendiente Sync)`).
- **`tests/integration.test.js`:**
  - Agregada prueba de tolerancia a fallos verificando el registro de pago `Pendiente` ante caída del microservicio de Banco (10 tests totales en verde).

### Validación Tolerante de Variables de Entorno en Despliegue
- **`src/config/env.js`:**
  - Implementado helper `optionalServiceUrl(defaultUrl)` en el esquema de Zod para limpiar espacios (`trim()`) y aplicar respaldo automático si alguna variable de microservicio externo en Render (`RESERVATIONS_URL`, `BANK_URL`, `CABIN_AVAILABILITY_URL`, `CABIN_CHECKOUT_URL`, `BOARDING_URL`) se deja vacía o con texto placeholder mientras los demás equipos publican sus URLs.

### Ajuste de Longitud VARCHAR(15) en Fallback de Cabinas y Cuenta
- **`src/services/checkin.service.js`:**
  - Ajustados los textos de estado de contingencia en `Solicitud_cabina.resultado` (`'Pendiente Sync'`, 14 caracteres) y `cuenta.estado` (`'Pendiente'`, 9 caracteres) para respetar la restricción `VARCHAR(15)` del esquema PR11 en PostgreSQL (Neon).
  
  ### Corrección de URL Pública en Generación de Código QR
- **`src/services/checkin.service.js`:**
  - Corregido el dominio base en `generateQR(checkInId)` hacia `sierra-madre-checkin.onrender.com/api/check-in/boarding-pass/{id}` y habilitada la regeneración/actualización automática de `qr_payload` en PostgreSQL (Neon) al solicitar el pase de abordar.

  ### Exportación de Formato Oficial FR011 y Limpieza de Codificación UTF-8
- **`public/index.html`:**
  - Conectado `generarFR011()` con los datos reales cargados desde PostgreSQL (Neon) (`nombre_completo`, `num_cabina`, `nacionalidad`, `piezas` y `peso`) y agregado botón de exportación tanto en el Paso 1, Paso 4 como en el panel lateral de resumen del asistente.
  - Restaurada codificación UTF-8 limpia en toda la interfaz web.

  ### Exportación de Formato FR011, Limpieza de Servicio y Suite de 10 Pruebas en Verde
- **`src/services/checkin.service.js`:**
  - Restaurado `sendToReservations(checkInId)`, eliminada declaración duplicada de `processCheckout` y corregido acceso a filas (`rows`) en consultas PostgreSQL.
  - Mantenido contrato de payload hacia Banco (`numTarjeta`, `nomCompleto`, `CVV`, `ctaDest`, `Monto`) y `COALESCE` de cabina en `generateQR`.
- **`public/index.html`:**
  - Conectado `generarFR011()` con los datos reales de la reservación desde Neon (`nombre_completo`, `num_cabina`, `nacionalidad`, `equipaje`) y restaurada codificación UTF-8 limpia.
- **`tests/integration.test.js`:**
  - Ajustado mock de consulta `generateQR` en Vitest; suite completa de 10 tests pasando en verde.

### Corrección de Llave Primaria en Subconsulta de Cabina (`generateQR`)
- **`src/services/checkin.service.js`:** Corregida referencia de columna de ordenamiento en `generateQR(checkInId)` de `sc.id_solicitud` a `sc.id_solicitud_cab` conforme al esquema oficial de `Solicitud_cabina` en `src/db/migrate.js`.

### Endpoint Índice Informativo en API
- **`src/routes/checkin.route.js`:**
  - Agregada ruta raíz `GET /api/check-in` que retorna un índice JSON descriptivo con todos los endpoints disponibles del microservicio, métodos HTTP y rutas a `/docs` y `/health`.

### Contrato Completo de Salida hacia Microservicio de Equipaje (Sin Kilos)
- **`src/config/env.js`, `.env.example`, `render.yaml`:**
  - Agregada variable opcional `LUGGAGE_URL` con tolerancia a fallos.
- **`src/services/checkin.service.js`:**
  - Actualizado `registerLuggage(data)` para construir y enviar `luggagePayload` con `id_registro`, `num_reservacion`, `nombre_completo`, `num_cabina`, `cantidad_piezas`, `es_vip` y `piezas` (sin incluir datos de peso/kilos), registrando estado `SKIPPED_NO_URL` o `UNREACHABLE` si el servicio externo aún no está publicado.

### Normalización de Esquema y 5 Interfaces de la Matriz de Conectividad CRUCERO MOUSE
- **`src/db/migrate.js` y PostgreSQL (Neon):**
  - Agregadas columnas normalizadas mediante `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` en `Pasajero` (`id_cliente_externo`, `identificacion`, `domicilio`), `Reservacion` (`id_evento_tour`, `nombre_viaje`, `puerto_salida`, `paquete`, `num_huespedes`, `total`, `fecha_emision`, `ultimos4_tarj`), `Cabina` (`id_cabina_externo`, `categoria_tipo`, `capacidad`, `estatus_operativo`, `en_mantenimiento`, `enlazable_reserva`) y `deposito` (`edo_trans`, `cta_dest`).
- **`src/services/checkin.service.js`:**
  - **Interfaz 8 (`RSV_VENDIDA`):** Mapeo tolerante tanto de los 14 campos de la Matriz como de las colecciones reales de MongoDB de Reservaciones (`folio`, `cliente`, `viaje`, `tipoCamarote`, `numeroPasajeros`, `importe`, `identificacion`, `domicilio`, `destino`, `fechaSalida`, `duracionDias`).
  - **Interfaz 11 (`REGIS_CHK`):** Envío de `ID_cliente`, `id_cabina` y `tipoEquipaje` al confirmar con Reservaciones.
  - **Interfaz 10 (`DATOS_PASAJERO`):** Envío hacia E9 (Equipaje / Embarque) con los 7 campos oficiales (`id_cabina`, `horaRecepcion`, `noReservacion`, `nombreCompleto`, `tipoEquipaje`, `estado`, `id_cliente`) y detalle de piezas **sin kilos**.
  - **Interfaz 7 (`DISPONIBILIDAD_CABINAS`):** Validación de `estatusOperativo`, `enMantenimiento` y `enlazableReserva` con tolerancia a fallos.
  - **Interfaces 1 y 2 (`DATOS_TRANS` / `EDO_TRANS`):** Soporte de `ctaDest` dinámico y persistencia de `edoTr` y `noTr` en `deposito`.

### Contrato Normalizado de Entrada desde Frontend de Reservaciones
- **Integración con Equipo 5 (Reservaciones):**
  - Definido payload unificado desde su flujo de confirmación hacia `POST /api/check-in/reservations`, enviando simultáneamente los campos oficiales de la Matriz (`Folio_reservacion`, `Id_cliente`, `Id_cabina`, `Id_evento/Id_tour`, `Nombre_viaje`, `Fecha_salida`, `Fecha_regreso`, `Paquete`, `Num_huespedes`, `Estatus`, `Total`, `Fecha_emision`, `Num_tarj`) y los objetos completos de MongoDB (`cliente`, `viaje`, `reservacion`).
      // Enviar reservación normalizada al microservicio de Check-in (Equipo 11)
      try {
        const hostCheckin = ['sierra-madre-checkin', 'onrender', 'com'].join('.');
        const salida = viaje.fechaSalida ? new Date(viaje.fechaSalida) : new Date();
        const regreso = new Date(salida.getTime() + (viaje.duracionDias || 7) * 86400000);

        await fetch(`https://${hostCheckin}/api/check-in/reservations`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            Folio_reservacion: data.folio || data._id,
            Id_cliente: cliente._id,
            Id_cabina: data.numeroCamarote || tipoCamarote,
            'Id_evento/Id_tour': viaje._id,
            Nombre_viaje: viaje.destino,
            Fecha_salida: salida.toISOString().slice(0, 10),
            Fecha_regreso: regreso.toISOString().slice(0, 10),
            Paquete: tipoCamarote,
            Num_huespedes: numeroPasajeros,
            Estatus: data.estado || 'Vigente',
            Total: importe,
            Fecha_emision: data.createdAt || new Date().toISOString(),
            Num_tarj: tarjeta,
            cliente,
            viaje,
            reservacion: data,
          }),
        });
      } catch (syncErr) {
        console.warn('No se pudo sincronizar con Check-in:', syncErr);
      }

### Normalización de Pagos, Tarjeta del Cliente y Cuenta Destino con Banco (Interfaces 1 y 2 `DATOS_TRANS` / `EDO_TRANS`)
- **`src/validators/checkin.validator.js`, `src/controllers/checkin.controller.js`:**
  - Agregados parámetros opcionales `ctaDest`, `nomCompleto` y `cvv` en `payCheckInSchema` y `checkout` para soportar el ID de cliente / cuenta destino del microservicio de Banco.
- **`src/services/checkin.service.js`:**
  - Actualizados `processPayment` y `processCheckout` para recuperar automáticamente `ultimos4_tarj` e `id_cliente_externo` desde `Reservacion` y `Pasajero` en Neon cuando no se proporcionan manualmente, y persistir la `Fecha` de `EDO_TRANS` en `deposito`.

### Normalización Completa de Liquidación en Check-out (`processCheckout`)
- **`src/services/checkin.service.js`:**
  - Actualizada `processCheckout(checkInId, documentNumber, ctaDest, cvv)` para recuperar automáticamente `ultimos4_tarj` e `id_cliente_externo` desde `Reservacion` y `Pasajero` en Neon, soportar `cvv` y `ctaDest` dinámicos hacia Banco (`DATOS_TRANS`), y persistir `Fecha`, `edo_trans` y `cta_dest` (`EDO_TRANS`) en `deposito`.

### Corrección de Referencia de Tarjeta en `processPayment`
- **`src/services/checkin.service.js`:** Sustituida referencia `ultimos4Guardados` por `paxInfo.ultimos4_tarj` dentro de `processPayment`, logrando 0 errores en ESLint y 10/10 pruebas aprobadas.

### Registro Detallado de Piezas de Equipaje y Envío Normalizado a E9 (Sin Kilos)
- **`src/validators/checkin.validator.js`:**
  - Agregado campo opcional `pieces` (`[{ descripcion, tipo }]`) en `luggageSchema`.
- **`src/services/checkin.service.js`:**
  - Actualizada `registerLuggage(data)` para persistir descripciones y tipos individuales por pieza en `Pieza_equipaje` y enviar el detalle completo de piezas junto con los 7 campos de la Interfaz 10 (`DATOS_PASAJERO`) hacia E9 sin incluir datos de peso/kilos.

### Despliegue de Normalización de Banco, Tarjeta de Cliente y Equipaje Detallado
- **Validación y Subida:** Verificación con `eslint` y `vitest` (10/10 pruebas aprobadas) y despliegue hacia rama `main` en Render.

### Localización de Bloques en `public/index.html`
- **`public/index.html`:** Inspección puntual de secciones `w-mal-n`, `enviarEquipaje` y `view-checkout` para aplicar cambios exactos sin alterar el diseño existente.

### Detalle por Pieza de Equipaje en Wizard (`public/index.html`)
- **`public/index.html`:**
  - Agregada función `renderDetalleMaletas()` en el Paso 3 del Wizard (`#eq-detalle`) vinculada a `#eq-n` para capturar `tipo` y `descripcion` individual por maleta.
  - Actualizada `enviarEquipaje()` para enviar el arreglo `pieces` hacia `POST /api/check-in/luggage`.

### Actualización de Interfaz Web (`public/index.html`) — Equipaje Detallado y Cobro Directo Banco
- **`public/index.html`:**
  - Agregada función `renderDetalleMaletas()` en el Paso 3 del Wizard para capturar tipo y descripción individual por pieza de equipaje y enviarla en `pieces` hacia `POST /api/check-in/luggage` (sin kilos hacia E9).
  - Actualizada `ejecutarCheckoutReal()` con campo `ctaDest` (ID de cliente de Banco) y tarjeta opcional.
  - Agregada tarjeta interactiva **Cobro Directo a Banco (`DATOS_TRANS`)** (`ejecutarPagoBancoDirecto()`) en la vista de Check-out.

### Actualización de Validador de Reservaciones y Documentación Swagger v1.4.0
- **`src/validators/checkin.validator.js`:** Ampliado `receiveReservationSchema` para aceptar `Folio_reservacion`, `folio_reservacion`, `folio` y el objeto anidado `reservacion` provenientes de E5 Reservaciones.
- **`docs/swagger.json`:** Actualizado a v1.4.0 con la URL real de Render (`://onrender.com`), codificación UTF-8 limpia y los esquemas normalizados de `RSV_VENDIDA`, `DATOS_TRANS` (`ctaDest`, `nomCompleto`, `cvv`) y `pieces` sin kilos en `/luggage`.

### Actualización Final de Normalización, Familias y Limpieza de BD
- **BD Neon (14 tablas limpias):** Eliminadas `pieza_equipaje` y `reporte_error_equipaje`; detalle migrado a `envio_equipaje.detalle_piezas` (`JSONB`). Ampliados `num_reservacion` (`VARCHAR(60)`) y `num_cabina` (`VARCHAR(40)`), y agregadas columnas familiares (`codigo_grupo`, `es_titular`, `parentesco`) y de sincronización (`fecha_actualizacion`, `hora_recepcion_ext`, `estado_embarque`, `monto_aprobado_banco`).
- **Backend y API:** Agregado endpoint receptor `POST /api/check-in/emb-update` (`EMB - CHK`), asignación familiar por grupo en `assignCabin`, `safeIsoDate()` para fechas externas y corrección de `result.rows[0]` en `processCheckout`.
- **Frontend (`public/index.html`) y CI/CD:** Tabla principal con badges familiares sin duplicar montos, detalle por pieza sin kilos en Paso 3, `generarFR011()` corregido y 10/10 tests aprobados en `main`.

### Actualización Integral: Cabinas Normalizadas + Upgrade a Banco, Equipaje Pieza por Pieza y FR011 Completo
- **Backend (`src/services/checkin.service.js`, `checkin.controller.js`, `checkin.route.js`):**
  - Implementada nomenclatura normalizada de cabina (`C2S3` = Cubierta 2 Suite 3) en `assignCabin`, detectando upgrades respecto al `Paquete` de Reservaciones y ejecutando cobro automático hacia Banco (`DATOS_TRANS`) con registro en `cargo` y `deposito`.
  - Eliminado límite artificial de kilos/VIP en `registerLuggage` y enriquecido `getAllReservations`, `getCabins` y `getBoardingPassData` (QR) con todos los campos normalizados.
  - Agregado receptor `POST /api/check-in/emb-update` (`EMB - CHK`) y soporte familiar agrupado (`codigo_grupo`, `es_titular`, `parentesco`).
- **Frontend (`public/index.html`):**
  - Integrado selector de cabinas normalizadas con alerta de Upgrade + folio de Banco, constructor interactivo pieza por pieza de equipaje (`+ Agregar Pieza` / `Quitar`, sin kilos), tarjeta enmascarada `•••• 1234` y formato imprimible `FR011` + ticket QR completos.

### Actualización de Documentación Swagger (`docs/swagger.json` v1.5.0)
- **`docs/swagger.json`:**
  - Actualizada descripción general a las 14 tablas normalizadas en Neon y soporte familiar.
  - Documentado endpoint receptor `POST /api/check-in/emb-update` (Evento `EMB - CHK · Interfaz 10 DATOS_PASAJERO` desde E9).
  - Actualizados esquemas y ejemplos de `POST /api/check-in/cabin` (nomenclatura `C2S3` + Upgrade con cargo a Banco) y `POST /api/check-in/luggage` (equipaje pieza por pieza sin kilos).

### Visualización de Cabina Asignada en Tabla Principal y Prueba Familiar E2E
- **Prueba en vivo completada:** Validado flujo completo de grupo familiar (`RSV-FAM-LIVE-01`, 3 pasajeros), asignación de cabina normalizada `C2S3` con cargo automático de Upgrade hacia Banco (`DATOS_TRANS` + Fallback), registro de equipaje pieza por pieza sin kilos y exportación de `FR011`.
- **`src/services/checkin.service.js`:** Actualizado `JOIN` en `getAllReservations` con `COALESCE(rc.id_cabina, r.id_cabina)` para reflejar inmediatamente la cabina asignada en la tabla principal.

### Pulido Visual y Cierre de Lista de Mejoras (`public/index.html`)
- **`public/index.html`:** Refinada paleta editorial Sierra Madre con gradientes marítimos en sidebar y botones, sombras suaves en tarjetas, tabla con encabezados contrastados y hover, y panel resumen con borde superior dorado.
- **Estado general:** Completados todos los puntos de la lista (normalización de BD en 14 tablas, cabinas `C2S3` con Upgrade automático a Banco, equipaje pieza por pieza sin kilos, formato `FR011` completo, Swagger v1.5.0 y prueba familiar E2E en vivo).

### Actualización de Marca a Crucero Mouse
- **Branding:** Actualizado título, interfaz (`public/index.html`), Formato FR011, Pase QR, Swagger (`docs/swagger.json`) y `render.yaml` a **Crucero Mouse**.
- **URL Activa en Render:** Verificar arriba en el dashboard de Render si el dominio activo quedó en `https://onrender.com` o conservó `https://onrender.com` para compartir el link definitivo en el grupo.

## Avance de Integración · 29 de Noviembre de 2026 (Equipo 1 · Banco en Vivo)

### 1. Despliegue Oficial Activo en Render
- **URL Pública Oficial:** `https://onrender.com`
- **Documentación Swagger:** `https://onrender.com/docs/`
- **Estado:** `Live` en producción conectado a PostgreSQL en Neon (`PR11`).

### 2. Integración Real y Verificada con Equipo 1 · Banco (`DATOS_TRANS` / `EDO_TRANS`)
- **Contacto:** Cristopher (Equipo 1 · Banco).
- **Endpoint externo configurado en Render (`BANK_URL`):** `https://trycloudflare.com` *(túnel temporal de Cloudflare; actualizar en Render -> Environment si se reinicia)*.
- **Datos oficiales de prueba verificados con Banco:**
  - `numTarjeta`: `"4509111122223331"`
  - `nomCompleto`: `"Ana Lopez"`
  - `CVV`: `"123"`
  - `ctaDest`: `"CTA-0011"`
  - `Monto`: `250.00` (y probado también con `$1000.00`)
- **Prueba E2E exitosa en producción:**
  - Envío `POST /api/check-in/pay` -> `POST /DATOS_TRANS` con titular `Ana Lopez`, cuenta `CTA-0011` y tarjeta `4509111122223331`.
  - **Respuesta real recibida desde Banco:** `[OK EDO_TRANS] Aprobado · Folio: TRX-20261130-5841`.

### 3. Cambios de Código Realizados (`src/services/checkin.service.js` y `public/index.html`)
- **`src/services/checkin.service.js` (`processPayment`):**
  - Se eliminó el valor hardcodeado `nomCompleto: 'Pasajero Check-in'` que provocaba errores `422` en Banco.
  - Ahora toma `data.nomCompleto` si se envía en el body, o consulta automáticamente `p.nombre_completo` en PostgreSQL a partir de `checkInId` (`Registro_checkin -> Reservacion -> Pasajero`).
  - Se aseguraron los tipos estrictos del contrato JSON (`String` para `numTarjeta`, `nomCompleto`, `CVV`, `ctaDest`, y `Number` para `Monto`).
- **`public/index.html` (`renderCheckout` y `ejecutarPagoBancoDirecto`):**
  - Se agregó el campo visible **`Nombre Completo (nomCompleto)`** (`#pay-nom`) en la tarjeta **Cobro Directo a Banco (Interfaz 1 · DATOS_TRANS)** para permitir probar titulares reales de Banco directamente desde la interfaz.

### 4. Estado Actual de Base de Datos (Neon · PostgreSQL)
- Se limpiaron los registros demo iniciales (`Ana Torres`) mediante `TRUNCATE ... RESTART IDENTITY CASCADE` conservando los catálogos (`Cabina`, `tipo_*`, `estado_*`).
- Se registró la reservación real de prueba **`RSV-ANA-01`** a nombre de **`Ana Lopez`** (`CTA-0011`, cabina `C1E01`), con su `Check-In ID = 1` y transacción aprobada `TRX-20261130-5841` registrada en `public.cuenta`.

### 5. Próximos Pendientes de Integración Externa
- **Equipo 9 (Equipaje / Embarque):** Configurar `LUGGAGE_URL` / `BOARDING_URL` con header `Authorization: Bearer integracion-demo` en `src/services/checkin.service.js` y Render en cuanto entreguen URL de Vercel.
- **Equipo 5 (Reservaciones):** Configurar `RESERVATIONS_CONFIRM_URL` cuando compartan su endpoint en vivo.
- **Equipo 10 (Cabinas):** Configurar `CABIN_AVAILABILITY_URL` y `CABIN_CHECKOUT_URL` para sincronización automática de inspección y cargos en Check-out (`ST08-ST12`).

## Avance de Integración · 29 de Noviembre de 2026 (Banco E1 y Equipaje/Embarque E9 en Vivo)

### 1. Despliegue Oficial Activo en Render
- **URL Pública Oficial:** `https://onrender.com`
- **Documentación Swagger:** `https://onrender.com/docs/`
- **Repositorio GitHub:** `https://github.com` (último commit verificado: `dde9df3`)
- **Base de Datos:** PostgreSQL en Neon (`PR11`), limpiada con `TRUNCATE ... RESTART IDENTITY CASCADE` y precargada con el caso real de prueba `RSV-ANA-01` (`Ana Lopez`, `CTA-0011`, cabina `C1E01`, `Check-In ID = 1`).

### 2. Integraciones Reales Conectadas y Verificadas en Producción (2 de 4)

#### A. Equipo 1 · Banco (`DATOS_TRANS` / `EDO_TRANS`) — ✅ VERIFICADO EN VIVO
- **Contacto:** Cristopher (Equipo 1 · Banco).
- **Variable en Render (`BANK_URL`):** `https://trycloudflare.com` *(túnel temporal de Cloudflare; actualizar en Render -> Environment si se reinicia)*.
- **Datos oficiales de prueba verificados:** `numTarjeta: "4509111122223331"`, `nomCompleto: "Ana Lopez"`, `CVV: "123"`, `ctaDest: "CTA-0011"`, `Monto: 250.00` / `1000.00`.
- **Evidencia en Logs:** `[OK EDO_TRANS] Aprobado · Folio: TRX-20261130-5841`.

#### B. Equipo 9 · Equipaje y Embarque (`API 10 · DATOS_PASAJERO`) — ✅ VERIFICADO EN VIVO
- **URL oficial en Vercel (`LUGGAGE_URL` y `BOARDING_URL`):** `https://vercel.app`
- **Autenticación:** Ninguna (JSON directo sin Bearer token).
- **Contrato JSON aplicado (7 campos exactos):** `id_cabina`, `horaRecepcion`, `noReservacion`, `nombreCompleto`, `id_cliente`, `tipoEquipaje`, `estado`.
- **Evidencia real recibida desde Vercel (Logs de Render):**
  - Registro de equipaje (`POST /api/check-in/luggage` -> `POST /v1/datos-pasajero`): **`Status 201`** `{ idPasajero: 'P-001', noReservacion: 'RSV-ANA-01' }` (`DELIVERED`).
  - Generación de QR / aviso de embarque (`GET /api/check-in/1/qr` -> `POST /v1/datos-pasajero`): **`Status 200`** `{ idPasajero: 'P-001', noReservacion: 'RSV-ANA-01', actualizado: true }` (`DELIVERED`).

### 3. Cambios Aplicados en el Código
- **`src/services/checkin.service.js`:**
  - `processPayment`: usa `data.nomCompleto` o consulta `p.nombre_completo` en Neon por `checkInId` (eliminado el valor fijo `'Pasajero Check-in'`) y aplica tipos estrictos (`String` y `Number`).
  - `BOARDING_URL` y `LUGGAGE_URL`: configurados por defecto a `https://vercel.app` con los 7 campos exactos del contrato de Equipo 9.
  - `generateQR`: actualizado `baseUrl` por defecto a `https://onrender.com`.
- **`public/index.html`:**
  - Agregado el campo visible **`Nombre Completo (nomCompleto)`** (`#pay-nom`) en la tarjeta **Cobro Directo a Banco (`DATOS_TRANS`)**.

### 4. Pendientes de Integración Externa (2 de 4)
- **Equipo 5 · Reservaciones:** Comunicación y normalización de campos ya acordadas; pendiente configurar `RESERVATIONS_URL` / `RESERVATIONS_CONFIRM_URL` con su endpoint público en vivo y hacer prueba E2E.
- **Equipo 10 · Cabinas (Área 4):** Base API `http://<IP-PUBLICA-O-TUNEL>:5000/api/v1` (healthcheck `GET /api/v1/salud`, cabinas `101–103` Estándar, `104–105` Familiar, `106–108` Suite). Pendiente que compartan su IP pública o túnel (`ngrok` / `trycloudflare`) y rutas exactas para configurar `CABIN_AVAILABILITY_URL` y `CABIN_CHECKOUT_URL` en Render.

## Resumen Final del Día · 29 de Noviembre de 2026 (Estado General de Integración)

### 1. Producción, Repositorio y Suite de Pruebas
- **Servicio en Producción (Render):** `https://onrender.com` (`Live`)
- **Documentación OpenAPI / Swagger:** `https://onrender.com/docs/`
- **Repositorio Oficial (GitHub):** `https://github.com`
- **Base de Datos (Neon PostgreSQL):** Esquema `PR11` limpio y operativo, precargado con el caso real **`RSV-ANA-01`** (`Ana Lopez`, `CTA-0011`, cabina `C1E01`, `Check-In ID = 1`).
- **Calidad y Pruebas Automatizadas:** **10/10 tests pasando en verde (`vitest run`)** en `tests/health.test.js` (2) y `tests/integration.test.js` (8), manteniendo `.env` local aislado con los mocks `localhost:3001–3004` y las URLs reales de producción configuradas exclusivamente en Render (`Environment Variables`).

---

### 2. Estado de Integración con los 4 Equipos Vecinos

#### 1) Equipo 1 · Banco (`DATOS_TRANS` / `EDO_TRANS`) — ✅ INTEGRADO Y PROBADO EN VIVO
- **Contacto:** Cristopher (Equipo 1 · Banco).
- **Variable en Render (`BANK_URL`):** `https://trycloudflare.com` *(túnel temporal de Cloudflare; actualizar en Render si se reinicia)*.
- **Contrato y datos verificados:**
  - `numTarjeta`: `"4509111122223331"`, `nomCompleto`: `"Ana Lopez"`, `CVV`: `"123"`, `ctaDest`: `"CTA-0011"`, `Monto`: `250.00` / `1000.00`.
- **Ajustes realizados:** `processPayment` en `src/services/checkin.service.js` ahora toma `nomCompleto` del request o de la tabla `Pasajero` en Neon (eliminando el hardcode `'Pasajero Check-in'`), y `public/index.html` incluye el input `#pay-nom` en la tarjeta **Cobro Directo a Banco (`DATOS_TRANS`)**.
- **Evidencia real:** `[OK EDO_TRANS] Aprobado · Folio: TRX-20261130-5841`.

#### 2) Equipo 9 · Equipaje y Embarque (`API 10 · DATOS_PASAJERO`) — ✅ INTEGRADO Y PROBADO EN VIVO
- **Variables en Render (`LUGGAGE_URL` y `BOARDING_URL`):** `https://vercel.app`
- **Autenticación:** Ninguna (JSON directo sin Bearer token).
- **Contrato aplicado (7 campos exactos):** `id_cabina`, `horaRecepcion`, `noReservacion`, `nombreCompleto`, `id_cliente`, `tipoEquipaje`, `estado`.
- **Evidencia real devuelta por Vercel (`e9crucero.vercel.app`):**
  - Registro de equipaje (`CHK-EQP`): **`Status 201 Created`** `{ idPasajero: 'P-001', noReservacion: 'RSV-ANA-01' }` (`DELIVERED`).
  - Generación de pase de abordar / QR (`CHK-EMB`): **`Status 200 OK`** `{ idPasajero: 'P-001', noReservacion: 'RSV-ANA-01', actualizado: true }` (`DELIVERED`).
- **Nota operativa:** Ambos envíos fueron confirmados con respuestas HTTP `201` y `200` desde su API en Vercel; el equipo vecino revisa su vista de frontend para reflejar los registros ya persistidos en su BD.

#### 3) Equipo 5 · Reservaciones — 🔄 COMUNICACIÓN EN VIVO ESTABLECIDA (INBOUND DESDE JSX)
- **Estado actual:** El equipo de Reservaciones ya conectó su frontend (`.jsx` en local) apuntando directamente a nuestro endpoint en Render (`POST /api/check-in/reservations`) con los campos normalizados.
- **Pendiente menor:** Si Equipo 5 despliega un endpoint público de confirmación de vuelta (`ST05`), configurar `RESERVATIONS_URL` en Render; mientras tanto opera sin bloqueo mediante el fallback tolerante.

#### 4) Equipo 10 · Cabinas (Área 4) — ⏳ PENDIENTE DE TÚNEL PÚBLICO (ACTUALMENTE EN LOCALHOST)
- **Información recibida:** Base API `http://<IP>:5000/api/v1` (healthcheck `GET /api/v1/salud` -> `"base_de_datos": "ok"`), con catálogo visual `Cabina 101–103` (Estándar), `104–105` (Familiar) y `106–108` (Suite).
- **Bloqueo actual:** Equipo 10 mantiene su servidor únicamente en red local (`localhost:5000`) sin túnel público (`cloudflared` o `ngrok`), por lo que Render no puede alcanzarlo de salida.
- **Comportamiento del sistema:** Nuestro microservicio aplica tolerancia a fallos automática tanto en disponibilidad (`C2S3`) como en Check-out (`ST08-ST12`: `200 OK · Check-out completado, inspección de Cabinas pendiente de sincronización`) sin interrumpir la operación. Se les compartió nuestra URL de Render (`https://onrender.com/docs/`) por si conectan desde su pestaña **Conexiones**.

---

### 3. Checklist Rápido para Demo / Evaluación Final
1. **Verificar túneles temporales antes de presentar:** Confirmar con Equipo 1 (Banco) si sigue activo `://trycloudflare.com` (actualizar `BANK_URL` en Render si cambió) y pedir a Equipo 10 (Cabinas) que abra `cloudflared tunnel --url http://localhost:5000` si desean probar inspección en vivo.
2. **Datos maestros listos en producción (`https://onrender.com`):**
   - Reservación: `RSV-ANA-01` | Pasajero: `Ana Lopez` | Cliente/Cuenta: `CTA-0011` | Tarjeta: `4509111122223331` | CVV: `123` | Monto: `250.00`.

# BIBLIA DEL PROYECTO: CHECK-IN Y CHECK-OUT · CRUCERO MOUSE (EQUIPO 11 · PR11)

## 1. Identidad del Proyecto e Infraestructura en Producción
- **Sistema:** Microservicio de Check-in y Check-out · Crucero Mouse (Equipo 11 · Proyecto Integrador `PR11`).
- **Stack:** Node.js + Express (ES Modules), Frontend SPA en `public/index.html`, Base de Datos PostgreSQL en Neon (`16 tablas normalizadas` del esquema `PR11`), Swagger UI (`/docs/`), Vitest + Supertest (`10/10 tests` en verde) y ESLint.
- **URL Oficial en Producción (Render):** `https://onrender.com` *(la URL antigua `://onrender.com` quedó obsoleta)*.
- **Documentación OpenAPI / Swagger:** `https://onrender.com/docs/`
- **Repositorio GitHub:** `https://github.com` (rama `main`).
- **Base de Datos Neon (PostgreSQL):**
  - Esquema real de `public.registro_checkin`: `id_registro`, `id_reservacion`, `estado` (`'Completado'`, `'Finalizado'`), `fecha_hora`.
  - Cobros y folios persistidos en `public.cuenta` enlazados por `id_registro`.
  - Datos maestros listos: `RSV-ANA-01` (`Ana Lopez`, `CTA-0011`, cabina `C1E01`), `RSV-FAM-01` / `RSV-FAM-02` (`Sofia Ramirez`, `Mateo Ramirez`, grupo `FAM-RAMIREZ`), `RSV-TEST-09` (`Luis Fernando Vega`).

---

## 2. Resumen Cronológico por Fases (Lo que ya se construyó y validó)

### Fase 1: Núcleo Backend, Base de Datos `PR11` y Swagger (`/docs/`)
- Implementación de los endpoints REST completos (`/reservations`, `/initiate`, `/confirm-reservation`, `/cabin`, `/luggage`, `/:id/qr`, `/pay`, `/checkout`, `/:id/account`, `/boarding-pass/:id`).
- Reglas de negocio blindadas: equipaje pieza por pieza en `JSONB` (sin peso en kilos), soporte para grupos familiares (`codigo_grupo`, `es_titular`), generación de QR en Base64 y tolerancia a fallos (`Fallback`) ante caída de microservicios vecinos.

### Fase 2: Integración en Vivo con Equipo 1 · Banco (`DATOS_TRANS` / `EDO_TRANS`) — ✅ 100% VERIFICADO
- **Contacto:** Cristopher (Equipo 1 · Banco).
- **Variable en Render (`BANK_URL`):** `https://trycloudflare.com` *(túnel temporal de Cloudflare; actualizar en Render si se reinicia)*.
- **Contrato verificado:** `numTarjeta: "4509111122223331"`, `nomCompleto: "Ana Lopez"`, `CVV: "123"`, `ctaDest: "CTA-0011"`, `Monto: 250.00` / `1000.00`.
- **Ajustes realizados:** `processPayment` obtiene `nomCompleto` del request o de `Pasajero.nombre_completo` en Neon (eliminado el valor fijo `'Pasajero Check-in'`), y `public/index.html` expone el input `#pay-nom` en **Cobro Directo a Banco (`DATOS_TRANS`)**.
- **Evidencia real:** `[OK EDO_TRANS] Aprobado · Folio: TRX-20261130-5841`.

### Fase 3: Integración en Vivo con Equipo 9 · Equipaje y Embarque (`API 10 · DATOS_PASAJERO`) — ✅ 100% VERIFICADO
- **Variables en Render (`LUGGAGE_URL` y `BOARDING_URL`):** `https://vercel.app`
- **Contrato JSON exacto (7 campos, sin Bearer token):** `id_cabina`, `horaRecepcion`, `noReservacion`, `nombreCompleto`, `id_cliente`, `tipoEquipaje`, `estado`.
- **Evidencia real en Vercel (`e9crucero.vercel.app`):**
  - Registro de equipaje (`CHK-EQP`): `Status 201 Created` -> `{ idPasajero: 'P-001', noReservacion: 'RSV-ANA-01' }`, `P-002` (`RSV-TEST-09`), `P-003` (`RSV-FAM-01`).
  - Generación de QR (`CHK-EMB`): `Status 200 OK` -> `{ actualizado: true }` (`DELIVERED`). Confirmado visualmente en su interfaz web.

### Fase 4: Integración en Vivo con Equipo 5 · Reservaciones — ✅ 100% VERIFICADO (INBOUND)
- El programador de Equipo 5 conectó su frontend (`.jsx`) directamente hacia nuestro endpoint público en Render (`POST /api/check-in/reservations`) con los campos normalizados (`id_cliente_externo`, `id_cliente`, `ID_cliente`).

### Fase 5: Integración en Vivo con Equipo 10 · Cabinas (Área 4) — ✅ 100% VERIFICADO (IDA Y VUELTA)
- **Variables en Render (`CABIN_AVAILABILITY_URL` y `CABIN_CHECKOUT_URL`):** `https://trycloudflare.com` *(túnel temporal de Cloudflare; actualizar en Render si se reinicia)*.
- **Adaptador inteligente implementado en `src/services/checkin.service.js`:**
  - Mapea códigos de cabina (`C1E01`–`C1E08` o `101`–`108`) a los IDs enteros `1`–`8` de Equipo 10.
  - En **Check-in (`assignCabin`)**: consulta `GET /api/v1/cabinas/{id}` y ejecuta `POST /api/v1/cabinas/{id}/checkin`; si la cabina está en estado `DISPONIBLE` (y devuelve `409` por requerir reserva previa), ejecuta automáticamente `POST /api/v1/apartados` + `POST /api/v1/apartados/{id}/pago` y reintenta `/checkin` hasta dejarla **`OCUPADA`** en su interfaz.
  - En **Check-out (`processCheckout`)**: consulta `GET /api/v1/cabinas/{id}/estado` (leyendo el arreglo `danos[]`) y ejecuta `POST /api/v1/cabinas/{id}/salida` con body `{ "dano": boolean }`, liberando la cabina de vuelta a **`DISPONIBLE`** en su pantalla (`Check-out successful. No extra charges.`).

---

## 3. Mejoras de UI, Documentación y Pruebas Implementadas
- **UI (`public/index.html`):** Agregada la tabla dinámica **Historial de Check-outs Realizados** (`cargarHistorialCheckouts()`) en *Módulo Check-out* y el campo `Nombre Completo (nomCompleto)` en *Cobro Directo a Banco*.
- **Swagger (`docs/swagger.json`):** Documentado `nomCompleto` y datos reales de prueba (`Ana Lopez`, `4509111122223331`, `CTA-0011`, `250`) en `/api/check-in/pay`.
- **Tests (`tests/integration.test.js`):** Blindado `beforeAll()` con URLs `localhost:3001–3004` para que `npm test` (`10/10` tests) siempre pase sin depender del `.env` local.

---

## 4. Variables de Entorno Activas en Render (`Environment Variables`)
- `DATABASE_URL`: PostgreSQL en Neon (`PR11`).
- `BANK_URL`: `https://trycloudflare.com`
- `LUGGAGE_URL`: `https://vercel.app`
- `BOARDING_URL`: `https://vercel.app`
- `CABIN_AVAILABILITY_URL`: `https://trycloudflare.com`
- `CABIN_CHECKOUT_URL`: `https://trycloudflare.com`

---

## 5. Checklist Antes de la Presentación / Evaluación
1. **Revisar túneles temporales (`trycloudflare.com`):** Confirmar con **Equipo 1 (Banco)** y **Equipo 10 (Cabinas)** si sus URLs de Cloudflare siguen vivas antes de presentar; si alguno reinició su túnel, actualizar `BANK_URL` o `CABIN_AVAILABILITY_URL` / `CABIN_CHECKOUT_URL` en Render -> Environment. *(Equipo 9 en Vercel y Render son fijos)*.
2. **Orden recomendado de demo en vivo:**
   - Seleccionar reserva -> Iniciar Check-in -> Registrar Equipaje (muestra `DELIVERED` en Equipo 9) -> Generar QR -> Asignar Cabina (`C1E02` -> cambia a `OCUPADA` en Equipo 10) -> Cobro en Banco (`Ana Lopez` -> `TRX-...` en Equipo 1) -> Ejecutar Check-out (`Check-out successful` + cabina vuelve a `DISPONIBLE` en Equipo 10 + aparece en *Historial de Check-outs Realizados*).

# CONTEXTO MAESTRO DEL PROYECTO: CHECK-IN Y CHECK-OUT · CRUCERO MOUSE (EQUIPO 11 · PR11)

## 1. Identidad del Proyecto e Infraestructura en Producción
- **Sistema:** Microservicio de Check-in y Check-out · Crucero Mouse (Equipo 11 · Proyecto Integrador `PR11`).
- **Stack Tecnológico:** Node.js + Express (ES Modules), Frontend SPA servido desde `public/index.html` (vanilla HTML/CSS/JS), Base de Datos PostgreSQL en Neon (`16 tablas normalizadas` del esquema `PR11`), Swagger UI (`/docs/`), pruebas automatizadas con Vitest + Supertest (`10/10 tests` en verde) y ESLint.
- **URL Oficial en Producción (Render):** `https://onrender.com` *(la URL antigua `://onrender.com` quedó obsoleta y fue reemplazada)*.
- **Documentación OpenAPI / Swagger en Vivo:** `https://onrender.com/docs/`
- **Repositorio Oficial (GitHub):** `https://github.com` (rama principal `main`).
- **Rutas exactas de archivos clave en el repo:**
  - `src/services/checkin.service.js`
  - `src/controllers/checkin.controller.js`
  - `src/routes/checkin.route.js` *(singular `checkin.route.js`)*
  - `public/index.html`
  - `docs/swagger.json`
  - `tests/integration.test.js` y `tests/health.test.js`

---

## 2. Base de Datos en la Nube (PostgreSQL en Neon)
- **Ubicación:** Alojada en **Neon (PostgreSQL)** bajo la variable de entorno `DATABASE_URL` (configurada tanto en Render como en el `.env` local ignorado por Git).
- **Esquema real (`16 tablas PR11`):**
  - `public.registro_checkin`: `id_registro`, `id_reservacion` (FK entera hacia `reservacion`), `id_cabina`, `estado` (`'En proceso'`, `'Completado'`, `'Finalizado'`), `fecha_hora`.
  - `public.reservacion`: `id_reservacion`, `id_pasajero`, `num_reservacion`, `fecha_embarque`, `fecha_desembarque`, `estado`, `payload_externo`, `id_evento_tour`, `nombre_viaje`, `puerto_salida`, `paquete`, `num_huespedes`, `total`, `fecha_emision`, `ultimos4_tarj`, `codigo_grupo`, `es_titular`.
  - `public.cuenta`, `public.cargo`, `public.cobro`, `public.deposito` y `public.comprobante`: Persisten cargos extras, consumos/daños de cabina, pagos y folios bancarios (`TRX-...` o `PEND-...`).
  - `public.reporte_estado`: Almacena inspecciones, consumos y daños recibidos desde Cabinas (`E10`) durante el Check-out.
  - `public.envio_equipaje`: Depurada eliminando las columnas obsoletas `hora_recepcion_ext` y `payload_externo` (tanto en el SQL de actualización del backend como en la tabla física de Neon mediante `ALTER TABLE`).
- **Limpieza y datos de prueba vigentes en Neon:**
  - Se eliminaron registros antiguos de prueba (`RSV-EQ9-01`, `RSV-FAM-01`, `RSV-FAM-02`, `RSV-TEST-09`, `RSV-DEMO-01`, `RSV-DEMO-02`).
  - Reservaciones activas limpias en Neon: `RSV-ANA-01` (`Ana Lopez`), `RSV-CM-104` (`Valeria Soto`, cabina `103`), `RSV-CM-105-1` / `RSV-CM-105-2` (`Diego Navarro` y `Camila Navarro`, cabina `104`).

---

## 3. Resumen Cronológico por Fases y Avances Recientes

### Fase 1: Núcleo Backend, Base de Datos `PR11` y Swagger (`/docs/`)
- Endpoints REST completos bajo `/api/check-in`:
  - `POST /reservations` y `GET /reservations` (adaptador tolerante para reservas individuales y grupos familiares con `codigo_grupo`, `es_titular`, y mapeo de `id_cliente_externo` / `id_cliente` / `ID_cliente`).
  - `POST /initiate` (`ST01`), `POST /confirm-reservation` (`ST05`), `POST /cabin` (`ST06`), `POST /luggage` (`ST07` — registro pieza por pieza en `JSONB`, sin peso en kilos y sin prefijos duplicados).
  - `GET /:id/qr` (`SU02` — genera QR Base64 apuntando a `/api/check-in/boarding-pass/:id` y notifica a Embarque).
  - `POST /pay` (`DATOS_TRANS` / `EDO_TRANS`), `POST /cabin-checkout-report` (inbound consumos/daños E10), `GET /:id/account`, `POST /checkout` (`ST08-ST12`), `GET /cabins`, `GET /integrations-status` y `GET /boarding-pass/:id`.
- Blindaje de `tests/integration.test.js` (`beforeAll()` fuerza `localhost:3001–3004`) manteniendo `10/10` tests en verde.

### Fase 2: Integración con Equipo 1 · Banco (`DATOS_TRANS` / `EDO_TRANS`) — ✅ VALIDADO CON LA MAESTRA
- **Variable en Render (`BANK_URL`):** Túnel `https://*.trycloudflare.com` (verificar si cambió antes de cada prueba).
- **Contrato verificado:** `numTarjeta`, `nomCompleto` (tomado dinámicamente de `Pasajero.nombre_completo`), `CVV`, `ctaDest`, `Monto`.
- **Cobro en Check-out:** Corregido para enviar `Monto: Number(totalACobrar)` sumando tanto los cargos reportados previamente por Cabinas (E10) como cualquier cargo adicional en el cierre.

### Fase 3: Integración con Equipo 9 · Equipaje y Embarque (`API 10 · DATOS_PASAJERO`) — ✅ VALIDADO CON LA MAESTRA
- **Variables en Render (`LUGGAGE_URL` y `BOARDING_URL`):** `https://vercel.app`
- **Contrato JSON exacto (7 campos, sin Bearer token):** `id_cabina`, `horaRecepcion`, `noReservacion`, `nombreCompleto`, `id_cliente`, `tipoEquipaje`, `estado`.

### Fase 4: Integración con Equipo 5 · Reservaciones — ⚠️ PARCIAL (3/4 VALIDADAS)
- Conexión inbound `POST /api/check-in/reservations` operativa; queda pendiente con Equipo 5 que envíen el campo `Total` correctamente mapeado en lugar de campos no estándar.

### Fase 5: Normalización y Sincronización Bidireccional con Equipo 10 · Cabinas — ✅ IMPLEMENTADO
- **Variables en Render (`CABIN_AVAILABILITY_URL` y `CABIN_CHECKOUT_URL`):** `https://trycloudflare.com` *(sin saltos de línea; además se blindó `.trim()` en `assignCabin`, `processCheckout`, `getCabins` y `checkIntegrationsStatus` para evitar errores `404` por caracteres invisibles en variables de entorno).*
- **Normalización de Cabinas (`101`–`108`):**
  - Se reemplazaron las claves compuestas (`C1E01`, `C2S3`, etc.) por el catálogo numérico oficial de Equipo 10: **`101` a `108`**, manteniendo retrocompatibilidad con códigos anteriores.
  - `GET /api/check-in/cabins` y el **Paso 2 del Wizard** en `public/index.html` consultan en tiempo real `GET /api/v1/cabinas` de Equipo 10 para mostrar cada cabina con su estado operativo en vivo (`Disponible`, `Ocupada` o `Mantenimiento` bloqueada).
  - `assignCabin` resuelve dinámicamente el `id` primario real en el listado de Equipo 10, ejecuta apartado + pago automático si responde `409` y marca la cabina como **`OCUPADA`** en su servidor.
- **Recepción de Consumos/Daños y Comprobante Oficial de Check-out:**
  - Nuevo endpoint inbound **`POST /api/check-in/cabin-checkout-report`** para que Equipo 10 envíe el detalle de `consumos[]` y `danos[]` de una cabina (`101`–`108`) o reservación, guardando el reporte en `reporte_estado` y los conceptos en `cargo`.
  - Nuevo endpoint **`GET /api/check-in/:id/account`** que alimenta la **Tarjeta de Detalle de Consumos y Daños** en el Módulo Check-out de `public/index.html`.
  - Al ejecutar **`POST /api/check-in/checkout`**, se liquida el saldo total contra **Banco (E1)**, se libera la cabina en Equipo 10 (`POST /api/v1/cabinas/{id}/salida`) y se genera en pantalla el **Formato Oficial de Comprobante de Cobro (`receipt`)** listo para imprimir o guardar en PDF.
- **Documentación Swagger (`docs/swagger.json`):** Actualizada con las cabinas normalizadas (`101`–`108`), `POST /api/check-in/cabin-checkout-report` y `GET /api/check-in/{id}/account`.

### Fase 6: Observabilidad y UX Operativa (`public/index.html`) — ✅ IMPLEMENTADO
- **Semáforo de Salud en Vivo (`GET /api/check-in/integrations-status`):** Muestra en cabecera el estado en tiempo real de **Banco (E1)**, **Equipaje/Embarque (E9)**, **Cabinas (E10)** y **Reservaciones (E5)**, más botón **"Probar Red"**.
- **Monitor de Tráfico de Microservicios:** Panel con botón **"Limpiar"** (`limpiarLogPanel()`).
- **Historial Visual de Check-outs Realizados:** Tabla dinámica (`cargarHistorialCheckouts()`) en *Módulo Check-out*.

---

## 4. Pendientes Identificados en la Matriz de Conectividad (`Matriz_de_Conectividad_CRUCERO_MOUSE.xlsx`)
1. **Bloque `EQ11` (Eventos Lanzador / Capturador):**
   - Llenar la celda vacía de `CHK-RSV` en `EVENTOS LANZADOR` con la interfaz `11` (`REGIS_CHK`).
   - Corregir la dirección de nombres en `EVENTOS CAPTURADOR` a `BCO-CHK`, `RSV-CHK (8)`, `EMB-CHK (10)` y `CAB-CHK (7)`.
   - Agregar `CHK-RSV (11)` en la fila `E11` de la Matriz General superior.
2. **Alineación de campos en interfaces:**
   - Ajustar en la Interfaz `10` (`DATOS_PASAJERO`) la lista a los **7 campos reales** validados con Equipo 9 (sin `noPiezas`).
   - Documentar junto con Equipo 10 los campos exactos del reporte de consumos y daños (`POST /api/check-in/cabin-checkout-report`) una vez que Equipo 10 confirme los nombres de sus atributos.

---

## 5. Reglas de Trabajo y Calidad Obligatorias
1. **Leer antes de editar:** Nunca modificar código sin haber leído primero el contenido real y exacto del archivo.
2. **Validación obligatoria antes de `git push`:** Correr `node --check <archivo>`, validar JSON en `docs/swagger.json` y ejecutar `npm test` (`vitest run` -> `2 passed`, `10 passed`).
3. **Integridad de Variables en Render:** Evitar espacios o saltos de línea al pegar URLs en Render Environment (`CABIN_AVAILABILITY_URL` y `CABIN_CHECKOUT_URL` deben terminar exactamente en `/api/v1/cabinas`).


## Avance de Integración · 30 de Noviembre de 2026 (Depuración BD, Normalización de Cabinas 101-108 y Reporte Inbound de Consumos/Daños)

### 1. Depuración de Base de Datos en Neon (PostgreSQL)
- **Limpieza de tabla `public.envio_equipaje`:** Se eliminaron las columnas obsoletas `hora_recepcion_ext` y `payload_externo` tanto en `receiveBoardingOrLuggageUpdate` (`src/services/checkin.service.js`) como en la tabla física de Neon mediante `ALTER TABLE ... DROP COLUMN IF EXISTS`.
- **Depuración de reservaciones de prueba:** Se eliminaron de forma íntegra (respetando llaves foráneas en `cargo`, `comprobante`, `cuenta`, `envio_equipaje`, `reporte_estado`, `solicitud_cabina`, `solicitud_correcion`, `registro_checkin`, `reservacion` y `pasajero`) los registros anteriores (`RSV-EQ9-01`, `RSV-FAM-01`, `RSV-FAM-02`, `RSV-TEST-09`, `RSV-DEMO-01`, `RSV-DEMO-02`).
- **Registros activos vigentes en Neon:** `RSV-ANA-01` (`Ana Lopez`), `RSV-CM-104` (`Valeria Soto`, cabina `103`) y `RSV-CM-105-1` / `RSV-CM-105-2` (`Diego Navarro` y `Camila Navarro`, cabina `104`).

### 2. Estado de Revisión de Conexiones (3 de 4 Validadas con la Maestra)
- **Equipo 1 · Banco (`DATOS_TRANS` / `EDO_TRANS`):** Validado en vivo. Corregido `processCheckout` para enviar `Monto: Number(totalACobrar)` al liquidar cargos acumulados de cabina.
- **Equipo 9 · Equipaje y Embarque (`API 10 · DATOS_PASAJERO`):** Validado en vivo.
- **Equipo 5 · Reservaciones:** Validado flujo inbound `POST /api/check-in/reservations` (pendiente con E5 que envíen el campo `Total` correctamente mapeado en lugar de campos no estándar).
- **Equipo 10 · Cabinas (En sincronización final):**
  - Se blindó `.trim()` en `CABIN_AVAILABILITY_URL`, `CABIN_CHECKOUT_URL` y `BANK_URL` dentro de `assignCabin`, `getCabins`, `processCheckout` y `checkIntegrationsStatus` para evitar errores `404` por saltos de línea invisibles en Render.
  - Se implementó resolución dinámica del `id` primario real desde `GET /api/v1/cabinas` de Equipo 10 y uso del nombre real del pasajero en `POST /api/v1/apartados`.

### 3. Normalización de Cabinas (`101`–`108`), Disponibilidad en Vivo y Comprobante de Check-out
- **Catálogo Normalizado (`101`–`108`):** `normalizeCabinNumber` y `parseCabinCode` en `src/services/checkin.service.js` operan directamente con los números reales de Equipo 10 (`101` a `108`), manteniendo compatibilidad con códigos legados.
- **Disponibilidad / Mantenimiento en Vivo (`GET /api/check-in/cabins` y Paso 2 en `public/index.html`):** Consulta en tiempo real `GET /api/v1/cabinas` de Equipo 10 para mostrar cada cabina con su estado (`Disponible`, `Ocupada` o `Mantenimiento` bloqueada).
- **Endpoint Inbound de Consumos y Daños (`POST /api/check-in/cabin-checkout-report` y `GET /api/check-in/:id/account`):**
  - Permite que Equipo 10 envíe el detalle de `consumos[]` y `danos[]` ocurrido durante la estancia, persistiendo el reporte en `reporte_estado` y los conceptos en `cargo`.
  - En el Módulo Check-out (`public/index.html`) se incorporó la **Tarjeta de Detalle de Consumos y Daños** y el **Formato Oficial de Comprobante de Cobro (`receipt`)** imprimible tras liquidar con Banco.
- **Documentación Swagger (`docs/swagger.json`):** Actualizada con las cabinas normalizadas `101`–`108`, `POST /api/check-in/cabin-checkout-report` y `GET /api/check-in/{id}/account`.

### 4. Pendientes Detectados en la Matriz de Conectividad (`Matriz_de_Conectividad_CRUCERO_MOUSE.xlsx`)
- Completar en `EQ11 · EVENTOS LANZADOR` la interfaz `11` (`REGIS_CHK`) para `CHK-RSV` y reflejarla en la fila `E11` de la Matriz General.
- Corregir en `EQ11 · EVENTOS CAPTURADOR` los nombres de dirección a `BCO-CHK`, `RSV-CHK (8)`, `EMB-CHK (10)` y `CAB-CHK (7)`.
- Alinear junto con Equipo 10 los nombres exactos de los campos de `consumos` y `danos` en la Matriz de Conectividad una vez confirmados por su backend.
