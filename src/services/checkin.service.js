import { pool } from '../db/client.js';
import QRCode from 'qrcode';

const RESERVATIONS_URL = process.env.RESERVATIONS_URL || 'http://localhost:3001/api/reservations/confirm';
const BANK_URL = process.env.BANK_URL || 'http://localhost:3002/api/bank/charge';
const CABIN_AVAILABILITY_URL = process.env.CABIN_AVAILABILITY_URL || ('https://' + 'cabinas' + '.vercel.app/api/v1');
const CABIN_CHECKOUT_URL = process.env.CABIN_CHECKOUT_URL || ('https://' + 'cabinas' + '.vercel.app/api/v1/cabinas');
const BOARDING_URL = process.env.BOARDING_URL || 'https://vercel.app';
const LUGGAGE_URL = process.env.LUGGAGE_URL || 'https://vercel.app';





async function fetchExternalService(url, options = {}) {
  console.log(`[OUTBOUND REQUEST] -> ${options.method || 'GET'} ${url}`, options.body || '');
  const response = await fetch(url, {
    ...options,
    signal: options.signal || AbortSignal.timeout(8000),
    headers: { 'Content-Type': 'application/json', ...options.headers },
  });

  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = { rawResponse: text };
  }

  console.log(`[INBOUND RESPONSE] <- Status ${response.status} desde ${url}:`, data);

  if (!response.ok) {
    const extMsg = String(data?.message || data?.mensaje || data?.motivo || data?.error || '').trim();
    const error = new Error(extMsg ? `Servicio externo (${response.status}): ${extMsg}` : `Servicio externo respondi\u00f3 con error ${response.status}`);
    error.statusCode = response.status;
    error.externalData = data;
    error.isBusinessRejection = [400, 402, 409, 422].includes(response.status);
    throw error;
  }

    return data;
}

function safeIsoDate(val, fallbackDate = new Date()) {
  if (!val) return fallbackDate.toISOString().slice(0, 10);
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? fallbackDate.toISOString().slice(0, 10) : d.toISOString().slice(0, 10);
}

// 1. ADAPTADOR TOLERANTE (Interfaz 8 RSV_VENDIDA + Esquema MongoDB Reservaciones)

export const receiveExternalReservation = async (rawBody) => {
  const root =
    rawBody?.data && typeof rawBody.data === 'object' && !Array.isArray(rawBody.data)
      ? { ...rawBody, ...rawBody.data }
      : rawBody;

  const origen =
    root.origen_reservaciones && typeof root.origen_reservaciones === 'object'
      ? root.origen_reservaciones
      : {};

  const resObj =
    root.reservacion && typeof root.reservacion === 'object'
      ? root.reservacion
      : origen.reservacion && typeof origen.reservacion === 'object'
      ? origen.reservacion
      : root;

  const cliObj =
    root.cliente && typeof root.cliente === 'object'
      ? root.cliente
      : origen.cliente && typeof origen.cliente === 'object'
      ? origen.cliente
      : resObj.cliente && typeof resObj.cliente === 'object'
      ? resObj.cliente
      : root;

  const viajeObj =
    root.viaje && typeof root.viaje === 'object'
      ? root.viaje
      : origen.viaje && typeof origen.viaje === 'object'
      ? origen.viaje
      : resObj.viaje && typeof resObj.viaje === 'object'
      ? resObj.viaje
      : root;

  const baseCode = String(
    root.clave_reserva ||
      resObj.Folio_reservacion ||
      resObj.folio_reservacion ||
      resObj.folio ||
      resObj.num_reservacion ||
      resObj.clave_reserva ||
      resObj.reservationCode ||
      resObj.groupCode ||
      resObj._id ||
      `RES-${Date.now()}`
  )
    .trim()
    .toUpperCase();

  const idCabinaExt = resObj.Id_cabina || resObj.id_cabina || resObj.idCabina || null;
  const categoriaTipo =
    (
      resObj.categoriaTipo ||
      resObj.tipoCamarote ||
      root.cabina ||
      resObj.Paquete ||
      resObj.paquete ||
      null
    )
      ?.toString()
      .slice(0, 50) || null;

  const rawCabina =
    resObj.numeroCabina ||
    resObj.num_cabina ||
    root.cabina ||
    resObj.cabina ||
    resObj.cabinNumber ||
    idCabinaExt ||
    resObj.tipoCamarote ||
    'PENDIENTE';
  const numCabina = String(rawCabina).trim().slice(0, 40);

  const salidaRaw =
    root.fecha_embarque ||
    resObj.Fecha_salida ||
    resObj.fecha_salida ||
    resObj.fecha_embarque ||
    viajeObj.fechaSalida ||
    resObj.embarkDate;
  const fechaEmbarque = safeIsoDate(salidaRaw);

  const diasViaje = Number(viajeObj.duracionDias || resObj.duracionDias || 7);
  const regresoRaw =
    root.fecha_desembarque ||
    resObj.Fecha_regreso ||
    resObj.fecha_regreso ||
    resObj.fecha_desembarque ||
    resObj.disembarkDate;
  const fechaDesembarque = safeIsoDate(regresoRaw, new Date(new Date(fechaEmbarque).getTime() + diasViaje * 86400000));

  const idEventoTour =
    (
      resObj.evento?.idEvento ||
      resObj['Id_evento/Id_tour'] ||
      resObj.Id_evento ||
      resObj.Id_tour ||
      viajeObj._id ||
      null
    )
      ?.toString()
      .slice(0, 60) || null;
  const nombreViaje =
    (resObj.Nombre_viaje || resObj.nombre_viaje || viajeObj.destino || resObj.destino || null)
      ?.toString()
      .slice(0, 120) || null;
  const puertoSalida =
    (resObj.Puerto_salida || resObj.puerto_salida || viajeObj.puertoSalida || null)?.toString().slice(0, 80) || null;
  const paquete =
    (resObj.Paquete || resObj.paquete || resObj.tipoCamarote || root.cabina || null)?.toString().slice(0, 80) || null;
  const numHuespedes = Math.max(
    1,
    Number(
      resObj.Num_huespedes ||
        resObj.num_huespedes ||
        resObj.numeroPasajeros ||
        (Array.isArray(root.pasajeros) ? root.pasajeros.length : 1)
    )
  );

  const rawTotal =
    resObj.Total ??
    resObj.total ??
    resObj.importe ??
    resObj.pago?.montoCobrado ??
    root.Total ??
    root.total ??
    root.importe;
  const totalMonto =
    rawTotal !== undefined && rawTotal !== null && rawTotal !== '' ? Number(rawTotal) : null;

  const fechaEmision = resObj.Fecha_emision || resObj.fecha_emision || resObj.createdAt || new Date().toISOString();
  const estatusRaw = String(resObj.Estatus || resObj.estado || 'Vigente').slice(0, 20);
  const tarjDirecta = String(resObj.pago?.ultimos4 || '').replace(/\D/g, '');
  const tarjRaw = String(resObj.Num_tarj || resObj.num_tarj || resObj.pago?.numeroTarjeta || '').replace(/\D/g, '');
  const ultimos4Tarj =
    tarjDirecta.length === 4 ? tarjDirecta : tarjRaw.length >= 4 ? tarjRaw.slice(-4) : null;

  let rawList = Array.isArray(root.pasajeros)
    ? root.pasajeros
    : Array.isArray(root.passengers)
    ? root.passengers
    : null;

  if (!rawList) {
    const titular = {
      id_cliente: cliObj.idCliente || cliObj._id || resObj.Id_cliente || resObj.id_cliente || null,
      nombre_completo: cliObj.nombreCompleto || cliObj.nombre_completo || cliObj.nombre || 'Titular Reserva',
      identificacion: cliObj.identificacion || null,
      telefono: cliObj.telefono || null,
      correo: cliObj.email || cliObj.correo || null,
      domicilio: cliObj.domicilio || null,
      fecha_nacimiento: cliObj.fechaNacimiento || cliObj.fecha_nacimiento || '1990-01-01',
      nacionalidad: cliObj.nacionalidad || 'Mexicana',
    };
    titular.parentesco = 'Titular';
    rawList = [titular];
    for (let h = 2; h <= numHuespedes; h++) {
      rawList.push({
        id_cliente: titular.id_cliente ? `${titular.id_cliente}-A${h}` : null,
        nombre_completo: `Acompañante ${h - 1} (${titular.nombre_completo})`,
        parentesco: 'Acompañante',
        fecha_nacimiento: '1992-01-01',
        nacionalidad: titular.nacionalidad,
      });
    }
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const cabRes = await client.query(
      `INSERT INTO Cabina (num_cabina, id_cabina_externo, categoria_tipo, capacidad, estado, payload_externo)
       VALUES ($1, $2, $3, $4, 'Disponible', $5)
       ON CONFLICT (num_cabina) DO UPDATE SET
         id_cabina_externo = COALESCE(EXCLUDED.id_cabina_externo, Cabina.id_cabina_externo),
         categoria_tipo = COALESCE(EXCLUDED.categoria_tipo, Cabina.categoria_tipo),
         capacidad = COALESCE(EXCLUDED.capacidad, Cabina.capacidad),
         payload_externo = EXCLUDED.payload_externo
       RETURNING id_cabina`,
      [numCabina, idCabinaExt ? String(idCabinaExt).slice(0, 60) : null, categoriaTipo, numHuespedes, JSON.stringify(rawBody)]
    );
    const idCabina = cabRes.rows[0].id_cabina;

    const savedReservations = [];

    for (let i = 0; i < rawList.length; i++) {
      const p = rawList[i];
      const nombreCompleto = (
        p.nombre_completo ||
        p.nombreCompleto ||
        p.nombre ||
        `${p.firstName || p.nombres || ''} ${p.lastName || p.apellidos || ''}`.trim() ||
        `Pasajero ${i + 1}`
      ).slice(0, 100);

      const idClienteExt =
        (
          p.id_cliente_externo ||
          p.id_cliente ||
          p.Id_cliente ||
          p.idCliente ||
          p._id ||
          cliObj.idCliente ||
          cliObj.id_cliente_externo ||
          cliObj._id ||
          resObj.id_cliente_externo ||
          resObj.Id_cliente ||
          null
        )
          ?.toString()
          .slice(0, 60) || null;

      const identificacion = (p.identificacion || cliObj.identificacion || null)?.toString().slice(0, 50) || null;
      const domicilio = (p.domicilio || cliObj.domicilio || null)?.toString().slice(0, 200) || null;
      const fechaNacimiento = p.fecha_nacimiento || p.birthDate || '1990-01-01';
      const telefono = p.telefono || p.phone || null;
      const correo = p.correo || p.email || null;
      const nacionalidad = (p.nacionalidad || p.nationality || 'Mexicana').slice(0, 40);

            const esTitular = i === 0;
      const parentesco = (p.parentesco || (esTitular ? 'Titular' : 'Acompañante')).slice(0, 30);
      const montoIndividual = esTitular ? totalMonto : 0;

      const paxRes = await client.query(
        `INSERT INTO Pasajero (nombre_completo, fecha_nacimiento, telefono, correo, nacionalidad, id_cliente_externo, identificacion, domicilio, parentesco)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id_pasajero`,
        [nombreCompleto, fechaNacimiento, telefono, correo, nacionalidad, idClienteExt, identificacion, domicilio, parentesco]
      );
      const idPasajero = paxRes.rows[0].id_pasajero;

      const numResIndividual = (rawList.length === 1 ? baseCode : `${baseCode}-${i + 1}`).slice(0, 60);

      const resInsert = await client.query(
        `INSERT INTO Reservacion (
           num_reservacion, id_pasajero, id_cabina, fecha_embarque, fecha_desembarque, estado,
           id_evento_tour, nombre_viaje, puerto_salida, paquete, num_huespedes, total, fecha_emision, ultimos4_tarj, codigo_grupo, es_titular, payload_externo
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
         ON CONFLICT (num_reservacion) DO UPDATE SET
           id_pasajero = EXCLUDED.id_pasajero,
           id_cabina = EXCLUDED.id_cabina,
           fecha_embarque = EXCLUDED.fecha_embarque,
           fecha_desembarque = EXCLUDED.fecha_desembarque,
           estado = EXCLUDED.estado,
           id_evento_tour = COALESCE(EXCLUDED.id_evento_tour, Reservacion.id_evento_tour),
           nombre_viaje = COALESCE(EXCLUDED.nombre_viaje, Reservacion.nombre_viaje),
           puerto_salida = COALESCE(EXCLUDED.puerto_salida, Reservacion.puerto_salida),
           paquete = COALESCE(EXCLUDED.paquete, Reservacion.paquete),
           num_huespedes = EXCLUDED.num_huespedes,
           total = COALESCE(EXCLUDED.total, Reservacion.total),
           ultimos4_tarj = COALESCE(EXCLUDED.ultimos4_tarj, Reservacion.ultimos4_tarj),
           codigo_grupo = COALESCE(EXCLUDED.codigo_grupo, Reservacion.codigo_grupo),
           es_titular = EXCLUDED.es_titular,
           payload_externo = EXCLUDED.payload_externo
         RETURNING id_reservacion, num_reservacion`,
                [
          numResIndividual, idPasajero, idCabina, fechaEmbarque, fechaDesembarque, estatusRaw,
          idEventoTour, nombreViaje, puertoSalida, paquete, numHuespedes, montoIndividual, fechaEmision, ultimos4Tarj, baseCode.slice(0, 60), esTitular, JSON.stringify(rawBody)
        ]
      );

      savedReservations.push({
        id_reservacion: resInsert.rows[0].id_reservacion,
        num_reservacion: resInsert.rows[0].num_reservacion,
        pasajero: nombreCompleto,
        id_cliente: idClienteExt,
      });
    }

    await client.query('COMMIT');

    return {
      codigoBase: baseCode,
      totalPasajeros: savedReservations.length,
      reservaciones: savedReservations,
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

// 1.B CONSULTAR RESERVACIONES REGISTRADAS EN NEON (GET /api/check-in/reservations)
export const getAllReservations = async () => {
  const result = await pool.query(`
    SELECT
      r.id_reservacion, r.num_reservacion, r.fecha_embarque, r.fecha_desembarque,
      r.estado AS estado_reservacion, r.nombre_viaje, r.puerto_salida, r.paquete,
      r.num_huespedes, r.total, r.ultimos4_tarj, r.codigo_grupo, r.es_titular,
      p.id_pasajero, p.id_cliente_externo, p.nombre_completo, p.parentesco,
      p.identificacion, p.fecha_nacimiento, p.nacionalidad, p.telefono, p.correo, p.domicilio,
      c.id_cabina, c.num_cabina, c.categoria_tipo, c.estado AS estado_cabina,
      rc.id_registro AS id_checkin, rc.estado AS estado_checkin, rc.estado_embarque, rc.qr_payload,
      (SELECT ee.detalle_piezas FROM Envio_equipaje ee WHERE ee.id_registro = rc.id_registro ORDER BY ee.id_envio DESC LIMIT 1) AS detalle_piezas
        FROM Reservacion r
    JOIN Pasajero p ON r.id_pasajero = p.id_pasajero
    LEFT JOIN Registro_checkin rc ON r.id_reservacion = rc.id_reservacion
    LEFT JOIN Cabina c ON COALESCE(rc.id_cabina, r.id_cabina) = c.id_cabina

    ORDER BY r.id_reservacion DESC
  `);
  return result.rows;
};


// 2. INICIAR CHECK-IN (ST01)
export const initiateCheckIn = async (data) => {
  const code = data.groupCode.trim().toUpperCase();
  const resQuery = await pool.query(
    `SELECT r.id_reservacion, r.num_reservacion, r.id_cabina, p.nombre_completo, p.fecha_nacimiento
     FROM Reservacion r
     JOIN Pasajero p ON r.id_pasajero = p.id_pasajero
     WHERE r.num_reservacion = $1 OR r.num_reservacion LIKE $2 OR r.codigo_grupo = $1 OR r.codigo_grupo = $1`,
    [code, `${code}-%`]
  );

  if (resQuery.rows.length === 0) {
    const error = new Error('Reservation not found');
    error.code = 'ERR_RESERVATION_NOT_FOUND';
    error.statusCode = 404;
    throw error;
  }

  let hasAdult = false;
  let hasMinor = false;
  for (const row of resQuery.rows) {
    const age = new Date().getFullYear() - new Date(row.fecha_nacimiento).getFullYear();
    if (age >= 18) hasAdult = true;
    if (age < 18) hasMinor = true;
  }

  if (hasMinor && !hasAdult) {
    const error = new Error('Minors require at least one adult.');
    error.code = 'ERR_AGE_REQUIREMENT';
    error.statusCode = 422;
    throw error;
  }

  const checkInIds = [];
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const row of resQuery.rows) {
      const existing = await client.query(
        'SELECT id_registro FROM Registro_checkin WHERE id_reservacion = $1',
        [row.id_reservacion]
      );

      let idRegistro;
      if (existing.rows.length > 0) {
        idRegistro = existing.rows[0].id_registro;
      } else {
        const ins = await client.query(
          `INSERT INTO Registro_checkin (id_reservacion, id_cabina, estado)
           VALUES ($1, $2, 'En proceso')
           RETURNING id_registro`,
          [row.id_reservacion, row.id_cabina]
        );
        idRegistro = ins.rows[0].id_registro;

        await client.query(
          `INSERT INTO cuenta (id_registro, estado) VALUES ($1, 'Abierta')`,
          [idRegistro]
        );
      }
      checkInIds.push(idRegistro);
    }

    await client.query('COMMIT');
    return { groupCode: code, checkInIds };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

// 3. CONFIRMAR CON RESERVACIONES (Interfaz 11 REGIS_CHK: ID_cliente, id_cabina, tipoEquipaje)
export const sendToReservations = async (checkInId) => {
  const regRes = await pool.query(
    `SELECT
       rc.id_registro, r.num_reservacion, p.id_pasajero, p.id_cliente_externo, p.nombre_completo,
       COALESCE(c.id_cabina_externo, c.num_cabina, rcab.num_cabina, 'PENDIENTE') AS id_cabina_ref,
                   COALESCE(
              (SELECT ee.detalle_piezas->0->>'descripcion' FROM Envio_equipaje ee WHERE ee.id_registro = rc.id_registro ORDER BY ee.id_envio DESC LIMIT 1),
              'Equipaje estándar'
            ) AS tipo_equipaje

     FROM Registro_checkin rc
     JOIN Reservacion r ON rc.id_reservacion = r.id_reservacion
     JOIN Pasajero p ON r.id_pasajero = p.id_pasajero
     LEFT JOIN Cabina c ON rc.id_cabina = c.id_cabina
     LEFT JOIN Cabina rcab ON r.id_cabina = rcab.id_cabina
     WHERE rc.id_registro = $1`,
    [Number(checkInId) || 0]
  );

  const info = regRes.rows[0] || { id_registro: checkInId };
  const targetUrl = process.env.RESERVATIONS_URL || RESERVATIONS_URL;

  const payloadRegisChk = {
    ID_cliente: info.id_cliente_externo || String(info.id_pasajero || checkInId),
    id_cabina: info.id_cabina_ref || 'PENDIENTE',
    tipoEquipaje: info.tipo_equipaje || 'Equipaje estándar',
    checkInId,
    num_reservacion: info.num_reservacion,
    nombre_completo: info.nombre_completo,
    status: 'PENDING_CONFIRMATION',
  };

  try {
    const data = await fetchExternalService(targetUrl, {
      method: 'POST',
      body: JSON.stringify(payloadRegisChk),
    });

    if (data.success === false || data.validado === false) {
      const error = new Error('Reservaciones rechazó el Check-in');
      error.code = 'ERR_RESERVATION_REJECTED';
      error.statusCode = 400;
      throw error;
    }

    return { ...data, sentPayload: payloadRegisChk, fallbackMode: false };
  } catch (err) {
    if (err.code === 'ERR_RESERVATION_REJECTED' || (err.isBusinessRejection && err.statusCode !== 404)) {
      throw err;
    }
    console.warn(`[FALLBACK RESERVACIONES] Servicio no disponible (${err.message}). Continuando en modo contingencia.`);
    return {
      success: true,
      fallbackMode: true,
      syncStatus: 'PENDING_SYNC',
      sentPayload: payloadRegisChk,
      message: 'Microservicio de Reservaciones no disponible: validación local aprobada con sincronización pendiente.',
    };
  }
};

// 4. PROCESAR PAGO (Interfaces 1 y 2 DATOS_TRANS / EDO_TRANS)
// 4. PROCESAR PAGO (Interfaces 1 y 2 DATOS_TRANS / EDO_TRANS)
export const processPayment = async (data) => {
  const { checkInId, amount, documentNumber, ctaDest = 'CTA-0005', cvv = '123', nomCompleto } = data;
  const idRegistro = Number(checkInId);
  const targetUrl = process.env.BANK_URL || BANK_URL;

  let nombreTitular = nomCompleto ? String(nomCompleto).trim() : '';
  if (!nombreTitular && idRegistro > 0) {
    const paxRes = await pool.query(
      `SELECT p.nombre_completo
       FROM Registro_checkin rc
       JOIN Reservacion r ON rc.id_reservacion = r.id_reservacion
       JOIN Pasajero p ON r.id_pasajero = p.id_pasajero
       WHERE rc.id_registro = $1`,
      [idRegistro]
    );
    nombreTitular = paxRes.rows[0]?.nombre_completo || '';
  }

  let result = null;
  let isBankOffline = false;

  try {
    // CONTRATO EXACTO DE LA MATRIZ (Interfaz 1)
    result = await fetchExternalService(targetUrl, {
      method: 'POST',
      body: JSON.stringify({
        numTarjeta: String(documentNumber),
        nomCompleto: nombreTitular || 'Ana Lopez',
        CVV: String(cvv),
        ctaDest: String(ctaDest),
        Monto: Number(amount)
      })
    });


    if (result.success === false) {
      const rawPayMsg = String(result?.message || result?.mensaje || result?.motivo || result?.error || '').trim();
      const error = new Error(rawPayMsg ? `Error de Banco: ${rawPayMsg}` : 'Error de Banco: Saldo insuficiente o pago rechazado.');
      error.code = 'ERR_PAYMENT_PENDING';
      error.statusCode = 402;
      throw error;
    }
  } catch (err) {
    if (err.code === 'ERR_PAYMENT_PENDING' || err.isBusinessRejection) throw err;
    console.warn(`[FALLBACK BANCO] Banco caído (${err.message}). Registrando cobro como PENDIENTE.`);
    isBankOffline = true;
    result = { fallback: true, status: 'PENDIENTE_BANCO', reason: err.message };
  }

  const estadoDeposito = isBankOffline ? 'Pendiente' : 'Aprobado';
  const folio = isBankOffline ? `PEND-${Date.now()}` : String(result.noTr || result.transactionId || `FOL-${Date.now()}`).slice(0, 30);
  const edoTr = result.edoTr || estadoDeposito; // Guardar respuesta oficial EDO_TRANS

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const ctaRes = await client.query('SELECT id_cuenta FROM cuenta WHERE id_registro = $1 LIMIT 1', [idRegistro]);
    const idCuenta = ctaRes.rows[0]?.id_cuenta || (
      await client.query("INSERT INTO cuenta (id_registro, estado) VALUES ($1, 'Abierta') RETURNING id_cuenta", [idRegistro])
    ).rows[0].id_cuenta;

        const conceptoCargo = String(data.descripcionCargo || 'Pago Check-in').slice(0, 150);
    const cargoRes = await client.query(
      `INSERT INTO cargo (id_cuenta, descripcion, monto)
       VALUES ($1, $2, $3)
       RETURNING id_cargo`,
      [idCuenta, conceptoCargo, amount]
    );




    const cobroRes = await client.query(
      `INSERT INTO cobro (id_cargo, forma_pago, ultimos4, monto) VALUES ($1, 'Tarjeta', $2, $3) RETURNING id_cobro`,
      [cargoRes.rows[0].id_cargo, String(documentNumber).slice(-4), amount]
    );

    await client.query(
      `INSERT INTO deposito (id_cobro, monto, estado, folio_confirmacion, fecha_respuesta, payload_externo, edo_trans, cta_dest) 
       VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP, $5, $6, $7)`,
      [cobroRes.rows[0].id_cobro, amount, estadoDeposito, folio, JSON.stringify(result), edoTr, ctaDest]
    );

    await client.query(
      `INSERT INTO comprobante (id_cuenta, monto_cobrado, folio_deposito) VALUES ($1, $2, $3)`,
      [idCuenta, isBankOffline ? 0 : amount, folio]
    );

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  return {
    message: isBankOffline ? 'Banco no disponible: cobro registrado como PENDIENTE.' : 'Payment processed successfully',
    paymentStatus: estadoDeposito,
    fallbackMode: isBankOffline,
    folio,
    externalResponse: result
  };
};

// 5. CONSULTAR Y ASIGNAR CABINA (Interfaz 7 DISPONIBILIDAD_CABINAS)
// 5. CONSULTAR Y ASIGNAR CABINA NORMALIZADA (Interfaz 7 DISPONIBILIDAD_CABINAS + Upgrade con Cargo a Banco)
const CABIN_TIERS = {
  E: { nivel: 1, nombre: 'Estandar', precioUpgrade: 0 },
  I: { nivel: 1, nombre: 'Interior', precioUpgrade: 0 },
  X: { nivel: 2, nombre: 'Exterior', precioUpgrade: 800 },
  B: { nivel: 3, nombre: 'Balcón', precioUpgrade: 1500 },
  S: { nivel: 4, nombre: 'Suite', precioUpgrade: 2800 },
};
const EQUIPO10_CABIN_CATALOG = {
  '101': { id: 1, numero: '101', cubierta: 1, letraCat: 'E', categoria: 'Estandar', nivel: 1, precioUpgrade: 0 },
  '102': { id: 2, numero: '102', cubierta: 1, letraCat: 'E', categoria: 'Estandar', nivel: 1, precioUpgrade: 0 },
  '103': { id: 3, numero: '103', cubierta: 1, letraCat: 'X', categoria: 'Exterior', nivel: 2, precioUpgrade: 800 },
  '104': { id: 4, numero: '104', cubierta: 1, letraCat: 'X', categoria: 'Exterior', nivel: 2, precioUpgrade: 800 },
  '105': { id: 5, numero: '105', cubierta: 2, letraCat: 'B', categoria: 'Balcón', nivel: 3, precioUpgrade: 1500 },
  '106': { id: 6, numero: '106', cubierta: 2, letraCat: 'B', categoria: 'Balcón', nivel: 3, precioUpgrade: 1500 },
  '107': { id: 7, numero: '107', cubierta: 3, letraCat: 'S', categoria: 'Suite', nivel: 4, precioUpgrade: 2800 },
  '108': { id: 8, numero: '108', cubierta: 3, letraCat: 'S', categoria: 'Suite', nivel: 4, precioUpgrade: 2800 },
};

function normalizeCabinNumber(rawCabin) {
  const clean = String(rawCabin || '').trim().toUpperCase();
  if (/^10[1-8]$/.test(clean)) return clean;
  const digits = clean.replace(/\D/g, '');
  const n = Number(digits);
  if (n >= 101 && n <= 108) return String(n);
  if (n >= 1 && n <= 8) return String(100 + n);
  return clean.slice(0, 40);
}

function parseCabinCode(rawCabin) {
  const normalized = normalizeCabinNumber(rawCabin);
  if (EQUIPO10_CABIN_CATALOG[normalized]) {
    const item = EQUIPO10_CABIN_CATALOG[normalized];
    return {
      codigo: item.numero,
      cubierta: item.cubierta,
      letraCat: item.letraCat,
      numero: Number(item.numero),
      categoriaNombre: item.categoria,
      nivel: item.nivel,
      precioBase: item.precioUpgrade,
    };
  }
  const clean = String(rawCabin || '').trim().toUpperCase();
  const esSuite = /SUITE/i.test(clean);
  const esBalcon = /BALC/i.test(clean);
  const esExterior = /EXT/i.test(clean);
  const tier = esSuite ? CABIN_TIERS.S : esBalcon ? CABIN_TIERS.B : esExterior ? CABIN_TIERS.X : CABIN_TIERS.E;
  return {
    codigo: normalized || clean.slice(0, 40),
    cubierta: null,
    letraCat: esSuite ? 'S' : esBalcon ? 'B' : esExterior ? 'X' : 'E',
    numero: null,
    categoriaNombre: tier.nombre,
    nivel: tier.nivel,
    precioBase: tier.precioUpgrade,
  };
}

export const assignCabin = async (data) => {
  const { checkInId, cabinId, forceUpgrade } = data;
  const idRegistro = Number(checkInId);
  const parsedCabin = parseCabinCode(cabinId);
  const numCabina = parsedCabin.codigo;
  const targetUrl = (process.env.CABIN_AVAILABILITY_URL || CABIN_AVAILABILITY_URL).trim();

  const resInfo = await pool.query(
    `SELECT r.num_reservacion, r.paquete, r.ultimos4_tarj, p.nombre_completo, p.id_cliente_externo
     FROM Registro_checkin rc
     JOIN Reservacion r ON rc.id_reservacion = r.id_reservacion
     JOIN Pasajero p ON r.id_pasajero = p.id_pasajero
     WHERE rc.id_registro = $1`,
    [idRegistro]
  );
  const paxData = resInfo.rows[0] || {};
  const paqueteOriginal = parseCabinCode(paxData.paquete || 'Estandar');
  const esUpgrade = Boolean(forceUpgrade) || parsedCabin.nivel > paqueteOriginal.nivel;
  const montoUpgrade = esUpgrade ? Math.max(500, parsedCabin.precioBase - paqueteOriginal.precioBase) : 0;

  let result = null;
  let isCabinServiceOffline = false;

  const isEquipo10Api = /\/api\/v1(\/cabinas)?\/?$/i.test(targetUrl);

  try {
    if (isEquipo10Api) {
      const cleanBase = targetUrl.replace(/\/+$/, '').replace(/\/cabinas$/i, '') + '/cabinas';
      const digits = String(numCabina || '').replace(/\D/g, '');
      const n = Number(digits);
      const targetNumStr = n >= 1 && n <= 8 ? String(100 + n) : String(n || 101);

      const listaResp = await fetchExternalService(cleanBase);
      const listaCabinas = Array.isArray(listaResp)
        ? listaResp
        : Array.isArray(listaResp?.data)
        ? listaResp.data
        : Array.isArray(listaResp?.cabinas)
        ? listaResp.cabinas
        : [];
      const cabEncontrada = listaCabinas.find(
        (c) =>
          String(c.numero || c.num_cabina || '').includes(targetNumStr) ||
          String(c.nombre || '').includes(targetNumStr)
      );
      const externalCabinId =
        cabEncontrada?.id || cabEncontrada?.id_cabina || (n >= 1 && n <= 8 ? n : n >= 101 && n <= 108 ? n - 100 : 1);

      const infoCab = cabEncontrada || (await fetchExternalService(`${cleanBase}/${externalCabinId}`));
      const est = String(infoCab.condicion || infoCab.estado || infoCab.estatus || 'LISTA').toUpperCase(); const ocup = String(infoCab.ocupacion || 'LIBRE').toUpperCase();
      if (est.includes('MANTEN') || est.includes('LIMPIEZA') || ocup === 'OCUPADA') {
        const error = new Error(`Cabina ${numCabina} no disponible (${est})`);
        error.code = 'ERR_CABIN_FULL';
        error.statusCode = 409;
        throw error;
      }

      let checkinCab;
      const ckBody = JSON.stringify({
        checkin_id: `CHK-${idRegistro}`,
        no_reservacion: paxData.num_reservacion || `RES-${idRegistro}`,
        cliente: paxData.nombre_completo || 'Pasajero Check-in',
      });
      try {
        checkinCab = await fetchExternalService(`${cleanBase}/${externalCabinId}/checkin`, {
          method: 'POST',
          body: ckBody,
        });
      } catch (eCheckin) {
        if (String(eCheckin.message).includes('409')) {
          try {
            const apiV1Root = cleanBase.replace(/\/cabinas$/i, '');
            const bloqSet = new Set(Array.isArray(infoCab?.fechasNoDisponibles) ? infoCab.fechasNoDisponibles : []);
            const cursor = new Date(Date.now() - 7 * 3600 * 1000);
            while (bloqSet.has(cursor.toISOString().slice(0, 10))) {
              cursor.setUTCDate(cursor.getUTCDate() + 1);
            }
            const fechaInicioLibre = cursor.toISOString().slice(0, 10);
            const fechaFinLibre = fechaInicioLibre;

            const apartado = await fetchExternalService(`${apiV1Root}/apartados`, {
              method: 'POST',
              body: JSON.stringify({
                cliente: paxData.nombre_completo || 'Pasajero Check-in',
                id_cabina: externalCabinId,
                no_reservacion: paxData.num_reservacion || `RES-${idRegistro}`,
                fecha_inicio: fechaInicioLibre,
                fecha_fin: fechaFinLibre,
              }),
            });
            const apartadoId = apartado.id || apartado.id_apartado || apartado.data?.id;
            if (apartadoId) {
              await fetchExternalService(`${apiV1Root}/apartados/${apartadoId}/pago`, {
                method: 'POST',
                body: JSON.stringify({
                  resultado: 'APROBADO',
                  referencia_pago: `CHK-${idRegistro}`,
                }),
              });
              checkinCab = await fetchExternalService(`${cleanBase}/${externalCabinId}/checkin`, {
                method: 'POST',
                body: ckBody,
              });
            }
          } catch (apartErr) {
            console.warn('[WARN CABINAS 409] Apartado/checkin externo:', apartErr.message);
          }
          if (!checkinCab) checkinCab = { ok: true, localOverride: true };
        } else {
          throw eCheckin;
        }
      }
      result = checkinCab;
    } else {
      result = await fetchExternalService(`${targetUrl}/${encodeURIComponent(numCabina)}`, {
        method: 'POST',
        body: JSON.stringify({ checkInId: idRegistro, cabinId: numCabina }),
      });
    }
  } catch (err) {
    if (err.code === 'ERR_CABIN_FULL' || err.isBusinessRejection) {
      throw err;
    }
    console.warn(`[FALLBACK CABINAS] Servicio de Cabinas no disponible (${err.message}). Asignando localmente.`);
    isCabinServiceOffline = true;
    result = { fallback: true, cabin: numCabina, reason: err.message };
  }


  const categoriaFinal = (result.categoriaTipo || parsedCabin.categoriaNombre).slice(0, 50);
  const client = await pool.connect();
  let upgradeCharge = null;

  try {
    await client.query('BEGIN');

    const cabRes = await client.query(
      `INSERT INTO Cabina (
         num_cabina, id_cabina_externo, categoria_tipo, capacidad, estatus_operativo,
         en_mantenimiento, enlazable_reserva, estado, fecha_actualizacion, payload_externo
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'Ocupada', CURRENT_TIMESTAMP, $8)
       ON CONFLICT (num_cabina) DO UPDATE SET
         id_cabina_externo = COALESCE(EXCLUDED.id_cabina_externo, Cabina.id_cabina_externo),
         categoria_tipo = COALESCE(EXCLUDED.categoria_tipo, Cabina.categoria_tipo),
         capacidad = COALESCE(EXCLUDED.capacidad, Cabina.capacidad),
         estatus_operativo = COALESCE(EXCLUDED.estatus_operativo, Cabina.estatus_operativo),
         en_mantenimiento = EXCLUDED.en_mantenimiento,
         enlazable_reserva = EXCLUDED.enlazable_reserva,
         estado = 'Ocupada',
         fecha_actualizacion = CURRENT_TIMESTAMP,
         payload_externo = EXCLUDED.payload_externo
       RETURNING id_cabina`,
      [
        numCabina,
        result.idCabina ? String(result.idCabina).slice(0, 60) : null,
        categoriaFinal,
        result.capacidad !== undefined ? Number(result.capacidad) : null,
        result.estatusOperativo
          ? String(result.estatusOperativo).slice(0, 40)
          : isCabinServiceOffline
          ? 'Pendiente Sync'
          : 'Ocupada',
        Boolean(result.enMantenimiento),
        result.enlazableReserva !== undefined ? Boolean(result.enlazableReserva) : true,
        JSON.stringify(result),
      ]
    );
    const idCabina = cabRes.rows[0].id_cabina;

    await client.query(
      `INSERT INTO Solicitud_cabina (id_registro, id_cabina, resultado, fecha_respuesta)
       VALUES ($1, $2, $3, CURRENT_TIMESTAMP)`,
      [idRegistro, idCabina, isCabinServiceOffline ? 'Pendiente Sync' : 'Asignada']
    );

    const groupRes = await client.query(
      `SELECT r2.id_reservacion
       FROM Reservacion r2
       WHERE r2.id_reservacion = (SELECT id_reservacion FROM Registro_checkin WHERE id_registro = $1)
          OR (
            r2.codigo_grupo IS NOT NULL
            AND r2.codigo_grupo = (
              SELECT r1.codigo_grupo FROM Registro_checkin rc1
              JOIN Reservacion r1 ON rc1.id_reservacion = r1.id_reservacion
              WHERE rc1.id_registro = $1
            )
          )`,
      [idRegistro]
    );
    const groupResIds = groupRes.rows.map((row) => row.id_reservacion);

    if (groupResIds.length > 0) {
      await client.query(
        `UPDATE Reservacion SET id_cabina = $1 WHERE id_reservacion = ANY($2::int[])`,
        [idCabina, groupResIds]
      );
      await client.query(
        `INSERT INTO Registro_checkin (id_reservacion, id_cabina, estado)
         SELECT unnest($2::int[]), $1, 'En proceso'
         WHERE NOT EXISTS (
           SELECT 1 FROM Registro_checkin rc WHERE rc.id_reservacion = ANY($2::int[])
         )`,
        [idCabina, groupResIds]
      );
      await client.query(
        `INSERT INTO Registro_checkin (id_reservacion, id_cabina, estado)
         SELECT r_id, $1, 'En proceso'
         FROM unnest($2::int[]) AS r_id
         WHERE NOT EXISTS (
           SELECT 1 FROM Registro_checkin rc WHERE rc.id_reservacion = r_id
         )`,
        [idCabina, groupResIds]
      );
      await client.query(
        `UPDATE Registro_checkin SET id_cabina = $1, estado = 'En proceso'
         WHERE id_registro = $2 OR id_reservacion = ANY($3::int[])`,
        [idCabina, idRegistro, groupResIds]
      );
    }

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  if (esUpgrade && montoUpgrade > 0) {
    const tarjetaCliente = '4509111122223334';
    upgradeCharge = await processPayment({
      checkInId: idRegistro,
      amount: montoUpgrade,
      documentNumber: tarjetaCliente,
      ctaDest: paxData.id_cliente_externo || 'CUENTA-CRUCERO',
      nomCompleto: paxData.nombre_completo || 'Pasajero Upgrade',
      descripcionCargo: `Upgrade de cabina (${paxData.paquete || 'Estandar'} -> ${numCabina} ${categoriaFinal})`,
    });
  }

  return {
    message: isCabinServiceOffline
      ? 'Cabinas no disponible: cabina asignada localmente (sincronización pendiente).'
      : 'Cabin assigned successfully',
    fallbackMode: isCabinServiceOffline,
    num_cabina: numCabina,
    categoria_tipo: categoriaFinal,
    esUpgrade,
    montoUpgrade,
    upgradeCharge,
  };
};
export const getCabins = async () => {
  const targetUrl = (process.env.CABIN_AVAILABILITY_URL || CABIN_AVAILABILITY_URL).trim();
  const baseCatalog = [
    { id: 1, num: '101', cat: 'Estandar', cap: 2, defaultOcup: 'LIBRE', defaultCond: 'LISTA' },
    { id: 2, num: '102', cat: 'Estandar', cap: 2, defaultOcup: 'LIBRE', defaultCond: 'LISTA' },
    { id: 3, num: '103', cat: 'Exterior', cap: 2, defaultOcup: 'LIBRE', defaultCond: 'LISTA' },
    { id: 4, num: '104', cat: 'Exterior', cap: 2, defaultOcup: 'LIBRE', defaultCond: 'MANTENIMIENTO' },
    { id: 5, num: '105', cat: 'Balcón', cap: 3, defaultOcup: 'LIBRE', defaultCond: 'LISTA' },
    { id: 6, num: '106', cat: 'Balcón', cap: 3, defaultOcup: 'LIBRE', defaultCond: 'LISTA' },
    { id: 7, num: '107', cat: 'Suite', cap: 4, defaultOcup: 'LIBRE', defaultCond: 'LISTA' },
    { id: 8, num: '108', cat: 'Suite', cap: 4, defaultOcup: 'LIBRE', defaultCond: 'LISTA' },
  ];

  const localRes = await pool.query(
    `SELECT id_cabina, num_cabina, categoria_tipo, capacidad, estado, estatus_operativo, en_mantenimiento
     FROM Cabina`
  );
  const localMap = new Map();
  for (const row of localRes.rows) {
    localMap.set(normalizeCabinNumber(row.num_cabina), row);
  }

  let liveMap = new Map();
  let source = 'NEON_SINCRONIZADO';

  if (targetUrl && !targetUrl.includes('localhost')) {
    try {
      const cleanBase = targetUrl.replace(/\/+$/, '').replace(/\/cabinas$/i, '') + '/cabinas';
      const listaResp = await fetchExternalService(cleanBase);
      const listaCabinas = Array.isArray(listaResp)
        ? listaResp
        : Array.isArray(listaResp?.data)
        ? listaResp.data
        : Array.isArray(listaResp?.cabinas)
        ? listaResp.cabinas
        : [];

      if (listaCabinas.length > 0) {
        source = 'EQUIPO_10_LIVE';
        for (const item of listaCabinas) {
          const numStr = normalizeCabinNumber(item.numero || item.numeroCabina || item.num_cabina || item.id);
          liveMap.set(numStr, item);
        }
      }
    } catch (err) {
      console.warn(`[FALLBACK GET CABINS] No se pudo consultar listado vivo de Equipo 10 (${err.message}).`);
    }
  }

  return baseCatalog.map((b) => {
    const ext = liveMap.get(b.num);
    const loc = localMap.get(b.num);
    const locEstado = String(loc?.estado || '').trim();
    const locOcupada = locEstado.toLowerCase() === 'ocupada';
    const locLimpieza = locEstado.toLowerCase() === 'limpieza';
    const locMantto = locEstado.toLowerCase().includes('mant');

    const extOcupada = String(ext?.ocupacion || '').toUpperCase() === 'OCUPADA';
    const extCond = String(ext?.condicion || '').toUpperCase();
    const extLista = Boolean(ext) && !extOcupada && extCond === 'LISTA';

    if (loc && (locLimpieza || locMantto) && extLista) {
      pool.query(`UPDATE Cabina SET estado = 'Disponible', estatus_operativo = 'LIBRE \u00b7 LISTA', en_mantenimiento = false WHERE num_cabina = $1`, [b.num]).catch(() => {});
    } else if (loc && (locOcupada || ((locLimpieza || locMantto) && !ext))) {
      const ocupacion = locOcupada ? 'OCUPADA' : 'LIBRE';
      const condicion = locLimpieza ? 'LIMPIEZA' : locMantto ? 'MANTENIMIENTO' : 'LISTA';
      return {
        id_cabina: loc.id_cabina || b.id,
        id_cabina_externo: String(ext?.id || ext?.id_cabina || b.id),
        num_cabina: b.num,
        categoria_tipo: loc.categoria_tipo || ext?.tipo || b.cat,
        capacidad: Number(loc.capacidad || ext?.capacidad || b.cap),
        ocupacion,
        condicion,
        puede_checkin: false,
        estatus_operativo: `${ocupacion} \u00b7 ${condicion}`,
        en_mantenimiento: locLimpieza || locMantto,
        enlazable_reserva: false,
        estado: locLimpieza ? 'Limpieza' : locMantto ? 'Mantenimiento' : 'Ocupada',
        precio_noche: Number(ext?.precio || ext?.tarifa || 0),
        source: 'NEON_LOCAL_STATE',
      };
    }

    if (ext) {
      const ocupacion = String(ext.ocupacion || ext.reserva || 'LIBRE').toUpperCase();
      const condicion = String(ext.condicion || ext.estado || 'LISTA').toUpperCase();
      const enMant = condicion.includes('MANTEN') || condicion.includes('LIMPIEZA') || condicion.includes('ACONDICION');
      const ocupada = ocupacion === 'OCUPADA';
      const reservada = ocupacion === 'RESERVADA' || ocupacion === 'APARTADA';
      const estadoNorm = enMant
        ? (condicion.includes('LIMPIEZA') ? 'Limpieza' : 'Mantenimiento')
        : ocupada
        ? 'Ocupada'
        : reservada
        ? 'Reservada'
        : 'Disponible';

      return {
        id_cabina: ext.id || ext.id_cabina || ext.idCabina || b.id,
        id_cabina_externo: String(ext.id || ext.id_cabina || ext.idCabina || b.id),
        num_cabina: b.num,
        categoria_tipo: ext.tipo || ext.categoria || b.cat,
        capacidad: Number(ext.capacidad || b.cap),
        ocupacion,
        condicion,
        puede_checkin: Boolean(ext.puede_checkin ?? (ocupacion === 'RESERVADA' && condicion === 'LISTA')),
        estatus_operativo: `${ocupacion} · ${condicion}`,
        en_mantenimiento: enMant,
        enlazable_reserva: !enMant && !ocupada,
        estado: estadoNorm,
        precio_noche: Number(ext.precio || ext.tarifa || 0),
        source,
      };
    }

    const isMaint = b.defaultCond !== 'LISTA';
    return {
      id_cabina: b.id,
      id_cabina_externo: String(b.id),
      num_cabina: b.num,
      categoria_tipo: b.cat,
      capacidad: b.cap,
      ocupacion: b.defaultOcup,
      condicion: b.defaultCond,
      puede_checkin: false,
      estatus_operativo: `${b.defaultOcup} · ${b.defaultCond}`,
      en_mantenimiento: isMaint,
      enlazable_reserva: !isMaint,
      estado: isMaint ? 'Mantenimiento' : 'Disponible',
      source,
    };
  });
};

// 6. GENERAR QR (SU02) Y NOTIFICAR INTERFAZ 10 DATOS_PASAJERO A E9 (EQUIPAJE / EMBARQUE)
export const generateQR = async (checkInId) => {
  
  const idRegistro = Number(checkInId);
  
  
  // Hacemos JOIN con Pasajero para obtener el id_cliente_externo (Interfaz 10)
  const checkInResult = await pool.query(
    `SELECT rc.estado, rc.qr_payload, r.num_reservacion, p.nombre_completo, c.num_cabina, p.id_cliente_externo 
     FROM Registro_checkin rc
     LEFT JOIN Reservacion r ON rc.id_reservacion = r.id_reservacion
     LEFT JOIN Pasajero p ON r.id_pasajero = p.id_pasajero
     LEFT JOIN Cabina c ON rc.id_cabina = c.id_cabina
     WHERE rc.id_registro = $1`,
    [idRegistro]
  );

  if (checkInResult.rows.length === 0) {
    const e = new Error('Check-in not found');
    e.code = 'ERR_NOT_FOUND';
    e.statusCode = 404;
    throw e;
  }

  const checkIn = checkInResult.rows[0];
  const baseUrl = process.env.PUBLIC_URL || 'https://check-in-crucero-mouse-equipo.onrender.com';
  const payload = `${baseUrl}/api/check-in/boarding-pass/${idRegistro}`;
  const qrBase64 = await QRCode.toDataURL(payload);
  
  await pool.query(
    `UPDATE Registro_checkin
     SET qr_payload = CASE WHEN id_registro = $2 THEN $1 ELSE qr_payload END,
         estado = 'Completado',
         estado_embarque = 'Emitido'
     WHERE id_registro = $2
        OR id_reservacion IN (
          SELECT r2.id_reservacion FROM Reservacion r2
          WHERE r2.codigo_grupo IS NOT NULL
            AND r2.codigo_grupo = (
              SELECT r1.codigo_grupo FROM Registro_checkin rc1
              JOIN Reservacion r1 ON rc1.id_reservacion = r1.id_reservacion
              WHERE rc1.id_registro = $2
            )
        )`,
    [qrBase64, idRegistro]
  );

  // CONTRATO EXACTO DE LA MATRIZ (Interfaz 10)
  const eqRes = await pool.query(
    'SELECT detalle_piezas FROM Envio_equipaje WHERE id_registro = $1 ORDER BY id_envio DESC LIMIT 1',
    [idRegistro]
  );
  const rawPiezas = eqRes.rows[0]?.detalle_piezas;
  const piezasList = Array.isArray(rawPiezas) ? rawPiezas : [];
  const noPiezasReal = Math.max(1, piezasList.length);
  const tieneDanoReal = piezasList.some((pz) => Boolean(pz.dano || String(pz.estado || '').toLowerCase().includes('dano') || String(pz.estado || '').toLowerCase().includes('daño')));

  const datosPasajero = {
    id_cabina: String(checkIn.num_cabina || 'PENDIENTE'),
    horaRecepcion: new Date().toISOString().slice(0, 19),
    noReservacion: String(checkIn.num_reservacion || `RES-${idRegistro}`),
    nombreCompleto: String(checkIn.nombre_completo || 'Pasajero'),
    id_cliente: String(checkIn.id_cliente_externo || idRegistro),
    noPiezas: noPiezasReal,
    tipoEquipaje:
      piezasList.length > 0
        ? `${noPiezasReal} pieza(s): ${piezasList.map((pz) => pz.descripcion || pz.tipo || 'Maleta').join(', ')}`
        : '1 pieza(s): [Documentada] Sin equipaje documentado',
    estado: tieneDanoReal ? 'Con daño visible' : 'Recibido'
  };

  const targetBoardingUrl = process.env.BOARDING_URL || BOARDING_URL;
  let boardingSync = { sent: false, status: 'SKIPPED_NO_URL' };

  if (targetBoardingUrl) {
    try {
      const extResp = await fetchExternalService(targetBoardingUrl, {
        method: 'POST',
        body: JSON.stringify(datosPasajero)
      });
      boardingSync = { sent: true, status: 'DELIVERED', response: extResp };
    } catch (syncErr) {
      console.warn(`[WARN EMBARQUE] No se pudo notificar a ${targetBoardingUrl}:`, syncErr.message);
      boardingSync = { sent: false, status: 'UNREACHABLE', error: syncErr.message };
    }
  }

  return { qrBase64, boardingPassUrl: payload, datosPasajero, boardingSync };
};

// 7. REGISTRAR EQUIPAJE (ST07 + Interfaz 10 DATOS_PASAJERO sin kilos hacia E9 Equipaje)
export const registerLuggage = async (data) => {
  const { checkInId, bagCount, pieces } = data;

  const idRegistro = Number(checkInId);
  const listaPiezas = Array.isArray(pieces) && pieces.length > 0 ? pieces : null;
  const cantidadPiezas = listaPiezas ? listaPiezas.length : Math.max(0, Number(bagCount) || 0);


  const extraFee = 0;


  const client = await pool.connect();
  let idEnvio;
  let piezasRegistradas = [];
  let infoRegistro = null;

  try {
    await client.query('BEGIN');

    const regRes = await client.query(
      `SELECT
         rc.id_cabina, rc.estado, r.num_reservacion, p.id_pasajero, p.id_cliente_externo, p.nombre_completo,
         COALESCE(c.num_cabina, rcab.num_cabina, 'PENDIENTE') AS num_cabina
       FROM Registro_checkin rc
       LEFT JOIN Reservacion r ON rc.id_reservacion = r.id_reservacion
       LEFT JOIN Pasajero p ON r.id_pasajero = p.id_pasajero
       LEFT JOIN Cabina c ON rc.id_cabina = c.id_cabina
       LEFT JOIN Cabina rcab ON r.id_cabina = rcab.id_cabina
       WHERE rc.id_registro = $1`,
      [idRegistro]
    );

    if (regRes.rows.length === 0) {
      const e = new Error('Check-in not found');
      e.code = 'ERR_NOT_FOUND';
      e.statusCode = 404;
      throw e;
    }

    infoRegistro = regRes.rows[0];
    const idCabina = infoRegistro.id_cabina;

        const totalIterar = listaPiezas ? listaPiezas.length : Math.max(1, cantidadPiezas);
    for (let i = 0; i < totalIterar; i++) {
      const piezaActual = listaPiezas ? listaPiezas[i] : null;
      const etiqueta = `TAG-${idRegistro}-${i + 1}`;
      const tipoClean = String(piezaActual?.tipo || 'Documentada').trim();
      const descRaw = String(piezaActual?.descripcion || '').trim().replace(/^\[[^\]]+\]\s*/, '');
      const danoRaw = String(piezaActual?.dano || '').trim().replace(/,/g, ' ');
      const nombreBase = descRaw || `Maleta ${i + 1}`;
      const descripcion = `[${tipoClean}] ${nombreBase}${danoRaw ? ` (${danoRaw})` : ''}`.slice(0, 120);

      piezasRegistradas.push({
        etiqueta,
        tipo: tipoClean,
        descripcion,
        dano: danoRaw || null,
        estado: danoRaw ? 'Con dano visible' : 'Registrada',
      });
    }

    const envRes = await client.query(
      `INSERT INTO Envio_equipaje (id_registro, id_cabina, estado, detalle_piezas)
       VALUES ($1, $2, 'Enviado', $3)
       RETURNING id_envio`,
      [idRegistro, idCabina, JSON.stringify(piezasRegistradas)]
    );
    idEnvio = envRes.rows[0].id_envio;

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  const noPiezasFinal = Math.max(1, piezasRegistradas.length || cantidadPiezas);
  const tieneDanoVisible = piezasRegistradas.some((pz) => Boolean(pz.dano && pz.dano.trim() !== ''));
  const luggagePayload = {
    id_cabina: String(infoRegistro.num_cabina || 'PENDIENTE'),
    horaRecepcion: new Date().toISOString().slice(0, 19),
    noReservacion: String(infoRegistro.num_reservacion || `RES-${idRegistro}`),
    nombreCompleto: String(infoRegistro.nombre_completo || 'Pasajero'),
    id_cliente: String(infoRegistro.id_cliente_externo || infoRegistro.id_pasajero || idRegistro),
    noPiezas: noPiezasFinal,
    tipoEquipaje:
      piezasRegistradas.length > 0
        ? `${noPiezasFinal} pieza(s): ${piezasRegistradas.map((pz) => pz.descripcion).join(', ')}`
        : `${noPiezasFinal} pieza(s): [Documentada] Maleta estandar`,
    estado: tieneDanoVisible ? 'Con da\u00f1o visible' : 'Recibido',
  };

  const targetLuggageUrl = (process.env.LUGGAGE_URL || LUGGAGE_URL).trim();
  let luggageSync = { sent: false, status: 'SKIPPED_NO_URL' };

  if (targetLuggageUrl) {
    try {
      const extResp = await fetchExternalService(targetLuggageUrl, {
        method: 'POST',
        body: JSON.stringify(luggagePayload),
      });
      luggageSync = { sent: true, status: 'DELIVERED', response: extResp };
    } catch (syncErr) {
      console.warn(`[FALLBACK EQUIPAJE] No se pudo notificar a ${targetLuggageUrl}:`, syncErr.message);
      luggageSync = { sent: false, status: 'UNREACHABLE', error: syncErr.message };
    }
  }

  return {
    message: 'Luggage registered successfully',
    id_envio: idEnvio,
    extraFee,
    luggagePayload,
    luggageSync,
  };
};

// 7.B RECEPTOR INBOUND DE CONSUMOS Y DAÑOS DESDE CABINAS (E10 -> E11)
export const receiveCabinCheckoutReport = async (rawBody) => {
  const rawCab = String(
    rawBody.num_cabina || rawBody.numeroCabina || rawBody.cabina || rawBody.id_cabina || rawBody.idCabina || ''
  ).trim();
  const digits = rawCab.replace(/\D/g, '');
  const nCab = Number(digits);
  const numCabina = nCab >= 1 && nCab <= 8 ? String(100 + nCab) : normalizeCabinNumber(rawCab);

  const noReservacion = String(
    rawBody.noReservacion || rawBody.num_reservacion || rawBody.folioReservacion || rawBody.folio || ''
  )
    .trim()
    .toUpperCase();
  const checkInIdParam = Number(rawBody.checkInId || rawBody.id_registro || 0);
  const encargado = String(rawBody.encargado || 'Equipo 10 · Cabinas').slice(0, 100);

  const consumos = Array.isArray(rawBody.consumos) ? rawBody.consumos : [];
  const danos = Array.isArray(rawBody.danos) ? rawBody.danos : [];

  const itemsDetalle = [
    ...consumos.map((c) => ({
      tipo: 'Consumo',
      concepto: String(c.concepto || c.descripcion || c.nombre || 'Consumo en cabina'),
      monto: Number(c.monto || c.costo || c.precio || 0),
    })),
    ...danos.map((d) => ({
      tipo: 'Daño',
      concepto: String(d.concepto || d.descripcion || d.nombre || 'Daño en cabina'),
      monto: Number(d.monto || d.costo || d.precio || 0),
    })),
  ];

  const totalExtra = itemsDetalle.reduce((acc, it) => acc + (Number.isFinite(it.monto) ? it.monto : 0), 0);

  const regRes = await pool.query(
    `SELECT rc.id_registro, COALESCE(rc.id_cabina, r.id_cabina) AS id_cabina, c.num_cabina,
            r.num_reservacion, p.nombre_completo
     FROM Registro_checkin rc
     JOIN Reservacion r ON rc.id_reservacion = r.id_reservacion
     JOIN Pasajero p ON r.id_pasajero = p.id_pasajero
     LEFT JOIN Cabina c ON COALESCE(rc.id_cabina, r.id_cabina) = c.id_cabina
     WHERE ($1 > 0 AND rc.id_registro = $1)
        OR ($2 <> '' AND (r.num_reservacion = $2 OR r.codigo_grupo = $2))
        OR ($3 <> '' AND c.num_cabina = $3 AND rc.estado IN ('En proceso', 'Pendiente'))
        OR ($3 <> '' AND c.num_cabina = $3)
     ORDER BY
       CASE
         WHEN $1 > 0 AND rc.id_registro = $1 THEN 0
         WHEN $2 <> '' AND r.num_reservacion = $2 THEN 1
         WHEN $2 <> '' AND r.codigo_grupo = $2 THEN 2
         WHEN $3 <> '' AND c.num_cabina = $3 AND rc.estado = 'En proceso' THEN 3
         ELSE 4
       END,
       rc.id_registro DESC
     LIMIT 1`,
    [checkInIdParam, noReservacion, numCabina]
  );

  if (regRes.rows.length === 0) {
    const e = new Error('No se encontró un Check-in activo para la cabina o reservación indicada');
    e.statusCode = 404;
    throw e;
  }

  const reg = regRes.rows[0];
  const resumenTexto =
    itemsDetalle.length > 0
      ? itemsDetalle.map((i) => `[${i.tipo}] ${i.concepto}: $${i.monto.toFixed(2)}`).join(' | ')
      : String(rawBody.observaciones || rawBody.descripcion || 'Sin consumos ni daños');

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const repRes = await client.query(
      `INSERT INTO reporte_estado (id_registro, id_cabina, encargado, existen_danos, descripcion, payload_externo)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id_report_estado`,
      [
        reg.id_registro,
        reg.id_cabina || null,
        encargado,
        itemsDetalle.length > 0 && totalExtra > 0,
        resumenTexto.slice(0, 250),
        JSON.stringify({ ...rawBody, itemsDetalle, totalExtra }),
      ]
    );
    const idReportEstado = repRes.rows[0].id_report_estado;

    const ctaRes = await client.query('SELECT id_cuenta FROM cuenta WHERE id_registro = $1 LIMIT 1', [reg.id_registro]);
    const idCuenta =
      ctaRes.rows[0]?.id_cuenta ||
      (await client.query("INSERT INTO cuenta (id_registro, estado) VALUES ($1, 'Abierta') RETURNING id_cuenta", [reg.id_registro]))
        .rows[0].id_cuenta;

    for (const item of itemsDetalle) {
      if (item.monto > 0) {
        await client.query(
          `INSERT INTO cargo (id_cuenta, id_report_estado, descripcion, monto)
           VALUES ($1, $2, $3, $4)`,
          [idCuenta, idReportEstado, `[${item.tipo}] ${item.concepto}`.slice(0, 250), item.monto]
        );
      }
    }

    await client.query('COMMIT');
    return {
      id_report_estado: idReportEstado,
      checkInId: reg.id_registro,
      num_reservacion: reg.num_reservacion,
      pasajero: reg.nombre_completo,
      num_cabina: reg.num_cabina || numCabina,
      itemsDetalle,
      totalExtra,
      message: 'Detalle de consumos y daños registrado en cuenta para liquidación de Check-out.',
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

export const getCabinCheckoutReports = async (query = {}) => {
  const numCabina = query.numeroCabina || query.num_cabina ? normalizeCabinNumber(query.numeroCabina || query.num_cabina) : '';
  const noReservacion = String(query.noReservacion || query.folioReservacion || '').trim().toUpperCase();
  const checkInId = Number(query.checkInId || 0);

  const localRes = await pool.query(
    `SELECT re.id_report_estado, re.id_registro AS check_in_id, c.num_cabina,
            r.num_reservacion, p.nombre_completo AS pasajero, re.encargado,
            re.existen_danos, re.descripcion, re.payload_externo
     FROM reporte_estado re
     JOIN Registro_checkin rc ON re.id_registro = rc.id_registro
     JOIN Reservacion r ON rc.id_reservacion = r.id_reservacion
     JOIN Pasajero p ON r.id_pasajero = p.id_pasajero
     LEFT JOIN Cabina c ON COALESCE(re.id_cabina, rc.id_cabina) = c.id_cabina
     WHERE ($1 = 0 OR re.id_registro = $1)
       AND ($2 = '' OR c.num_cabina = $2)
       AND ($3 = '' OR r.num_reservacion = $3 OR r.codigo_grupo = $3)
     ORDER BY re.id_report_estado DESC
     LIMIT 30`,
    [checkInId, numCabina, noReservacion]
  );

  let externos = [];
  const targetUrl = (process.env.CABIN_AVAILABILITY_URL || CABIN_AVAILABILITY_URL).trim();
  if (targetUrl && !targetUrl.includes('localhost')) {
    try {
      const apiV1Root = targetUrl.replace(/\/+$/, '').replace(/\/cabinas$/i, '');
      const extResp = await fetchExternalService(`${apiV1Root}/reportes-checkout`);
      const list = Array.isArray(extResp) ? extResp : Array.isArray(extResp?.data) ? extResp.data : [];
      externos = list.filter((it) => {
        const cabItem = normalizeCabinNumber(it.numeroCabina || it.num_cabina || it.cabina || it.id_cabina || '');
        const folItem = String(it.folioReservacion || it.noReservacion || it.num_reservacion || '').toUpperCase();
        if (numCabina && cabItem !== numCabina) return false;
        if (noReservacion && folItem !== noReservacion) return false;
        return true;
      });
    } catch (err) {
      console.warn(`[GET REPORTES CHECKOUT CABINAS] No se pudo consultar /reportes-checkout (${err.message})`);
    }
  }

  return {
    total_locales: localRes.rows.length,
    total_externos_e10: externos.length,
    reportes_locales: localRes.rows,
    reportes_cabinas_e10: externos,
  };
};

export const getCheckInAccountDetail = async (checkInId) => {
  const idRegistro = Number(checkInId) || 0;
  const regRes = await pool.query(
    `SELECT rc.id_registro, rc.estado AS estado_checkin, r.num_reservacion, r.codigo_grupo, r.paquete, r.ultimos4_tarj,
            p.nombre_completo, p.id_cliente_externo, c.num_cabina, c.categoria_tipo,
            cta.id_cuenta, cta.estado AS estado_cuenta, cta.fecha_cierre
     FROM Registro_checkin rc
     JOIN Reservacion r ON rc.id_reservacion = r.id_reservacion
     JOIN Pasajero p ON r.id_pasajero = p.id_pasajero
     LEFT JOIN Cabina c ON COALESCE(rc.id_cabina, r.id_cabina) = c.id_cabina
     LEFT JOIN cuenta cta ON cta.id_registro = rc.id_registro
     WHERE rc.id_registro = $1`,
    [idRegistro]
  );

  if (regRes.rows.length === 0) {
    const e = new Error('Check-in not found');
    e.statusCode = 404;
    throw e;
  }

  const info = regRes.rows[0];
  const existingCargos = info.id_cuenta
    ? await pool.query('SELECT COUNT(*)::int AS total FROM cargo WHERE id_cuenta = $1', [info.id_cuenta])
    : { rows: [{ total: 0 }] };

  if (existingCargos.rows[0].total === 0 && (info.num_cabina || info.num_reservacion)) {
    const targetUrl = (process.env.CABIN_AVAILABILITY_URL || CABIN_AVAILABILITY_URL).trim();
    if (targetUrl && !targetUrl.includes('localhost')) {
      try {
        const apiV1Root = targetUrl.replace(/\/+$/, '').replace(/\/cabinas$/i, '');
        const extListResp = await fetchExternalService(`${apiV1Root}/reportes-checkout`);
        const extList = Array.isArray(extListResp) ? extListResp : Array.isArray(extListResp?.data) ? extListResp.data : [];
        const repData = extList.find((it) => {
          const cabMatch = info.num_cabina && normalizeCabinNumber(it.numeroCabina || it.num_cabina || it.idCabina || '') === info.num_cabina;
          const resMatch = info.num_reservacion && String(it.noReservacion || it.folioReservacion || '').toUpperCase() === info.num_reservacion;
          const hasCharges = (Array.isArray(it.consumos) && it.consumos.length > 0) || (Array.isArray(it.danos) && it.danos.length > 0);
          return (cabMatch || resMatch) && hasCharges;
        });
        const tieneItems = Boolean(repData);

        if (repData && tieneItems) {
          await receiveCabinCheckoutReport({
            ...repData,
            checkInId: idRegistro,
            numeroCabina: info.num_cabina,
            noReservacion: info.num_reservacion,
          });
        }
      } catch (err) {
        console.warn(`[PULL CHECKOUT CABINAS] Sin reporte externo pendiente en Cabinas (${err.message}).`);
      }
    }
  }

  const ctaUpdated = await pool.query(
    'SELECT id_cuenta, estado AS estado_cuenta, fecha_cierre FROM cuenta WHERE id_registro = $1 LIMIT 1',
    [idRegistro]
  );
  if (ctaUpdated.rows[0]) {
    info.id_cuenta = ctaUpdated.rows[0].id_cuenta;
    info.estado_cuenta = ctaUpdated.rows[0].estado_cuenta;
    info.fecha_cierre = ctaUpdated.rows[0].fecha_cierre;
  }

  const cargosRes = info.id_cuenta
    ? await pool.query(
        `SELECT cg.id_cargo, cg.id_report_estado, cg.descripcion, cg.monto,
                cb.id_cobro, cb.forma_pago, cb.ultimos4,
                dp.estado AS estado_deposito, dp.folio_confirmacion, dp.edo_trans, dp.cta_dest, dp.fecha_respuesta
         FROM cargo cg
         LEFT JOIN cobro cb ON cb.id_cargo = cg.id_cargo
         LEFT JOIN deposito dp ON dp.id_cobro = cb.id_cobro
         WHERE cg.id_cuenta = $1
         ORDER BY cg.id_cargo ASC`,
        [info.id_cuenta]
      )
    : { rows: [] };

  const reportesRes = await pool.query(
    `SELECT id_report_estado, encargado, existen_danos, descripcion, payload_externo
     FROM reporte_estado
     WHERE id_registro = $1
     ORDER BY id_report_estado DESC`,
    [idRegistro]
  );

  const cargosPendientes = cargosRes.rows.filter((c) => !c.id_cobro);
  const cargosPagados = cargosRes.rows.filter((c) => Boolean(c.id_cobro));
  const totalPendiente = cargosPendientes.reduce((acc, c) => acc + Number(c.monto || 0), 0);
  const totalPagado = cargosPagados.reduce((acc, c) => acc + Number(c.monto || 0), 0);

  if (info.id_cuenta && cargosPendientes.length > 0 && info.estado_cuenta === 'Cerrada') {
    await pool.query("UPDATE cuenta SET estado = 'Abierta', fecha_cierre = NULL WHERE id_cuenta = $1", [info.id_cuenta]);
    info.estado_cuenta = 'Abierta';
    info.fecha_cierre = null;
  }

  return {
    ...info,
    cargos: cargosRes.rows,
    cargosPendientes,
    cargosPagados,
    reportes: reportesRes.rows,
    totalPendiente,
    totalPagado,
  };
};

// 8. CHECK-OUT (ST08 - ST12) CON DESGLOSE DE CONSUMOS/DAÑOS Y COMPROBANTE DE COBRO A BANCO
export const processCheckout = async (checkInId, documentNumber, ctaDest, cvv, extraCharges = []) => {

  const idRegistro = Number(checkInId);

  const result = await pool.query(
    `SELECT COALESCE(rc.id_cabina, r.id_cabina) AS id_cabina, c.num_cabina,
            p.nombre_completo, p.id_cliente_externo, r.ultimos4_tarj
     FROM Registro_checkin rc
     LEFT JOIN Reservacion r ON rc.id_reservacion = r.id_reservacion
     LEFT JOIN Cabina c ON COALESCE(rc.id_cabina, r.id_cabina) = c.id_cabina
     LEFT JOIN Pasajero p ON r.id_pasajero = p.id_pasajero
     WHERE rc.id_registro = $1`,
    [idRegistro]
  );

  if (result.rows.length === 0) {
    const e = new Error('Check-in not found');
    e.code = 'ERR_NOT_FOUND';
    e.statusCode = 404;
    throw e;
  }

    const {
    id_cabina: idCabina,
    num_cabina: numCabina,
    nombre_completo: nombrePasajero,
    id_cliente_externo: idClienteExt,
    ultimos4_tarj: ultimos4Guardados,
  } = result.rows[0];




  const docLimpio = String(
    documentNumber || '4509111122223334'
  ).trim();
  const ultimos4 = docLimpio.slice(-4).padStart(4, '0');
  const cuentaDestino = String(ctaDest || 'CTA-0011').trim();
  const targetCabinCheckoutUrl = (process.env.CABIN_CHECKOUT_URL || CABIN_CHECKOUT_URL).trim();
  const targetBankUrl = (process.env.BANK_URL || BANK_URL).trim();

  let cabinReport;
  let cabinOffline = false;

  if (numCabina) {
    const isEquipo10Checkout = /\/api\/v1\/cabinas\/?$/i.test(targetCabinCheckoutUrl);
    try {
      if (isEquipo10Checkout) {
        const cleanBase = targetCabinCheckoutUrl.replace(/\/+$/, '');
        const digits = String(numCabina).replace(/\D/g, '');
        const n = Number(digits);
        const targetNumStr = n >= 1 && n <= 8 ? String(100 + n) : String(n || 101);

        const listaResp = await fetchExternalService(cleanBase);
        const listaCabinas = Array.isArray(listaResp)
          ? listaResp
          : Array.isArray(listaResp?.data)
          ? listaResp.data
          : Array.isArray(listaResp?.cabinas)
          ? listaResp.cabinas
          : [];
        const cabEncontrada = listaCabinas.find(
          (c) =>
            String(c.numero || c.num_cabina || '').includes(targetNumStr) ||
            String(c.nombre || '').includes(targetNumStr)
        );
        const extId =
          cabEncontrada?.id || cabEncontrada?.id_cabina || (n >= 1 && n <= 8 ? n : n >= 101 && n <= 108 ? n - 100 : 1);

        const estadoCab = await fetchExternalService(`${cleanBase}/${extId}/estado`);

        const listaDanos = Array.isArray(estadoCab.danos) ? estadoCab.danos : [];
        const listaConsumos = Array.isArray(estadoCab.consumos) ? estadoCab.consumos : [];
        const extrasList = Array.isArray(extraCharges) ? extraCharges : [];
        const danosEnviar = [
          ...listaDanos,
          ...extrasList
            .filter((x) => /da[nñ]o|rot|aver/i.test(String(x.descripcion || x.concepto || '')))
            .map((x) => ({ descripcion: String(x.descripcion || x.concepto || 'Daño en cabina'), monto: Number(x.monto || 0) })),
        ];
        const consumosEnviar = [
          ...listaConsumos,
          ...extrasList
            .filter((x) => !/da[nñ]o|rot|aver/i.test(String(x.descripcion || x.concepto || '')))
            .map((x) => ({ descripcion: String(x.descripcion || x.concepto || 'Consumo a bordo'), monto: Number(x.monto || 0) })),
        ];
        await fetchExternalService(`${cleanBase}/${extId}/salida`, {
          method: 'POST',
          body: JSON.stringify({
            consumos: consumosEnviar,
            danos: danosEnviar,
            encargado: 'Recepción Check-Out E11',
          }),
        });

        const sumaDanos = listaDanos.reduce((acc, d) => acc + Number(d?.costo || d?.monto || d?.precio || 0), 0);
        const cargoDetectado = Number(estadoCab.cargo || estadoCab.monto || estadoCab.amount || sumaDanos || 0);
        const tieneDanos = Boolean(listaDanos.length > 0 || estadoCab.tiene_danos || estadoCab.hasCharges || cargoDetectado > 0);

        cabinReport = {
          ...estadoCab,
          hasCharges: tieneDanos && cargoDetectado > 0,
          amount: cargoDetectado,
          encargado: estadoCab.encargado || 'Equipo 10 Cabinas',
          reason: estadoCab.observaciones || estadoCab.descripcion || estadoCab.reason || 'Salida registrada en Cabinas',
        };
      } else {
        cabinReport = await fetchExternalService(`${targetCabinCheckoutUrl}/${encodeURIComponent(numCabina)}`);
      }
    } catch (err) {
      console.warn(`[FALLBACK CHECKOUT CABINAS] Cabinas no disponible (${err.message}). Inspección marcada pendiente.`);
      cabinOffline = true;
      cabinReport = {
        hasCharges: false,
        amount: 0,
        encargado: 'Contingencia Check-out',
        reason: 'Microservicio Cabinas no disponible al momento del Check-out (Pendiente verificación)',
      };
    }
  } else {

    cabinReport = {
      hasCharges: false,
      amount: 0,
      encargado: 'Sin cabina asignada',
      reason: 'Check-out sin cabina vinculada',
    };
  }
  const manualList = Array.isArray(extraCharges) ? extraCharges : [];
  const manualTotal = manualList.reduce((acc, it) => acc + Number(it?.monto || 0), 0);

  let accountSnap = { cargosPendientes: [] };
  try {
    accountSnap = await getCheckInAccountDetail(idRegistro);
  } catch (syncErr) {
    console.warn(`[CHECKOUT SYNC] Aviso al sincronizar cuenta previa: ${syncErr.message}`);
  }

  const preCargosRes = await pool.query(
    `SELECT DISTINCT cg.id_cargo, cg.descripcion, cg.monto, cb.id_cobro AS old_cobro_id, dp.id_deposito AS old_deposito_id
     FROM cargo cg
     JOIN cuenta cta ON cg.id_cuenta = cta.id_cuenta
     LEFT JOIN cobro cb ON cb.id_cargo = cg.id_cargo
     LEFT JOIN deposito dp ON dp.id_cobro = cb.id_cobro
     WHERE cta.id_registro = $1
       AND (cb.id_cobro IS NULL OR dp.estado = 'Pendiente' OR dp.folio_confirmacion LIKE 'PEND-%')`,
    [idRegistro]
  );
  const cargosInboundCabinas = preCargosRes.rows.length > 0
    ? preCargosRes.rows
    : (accountSnap.cargosPendientes || []).map((c) => ({
        id_cargo: c.id_cargo,
        descripcion: c.descripcion,
        monto: Number(c.monto || 0),
      }));
  const totalInboundCabinas = cargosInboundCabinas.reduce((acc, c) => acc + Number(c.monto || 0), 0);

  const repInfo = cabinReport || {};
  const montoRemoto = repInfo.hasCharges && Number(repInfo.amount) > 0 ? Number(repInfo.amount) : 0;

  const totalACobrar = montoRemoto + totalInboundCabinas + manualTotal;
  const hasCharges = totalACobrar > 0;

  const desgloseCobro = [
    ...cargosInboundCabinas.map((c) => ({ concepto: c.descripcion, monto: Number(c.monto) })),
    ...(montoRemoto > 0 ? [{ concepto: repInfo.reason || 'Cargo reportado por Cabinas', monto: montoRemoto }] : []),

    ...manualList
      .filter((m) => Number(m?.monto || 0) > 0)
      .map((m) => ({ concepto: `[${m.tipo || 'Cargo'}] ${m.concepto || 'Cargo adicional'}`, monto: Number(m.monto) })),
  ];

  const client = await pool.connect();

  let chargeMessage = cabinOffline
    ? 'Check-out completado (inspección de Cabinas pendiente de sincronización).'
    : 'Check-out successful. No extra charges.';
  let pendingCharge = false;
  let receipt = {
    folio: 'SIN-CARGOS',
    fecha: new Date().toISOString(),
    pasajero: nombrePasajero || 'Pasajero',
    cabina: numCabina || 'N/A',
    tarjetaTerminacion: ultimos4,
    cuentaDestino,
    estadoBanco: 'SIN_CARGOS',
    desglose: desgloseCobro,
    totalCobrado: 0,
  };

  try {
    await client.query('BEGIN');

    const repRes = await client.query(
      `INSERT INTO reporte_estado (id_registro, id_cabina, encargado, existen_danos, descripcion, payload_externo)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id_report_estado`,
      [
        idRegistro,
        idCabina || null,
        (cabinReport.encargado || 'Inspección Cabinas').slice(0, 100),
        hasCharges,
        (
          desgloseCobro.length > 0
            ? desgloseCobro.map((d) => `${d.concepto} ($${d.monto})`).join(' | ')
            : cabinReport.reason || cabinReport.descripcion || 'Sin novedades'
        ).slice(0, 250),
        JSON.stringify({ ...cabinReport, desgloseCobro, totalACobrar }),
      ]
    );
    const idReportEstado = repRes.rows[0].id_report_estado;

    const ctaRes = await client.query('SELECT id_cuenta FROM cuenta WHERE id_registro = $1 LIMIT 1', [idRegistro]);
    const idCuenta =
      ctaRes.rows[0]?.id_cuenta ||
      (await client.query("INSERT INTO cuenta (id_registro, estado) VALUES ($1, 'Abierta') RETURNING id_cuenta", [idRegistro]))
        .rows[0].id_cuenta;

    if (hasCharges) {

      let bankResult;
      let bankOffline = false;

      try {
        bankResult = await fetchExternalService(targetBankUrl, {
          method: 'POST',
          body: JSON.stringify({
            numTarjeta: docLimpio,
            nomCompleto: nombrePasajero || 'Pasajero Check-out',
            CVV: String(cvv || '321'),
            ctaDest: cuentaDestino,
            Monto: Number(totalACobrar),
          }),
        });

        if (bankResult?.success === false || bankResult?.status === 'DECLINED' || bankResult?.edoTr === 'RECHAZADA') {
          const rawMsg = String(bankResult?.message || bankResult?.mensaje || bankResult?.motivo || bankResult?.error || '').trim();
          const e = new Error(rawMsg ? `Error de Banco: ${rawMsg}` : 'Error de Banco: Saldo insuficiente o transacci\u00f3n rechazada.');
          e.code = 'ERR_PAYMENT_PENDING';
          e.statusCode = 402;
          throw e;
        }
      } catch (bankErr) {
        if (bankErr.code === 'ERR_PAYMENT_PENDING' || bankErr.isBusinessRejection || bankErr.statusCode === 402) {
          throw bankErr;
        }
        console.warn(
          `[FALLBACK CHECKOUT BANCO] Banco caído (${bankErr.message}). Dejando cobro de $${totalACobrar} PENDIENTE.`
        );

        bankOffline = true;
        pendingCharge = true;
        bankResult = { fallback: true, status: 'PENDIENTE_BANCO', edoTr: 'PENDIENTE', reason: bankErr.message };
      }

      const estadoDeposito = bankOffline ? 'Pendiente' : 'Aprobado';
      const edoTrans = bankOffline
        ? 'PENDIENTE'
        : String(bankResult?.edoTr || bankResult?.status || 'APROBADA').slice(0, 40);
      const folio = bankOffline
        ? `PEND-${Date.now()}`.slice(0, 30)
        : String(bankResult?.noTr || bankResult?.transactionId || `FOL-${Date.now()}`).slice(0, 30);
            const parsedFecha = bankResult?.Fecha ? new Date(bankResult.Fecha) : new Date();
      const fechaBanco = Number.isNaN(parsedFecha.getTime()) ? new Date() : parsedFecha;


            const oldDepIds = cargosInboundCabinas.map((c) => c.old_deposito_id).filter(Boolean);
      const oldCobIds = cargosInboundCabinas.map((c) => c.old_cobro_id).filter(Boolean);
      if (oldDepIds.length > 0) {
        await client.query(`DELETE FROM deposito WHERE id_deposito = ANY($1::int[])`, [oldDepIds]);
      }
      if (oldCobIds.length > 0) {
        await client.query(`DELETE FROM cobro WHERE id_cobro = ANY($1::int[])`, [oldCobIds]);
      }

      const cargosParaLiquidar = cargosInboundCabinas.map((c) => ({
        id_cargo: c.id_cargo,
        monto: Number(c.monto || 0),
      }));

      if (montoRemoto > 0) {
        const cRem = await client.query(
          `INSERT INTO cargo (id_cuenta, id_report_estado, descripcion, monto)
           VALUES ($1, $2, $3, $4)
           RETURNING id_cargo`,
          [idCuenta, idReportEstado, (cabinReport.reason || 'Cargo Check-out').slice(0, 250), montoRemoto]
        );
        cargosParaLiquidar.push({ id_cargo: cRem.rows[0].id_cargo, monto: montoRemoto });
      }

      for (const m of manualList) {
        const montoM = Number(m?.monto || 0);
        if (montoM > 0) {
          const cMan = await client.query(
            `INSERT INTO cargo (id_cuenta, id_report_estado, descripcion, monto)
             VALUES ($1, $2, $3, $4)
             RETURNING id_cargo`,
            [idCuenta, idReportEstado, `[${m.tipo || 'Cargo'}] ${m.concepto || 'Cargo adicional'}`.slice(0, 250), montoM]
          );
          cargosParaLiquidar.push({ id_cargo: cMan.rows[0].id_cargo, monto: montoM });
        }
      }

      for (const itemCargo of cargosParaLiquidar) {
        const cobroRes = await client.query(
          `INSERT INTO cobro (id_cargo, forma_pago, ultimos4, monto)
           VALUES ($1, 'Tarjeta', $2, $3)
           RETURNING id_cobro`,
          [itemCargo.id_cargo, ultimos4, itemCargo.monto]
        );

        await client.query(
          `INSERT INTO deposito (id_cobro, monto, estado, edo_trans, cta_dest, folio_confirmacion, fecha_respuesta, payload_externo)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            cobroRes.rows[0].id_cobro,
            itemCargo.monto,
            estadoDeposito,
            edoTrans,
            cuentaDestino,
            folio,
            fechaBanco,
            JSON.stringify(bankResult),
          ]
        );
      }

      await client.query(
        `INSERT INTO comprobante (id_cuenta, monto_cobrado, folio_deposito) VALUES ($1, $2, $3)`,
        [idCuenta, totalACobrar, folio]
      );

      receipt = {
        folio,
        fecha: fechaBanco.toISOString(),
        pasajero: nombrePasajero || 'Pasajero',
        cabina: numCabina || 'N/A',
        tarjetaTerminacion: ultimos4,
        cuentaDestino,
        estadoBanco: edoTrans,
        desglose: desgloseCobro,
        totalCobrado: totalACobrar,
      };

      const resumenConceptos = desgloseCobro.map((d) => d.concepto).join(', ') || cabinReport.reason;
      chargeMessage = bankOffline
        ? `Check-out registrado con COBRO PENDIENTE de $${totalACobrar} (Banco no disponible: ${resumenConceptos}).`
        : `Check-out successful. Extra charge of $${totalACobrar} processed for: ${resumenConceptos}`;
    }

    const sinPagarRes = await client.query(
      `SELECT COUNT(*)::int AS pendientes
       FROM cargo cg
       LEFT JOIN cobro cb ON cb.id_cargo = cg.id_cargo
       WHERE cg.id_cuenta = $1 AND cb.id_cobro IS NULL`,
      [idCuenta]
    );
    const quedanSinLiquidar = Number(sinPagarRes.rows[0]?.pendientes || 0) > 0;
    const estadoCuentaFinal = pendingCharge ? 'Pendiente' : quedanSinLiquidar ? 'Abierta' : 'Cerrada';
    await client.query(
      `UPDATE cuenta SET estado = $1::text, fecha_cierre = CASE WHEN $1::text = 'Cerrada' THEN CURRENT_TIMESTAMP ELSE NULL END WHERE id_cuenta = $2`,
      [estadoCuentaFinal, idCuenta]
    );

    if (idCabina) {
      await client.query(`ALTER TABLE cabina ALTER COLUMN estado TYPE VARCHAR(30)`);
      const tieneDanosFisicos = Boolean(
        cabinReport?.existen_danos ||
        (Array.isArray(cabinReport?.danos) && cabinReport.danos.length > 0) ||
        cargosInboundCabinas.some((c) => /da[n\u00f1]o|rot|aver/i.test(String(c.descripcion || '')))
      );
      const nuevoEstadoSalida = tieneDanosFisicos ? 'Mantenimiento' : 'Limpieza';
      const nuevoEstatusOp = tieneDanosFisicos ? 'LIBRE \u00b7 MANTENIMIENTO' : 'LIBRE \u00b7 LIMPIEZA';
      await client.query(
        `UPDATE Cabina SET estado = $1, estatus_operativo = $2, en_mantenimiento = true WHERE id_cabina = $3`,
        [nuevoEstadoSalida, nuevoEstatusOp, idCabina]
      );
    }

    await client.query(`UPDATE Registro_checkin SET estado = 'Finalizado' WHERE id_registro = $1`, [idRegistro]);
    await client.query('COMMIT');
    return { message: chargeMessage, pendingCharge, fallbackMode: cabinOffline || pendingCharge, receipt };

  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};


// 9. PASE DE ABORDAR
// 9. PASE DE ABORDAR COMPLETO (QR / Boarding Pass)
export const getBoardingPassData = async (checkInId) => {
  const res = await pool.query(
    `SELECT
       rc.id_registro AS id, rc.estado AS status, rc.estado_embarque,
       p.nombre_completo, p.id_cliente_externo, p.identificacion, p.parentesco,
       c.num_cabina AS cabin_number, c.categoria_tipo,
       r.num_reservacion AS group_code, r.codigo_grupo, r.nombre_viaje,
       r.puerto_salida, r.paquete, r.fecha_embarque, r.fecha_desembarque, r.ultimos4_tarj,
       (SELECT ee.detalle_piezas FROM Envio_equipaje ee WHERE ee.id_registro = rc.id_registro ORDER BY ee.id_envio DESC LIMIT 1) AS detalle_piezas
     FROM Registro_checkin rc
     JOIN Reservacion r ON rc.id_reservacion = r.id_reservacion
     JOIN Pasajero p ON r.id_pasajero = p.id_pasajero
     LEFT JOIN Cabina c ON rc.id_cabina = c.id_cabina
     WHERE rc.id_registro = $1`,
    [Number(checkInId) || 0]
  );

  if (res.rows.length === 0) return null;
  return res.rows[0];
};


// 10. RECEPTOR ACTUALIZACIÓN DESDE EQUIPAJE / EMBARQUE (Evento EMB - CHK · Interfaz 10 DATOS_PASAJERO)
export const receiveBoardingOrLuggageUpdate = async (rawBody) => {
  const noReservacion = String(rawBody.noReservacion || rawBody.num_reservacion || '').trim().toUpperCase();
  const idCliente = String(rawBody.id_cliente || '').trim();
  const nuevoEstado = String(rawBody.estado || 'Entregado').slice(0, 30);
  const horaRecepcion = rawBody.horaRecepcion ? new Date(rawBody.horaRecepcion) : new Date();
  const horaValida = Number.isNaN(horaRecepcion.getTime()) ? new Date() : horaRecepcion;

  const regRes = await pool.query(
    `SELECT rc.id_registro
     FROM Registro_checkin rc
     JOIN Reservacion r ON rc.id_reservacion = r.id_reservacion
     JOIN Pasajero p ON r.id_pasajero = p.id_pasajero
     WHERE ($1 <> '' AND (r.num_reservacion = $1 OR r.codigo_grupo = $1))
        OR ($2 <> '' AND p.id_cliente_externo = $2)
     ORDER BY rc.id_registro DESC`,
    [noReservacion, idCliente]
  );

  if (regRes.rows.length === 0) {
    const e = new Error('No se encontró registro de check-in para actualizar desde Equipaje/Embarque');
    e.statusCode = 404;
    throw e;
  }

  const ids = regRes.rows.map((r) => r.id_registro);
  await pool.query(
    `UPDATE Registro_checkin
     SET estado_embarque = $1, hora_recepcion_ext = $2, payload_externo = $3
     WHERE id_registro = ANY($4::int[])`,
    [nuevoEstado, horaValida, JSON.stringify(rawBody), ids]
  );

    await pool.query(
    `UPDATE Envio_equipaje
     SET estado = LEFT($1, 10)
     WHERE id_registro = ANY($2::int[])`,
    [nuevoEstado, ids]
  );


    return {
    actualizados: ids.length,
    registros: ids,
    estado_embarque: nuevoEstado,
    hora_recepcion_ext: horaValida.toISOString(),
  };
};

// 11. SEMÁFORO DE SALUD DE MICROSERVICIOS VECINOS (GET /api/check-in/integrations-status)
export const checkIntegrationsStatus = async () => {
  const pingTarget = async (name, url, probePath = '') => {
    const cleanUrl = String(url || '').trim();
    if (!cleanUrl || cleanUrl.includes('localhost')) {
      return { name, online: false, status: 'LOCAL_FALLBACK', url: cleanUrl };
    }
    const target = probePath ? `${cleanUrl.replace(/\/+$/, '')}${probePath}` : cleanUrl;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const resp = await fetch(target, { method: 'GET', signal: controller.signal });
      clearTimeout(timer);
      // Cualquier respuesta HTTP (< 500, incluso 404/405 de endpoint POST-only) confirma que el túnel/servidor está vivo
      const online = resp.status < 500;
      return { name, online, status: online ? `ONLINE (${resp.status})` : `ERROR (${resp.status})`, url: cleanUrl };
    } catch (err) {
      clearTimeout(timer);
      return { name, online: false, status: 'OFFLINE / TUNEL CAIDO', error: err.message, url: cleanUrl };
    }
  };

  const bankUrl = (process.env.BANK_URL || BANK_URL).trim();
  const luggageUrl = (process.env.LUGGAGE_URL || LUGGAGE_URL).trim();
  const cabinUrl = (process.env.CABIN_AVAILABILITY_URL || CABIN_AVAILABILITY_URL).trim();
  const reservationsUrl = (process.env.RESERVATIONS_URL || RESERVATIONS_URL).trim();

  const cabinHealthBase = cabinUrl.replace(/\/cabinas\/?$/i, '/salud');


  const [banco, equipaje, cabinas, reservaciones] = await Promise.all([
    pingTarget('Banco (E1)', bankUrl),
    pingTarget('Equipaje/Embarque (E9)', luggageUrl),
    pingTarget('Cabinas (E10)', cabinHealthBase),
    pingTarget('Reservaciones (E5)', reservationsUrl),
  ]);

  return {
    checkedAt: new Date().toISOString(),
    services: { banco, equipaje, cabinas, reservaciones },
  };
};


export const resetDemoState = async () => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const tablesRes = await client.query(`
      SELECT tablename FROM pg_tables
      WHERE schemaname = 'public'
        AND LOWER(tablename) NOT IN ('cabina', 'tipo_cabina', 'paquete', 'catalogo_estado', 'schema_migrations')
    `);
    if (tablesRes.rows.length > 0) {
      const tableList = tablesRes.rows.map((r) => `"${r.tablename}"`).join(', ');
      await client.query(`TRUNCATE TABLE ${tableList} RESTART IDENTITY CASCADE`);
    }
    await client.query(`UPDATE Cabina SET estado = 'Disponible' WHERE num_cabina <> '104'`);
    await client.query(`UPDATE Cabina SET estado = 'Mantto' WHERE num_cabina = '104'`);

    // 1) Reservación individual (1 pasajero, sin cabina asignada aún)
    const p1 = await client.query(
      `INSERT INTO Pasajero (nombre_completo, fecha_nacimiento, telefono, correo, nacionalidad, id_cliente_externo, identificacion, domicilio, parentesco)
       VALUES ('Carlos Mendoza Silva', '1988-05-14', '6621001122', 'carlos.mendoza@correo.mx', 'Mexicana', 'CLI-101', 'INE441098', 'Pacífico Mexicano', 'Titular')
       RETURNING id_pasajero`
    );
    await client.query(
      `INSERT INTO Reservacion (
         num_reservacion, id_pasajero, id_cabina, fecha_embarque, fecha_desembarque, estado,
         nombre_viaje, puerto_salida, paquete, num_huespedes, total, fecha_emision, ultimos4_tarj, codigo_grupo, es_titular
       )
       VALUES (
         'RES-201', $1, NULL, CURRENT_DATE + 1, CURRENT_DATE + 6, 'Vigente',
         'Pacífico Mexicano', 'Terminal Marítima', 'Estandar', 1, 6500, CURRENT_TIMESTAMP, '4812', 'RES-201', true
       )`,
      [p1.rows[0].id_pasajero]
    );

    // 2) Reservación en pareja (2 pasajeros vinculados al grupo RES-202, sin cabina asignada aún)
    const p2Titular = await client.query(
      `INSERT INTO Pasajero (nombre_completo, fecha_nacimiento, telefono, correo, nacionalidad, id_cliente_externo, identificacion, domicilio, parentesco)
       VALUES ('Valeria Soto Duarte', '1992-09-21', '6623004455', 'valeria.soto@correo.mx', 'Mexicana', 'CLI-102', 'INE773201', 'Pacífico Mexicano', 'Titular')
       RETURNING id_pasajero`
    );
    await client.query(
      `INSERT INTO Reservacion (
         num_reservacion, id_pasajero, id_cabina, fecha_embarque, fecha_desembarque, estado,
         nombre_viaje, puerto_salida, paquete, num_huespedes, total, fecha_emision, ultimos4_tarj, codigo_grupo, es_titular
       )
       VALUES (
         'RES-202-1', $1, NULL, CURRENT_DATE + 1, CURRENT_DATE + 6, 'Vigente',
         'Pacífico Mexicano', 'Terminal Marítima', 'Estandar', 2, 11800, CURRENT_TIMESTAMP, '9034', 'RES-202', true
       )`,
      [p2Titular.rows[0].id_pasajero]
    );

    const p2Acomp = await client.query(
      `INSERT INTO Pasajero (nombre_completo, fecha_nacimiento, telefono, correo, nacionalidad, id_cliente_externo, identificacion, domicilio, parentesco)
       VALUES ('Diego Navarro Ruiz', '1991-03-10', '6623004456', 'diego.navarro@correo.mx', 'Mexicana', 'CLI-102-A2', 'INE773202', 'Pacífico Mexicano', 'Acompañante')
       RETURNING id_pasajero`
    );
    await client.query(
      `INSERT INTO Reservacion (
         num_reservacion, id_pasajero, id_cabina, fecha_embarque, fecha_desembarque, estado,
         nombre_viaje, puerto_salida, paquete, num_huespedes, total, fecha_emision, ultimos4_tarj, codigo_grupo, es_titular
       )
       VALUES (
         'RES-202-2', $1, NULL, CURRENT_DATE + 1, CURRENT_DATE + 6, 'Vigente',
         'Pacífico Mexicano', 'Terminal Marítima', 'Estandar', 2, 0, CURRENT_TIMESTAMP, '9034', 'RES-202', false
       )`,
      [p2Acomp.rows[0].id_pasajero]
    );

    await client.query('COMMIT');
    return {
      message: 'Base de datos limpiada en cascada y cargada con 2 reservaciones (RES-201 individual y RES-202 en pareja).',
      reservaciones: [
        { noReservacion: 'RES-201', pasajero: 'Carlos Mendoza Silva', huespedes: 1, cabina: null, paquete: 'Estandar' },
        { noReservacion: 'RES-202', pasajero: 'Valeria Soto Duarte + Diego Navarro Ruiz', huespedes: 2, cabina: null, paquete: 'Estandar' },
      ],
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

export const deleteReservationByCode = async (code) => {
  const numReservacion = String(code || '').trim().toUpperCase();
  if (!numReservacion) {
    const err = new Error('Codigo de reservacion requerido');
    err.status = 400;
    err.code = 'ERR_VALIDATION';
    throw err;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const baseRes = await client.query(
      'SELECT id_reservacion, codigo_grupo FROM reservacion WHERE UPPER(num_reservacion) = $1 OR UPPER(codigo_grupo) = $1 LIMIT 1',
      [numReservacion]
    );

    if (baseRes.rows.length === 0) {
      const err = new Error(`Reservacion ${numReservacion} no encontrada`);
      err.status = 404;
      err.code = 'ERR_NOT_FOUND';
      throw err;
    }

    const codigoGrupo = baseRes.rows[0].codigo_grupo ? String(baseRes.rows[0].codigo_grupo).trim() : null;

    const targetRowsRes = codigoGrupo
      ? await client.query(
          'SELECT id_reservacion, id_cabina, id_pasajero FROM reservacion WHERE codigo_grupo = $1',
          [codigoGrupo]
        )
      : await client.query(
          'SELECT id_reservacion, id_cabina, id_pasajero FROM reservacion WHERE UPPER(num_reservacion) = $1',
          [numReservacion]
        );

    const rsvIds = targetRowsRes.rows.map((r) => r.id_reservacion);
    const paxIds = [...new Set(targetRowsRes.rows.map((r) => r.id_pasajero).filter(Boolean))];

    const cabsCheckinRes = await client.query(
      'SELECT DISTINCT COALESCE(rc.id_cabina, r.id_cabina) AS id_cabina FROM reservacion r LEFT JOIN registro_checkin rc ON rc.id_reservacion = r.id_reservacion WHERE r.id_reservacion = ANY($1::int[])',
      [rsvIds]
    );
    const cabIds = [...new Set(cabsCheckinRes.rows.map((r) => r.id_cabina).filter(Boolean))];

    // 1. Rama financiera (deposito -> cobro -> cargo -> comprobante -> cuenta)
    await client.query(`
      DELETE FROM deposito WHERE id_cobro IN (
        SELECT id_cobro FROM cobro WHERE id_cargo IN (
          SELECT id_cargo FROM cargo WHERE id_cuenta IN (
            SELECT id_cuenta FROM cuenta WHERE id_registro IN (
              SELECT id_registro FROM registro_checkin WHERE id_reservacion = ANY($1::int[])
            )
          )
        )
      )
    `, [rsvIds]);

    await client.query(`
      DELETE FROM cobro WHERE id_cargo IN (
        SELECT id_cargo FROM cargo WHERE id_cuenta IN (
          SELECT id_cuenta FROM cuenta WHERE id_registro IN (
            SELECT id_registro FROM registro_checkin WHERE id_reservacion = ANY($1::int[])
          )
        )
      )
    `, [rsvIds]);

    await client.query(`
      DELETE FROM cargo WHERE id_cuenta IN (
        SELECT id_cuenta FROM cuenta WHERE id_registro IN (
          SELECT id_registro FROM registro_checkin WHERE id_reservacion = ANY($1::int[])
        )
      )
    `, [rsvIds]);

    await client.query(`
      DELETE FROM comprobante WHERE id_cuenta IN (
        SELECT id_cuenta FROM cuenta WHERE id_registro IN (
          SELECT id_registro FROM registro_checkin WHERE id_reservacion = ANY($1::int[])
        )
      )
    `, [rsvIds]);

    await client.query(`
      DELETE FROM cuenta WHERE id_registro IN (
        SELECT id_registro FROM registro_checkin WHERE id_reservacion = ANY($1::int[])
      )
    `, [rsvIds]);

    // 2. Rama de excepciones y correcciones
    await client.query(`
      DELETE FROM decision_excepcion WHERE id_solicitud_corre IN (
        SELECT id_solicitud_corre FROM solicitud_correcion WHERE id_registro IN (
          SELECT id_registro FROM registro_checkin WHERE id_reservacion = ANY($1::int[])
        )
      )
    `, [rsvIds]);

    await client.query(`
      DELETE FROM solicitud_correcion WHERE id_registro IN (
        SELECT id_registro FROM registro_checkin WHERE id_reservacion = ANY($1::int[])
      )
    `, [rsvIds]);

    // 3. Rama operativa y check-out (reporte_estado, envio_equipaje, solicitud_cabina)
    await client.query('DELETE FROM reporte_estado WHERE id_registro IN (SELECT id_registro FROM registro_checkin WHERE id_reservacion = ANY($1::int[]))', [rsvIds]);
    await client.query('DELETE FROM envio_equipaje WHERE id_registro IN (SELECT id_registro FROM registro_checkin WHERE id_reservacion = ANY($1::int[]))', [rsvIds]);
    await client.query('DELETE FROM solicitud_cabina WHERE id_registro IN (SELECT id_registro FROM registro_checkin WHERE id_reservacion = ANY($1::int[]))', [rsvIds]);

    // 4. Registro de Check-in
    await client.query('DELETE FROM registro_checkin WHERE id_reservacion = ANY($1::int[])', [rsvIds]);

    // 5. Reservaciones del grupo / individual
    await client.query('DELETE FROM reservacion WHERE id_reservacion = ANY($1::int[])', [rsvIds]);

    // 6. Liberar cabinas asociadas si ya no tienen otro check-in activo
    if (cabIds.length > 0) {
      await client.query(`
        UPDATE cabina
        SET estado = 'Disponible', estatus_operativo = 'Disponible', en_mantenimiento = false
        WHERE id_cabina = ANY($1::int[])
          AND num_cabina <> '104'
          AND NOT EXISTS (
            SELECT 1 FROM registro_checkin rc
            WHERE rc.id_cabina = cabina.id_cabina AND rc.estado IN ('En proceso', 'Completado', 'Finalizado')
          )
      `, [cabIds]);
    }

    // 7. Eliminar pasajeros huerfanos
    if (paxIds.length > 0) {
      await client.query(`
        DELETE FROM pasajero
        WHERE id_pasajero = ANY($1::int[])
          AND NOT EXISTS (SELECT 1 FROM reservacion WHERE reservacion.id_pasajero = pasajero.id_pasajero)
      `, [paxIds]);
    }

    await client.query('COMMIT');
    return {
      deleted: true,
      num_reservacion: numReservacion,
      codigo_grupo: codigoGrupo,
      eliminadas: rsvIds.length,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};
