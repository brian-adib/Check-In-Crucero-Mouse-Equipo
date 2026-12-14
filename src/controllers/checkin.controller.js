import {
  receiveReservationSchema,
  initiateCheckInSchema,
  payCheckInSchema,
  assignCabinSchema,
  luggageSchema
} from '../validators/checkin.validator.js';
import * as checkinService from '../services/checkin.service.js';

const formatZodError = (error, res) =>
  res.status(400).json({ success: false, error: { code: 'ERR_VALIDATION', message: (error.errors?.[0]?.message || 'Datos invalidos') } });

export const receiveReservation = async (req, res, next) => {
  try {
    const validated = receiveReservationSchema.parse({ body: req.body });
    const result = await checkinService.receiveExternalReservation(validated.body);
    res.status(201).json({ success: true, data: result });
  } catch (error) {
    if (error.name === 'ZodError') return formatZodError(error, res);
    next(error);
  }
};

export const listReservations = async (req, res, next) => {
  try {
    const reservations = await checkinService.getAllReservations();
    res.status(200).json({ success: true, data: reservations });
  } catch (error) {
    next(error);
  }
};

export const initiate = async (req, res, next) => {
  try {
    const validated = initiateCheckInSchema.parse({ body: req.body });
    const result = await checkinService.initiateCheckIn(validated.body);
    res.status(201).json({ success: true, data: result });
  } catch (error) {
    if (error.name === 'ZodError') return formatZodError(error, res);
    next(error);
  }
};

export const confirmReservation = async (req, res, next) => {
  try {
    const { checkInId } = req.body;
    const result = await checkinService.sendToReservations(checkInId);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

export const pay = async (req, res, next) => {
  try {
    const validated = payCheckInSchema.parse({ body: req.body });
    const result = await checkinService.processPayment(validated.body);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    if (error.name === 'ZodError') return formatZodError(error, res);
    next(error);
  }
};

export const cabin = async (req, res, next) => {
  try {
    const validated = assignCabinSchema.parse({ body: req.body });
    const result = await checkinService.assignCabin(validated.body);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    if (error.name === 'ZodError') return formatZodError(error, res);
    next(error);
  }
};

export const listCabins = async (req, res, next) => {
  try {
    const cabins = await checkinService.getCabins();
    res.status(200).json({ success: true, data: cabins });
  } catch (error) {
    next(error);
  }
};

export const qr = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await checkinService.generateQR(id);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

export const luggage = async (req, res, next) => {
  try {
    const validated = luggageSchema.parse({ body: req.body });
    const result = await checkinService.registerLuggage(validated.body);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    if (error.name === 'ZodError') return formatZodError(error, res);
    next(error);
  }
};

export const checkout = async (req, res, next) => {
  try {
    const { checkInId, documentNumber, ctaDest, cvv, extraCharges } = req.body;
    if (!checkInId) { const e = new Error('Missing required field: checkInId'); e.statusCode = 400; e.code = 'ERR_VALIDATION'; throw e; }
    const result = await checkinService.processCheckout(checkInId, documentNumber, ctaDest, cvv, extraCharges);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

export const embUpdate = async (req, res, next) => {
  try {
    const result = await checkinService.receiveBoardingOrLuggageUpdate(req.body);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

export const listCabinCheckoutReports = async (req, res, next) => {
  try {
    const result = await checkinService.getCabinCheckoutReports(req.query);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

export const cabinCheckoutReport = async (req, res, next) => {
  try {
    const result = await checkinService.receiveCabinCheckoutReport(req.body);
    res.status(201).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

export const accountDetail = async (req, res, next) => {
  try {
    const result = await checkinService.getCheckInAccountDetail(req.params.id);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};


export const integrationsStatus = async (req, res, next) => {
  try {
    const result = await checkinService.checkIntegrationsStatus();
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};



export const boardingPass = async (req, res, next) => {
  try {
    const { id } = req.params;
    const data = await checkinService.getBoardingPassData(id);

    if (!data) {
      return res.status(404).send('<h1>Pase no encontrado</h1>');
    }

    const piezas = Array.isArray(data.detalle_piezas) ? data.detalle_piezas : [];
    const equipajeTxt = piezas.length > 0
      ? piezas.map((p) => `${p.descripcion || p.tipo || 'Maleta'}`).join(', ')
      : 'Sin equipaje documentado';
    const salida = data.fecha_embarque ? String(data.fecha_embarque).slice(0, 10) : '--';
    const regreso = data.fecha_desembarque ? String(data.fecha_desembarque).slice(0, 10) : '--';

    res.send(`
      <!DOCTYPE html>
      <html lang="es">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Pase de Abordar - Crucero Mouse</title>
        <style>
          body { font-family: 'Helvetica Neue', Arial, sans-serif; background: #0f3f3a; color: #fff; padding: 20px; display: flex; justify-content: center; align-items: center; min-height: 100vh; margin: 0; }
          .card { background: #fff; color: #0c1f1d; border-radius: 16px; padding: 28px; max-width: 440px; width: 100%; box-shadow: 0 12px 32px rgba(0,0,0,0.32); border-top: 6px solid #b08a42; }
          h1 { color: #0f3f3a; font-size: 24px; margin: 0 0 4px; text-align: center; }
          .subtitle { text-align: center; font-size: 12px; letter-spacing: 2px; color: #586766; margin-bottom: 18px; text-transform: uppercase; }
          .folio-bar { background: #f3ead6; color: #0c1f1d; padding: 8px 12px; border-radius: 8px; text-align: center; font-weight: 700; font-size: 13px; margin-bottom: 14px; }
          .detail { display: flex; justify-content: space-between; gap: 12px; border-bottom: 1px solid #eee; padding: 10px 0; font-size: 14px; }
          .detail strong { color: #586766; font-weight: 600; text-transform: uppercase; font-size: 11px; flex-shrink: 0; }
          .detail span { text-align: right; font-weight: 600; }
          .status-row { display: flex; justify-content: center; gap: 8px; flex-wrap: wrap; margin-top: 18px; }
          .status { background: #dcf3e6; color: #17794a; padding: 6px 12px; border-radius: 99px; font-weight: 700; font-size: 12px; }
          .status.emb { background: #f3ead6; color: #8a5a00; }
        </style>
      </head>
      <body>
        <div class="card">
          <h1>Crucero Mouse</h1>
          <div class="subtitle">Pase de Abordar Oficial</div>
          <div class="folio-bar">CHECK-IN #${data.id} · RESERVA ${data.group_code}</div>

          <div class="detail"><strong>Pasajero</strong> <span>${data.nombre_completo}${data.parentesco ? ` (${data.parentesco})` : ''}</span></div>
          <div class="detail"><strong>ID Cliente</strong> <span>${data.id_cliente_externo || 'N/A'}</span></div>
          <div class="detail"><strong>Viaje / Destino</strong> <span>${data.nombre_viaje || 'Crucero Mouse'}</span></div>
          <div class="detail"><strong>Puerto Salida</strong> <span>${data.puerto_salida || 'Terminal Marítima'}</span></div>
          <div class="detail"><strong>Fechas</strong> <span>${salida} al ${regreso}</span></div>
          <div class="detail"><strong>Cabina</strong> <span>${data.cabin_number || 'Pendiente'}${data.categoria_tipo ? ` · ${data.categoria_tipo}` : ''}</span></div>
          <div class="detail"><strong>Paquete</strong> <span>${data.paquete || 'Estándar'}</span></div>
          <div class="detail"><strong>Equipaje (${piezas.length} pz)</strong> <span>${equipajeTxt}</span></div>

          <div class="status-row">
            <span class="status">Check-in: ${data.status}</span>
            <span class="status emb">Embarque: ${data.estado_embarque || 'Listo para abordar'}</span>
          </div>
        </div>
      </body>
      </html>
    `);
  } catch (error) {
    next(error);
  }
};



export const demoReset = async (_req, res, next) => {
  try {
    const result = await checkinService.resetDemoState();
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

export const deleteReservation = async (req, res, next) => {
  try {
    const result = await checkinService.deleteReservationByCode(req.params.code);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};
