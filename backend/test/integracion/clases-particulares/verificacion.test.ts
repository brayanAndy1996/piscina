// spec: 016-clases-particulares (pruebas protegidas)
// Actualizada por la 039b (spec 039-cobro, criterio 18, aprobada por Bryan): en las respuestas de un cobro, `mes` pasa a `periodo: { desde, hasta, cantidad }`; con un mes, `desde` y `hasta` son ese mes.
// Actualizada por la 030 (spec 030-caja-por-turnos, criterio 15 y «Pruebas protegidas existentes que cambian»; D-39 punto 3): el administrador que aprueba abre su caja de hoy (la aprobación entra a la caja de quien verifica). Lo demás no cambia.
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 1; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): `matricula_horarios` (y la vista `horarios_con_clase` para leer la clase) reemplaza a `matricula_clases` en las consultas y listas de tablas de este archivo. No se quitó ni se debilitó ninguna comprobación.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cajaDe, enLima, leerMovimientos } from '../../utilidades/caja';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { crearCajaDePrueba } from '../../utilidades/caja';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  ACCION_CAJA_INGRESO,
  ACCION_PAGO_APROBADO,
  ACCION_PAGO_RECHAZADO,
  ACCION_PAGO_REGISTRADO,
  AHORA_016,
  AYER_016,
  aprobarPagoApi,
  bandejaApi,
  cerrarCajaDeA,
  cobrarEnEfectivoApi,
  codigoDe,
  comprobarInvariantesDeClases,
  cuerpoCobroDeClase,
  cuerpoReprogramacion,
  dejarSoloLaCajaDe,
  type Escenario016,
  HOY_016,
  instantaneaCompleta,
  leerClasePorId,
  leerIngresosDeClases,
  leerPagoDeClase,
  leerPagosDeClases,
  leerPersona,
  pagoDeRespuesta,
  porCobrarApi,
  prepararEscenarioDe016,
  rechazarPagoApi,
  reprogramarClaseApi,
  sembrarClase,
  sembrarPagoDeClase,
  sembrarPersona,
} from '../../utilidades/escenario-clases-particulares';
import { sembrarEnVerificacion } from '../../utilidades/escenario-pagos-007b';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import type { Objeto } from '../../utilidades/inscripciones';
import { leerUsuarios } from '../../utilidades/usuarios';
import { periodoDe } from '../../utilidades/periodo';

// Criterio 22 (crítico, HU-09, HU-24, D-04): `GET /api/pagos/pendientes` incluye los pagos pendientes de clases particulares con `solicitud: null`, `mes` (`AAAA-MM` de la fecha de la clase), `mesTerminado: false` y `claseParticular: { id, fecha, horaInicio, horaFin,
// entrenador: { nombres, apellidos } }`, clave que solo aparece en ellos. `POST /api/pagos/{id}/aprobacion` de uno de ellos lo confirma con su método real en la caja abierta de hoy (no suma al efectivo, D-04), numera el ticket y deja la clase `PAGADA`, aunque su fecha ya haya
// pasado o se haya reprogramado; audita `PAGO_APROBADO`. `POST /api/pagos/{id}/rechazo` lo deja `RECHAZADO` con su motivo y la clase sigue `AUTORIZADA` (vuelve a «por cobrar» con el motivo visible); audita `PAGO_RECHAZADO`. Los órdenes de errores, el 200 de un reintento y los 409 de
// la 007b no cambian. Ninguna de las dos envía correo (DR-8).
// Criterio 23 (crítico, DR-2, RN-01, RN-05; parte de la aprobación): aprobar el pago de una clase particular no crea un usuario, no cambia `alumnos.estado`, no genera el token del QR y no toca matrículas ni solicitudes; no responde `DNI_DEL_PERSONAL`.
// Criterio 24 (crítico, RN-17, HU-26, D-04; parte de la aprobación): el ingreso entra con el método real y concepto `CLASE_PARTICULAR`; Yape y transferencia no suman al efectivo esperado. Sin caja abierta, o con la de otro día, la aprobación responde 409 y no queda pago confirmado, movimiento,
// ticket, clase `PAGADA` ni auditoría.
// Lecturas estrictas elegidas: (1) «`mesTerminado: false`» vale también para una clase cuya fecha ya pasó o es de otro mes; (2) los pagos pendientes de clases se ordenan con los de matrículas por `registrado_en` y, a igual instante, `id` (el orden de la 007b); (3) la aprobación y el rechazo
// de un pago de clase responden `{ pago }` como los de una matrícula, con `concepto` `CLASE_PARTICULAR`; (4) la auditoría `PAGO_APROBADO` de una clase lleva al menos `estado` y `numeroTicket` en `datosDespues` (la spec no fija más claves); (5) el rechazo no exige caja (como el de la 007b);
// (6) aprobar un pago ya `CONFIRMADO` responde 200 sin escribir, también con la caja cerrada (como el de la 007b).

const CLAVES_DE_LA_BANDEJA_DE_CLASES = [
  'claseParticular',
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
const CLAVES_DE_LA_BANDEJA_DE_MATRICULAS = CLAVES_DE_LA_BANDEJA_DE_CLASES.filter(
  (clave) => clave !== 'claseParticular',
);
const MOTIVO = 'La imagen no se lee';

describe('bandeja, aprobación y rechazo de los pagos de clases particulares (criterios 22, 23 y 24)', () => {
  let ctx: AppCarnet;
  let esc: Escenario016;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe016(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const autorizada = (sobre: Parameters<typeof sembrarClase>[1] = {}) =>
    sembrarClase(esc, { estado: 'AUTORIZADA', ...sobre });
  const aprobar = (pagoId: string, cookie: string | undefined = esc.cookies.secretaria) =>
    aprobarPagoApi(ctx, cookie, pagoId);
  const rechazar = (pagoId: string, cookie: string | undefined = esc.cookies.secretaria) =>
    rechazarPagoApi(ctx, cookie, pagoId, MOTIVO);
  const bandeja = async (cookie: string | undefined = esc.cookies.secretaria) => {
    const respuesta = await bandejaApi(ctx, cookie);
    expect(respuesta.status, respuesta.texto).toBe(200);
    return (respuesta.body?.['pagos'] ?? []) as Objeto[];
  };
  const resumenDeCaja = async () =>
    cajaDe(await ctx.http.get('/api/cajas/actual', { cookie: esc.cookies.secretaria })).resumen;

  describe('criterio 22: la bandeja', () => {
    it('un pago pendiente de una clase trae solicitud null, el mes de la clase, mesTerminado false y claseParticular con su entrenador; el resto, lo de la 007b', async () => {
      const persona = await sembrarPersona(A(), { nombres: 'Rocío', apellidos: 'Vega Díaz' });
      const clase = await autorizada({
        alumnoId: persona.id,
        fecha: '2026-12-15',
        horaInicio: '10:00',
        duracionMinutos: 45,
      });
      const registradoEn = enLima(HOY_016, '09:40');
      const pago = await sembrarPagoDeClase(esc, clase, {
        metodo: 'TRANSFERENCIA',
        numeroOperacion: '00012 345',
        registradoEn,
        sobre: { fecha_operacion: '2026-11-10' },
      });

      const respuesta = await bandejaApi(ctx, esc.cookies.secretaria);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(respuesta.cacheControl).toBe('no-store');
      expect(Object.keys(respuesta.body ?? {})).toEqual(['pagos']);
      const [elemento, ...otros] = (respuesta.body?.['pagos'] ?? []) as Objeto[];
      expect(otros).toEqual([]);
      expect(Object.keys(elemento ?? {}).sort()).toEqual(CLAVES_DE_LA_BANDEJA_DE_CLASES);
      expect(elemento).toEqual({
        id: pago.id,
        metodo: 'TRANSFERENCIA',
        monto: '50.00',
        numeroOperacion: '00012 345',
        fechaOperacion: '2026-11-10',
        enviadoEn: registradoEn.toISOString(),
        solicitud: null,
        cliente: { nombres: 'Rocío', apellidos: 'Vega Díaz', dni: persona.dni },
        periodo: periodoDe('2026-12'),
        mesTerminado: false,
        claseParticular: {
          id: clase.id,
          fecha: '2026-12-15',
          horaInicio: '10:00',
          horaFin: '10:45',
          entrenador: { nombres: esc.e.entrenadorA.nombres, apellidos: esc.e.entrenadorA.apellidos },
        },
      });
    });

    it('la clave claseParticular solo aparece en los pagos de clases: el pago de una solicitud sigue con sus claves de hoy, y se ordenan del más antiguo al más nuevo', async () => {
      const clase = await autorizada();
      const deLaClase = await sembrarPagoDeClase(esc, clase, { registradoEn: enLima(HOY_016, '09:20') });
      const deLaSolicitud = await sembrarEnVerificacion(esc.e, { registradoEn: enLima(HOY_016, '09:10') });
      const otraClase = await autorizada({ horaInicio: '12:00' });
      const ultimo = await sembrarPagoDeClase(esc, otraClase, { registradoEn: enLima(HOY_016, '09:30') });

      const pagos = await bandeja();

      expect(pagos.map((p) => p['id'])).toEqual([deLaSolicitud.pagoId, deLaClase.id, ultimo.id]);
      expect(Object.keys(pagos[0] ?? {}).sort()).toEqual(CLAVES_DE_LA_BANDEJA_DE_MATRICULAS);
      expect(pagos[0]).not.toHaveProperty('claseParticular');
      expect(Object.keys(pagos[1] ?? {}).sort()).toEqual(CLAVES_DE_LA_BANDEJA_DE_CLASES);
      expect(pagos[0]?.['solicitud']).toMatchObject({ id: deLaSolicitud.solicitudId });
      expect(pagos[1]?.['solicitud']).toBeNull();
    });

    it.each([
      ['una clase de enero de 2027', '2027-01-15', '2027-01'],
      ['una clase de ayer', AYER_016, '2026-11'],
      ['una clase de la semana pasada', '2026-11-04', '2026-11'],
    ] as const)('el mes es el de la fecha de la clase y mesTerminado es false: %s', async (_nombre, fecha, mes) => {
      const clase = await autorizada({ fecha });
      await sembrarPagoDeClase(esc, clase);

      const [elemento] = await bandeja();

      expect(elemento).toMatchObject({
        periodo: periodoDe(mes),
        mesTerminado: false,
        claseParticular: { id: clase.id, fecha },
      });
    });

    it.each([
      ['08:00', 60, '09:00'],
      ['09:30', 120, '11:30'],
      ['19:00', 60, '20:00'],
      ['19:30', 30, '20:00'],
    ] as const)(
      'la hora de fin es el inicio más la duración: %s con %i minutos termina a las %s',
      async (horaInicio, duracionMinutos, horaFin) => {
        const clase = await autorizada({ horaInicio, duracionMinutos });
        await sembrarPagoDeClase(esc, clase);

        const [elemento] = await bandeja();

        expect(elemento?.['claseParticular']).toMatchObject({ horaInicio, horaFin });
      },
    );

    it('solo los pagos pendientes: ni los rechazados, ni los confirmados, ni los de la otra academia', async () => {
      const pendiente = await autorizada({ horaInicio: '08:00' });
      const rechazada = await autorizada({ horaInicio: '10:00' });
      await sembrarClase(esc, { estado: 'PAGADA', horaInicio: '12:00' });
      const deB = await sembrarClase(esc, { academia: 'B', estado: 'AUTORIZADA' });
      const pagoPendiente = await sembrarPagoDeClase(esc, pendiente);
      await sembrarPagoDeClase(esc, rechazada, { estado: 'RECHAZADO' });
      await sembrarPagoDeClase(esc, deB);

      const pagos = await bandeja();

      expect(pagos.map((p) => p['id'])).toEqual([pagoPendiente.id]);
    });

    it('la ven la secretaria y el administrador (VERIFICAR_PAGOS) igual', async () => {
      const clase = await autorizada();
      const pago = await sembrarPagoDeClase(esc, clase);

      const deLaSecretaria = await bandeja(esc.cookies.secretaria);
      const delAdministrador = await bandeja(esc.cookies.admin);

      expect(deLaSecretaria.map((p) => p['id'])).toEqual([pago.id]);
      expect(delAdministrador).toEqual(deLaSecretaria);
    });
  });

  describe('criterio 22: la aprobación', () => {
    it.each([
      ['YAPE', 'yape'],
      ['TRANSFERENCIA', 'transferencia'],
    ] as const)(
      'aprobar un %s: 200 con { pago } CONFIRMADO, con quién verificó, cuándo y el ticket; la clase pasa a PAGADA y el ingreso entra a la caja de hoy con su método real, sin sumar al efectivo',
      async (metodo, clave) => {
        const clase = await autorizada();
        const pendiente = await sembrarPagoDeClase(esc, clase, { metodo });
        const antes = await resumenDeCaja();

        const respuesta = await aprobar(pendiente.id);

        expect(respuesta.status, respuesta.texto).toBe(200);
        expect(respuesta.cacheControl).toBe('no-store');
        expect(Object.keys(respuesta.body ?? {})).toEqual(['pago']);
        expect(pagoDeRespuesta(respuesta)).toMatchObject({
          id: pendiente.id,
          estado: 'CONFIRMADO',
          metodo,
          concepto: 'CLASE_PARTICULAR',
          monto: '50.00',
          numeroTicket: 1,
          verificadoEn: AHORA_016.toISOString(),
          motivoRechazo: null,
        });
        expect(await leerPagoDeClase(A(), pendiente.id)).toMatchObject({
          estado: 'CONFIRMADO',
          verificado_por: esc.e.secretariaA.id,
          numero_ticket: 1,
          matricula_id: null,
          clase_particular_id: clase.id,
        });
        expect((await leerClasePorId(A(), clase.id)).estado).toBe('PAGADA');
        const ingresos = await leerIngresosDeClases(A());
        expect(ingresos).toHaveLength(1);
        expect(ingresos[0]).toMatchObject({
          caja_id: esc.cajaA,
          tipo: 'INGRESO',
          concepto: 'CLASE_PARTICULAR',
          metodo,
          monto: '50.00',
          alumno_id: clase.alumnoId,
          pago_id: pendiente.id,
        });
        const despues = await resumenDeCaja();
        expect(despues.ingresos[clave]).toBe('50.00');
        expect(despues.esperado.efectivo, 'el Yape y la transferencia no suman al efectivo (D-04)').toBe(
          antes.esperado.efectivo,
        );
        await comprobarInvariantesDeClases(A());
      },
    );

    it('la aprobación la hace también el administrador, y el ticket es el siguiente de la academia (después de una clase cobrada en efectivo)', async () => {
      // Cada persona verifica con su caja (030): el administrador abre la suya.
      await crearCajaDePrueba(esc.e.A.id, esc.e.adminA.id, { monto_inicial: '100.00' });
      await sembrarClase(esc, { estado: 'PAGADA', horaInicio: '08:00' });
      const clase = await autorizada();
      const pendiente = await sembrarPagoDeClase(esc, clase);

      const respuesta = await aprobar(pendiente.id, esc.cookies.admin);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(pagoDeRespuesta(respuesta).numeroTicket).toBe(2);
      expect(await leerPagoDeClase(A(), pendiente.id)).toMatchObject({ verificado_por: esc.e.adminA.id });
    });

    it('audita PAGO_APROBADO (entidad pago, el actor, antes y después) y CAJA_INGRESO_REGISTRADO, sin DNI; no audita PAGO_REGISTRADO ni USUARIO_CREADO y no envía correo', async () => {
      const persona = await sembrarPersona(A());
      const clase = await autorizada({ alumnoId: persona.id });
      const pendiente = await sembrarPagoDeClase(esc, clase);

      await aprobar(pendiente.id);

      const aprobados = await leerAuditoriaDeAcademia(A(), ACCION_PAGO_APROBADO);
      expect(aprobados).toHaveLength(1);
      expect(aprobados[0]).toMatchObject({
        entidad: 'pago',
        entidad_id: pendiente.id,
        actor_tipo: 'USUARIO',
        actor_id: esc.e.secretariaA.id,
      });
      expect(aprobados[0]?.datos_antes).toEqual({ estado: 'PENDIENTE_VERIFICACION' });
      expect(aprobados[0]?.datos_despues).toMatchObject({ estado: 'CONFIRMADO', numeroTicket: 1 });
      expect(JSON.stringify(aprobados[0])).not.toContain(persona.dni);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CAJA_INGRESO)).toHaveLength(1);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_PAGO_REGISTRADO)).toEqual([]);
      expect(await leerAuditoriaDeAcademia(A(), 'USUARIO_CREADO')).toEqual([]);
      expect(ctx.correo.mensajes).toEqual([]);
    });

    it('se aprueba aunque la fecha de la clase ya haya pasado (DR-8)', async () => {
      const clase = await autorizada({ fecha: '2026-11-05', horaInicio: '09:00' });
      const pendiente = await sembrarPagoDeClase(esc, clase);

      const respuesta = await aprobar(pendiente.id);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect((await leerClasePorId(A(), clase.id)).estado).toBe('PAGADA');
    });

    it('se aprueba aunque la clase se haya reprogramado con el pago en verificación: queda PAGADA con el horario nuevo', async () => {
      const clase = await autorizada();
      const pendiente = await sembrarPagoDeClase(esc, clase);
      const reprogramada = await reprogramarClaseApi(
        ctx,
        esc.cookies.admin,
        clase.id,
        cuerpoReprogramacion(esc.e.entrenadorA.id, { horaInicio: '15:00' }),
      );
      expect(reprogramada.status, reprogramada.texto).toBe(200);

      const respuesta = await aprobar(pendiente.id);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(await leerClasePorId(A(), clase.id)).toMatchObject({ estado: 'PAGADA', hora_inicio: '15:00' });
      expect(await leerPagoDeClase(A(), pendiente.id)).toMatchObject({ estado: 'CONFIRMADO' });
    });

    it('sin caja abierta, 409 SIN_CAJA_ABIERTA; con la caja de otro día, 409 CAJA_DE_OTRO_DIA; no queda pago confirmado, movimiento, ticket, clase PAGADA ni auditoría', async () => {
      const clase = await autorizada();
      const pendiente = await sembrarPagoDeClase(esc, clase);
      await cerrarCajaDeA(esc);
      const antes = await instantaneaCompleta(ctx, esc);

      const sinCaja = await aprobar(pendiente.id);

      expect([sinCaja.status, codigoDe(sinCaja)], sinCaja.texto).toEqual([409, 'SIN_CAJA_ABIERTA']);
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
      await dejarSoloLaCajaDe(esc, AYER_016);
      const antesDeOtroDia = await instantaneaCompleta(ctx, esc);

      const deOtroDia = await aprobar(pendiente.id);

      expect([deOtroDia.status, codigoDe(deOtroDia)], deOtroDia.texto).toEqual([409, 'CAJA_DE_OTRO_DIA']);
      expect(await instantaneaCompleta(ctx, esc)).toBe(antesDeOtroDia);
      expect(await leerPagoDeClase(A(), pendiente.id)).toMatchObject({
        estado: 'PENDIENTE_VERIFICACION',
        numero_ticket: null,
      });
      expect((await leerClasePorId(A(), clase.id)).estado).toBe('AUTORIZADA');
      expect(await leerIngresosDeClases(A())).toEqual([]);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_PAGO_APROBADO)).toEqual([]);
    });

    it('aprobar un pago ya CONFIRMADO responde 200 con el mismo pago, sin otro movimiento, ticket ni auditoría, también con la caja cerrada', async () => {
      const clase = await autorizada();
      const pendiente = await sembrarPagoDeClase(esc, clase);
      const primera = await aprobar(pendiente.id);
      await cerrarCajaDeA(esc);
      const antes = await instantaneaCompleta(ctx, esc);

      const repetida = await aprobar(pendiente.id, esc.cookies.admin);

      expect(primera.status, primera.texto).toBe(200);
      expect(repetida.status, repetida.texto).toBe(200);
      expect(repetida.body).toEqual(primera.body);
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_PAGO_APROBADO)).toHaveLength(1);
      expect(await leerMovimientos(A())).toHaveLength(1);
    });

    it('aprobar un pago RECHAZADO responde 409 PAGO_YA_RECHAZADO y no escribe', async () => {
      const clase = await autorizada();
      const pendiente = await sembrarPagoDeClase(esc, clase);
      await rechazar(pendiente.id);
      const antes = await instantaneaCompleta(ctx, esc);

      const respuesta = await aprobar(pendiente.id);

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'PAGO_YA_RECHAZADO']);
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });
  });

  describe('criterio 22: el rechazo', () => {
    it('200 con { pago } RECHAZADO con su motivo y quién lo rechazó; la clase sigue AUTORIZADA y no entra nada a la caja', async () => {
      const clase = await autorizada();
      const pendiente = await sembrarPagoDeClase(esc, clase);

      const respuesta = await rechazar(pendiente.id);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(respuesta.cacheControl).toBe('no-store');
      expect(Object.keys(respuesta.body ?? {})).toEqual(['pago']);
      expect(pagoDeRespuesta(respuesta)).toMatchObject({
        id: pendiente.id,
        estado: 'RECHAZADO',
        concepto: 'CLASE_PARTICULAR',
        motivoRechazo: MOTIVO,
        numeroTicket: null,
        verificadoEn: AHORA_016.toISOString(),
      });
      expect(await leerPagoDeClase(A(), pendiente.id)).toMatchObject({
        estado: 'RECHAZADO',
        verificado_por: esc.e.secretariaA.id,
        motivo_rechazo: MOTIVO,
        numero_ticket: null,
      });
      expect((await leerClasePorId(A(), clase.id)).estado).toBe('AUTORIZADA');
      expect(await leerIngresosDeClases(A())).toEqual([]);
      expect(await bandeja()).toEqual([]);
      await comprobarInvariantesDeClases(A());
    });

    it('la clase vuelve a «por cobrar» con el motivo visible en su último pago', async () => {
      const clase = await autorizada();
      const pendiente = await sembrarPagoDeClase(esc, clase);
      await rechazar(pendiente.id);

      const respuesta = await porCobrarApi(ctx, esc.cookies.secretaria);

      expect(respuesta.status, respuesta.texto).toBe(200);
      const [elemento, ...otros] = (respuesta.body?.['clasesParticulares'] ?? []) as Objeto[];
      expect(otros).toEqual([]);
      expect(elemento).toMatchObject({
        id: clase.id,
        estado: 'AUTORIZADA',
        ultimoPago: { id: pendiente.id, estado: 'RECHAZADO', motivoRechazo: MOTIVO, numeroTicket: null },
      });
    });

    it('después del rechazo la clase se cobra otra vez en efectivo: 201, y el rechazado queda como historia', async () => {
      const clase = await autorizada();
      const pendiente = await sembrarPagoDeClase(esc, clase);
      await rechazar(pendiente.id);

      const respuesta = await cobrarEnEfectivoApi(ctx, esc.cookies.secretaria, clase.id, cuerpoCobroDeClase('50'));

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect((await leerClasePorId(A(), clase.id)).estado).toBe('PAGADA');
      expect((await leerPagosDeClases(A())).map((p) => p.estado).sort()).toEqual(['CONFIRMADO', 'RECHAZADO']);
      await comprobarInvariantesDeClases(A());
    });

    it('audita PAGO_RECHAZADO (entidad pago, el actor y el motivo), sin DNI; no audita aprobación, caja ni cuentas y no envía correo', async () => {
      const persona = await sembrarPersona(A());
      const clase = await autorizada({ alumnoId: persona.id });
      const pendiente = await sembrarPagoDeClase(esc, clase);

      await rechazar(pendiente.id);

      const filas = await leerAuditoriaDeAcademia(A(), ACCION_PAGO_RECHAZADO);
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({
        entidad: 'pago',
        entidad_id: pendiente.id,
        actor_tipo: 'USUARIO',
        actor_id: esc.e.secretariaA.id,
        motivo: MOTIVO,
      });
      expect(JSON.stringify(filas[0])).not.toContain(persona.dni);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_PAGO_APROBADO)).toEqual([]);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CAJA_INGRESO)).toEqual([]);
      expect(await leerAuditoriaDeAcademia(A(), 'USUARIO_CREADO')).toEqual([]);
      expect(ctx.correo.mensajes).toEqual([]);
    });

    it('no exige caja: con la caja cerrada también se rechaza (200)', async () => {
      const clase = await autorizada();
      const pendiente = await sembrarPagoDeClase(esc, clase);
      await cerrarCajaDeA(esc);

      const respuesta = await rechazar(pendiente.id);

      expect(respuesta.status, respuesta.texto).toBe(200);
    });

    it('rechazar un pago ya RECHAZADO responde 200 con el pago como está, sin escribir ni auditar', async () => {
      const clase = await autorizada();
      const pendiente = await sembrarPagoDeClase(esc, clase);
      const primera = await rechazar(pendiente.id);
      const antes = await instantaneaCompleta(ctx, esc);

      const repetida = await rechazar(pendiente.id, esc.cookies.admin);

      expect(repetida.status, repetida.texto).toBe(200);
      expect(repetida.body).toEqual(primera.body);
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_PAGO_RECHAZADO)).toHaveLength(1);
    });

    it('rechazar un pago ya CONFIRMADO responde 409 PAGO_YA_CONFIRMADO y no escribe', async () => {
      const clase = await sembrarClase(esc, { estado: 'PAGADA' });
      const antes = await instantaneaCompleta(ctx, esc);

      const respuesta = await rechazar(clase.pagoId ?? randomUUID());

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'PAGO_YA_CONFIRMADO']);
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });

    it('un motivo que no es de 3 a 200 caracteres visibles responde 400 SOLICITUD_INVALIDA y no escribe', async () => {
      const clase = await autorizada();
      const pendiente = await sembrarPagoDeClase(esc, clase);
      const antes = await instantaneaCompleta(ctx, esc);

      for (const motivo of ['ab', '   ', 'x'.repeat(201)]) {
        const respuesta = await rechazarPagoApi(ctx, esc.cookies.secretaria, pendiente.id, motivo);

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      }
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });

    it('el rechazo no toca matrículas, clases grupales, solicitudes ni cuentas (no libera cupo: no hay cupo)', async () => {
      const solicitud = await sembrarEnVerificacion(esc.e);
      const clase = await autorizada({ alumnoId: solicitud.alumnoId });
      const pendiente = await sembrarPagoDeClase(esc, clase);
      const antes = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);

      const respuesta = await rechazar(pendiente.id);

      expect(respuesta.status, respuesta.texto).toBe(200);
      const despues = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);
      for (const tabla of [
        'usuarios',
        'alumnos',
        'matriculas',
        'matricula_horarios',
        'clases',
        'solicitudes_inscripcion',
      ]) {
        expect(despues[tabla], `${tabla} no cambia`).toEqual(antes[tabla]);
      }
    });
  });

  describe('criterio 23: la aprobación no convierte al cliente en alumno', () => {
    it('aprobar el pago de una clase de un CLIENTE no crea un usuario, no lo pasa a alumno, no genera su QR y no toca matrículas ni solicitudes', async () => {
      const cliente = await sembrarPersona(A(), { estado: 'CLIENTE' });
      const clase = await autorizada({ alumnoId: cliente.id });
      const pendiente = await sembrarPagoDeClase(esc, clase);
      const antes = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);
      const usuariosAntes = (await leerUsuarios(A())).length;

      const respuesta = await aprobar(pendiente.id);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(await leerPersona(A(), cliente.id)).toMatchObject({ estado: 'CLIENTE', usuario_id: null, qr_token: null });
      expect((await leerUsuarios(A())).length).toBe(usuariosAntes);
      const despues = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);
      for (const tabla of [
        'usuarios',
        'alumnos',
        'matriculas',
        'matricula_horarios',
        'solicitudes_inscripcion',
        'fichas_medicas',
        'consentimientos',
      ]) {
        expect(despues[tabla], `${tabla} no cambia`).toEqual(antes[tabla]);
      }
      expect(await leerAuditoriaDeAcademia(A(), 'USUARIO_CREADO')).toEqual([]);
    });

    it('un cliente cuyo DNI coincide con el de un usuario del personal se aprueba con 200 (no hay cuenta que crear: no responde DNI_DEL_PERSONAL)', async () => {
      const cliente = await sembrarPersona(A(), { estado: 'CLIENTE', dni: esc.e.entrenadorA.dni });
      const clase = await autorizada({ alumnoId: cliente.id });
      const pendiente = await sembrarPagoDeClase(esc, clase);

      const respuesta = await aprobar(pendiente.id);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(await leerPersona(A(), cliente.id)).toMatchObject({ estado: 'CLIENTE', usuario_id: null });
      expect((await leerClasePorId(A(), clase.id)).estado).toBe('PAGADA');
    });

    it.each(['ALUMNO_ACTIVO', 'ALUMNO_VENCIDO'] as const)(
      'aprobar el pago de la clase de un %s no cambia su estado, su cuenta ni su QR',
      async (estado) => {
        const persona = await sembrarPersona(A(), { estado });
        const clase = await autorizada({ alumnoId: persona.id });
        const pendiente = await sembrarPagoDeClase(esc, clase);
        const antes = await leerPersona(A(), persona.id);

        const respuesta = await aprobar(pendiente.id);

        expect(respuesta.status, respuesta.texto).toBe(200);
        expect(await leerPersona(A(), persona.id)).toEqual(antes);
      },
    );
  });

  describe('criterio 24: el detalle de la caja muestra el concepto', () => {
    it('el ingreso de una aprobación aparece en la caja de hoy como «CLASE_PARTICULAR» con su método real y la persona', async () => {
      const persona = await sembrarPersona(A(), { nombres: 'Rocío', apellidos: 'Vega Díaz' });
      const clase = await autorizada({ alumnoId: persona.id });
      const pendiente = await sembrarPagoDeClase(esc, clase);
      await aprobar(pendiente.id);

      const caja = cajaDe(await ctx.http.get('/api/cajas/actual', { cookie: esc.cookies.secretaria }));

      const ingresos = caja.movimientos.filter((m) => m.concepto === 'CLASE_PARTICULAR');
      expect(ingresos).toHaveLength(1);
      expect(ingresos[0]).toMatchObject({
        tipo: 'INGRESO',
        metodo: 'YAPE',
        monto: '50.00',
        alumno: { nombres: 'Rocío', apellidos: 'Vega Díaz' },
      });
    });
  });
});
