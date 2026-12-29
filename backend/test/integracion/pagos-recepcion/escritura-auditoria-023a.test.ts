// spec: 023-yape-recepcion-datos-pago (pruebas protegidas)
// Actualizada por la 039b (spec 039-cobro, criterio 19): la auditoría de confirmar un pago de un cobro lleva `cobroId` y `periodo`.
// Actualizada por la 039b (spec 039-cobro, criterio 18, aprobada por Bryan): en las respuestas de un cobro, `mes` pasa a `periodo: { desde, hasta, cantidad }`; con un mes, `desde` y `hasta` son ese mes.
// Actualizada por la 030 (spec 030-caja-por-turnos, criterio 15 y «Pruebas protegidas existentes que cambian»; D-39 punto 3): la aprobación entra a la caja de quien aprueba: la transferencia la aprueba la secretaria dueña de la caja y, donde aprueba también el administrador, abre su caja. Lo demás no cambia.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { AYER, cerrarCajaDePrueba, crearCajaDePrueba, instantaneaDeCaja, leerMovimientos } from '../../utilidades/caja';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  abrirCajaDeHoy,
  AHORA_007,
  codigoDeRespuesta,
  cookiesDePagos,
  crearEscenarioDePagos,
  type EscenarioPagos,
  exigirRutasDePagos,
  HOY_007,
  pagoDe,
  sembrarCobrable,
  solicitudPanelDe,
} from '../../utilidades/escenario-pagos';
import {
  consultarPorToken,
  estadoVisibleDe,
  pagosPendientesDe,
  pedirBinario,
  RUTA_PENDIENTES,
  rutaAprobacion,
  rutaComprobante,
  rutaRechazo,
  sembrarRechazada,
  vistaDeRespuesta,
} from '../../utilidades/escenario-pagos-007b';
import { exigirRutaDe023a, PATRON_CLAVE_DE_COMPROBANTE, registrar } from '../../utilidades/escenario-recepcion-023';
import {
  EnviadorDePrueba,
  IP_RE,
  leerAlumnos,
  leerMatriculas,
  leerSolicitudes,
  ocupacionDeClase,
  type RespuestaApi,
  type SolicitudSembrada,
} from '../../utilidades/inscripciones';
import {
  type AppConAlmacen,
  archivosBajo,
  crearAppConAlmacen,
  exigirAlmacen,
  leerArchivoDeClave,
} from '../../utilidades/inscripciones-005b';
import { dejarPasarEventos } from '../../utilidades/inscripciones-ronda1';
import { esperarHasta } from '../../utilidades/modulos';
import { leerPagos } from '../../utilidades/pagos';
import { leerUsuarioPorDni, leerUsuarios } from '../../utilidades/usuarios';
import { periodoDe } from '../../utilidades/periodo';

// Criterio 12 (crítico, RN-22, D-34): en una sola transacción se escribe el pago `PENDIENTE_VERIFICACION` (concepto `INSCRIPCION`, método, monto igual al total, número recortado y normalizado, fecha, clave del comprobante, IP,
// `registrado_por` = el usuario de recepción, `registrado_en` = «ahora», clave de idempotencia en minúsculas, `verificado_*` y `numero_ticket` nulos), la matrícula pasa a `RESERVADA` con `reserva_vence_en` nulo y se audita
// `PAGO_COMPROBANTE_REGISTRADO` (entidad `pago`, actor `USUARIO`, IP, `datosDespues` exacto sin DNI). No cambia la solicitud, no crea cuenta ni carnet y no envía correos.
// Criterio 13 (crítico, D-04): no exige la caja abierta ni toca `cajas` ni `movimientos_caja` (caja cerrada, sin caja de hoy, caja de ayer abierta, caja de hoy abierta).
// Criterio 18 (crítico, HU-09, D-04): la bandeja (`pagoPendienteSchema`, sin quién lo registró), el comprobante, la aprobación (exige la caja de hoy abierta; ticket; ingreso con su método que no suma al efectivo esperado;
// cuenta y carnet; correo) y el rechazo (libera el cupo; `PAGO_RECHAZADO`; correo) no cambian; la misma persona que registró puede aprobar.
// Criterio 19 (obligatoria): `GET /api/solicitudes` muestra `EN_VERIFICACION` con `pago` y `reservaVenceEn: null`; el seguimiento público muestra la vista `EN_VERIFICACION` sin decir quién lo registró.
// Lecturas elegidas: (1) la spec habla de `caja_id` nulo en `pagos`, pero esa tabla no tiene esa columna: se verifica que no se crea ningún movimiento ni se toca ninguna caja; (2) el carnet es el `qr_token` del alumno, que solo
// existe con el pago confirmado (008a); (3) el correo del alumno se siembra con un `UPDATE` para que el envío de aprobación y de rechazo sea observable.

const CLAVES_DEL_PAGO_PENDIENTE = [
  'cliente',
  'enviadoEn',
  'fechaOperacion',
  'id',
  'mesTerminado',
  'metodo',
  'monto',
  'numeroOperacion',
  'periodo',
  'solicitud',
];

describe('lo que escribe el registro del comprobante de una solicitud y lo que sigue (criterios 12, 13, 18 y 19)', () => {
  const correo = new EnviadorDePrueba();
  let ctx: AppConAlmacen;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppConAlmacen({ ahora: AHORA_007, correo });
  });
  beforeEach(async () => {
    exigirAlmacen(ctx);
    ctx.reloj.fijar(AHORA_007);
    ctx.vaciarAlmacen();
    correo.mensajes.length = 0;
    correo.fallar = false;
    correo.alEnviar = undefined;
    e = await crearEscenarioDePagos();
    exigirRutasDePagos(ctx.app);
    exigirRutaDe023a(ctx.app);
    cookies = cookiesDePagos(e);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => e.A.id;
  const registro = (
    c: Pick<SolicitudSembrada, 'solicitudId'>,
    sobre: Record<string, unknown> = {},
    cookie: string = cookies.secretaria,
  ) => registrar(ctx, cookie, c.solicitudId, sobre);
  const ponerCorreo = (c: Pick<SolicitudSembrada, 'alumnoId'>, direccion: string | null) =>
    ejecutarComo(
      'propietario',
      'UPDATE alumnos SET correo = $3 WHERE academia_id = $1::uuid AND id = $2::uuid',
      [A(), c.alumnoId, direccion],
      { academiaId: A() },
    );
  const qrDe = async (alumnoId: string): Promise<string | null> => {
    const { rows } = await ejecutarComo(
      'propietario',
      'SELECT qr_token FROM alumnos WHERE academia_id = $1::uuid AND id = $2::uuid',
      [A(), alumnoId],
      { academiaId: A() },
    );
    return (rows[0] as { qr_token: string | null }).qr_token;
  };

  describe('criterio 12: lo que se escribe', () => {
    it('criterio 12: el pago queda PENDIENTE_VERIFICACION (concepto INSCRIPCION) con el método, el monto, el número recortado y el normalizado, la fecha, la clave del comprobante y la IP, sin verificación ni ticket', async () => {
      const cliente = await sembrarCobrable(e);

      const respuesta = await registro(cliente, { numeroOperacion: '  00012 345  ', fechaOperacion: HOY_007 });

      expect(respuesta.status, respuesta.texto).toBe(201);
      const pagos = await leerPagos(A());
      expect(pagos).toHaveLength(1);
      const pago = pagos[0];
      expect(pago).toMatchObject({
        alumno_id: cliente.alumnoId,
        matricula_id: cliente.matriculaId,
        concepto: 'INSCRIPCION',
        metodo: 'YAPE',
        estado: 'PENDIENTE_VERIFICACION',
        monto: '42.00',
        numero_operacion: '00012 345',
        numero_operacion_normalizado: '12345',
        fecha_operacion: HOY_007,
        verificado_por: null,
        verificado_en: null,
        motivo_rechazo: null,
        numero_ticket: null,
      });
      expect(pago?.ip_origen).toMatch(IP_RE);
      const clavePago = PATRON_CLAVE_DE_COMPROBANTE.exec(pago?.comprobante_clave ?? '');
      expect(clavePago, `la clave del comprobante: ${String(pago?.comprobante_clave)}`).not.toBeNull();
      expect(clavePago?.[1]).toBe(A());
      expect(clavePago?.[2], 'la clave lleva el id del pago').toBe(pago?.id);
      expect(archivosBajo(ctx.raiz)).toEqual([pago?.comprobante_clave]);
    });

    it('criterio 12: registrado_por es la persona de recepción que lo registró (la secretaria o el administrador) y registrado_en es «ahora»', async () => {
      const uno = await sembrarCobrable(e);
      const otro = await sembrarCobrable(e);

      const porSecretaria = await registro(uno, { numeroOperacion: '1001' }, cookies.secretaria);
      const porAdmin = await registro(otro, { numeroOperacion: '1002' }, cookies.admin);

      expect(porSecretaria.status, porSecretaria.texto).toBe(201);
      expect(porAdmin.status, porAdmin.texto).toBe(201);
      const pagos = await leerPagos(A());
      expect(pagos.find((p) => p.matricula_id === uno.matriculaId)?.registrado_por).toBe(e.secretariaA.id);
      expect(pagos.find((p) => p.matricula_id === otro.matriculaId)?.registrado_por).toBe(e.adminA.id);
      for (const pago of pagos) expect(pago.registrado_en.getTime()).toBe(AHORA_007.getTime());
    });

    it('criterio 12: la clave de idempotencia se guarda en minúsculas aunque llegue en mayúsculas', async () => {
      const cliente = await sembrarCobrable(e);
      const clave = randomUUID();

      const respuesta = await registro(cliente, { claveIdempotencia: clave.toUpperCase() });

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect((await leerPagos(A()))[0]?.clave_idempotencia).toBe(clave.toLowerCase());
    });

    it('criterio 12: una transferencia se guarda con su método', async () => {
      const cliente = await sembrarCobrable(e);

      const respuesta = await registro(cliente, { metodo: 'TRANSFERENCIA' });

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect((await leerPagos(A()))[0]).toMatchObject({ metodo: 'TRANSFERENCIA', estado: 'PENDIENTE_VERIFICACION' });
    });

    it('criterio 12: la respuesta 201 trae { pago, solicitud } con el pago PENDIENTE_VERIFICACION (sin ticket ni verificación) y la solicitud EN_VERIFICACION', async () => {
      const cliente = await sembrarCobrable(e);

      const respuesta = await registro(cliente, { numeroOperacion: '00012 345' });

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(respuesta.cacheControl).toBe('no-store');
      expect(Object.keys(respuesta.body ?? {}).sort()).toEqual(['pago', 'solicitud']);
      expect(pagoDe(respuesta)).toMatchObject({
        estado: 'PENDIENTE_VERIFICACION',
        metodo: 'YAPE',
        concepto: 'INSCRIPCION',
        monto: '42.00',
        numeroOperacion: '00012 345',
        fechaOperacion: HOY_007,
        numeroTicket: null,
        verificadoEn: null,
        motivoRechazo: null,
        registradoEn: AHORA_007.toISOString(),
      });
      expect(solicitudPanelDe(respuesta)).toMatchObject({
        id: cliente.solicitudId,
        codigo: cliente.codigo,
        estado: 'EN_VERIFICACION',
        reservaVenceEn: null,
      });
    });

    it('criterio 12: la matrícula queda RESERVADA con reserva_vence_en nulo', async () => {
      const cliente = await sembrarCobrable(e);

      const respuesta = await registro(cliente);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect((await leerMatriculas(A())).find((m) => m.id === cliente.matriculaId)).toMatchObject({
        estado: 'RESERVADA',
        reserva_vence_en: null,
        clases_totales: 5,
      });
    });

    it('criterio 12: con la solicitud PAGO_RECHAZADO, la matrícula vuelve de CANCELADA a RESERVADA sin vencimiento y el pago rechazado anterior se conserva', async () => {
      const cliente = await sembrarRechazada(e);

      const respuesta = await registro(cliente, { numeroOperacion: '77777' });

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect((await leerMatriculas(A())).find((m) => m.id === cliente.matriculaId)).toMatchObject({
        estado: 'RESERVADA',
        reserva_vence_en: null,
      });
      const pagos = await leerPagos(A());
      expect(pagos.map((p) => p.estado).sort()).toEqual(['PENDIENTE_VERIFICACION', 'RECHAZADO']);
    });

    it('criterio 12: no cambia la fila de la solicitud ni crea la cuenta ni el carnet: la persona sigue en CLIENTE, sin usuario ni token del QR', async () => {
      const cliente = await sembrarCobrable(e);
      const solicitudAntes = (await leerSolicitudes(A())).find((s) => s.id === cliente.solicitudId);
      const usuariosAntes = await leerUsuarios(A());

      const respuesta = await registro(cliente);

      expect(respuesta.status, respuesta.texto).toBe(201);
      const solicitudDespues = (await leerSolicitudes(A())).find((s) => s.id === cliente.solicitudId);
      expect(solicitudDespues).toEqual(solicitudAntes);
      expect((await leerAlumnos(A())).find((a) => a.id === cliente.alumnoId)).toMatchObject({
        estado: 'CLIENTE',
        usuario_id: null,
      });
      expect(await leerUsuarios(A())).toEqual(usuariosAntes);
      expect(await leerUsuarioPorDni(A(), cliente.dni)).toBeUndefined();
      expect(await qrDe(cliente.alumnoId)).toBeNull();
    });

    it('criterio 12: no envía ningún correo (ni con el correo del alumno)', async () => {
      const cliente = await sembrarCobrable(e);
      await ponerCorreo(cliente, 'valeria.registrada@ejemplo.test');

      const respuesta = await registro(cliente);

      expect(respuesta.status, respuesta.texto).toBe(201);
      await dejarPasarEventos();
      expect(correo.mensajes).toEqual([]);
    });

    it('criterio 12: no toca nada de la academia B', async () => {
      const cliente = await sembrarCobrable(e);

      const respuesta = await registro(cliente);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(await leerPagos(e.B.id)).toEqual([]);
      expect(await leerAuditoriaDeAcademia(e.B.id)).toEqual([]);
    });
  });

  describe('criterio 12: la auditoría', () => {
    it('criterio 12: audita PAGO_COMPROBANTE_REGISTRADO una vez (entidad pago, actor USUARIO con su id, la IP) con datosDespues exacto', async () => {
      const cliente = await sembrarCobrable(e);

      const respuesta = await registro(cliente, { numeroOperacion: ' 0001-2345 ', fechaOperacion: HOY_007 });

      expect(respuesta.status, respuesta.texto).toBe(201);
      const pago = (await leerPagos(A()))[0];
      const filas = await leerAuditoriaDeAcademia(A(), 'PAGO_COMPROBANTE_REGISTRADO');
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({
        entidad: 'pago',
        entidad_id: pago?.id,
        actor_tipo: 'USUARIO',
        actor_id: e.secretariaA.id,
      });
      expect(filas[0]?.ip).toMatch(IP_RE);
      expect(filas[0]?.datos_despues).toEqual({
        matriculaId: cliente.matriculaId,
        metodo: 'YAPE',
        monto: '42.00',
        numeroOperacionNormalizado: '12345',
        fechaOperacion: HOY_007,
      });
    });

    it('criterio 12: el actor de la auditoría es el administrador cuando es él quien registra', async () => {
      const cliente = await sembrarCobrable(e);

      const respuesta = await registro(cliente, {}, cookies.admin);

      expect(respuesta.status, respuesta.texto).toBe(201);
      const filas = await leerAuditoriaDeAcademia(A(), 'PAGO_COMPROBANTE_REGISTRADO');
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({ actor_tipo: 'USUARIO', actor_id: e.adminA.id });
    });

    it('criterio 12: la auditoría no lleva el DNI ni los nombres de la persona, ni la ruta del archivo', async () => {
      const cliente = await sembrarCobrable(e);

      const respuesta = await registro(cliente);

      expect(respuesta.status, respuesta.texto).toBe(201);
      const pago = (await leerPagos(A()))[0];
      const texto = JSON.stringify(await leerAuditoriaDeAcademia(A()));
      expect(texto).not.toContain(cliente.dni);
      expect(texto).not.toContain('Mendoza');
      expect(texto).not.toContain(pago?.comprobante_clave ?? 'sin-clave');
    });

    it('criterio 12: es la única auditoría que se escribe (ni PAGO_REGISTRADO, ni CAJA_INGRESO_REGISTRADO, ni USUARIO_CREADO)', async () => {
      const cliente = await sembrarCobrable(e);
      await abrirCajaDeHoy(e);
      const antes = (await leerAuditoriaDeAcademia(A())).length;

      const respuesta = await registro(cliente);

      expect(respuesta.status, respuesta.texto).toBe(201);
      const despues = await leerAuditoriaDeAcademia(A());
      expect(despues.length - antes).toBe(1);
      expect(despues.map((f) => f.accion)).toContain('PAGO_COMPROBANTE_REGISTRADO');
      for (const accion of ['PAGO_REGISTRADO', 'CAJA_INGRESO_REGISTRADO', 'USUARIO_CREADO']) {
        expect(await leerAuditoriaDeAcademia(A(), accion), accion).toEqual([]);
      }
    });
  });

  describe('criterio 13: sin caja', () => {
    it('criterio 13: sin ninguna caja se registra (201) y no se crea caja ni movimiento', async () => {
      const cliente = await sembrarCobrable(e);

      const respuesta = await registro(cliente);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(await instantaneaDeCaja(A())).toBe(JSON.stringify({ cajas: [], movimientos: [], cierres: [] }));
    });

    it('criterio 13: con la caja de hoy cerrada se registra (201) y la caja, los movimientos y el cierre quedan como estaban', async () => {
      const caja = await abrirCajaDeHoy(e);
      await cerrarCajaDePrueba(A(), caja.id, e.secretariaA.id);
      const cliente = await sembrarCobrable(e);
      const antes = await instantaneaDeCaja(A());

      const respuesta = await registro(cliente);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(await instantaneaDeCaja(A())).toBe(antes);
      expect(await leerMovimientos(A())).toEqual([]);
    });

    it('criterio 13: con solo la caja de un día anterior abierta se registra (201) sin tocarla', async () => {
      await crearCajaDePrueba(A(), e.secretariaA.id, { fecha: AYER });
      const cliente = await sembrarCobrable(e);
      const antes = await instantaneaDeCaja(A());

      const respuesta = await registro(cliente);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(await instantaneaDeCaja(A())).toBe(antes);
    });

    it('criterio 13: con la caja de hoy abierta se registra (201) y no entra ningún movimiento: el ingreso entra recién al aprobar', async () => {
      await abrirCajaDeHoy(e);
      const cliente = await sembrarCobrable(e);
      const antes = await instantaneaDeCaja(A());

      const respuesta = await registro(cliente);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(await instantaneaDeCaja(A())).toBe(antes);
      expect(await leerMovimientos(A())).toEqual([]);
    });
  });

  describe('criterio 18: la bandeja y el comprobante', () => {
    const bandeja = (cookie = cookies.secretaria): Promise<RespuestaApi> => ctx.http.get(RUTA_PENDIENTES, { cookie });

    it('criterio 18: el pago registrado aparece en la bandeja con exactamente las claves de siempre (sin quién lo registró) y sus datos', async () => {
      const cliente = await sembrarCobrable(e);
      await registro(cliente, { numeroOperacion: '00012 345', fechaOperacion: HOY_007 });
      const pago = (await leerPagos(A()))[0];

      const respuesta = await bandeja();

      expect(respuesta.status, respuesta.texto).toBe(200);
      const [elemento] = pagosPendientesDe(respuesta);
      expect(Object.keys(elemento ?? {}).sort()).toEqual(CLAVES_DEL_PAGO_PENDIENTE);
      expect(elemento).toEqual({
        id: pago?.id,
        metodo: 'YAPE',
        monto: '42.00',
        numeroOperacion: '00012 345',
        fechaOperacion: HOY_007,
        enviadoEn: AHORA_007.toISOString(),
        solicitud: { id: cliente.solicitudId, codigo: cliente.codigo },
        cliente: { nombres: 'Valeria', apellidos: 'Mendoza Salas', dni: cliente.dni },
        periodo: periodoDe('2026-11'),
        mesTerminado: false,
      });
      expect(respuesta.texto).not.toContain(e.secretariaA.id);
    });

    it('criterio 18: GET /api/pagos/{id}/comprobante devuelve el archivo guardado (JPEG, no-store, nosniff, inline), igual que el de un enlace', async () => {
      const cliente = await sembrarCobrable(e);
      await registro(cliente);
      const pago = (await leerPagos(A()))[0];

      const respuesta = await pedirBinario(ctx, 'GET', rutaComprobante(pago?.id ?? ''), cookies.secretaria);

      expect(respuesta.status).toBe(200);
      expect(respuesta.headers.get('content-type')).toBe('image/jpeg');
      expect(respuesta.headers.get('cache-control')).toBe('no-store');
      expect(respuesta.headers.get('x-content-type-options')).toBe('nosniff');
      expect(respuesta.headers.get('content-disposition') ?? '').toMatch(/^inline/);
      expect(respuesta.cuerpo.equals(leerArchivoDeClave(ctx.raiz, pago?.comprobante_clave ?? ''))).toBe(true);
    });

    it('criterio 18: el comprobante lo ve la academia de A y no la de B (404)', async () => {
      const cliente = await sembrarCobrable(e);
      await registro(cliente);
      const pago = (await leerPagos(A()))[0];

      const deB = await pedirBinario(ctx, 'GET', rutaComprobante(pago?.id ?? ''), cookies.secretariaB);

      expect(deB.status).toBe(404);
    });
  });

  describe('criterio 18: aprobar', () => {
    const aprobar = (pagoId: string, cookie: string = cookies.secretaria) =>
      ctx.http.post(rutaAprobacion(pagoId), {}, { cookie });

    async function registrado(sobre: Record<string, unknown> = {}, cookie: string = cookies.secretaria) {
      const cliente = await sembrarCobrable(e);
      await ponerCorreo(cliente, 'valeria.aprobada@ejemplo.test');
      const respuesta = await registro(cliente, sobre, cookie);
      expect(respuesta.status, respuesta.texto).toBe(201);
      const pago = (await leerPagos(A())).find((p) => p.matricula_id === cliente.matriculaId);
      return { cliente, pagoId: pago?.id ?? '' };
    }

    it('criterio 18: sin la caja de hoy abierta, aprobar responde 409 SIN_CAJA_ABIERTA y el pago sigue pendiente', async () => {
      const { pagoId } = await registrado();

      const respuesta = await aprobar(pagoId);

      expect([respuesta.status, codigoDeRespuesta(respuesta)]).toEqual([409, 'SIN_CAJA_ABIERTA']);
      expect((await leerPagos(A()))[0]).toMatchObject({ estado: 'PENDIENTE_VERIFICACION', numero_ticket: null });
    });

    it('criterio 18: con la caja de hoy abierta, el pago pasa a CONFIRMADO con su ticket y el verificador, y la solicitud a CONFIRMADA', async () => {
      await abrirCajaDeHoy(e);
      const { cliente, pagoId } = await registrado();

      const respuesta = await aprobar(pagoId);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(pagoDe(respuesta)).toMatchObject({
        estado: 'CONFIRMADO',
        numeroTicket: 1,
        metodo: 'YAPE',
        monto: '42.00',
      });
      expect((await leerPagos(A()))[0]).toMatchObject({
        estado: 'CONFIRMADO',
        numero_ticket: 1,
        verificado_por: e.secretariaA.id,
        registrado_por: e.secretariaA.id,
      });
      expect((await leerSolicitudes(A())).find((s) => s.id === cliente.solicitudId)?.estado).toBe('CONFIRMADA');
      expect((await leerMatriculas(A())).find((m) => m.id === cliente.matriculaId)).toMatchObject({
        estado: 'VIGENTE',
        reserva_vence_en: null,
      });
    });

    it('criterio 18: el ingreso entra a la caja de hoy con su método (YAPE) y no suma al efectivo esperado', async () => {
      const caja = await abrirCajaDeHoy(e);
      const { pagoId } = await registrado();

      const respuesta = await aprobar(pagoId);

      expect(respuesta.status, respuesta.texto).toBe(200);
      const movimientos = await leerMovimientos(A());
      expect(movimientos).toHaveLength(1);
      expect(movimientos[0]).toMatchObject({
        caja_id: caja.id,
        tipo: 'INGRESO',
        metodo: 'YAPE',
        monto: '42.00',
        pago_id: pagoId,
      });
      const delDia = await ctx.http.get('/api/cajas/actual', { cookie: cookies.secretaria });
      const resumen = (delDia.body?.['caja'] as { resumen: { esperado: Record<string, string> } }).resumen;
      expect(resumen.esperado).toEqual({ efectivo: '100.00', yape: '42.00', transferencia: '0.00' });
    });

    it('criterio 18: una transferencia entra como TRANSFERENCIA', async () => {
      await abrirCajaDeHoy(e);
      const { pagoId } = await registrado({ metodo: 'TRANSFERENCIA' });

      const respuesta = await aprobar(pagoId);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect((await leerMovimientos(A()))[0]).toMatchObject({ metodo: 'TRANSFERENCIA', monto: '42.00' });
    });

    it('criterio 18: se crea la cuenta del alumno (usuario y contraseña inicial iguales al DNI), pasa a ALUMNO_ACTIVO y tiene su carnet (token del QR)', async () => {
      await abrirCajaDeHoy(e);
      const { cliente, pagoId } = await registrado();
      expect(await qrDe(cliente.alumnoId)).toBeNull();

      const respuesta = await aprobar(pagoId);

      expect(respuesta.status, respuesta.texto).toBe(200);
      const cuenta = await leerUsuarioPorDni(A(), cliente.dni);
      expect(cuenta).toMatchObject({ rol: 'ALUMNO' });
      expect((await leerAlumnos(A())).find((a) => a.id === cliente.alumnoId)).toMatchObject({
        estado: 'ALUMNO_ACTIVO',
        usuario_id: cuenta?.id,
      });
      expect(await qrDe(cliente.alumnoId)).toMatch(/^[A-Za-z0-9_-]{43}$/);
    });

    it('criterio 18: sale el correo de pago confirmado (PAGO_CONFIRMADO) una vez, al correo del alumno', async () => {
      await abrirCajaDeHoy(e);
      const { cliente, pagoId } = await registrado();

      const respuesta = await aprobar(pagoId);

      expect(respuesta.status, respuesta.texto).toBe(200);
      await esperarHasta(() => correo.mensajes.length >= 1);
      await dejarPasarEventos();
      expect(correo.mensajes).toHaveLength(1);
      expect(correo.mensajes[0]).toMatchObject({
        academiaId: A(),
        para: 'valeria.aprobada@ejemplo.test',
        plantilla: 'PAGO_CONFIRMADO',
      });
      expect(JSON.stringify(correo.mensajes)).not.toContain(cliente.dni);
    });

    it('criterio 18: la misma persona que lo registró puede aprobarlo (D-34 P2), y el administrador también', async () => {
      await abrirCajaDeHoy(e);
      await abrirCajaDeHoy(e, {}, e.adminA);
      const uno = await registrado({ numeroOperacion: '3001' }, cookies.secretaria);
      const otro = await registrado({ numeroOperacion: '3002' }, cookies.admin);

      const delUno = await aprobar(uno.pagoId, cookies.secretaria);
      const delOtro = await aprobar(otro.pagoId, cookies.admin);

      expect(delUno.status, delUno.texto).toBe(200);
      expect(delOtro.status, delOtro.texto).toBe(200);
      const pagos = await leerPagos(A());
      expect(pagos.every((p) => p.estado === 'CONFIRMADO')).toBe(true);
      expect(pagos.map((p) => p.numero_ticket).sort()).toEqual([1, 2]);
    });

    it('criterio 18: aprobar audita PAGO_APROBADO como siempre, además de CAJA_INGRESO_REGISTRADO y USUARIO_CREADO, y deja la auditoría del registro', async () => {
      await abrirCajaDeHoy(e);
      const { pagoId } = await registrado();

      await aprobar(pagoId);

      const aprobados = await leerAuditoriaDeAcademia(A(), 'PAGO_APROBADO');
      expect(aprobados).toHaveLength(1);
      expect(aprobados[0]?.datos_despues).toEqual({
        estado: 'CONFIRMADO',
        numeroTicket: 1,
        cobroId: (await leerPagos(A()))[0]?.cobro_id,
        periodo: periodoDe('2026-11'),
      });
      expect(await leerAuditoriaDeAcademia(A(), 'CAJA_INGRESO_REGISTRADO')).toHaveLength(1);
      expect(await leerAuditoriaDeAcademia(A(), 'USUARIO_CREADO')).toHaveLength(1);
      expect(await leerAuditoriaDeAcademia(A(), 'PAGO_COMPROBANTE_REGISTRADO')).toHaveLength(1);
    });

    it('criterio 18: el comprobante registrado por recepción nunca se borra al aprobar (es evidencia)', async () => {
      await abrirCajaDeHoy(e);
      const { pagoId } = await registrado();
      const antes = archivosBajo(ctx.raiz);

      await aprobar(pagoId);

      expect(archivosBajo(ctx.raiz)).toEqual(antes);
      expect(antes).toHaveLength(1);
    });
  });

  describe('criterio 18: rechazar', () => {
    const rechazar = (
      pagoId: string,
      motivo = 'El número de operación no aparece en el banco',
      cookie = cookies.secretaria,
    ) => ctx.http.post(rutaRechazo(pagoId), { motivo }, { cookie });

    it('criterio 18: rechazar deja el pago RECHAZADO con su motivo, libera el cupo y la solicitud queda PAGO_RECHAZADO, con su correo (PAGO_RECHAZADO)', async () => {
      const cliente = await sembrarCobrable(e);
      await ponerCorreo(cliente, 'valeria.rechazada@ejemplo.test');
      expect((await registro(cliente)).status).toBe(201);
      const pago = (await leerPagos(A()))[0];
      const mes = { anio: 2026, mes: 11 };
      const ocupadoAntes = await ocupacionDeClase(A(), e.lunes.id, mes, AHORA_007);

      const respuesta = await rechazar(pago?.id ?? '');

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect((await leerPagos(A()))[0]).toMatchObject({
        estado: 'RECHAZADO',
        motivo_rechazo: 'El número de operación no aparece en el banco',
        verificado_por: e.secretariaA.id,
      });
      expect((await leerMatriculas(A())).find((m) => m.id === cliente.matriculaId)?.estado).toBe('CANCELADA');
      expect(await ocupacionDeClase(A(), e.lunes.id, mes, AHORA_007)).toBe(ocupadoAntes - 1);
      expect(await estadoVisibleDe(ctx, cliente.token)).toBe('PAGO_RECHAZADO');
      await esperarHasta(() => correo.mensajes.length >= 1);
      await dejarPasarEventos();
      expect(correo.mensajes).toHaveLength(1);
      expect(correo.mensajes[0]).toMatchObject({
        academiaId: A(),
        para: 'valeria.rechazada@ejemplo.test',
        plantilla: 'PAGO_RECHAZADO',
      });
    });

    it('criterio 18: tras rechazar, la misma solicitud se puede registrar otra vez (con otra clave y otro número) y queda EN_VERIFICACION', async () => {
      const cliente = await sembrarCobrable(e);
      expect((await registro(cliente, { numeroOperacion: '5001' })).status).toBe(201);
      const primero = (await leerPagos(A()))[0];
      expect((await rechazar(primero?.id ?? '')).status).toBe(200);

      const segundo = await registro(cliente, { numeroOperacion: '5002' });

      expect(segundo.status, segundo.texto).toBe(201);
      expect(await estadoVisibleDe(ctx, cliente.token)).toBe('EN_VERIFICACION');
      const pagos = await leerPagos(A());
      expect(pagos.map((p) => p.estado).sort()).toEqual(['PENDIENTE_VERIFICACION', 'RECHAZADO']);
      expect(archivosBajo(ctx.raiz)).toHaveLength(2);
    });
  });

  describe('criterio 19: lo que se ve después', () => {
    it('criterio 19: GET /api/solicitudes muestra la solicitud EN_VERIFICACION con su pago (método, estado, monto, número y fecha) y reservaVenceEn nulo', async () => {
      const cliente = await sembrarCobrable(e);
      await registro(cliente, { numeroOperacion: '00012 345', fechaOperacion: HOY_007 });

      const respuesta = await ctx.http.get('/api/solicitudes', { cookie: cookies.secretaria });

      expect(respuesta.status, respuesta.texto).toBe(200);
      const lista = (respuesta.body?.['solicitudes'] ?? []) as Array<Record<string, unknown>>;
      const elemento = lista.find((s) => s['id'] === cliente.solicitudId);
      expect(elemento, respuesta.texto.slice(0, 400)).toBeTruthy();
      expect(elemento).toMatchObject({
        estado: 'EN_VERIFICACION',
        reservaVenceEn: null,
        pago: {
          metodo: 'YAPE',
          estado: 'PENDIENTE_VERIFICACION',
          monto: '42.00',
          numeroOperacion: '00012 345',
          fechaOperacion: HOY_007,
        },
      });
    });

    it('criterio 19: el seguimiento público muestra la vista EN_VERIFICACION de siempre, sin decir quién lo registró', async () => {
      const cliente = await sembrarCobrable(e);
      await registro(cliente, { numeroOperacion: '00012 345' });

      const respuesta = await consultarPorToken(ctx, cliente.token);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(vistaDeRespuesta(respuesta)).toMatchObject({
        estado: 'EN_VERIFICACION',
        codigo: cliente.codigo,
        monto: '42.00',
      });
      expect(respuesta.texto).not.toContain(e.secretariaA.id);
      expect(respuesta.texto).not.toContain(e.secretariaA.nombres);
      expect(respuesta.texto).not.toContain('registradoPor');
    });
  });
});
