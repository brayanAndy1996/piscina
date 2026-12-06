// spec: 018-clases-recuperables (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enLima } from '../../utilidades/caja';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { asistenciasDe, en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  ACCION_AGENDADA,
  ACCION_AGENDADA_CANCELADA,
  agendadaDe,
  agendarApi,
  AHORA_AGENDA,
  cancelarAgendadaApi,
  crearAlumnoDeAgenda,
  cuerpoAgendar,
  LUNES_14_DIC,
  LUNES_21_DIC,
  leerAgendadaPorId,
  leerAgendadas,
  type OpcionesDeAlumnoDeAgenda,
  prepararEscenarioDe018b,
  resumen,
  sembrarAgendada,
  sembrarAgendadaAsistida,
  ocupacionDelDia,
} from '../../utilidades/escenario-agenda';
import {
  anularCierreApi,
  CLAVES_DEL_CIERRE,
  cierreDe,
  cuerpoCierre,
  cuerpoCierreTodoElDia,
  leerCierres,
  registrarCierreApi,
  sembrarCierre,
} from '../../utilidades/escenario-cierres';
import type { EscenarioMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import { cuerpoCierreDel14, disponiblesDe } from '../../utilidades/escenario-ronda1-018b';
import { IP_RE, type Objeto } from '../../utilidades/inscripciones';

// Criterio 35 (crítico, RN-33, regla «Cierres» de 017, ataque ronda 1 de la 018b, F1 (a), decisión de Bryan del 06/12/2026): registrar un cierre cancela las agendadas de su franja. En la transacción del registro, cada agendada de la academia `AGENDADA`, sin asistencia, cuya ocurrencia queda cerrada por el cierre nuevo (su fecha es la del cierre y la ventana de su clase se cruza con el intervalo del cierre) pasa a `CANCELADA`, de cualquier alumno y habilitación: `cancelada_por` es el actor del cierre, `cancelada_en` es «ahora» (o `agendada_en` si el reloj quedó por detrás),
// `motivo_cancelacion` es «Cierre del DD/MM/AAAA: feriado», «…: mantenimiento» o «…: otro motivo» (sin el detalle del cierre) y cada una deja en la misma transacción su `RECUPERACION_AGENDADA_CANCELADA` con ese motivo, el actor del cierre, la IP, sin DNI y con `cierreId` en `datosDespues`. Las ya `CANCELADA`, las de otra academia, las de otra fecha y las de una ocurrencia que no se cruza con el cierre no cambian; un 200 de reintento y cualquier rechazo no cancelan ni auditan; la respuesta de la 017 no gana claves.
// La agendada cancelada ya no es sesión, no aparta su unidad y deja libre su lugar; anular el cierre después no la revive.
// Lecturas estrictas elegidas: (1) «ahora» es el miércoles 9/12/2026 a las 10:00 de Lima y la clase es la de los lunes de 19:00 a 20:00 (`lunes19`) del 14/12; las agendadas se siembran como dueño (la API las crearía igual) y el cierre se registra siempre por la API del administrador, con el proceso en `TZ=Asia/Tokyo`; (2) la clase `lunes` de las 18:00 es otra ocurrencia del mismo día que un cierre de 19:00 a 20:00 no cierra; (3) «sin su detalle» se prueba dando un detalle
// reconocible al cierre y comprobando que no aparece ni en el motivo de la agendada ni en el de la auditoría; (4) el motivo de la agendada y el de la auditoría son el mismo texto; (5) el DNI se comprueba con el del alumno; (6) «sin claves nuevas» es el contrato de `cierreSchema` de la 017 y que el cuerpo solo tenga `cierre`; (7) la concurrencia con la cancelación manual, la agenda y el marcado está en `cierre-concurrencia.test.ts`.

const ZONA_ORIGINAL = process.env['TZ'];
const AHORA = AHORA_AGENDA;
const MOTIVO_FERIADO = 'Cierre del 14/12/2026: feriado';
const DETALLE_RECONOCIBLE = 'Detalle reservado de la piscina';

describe('registrar un cierre cancela las agendadas de su franja (criterio 35) con el proceso en TZ=Asia/Tokyo', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;

  beforeAll(async () => {
    process.env['TZ'] = 'Asia/Tokyo';
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    process.env['TZ'] = 'Asia/Tokyo';
    esc = await prepararEscenarioDe018b(ctx);
    ctx.reloj.fijar(AHORA);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  const A = () => esc.e.A.id;
  const alAhora = () => en(ctx, esc, AHORA);
  const cerrar = (cuerpo: Objeto = cuerpoCierreDel14()) => registrarCierreApi(ctx, alAhora().admin, cuerpo);
  const disponibles = (habilitacionId: string) => disponiblesDe(ctx, alAhora().secretaria, habilitacionId);
  const cancelaciones = () => leerAuditoriaDeAcademia(A(), ACCION_AGENDADA_CANCELADA);
  async function conAgendada(
    sobre: OpcionesDeAlumnoDeAgenda = {},
    claseId = esc.lunes19.id,
    fecha = LUNES_14_DIC,
    opciones: { agendadaEn?: Date } = {},
  ) {
    const alumno = await crearAlumnoDeAgenda(ctx, esc, { habilitacion: { cantidad: 2 }, ...sobre });
    ctx.reloj.fijar(AHORA);
    const agendada = await sembrarAgendada(esc, {
      habilitacionId: alumno.h.id,
      alumnoId: alumno.alumnoId,
      claseId,
      fecha,
      ...opciones,
    });
    return { alumno, agendada };
  }
  const estadoDe = async (id: string) => (await leerAgendadaPorId(A(), id)).estado;

  describe('la agendada de la franja', () => {
    it('pasa a CANCELADA con el motivo «Cierre del 14/12/2026: feriado», el actor del cierre y «ahora»; no cambia ninguna otra columna', async () => {
      const { agendada } = await conAgendada();
      const antes = await leerAgendadaPorId(A(), agendada.id);

      const respuesta = await cerrar();

      expect(respuesta.status, respuesta.texto).toBe(201);
      const despues = await leerAgendadaPorId(A(), agendada.id);
      expect(despues).toMatchObject({
        estado: 'CANCELADA',
        cancelada_por: esc.e.adminA.id,
        motivo_cancelacion: MOTIVO_FERIADO,
        asistencia_id: null,
      });
      expect(despues.cancelada_en?.toISOString()).toBe(AHORA.toISOString());
      expect(despues).toMatchObject({
        id: antes.id,
        clase_recuperable_id: antes.clase_recuperable_id,
        alumno_id: antes.alumno_id,
        clase_id: antes.clase_id,
        fecha: antes.fecha,
        agendada_por: antes.agendada_por,
        clave_idempotencia: antes.clave_idempotencia,
      });
      expect(despues.agendada_en.toISOString()).toBe(antes.agendada_en.toISOString());
    });

    it('su unidad vuelve a estar disponible y su lugar en la clase queda libre ese día', async () => {
      const { alumno } = await conAgendada();
      const antes = { disponibles: await disponibles(alumno.h.id), ocupacion: await ocupacion() };

      await cerrar();

      expect(antes).toEqual({ disponibles: 1, ocupacion: 1 });
      expect(await disponibles(alumno.h.id)).toBe(2);
      expect(await ocupacion()).toBe(0);
    });

    it('deja una auditoría RECUPERACION_AGENDADA_CANCELADA con el motivo, el actor del cierre, la IP y el cierreId, sin DNI', async () => {
      const { alumno, agendada } = await conAgendada();

      const cierre = cierreDe(await cerrar(), 201);

      const filas = await cancelaciones();
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({
        entidad: 'clase_recuperable',
        entidad_id: alumno.h.id,
        actor_tipo: 'USUARIO',
        actor_id: esc.e.adminA.id,
        motivo: MOTIVO_FERIADO,
      });
      expect(filas[0]?.ip).toMatch(IP_RE);
      expect(filas[0]?.datos_despues).toMatchObject({ cierreId: cierre.id });
      expect(JSON.stringify(filas[0])).toContain(agendada.id);
      expect(JSON.stringify(filas[0])).not.toContain(alumno.dni);
    });

    it.each([
      ['FERIADO', 'Cierre del 14/12/2026: feriado'],
      ['MANTENIMIENTO', 'Cierre del 14/12/2026: mantenimiento'],
      ['OTRO', 'Cierre del 14/12/2026: otro motivo'],
    ])('con el cierre por %s el motivo es «%s» y no lleva el detalle del cierre', async (motivo, esperado) => {
      const { agendada } = await conAgendada();

      const respuesta = await cerrar(cuerpoCierreDel14({ motivo, detalle: DETALLE_RECONOCIBLE }));

      expect(respuesta.status, respuesta.texto).toBe(201);
      const fila = await leerAgendadaPorId(A(), agendada.id);
      expect(fila.motivo_cancelacion).toBe(esperado);
      expect(fila.motivo_cancelacion?.length).toBeGreaterThanOrEqual(30);
      expect(fila.motivo_cancelacion?.length).toBeLessThanOrEqual(36);
      const [auditoria] = await cancelaciones();
      expect(auditoria?.motivo).toBe(esperado);
      expect(JSON.stringify(auditoria)).not.toContain(DETALLE_RECONOCIBLE);
    });

    it('si el reloj quedó por detrás de agendada_en, cancelada_en es agendada_en (nunca antes)', async () => {
      const agendadaEn = enLima('2026-12-09', '11:00');
      const { agendada } = await conAgendada({}, esc.lunes19.id, LUNES_14_DIC, { agendadaEn });

      const respuesta = await cerrar();

      expect(respuesta.status, respuesta.texto).toBe(201);
      const fila = await leerAgendadaPorId(A(), agendada.id);
      expect(fila.estado).toBe('CANCELADA');
      expect(fila.cancelada_en?.toISOString()).toBe(agendadaEn.toISOString());
    });

    it('las agendadas de varios alumnos y habilitaciones se cancelan, cada una con su auditoría', async () => {
      const uno = await conAgendada();
      const dos = await conAgendada();
      const tres = await conAgendada();

      const respuesta = await cerrar();

      expect(respuesta.status, respuesta.texto).toBe(201);
      for (const { agendada } of [uno, dos, tres]) expect(await estadoDe(agendada.id)).toBe('CANCELADA');
      const filas = await cancelaciones();
      expect(filas).toHaveLength(3);
      expect(filas.map((f) => f.entidad_id).sort()).toEqual([uno, dos, tres].map((x) => x.alumno.h.id).sort());
      for (const { agendada } of [uno, dos, tres]) {
        expect(filas.filter((f) => JSON.stringify(f).includes(agendada.id))).toHaveLength(1);
      }
    });
  });

  describe('qué franjas cancelan', () => {
    it.each([
      ['de 19:00 a 20:00 (la misma franja)', cuerpoCierreDel14(), true],
      ['de todo el día', cuerpoCierreTodoElDia(LUNES_14_DIC), true],
      ['de 18:00 a 20:00 (cubre la clase)', cuerpoCierreDel14({ horaInicio: '18:00' }), true],
      [
        'de 18:00 a 19:00 (termina cuando empieza la clase)',
        cuerpoCierreDel14({ horaInicio: '18:00', horaFin: '19:00' }),
        false,
      ],
      [
        'de 10:00 a 11:00 (otra hora del mismo día)',
        cuerpoCierreDel14({ horaInicio: '10:00', horaFin: '11:00' }),
        false,
      ],
    ])('un cierre %s', async (_nombre, cuerpo, cancela) => {
      const { alumno, agendada } = await conAgendada();

      const respuesta = await cerrar(cuerpo);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(await estadoDe(agendada.id)).toBe(cancela ? 'CANCELADA' : 'AGENDADA');
      expect(await cancelaciones()).toHaveLength(cancela ? 1 : 0);
      expect(await disponibles(alumno.h.id)).toBe(cancela ? 2 : 1);
    });
  });

  describe('lo que no cambia', () => {
    it('una agendada ya CANCELADA no se toca ni se audita otra vez: queda idéntica, con su motivo y su fecha', async () => {
      const { agendada } = await conAgendada();
      const yaCancelada = await conAgendada();
      await cancelarAgendadaApi(ctx, alAhora().secretaria, yaCancelada.agendada.id);
      const antes = await leerAgendadaPorId(A(), yaCancelada.agendada.id);
      const auditoriasAntes = await cancelaciones();

      const respuesta = await cerrar();

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(await leerAgendadaPorId(A(), yaCancelada.agendada.id)).toEqual(antes);
      expect(await estadoDe(agendada.id)).toBe('CANCELADA');
      const filas = await cancelaciones();
      expect(filas).toHaveLength(auditoriasAntes.length + 1);
      expect(filas.filter((f) => JSON.stringify(f).includes(yaCancelada.agendada.id))).toHaveLength(1);
    });

    it('no cambian las de otra fecha (21/12) ni las de B del mismo día y la misma hora; la de A sí se cancela', async () => {
      const { agendada } = await conAgendada();
      const otraFecha = await conAgendada({}, esc.lunes19.id, LUNES_21_DIC);
      const deB = await crearAlumnoDeAgenda(ctx, esc, { academia: 'B', habilitacion: { cantidad: 2, academia: 'B' } });
      ctx.reloj.fijar(AHORA);
      const agendadaDeB = await sembrarAgendada(esc, {
        academia: 'B',
        habilitacionId: deB.h.id,
        alumnoId: deB.alumnoId,
        claseId: esc.lunes19B.id,
        fecha: LUNES_14_DIC,
      });
      const antesOtraFecha = await leerAgendadaPorId(A(), otraFecha.agendada.id);
      const antesDeB = await leerAgendadaPorId(esc.e.B.id, agendadaDeB.id);

      const respuesta = await cerrar();

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(await estadoDe(agendada.id)).toBe('CANCELADA');
      expect(await leerAgendadaPorId(A(), otraFecha.agendada.id)).toEqual(antesOtraFecha);
      expect(await leerAgendadaPorId(esc.e.B.id, agendadaDeB.id)).toEqual(antesDeB);
      expect(await leerAuditoriaDeAcademia(esc.e.B.id, ACCION_AGENDADA_CANCELADA)).toEqual([]);
      expect(await cancelaciones()).toHaveLength(1);
    });

    it('un cierre de 19:00 a 20:00 no cancela la clase de las 18:00 de ese día', async () => {
      const { agendada } = await conAgendada({}, esc.e.lunes.id, LUNES_14_DIC);
      const antes = await leerAgendadaPorId(A(), agendada.id);

      const respuesta = await cerrar();

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(await leerAgendadaPorId(A(), agendada.id)).toEqual(antes);
      expect(await cancelaciones()).toEqual([]);
    });

    it('una agendada ya asistida (escrita fuera de la API) se deja como está y el registro no falla', async () => {
      const alumno = await crearAlumnoDeAgenda(ctx, esc, { habilitacion: { cantidad: 2 } });
      ctx.reloj.fijar(AHORA);
      const { agendada } = await sembrarAgendadaAsistida(esc, {
        habilitacionId: alumno.h.id,
        alumnoId: alumno.alumnoId,
        claseId: esc.lunes19.id,
        fecha: LUNES_14_DIC,
        matriculaOrigenId: alumno.origenId,
        llegadaEn: enLima(LUNES_14_DIC, '19:05'),
      });
      const antes = await leerAgendadaPorId(A(), agendada.id);

      const respuesta = await cerrar();

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(await leerAgendadaPorId(A(), agendada.id)).toEqual(antes);
      expect(await asistenciasDe(A(), alumno.alumnoId)).toHaveLength(1);
      expect(await cancelaciones()).toEqual([]);
    });

    it('la respuesta de la 017 no gana claves: { cierre } con las claves de cierreSchema', async () => {
      await conAgendada();

      const respuesta = await cerrar();

      expect(Object.keys(respuesta.body ?? {})).toEqual(['cierre']);
      expect(Object.keys(cierreDe(respuesta, 201)).sort()).toEqual(CLAVES_DEL_CIERRE);
    });

    it('una agendada hecha por la API en otra fecha (21/12) sigue AGENDADA y la auditoría de agendar no cambia', async () => {
      const { alumno } = await conAgendada();
      const cookie = alAhora().secretaria;
      const nueva = agendadaDe(await agendarApi(ctx, cookie, alumno.h.id, cuerpoAgendar(esc.lunes19.id, LUNES_21_DIC)));

      const respuesta = await cerrar();

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(await estadoDe(nueva.id)).toBe('AGENDADA');
      expect((await leerAuditoriaDeAcademia(A(), ACCION_AGENDADA)).length).toBe(1);
    });
  });

  describe('el reintento y los rechazos no cancelan ni auditan', () => {
    it('el reintento con la misma clave responde 200 con el mismo cierre y no cancela ni audita nada más', async () => {
      const { agendada: previa } = await conAgendada();
      const cuerpo = cuerpoCierreDel14();
      const primera = await cerrar({ ...cuerpo });
      expect(await estadoDe(previa.id), 'el primer registro sí cancela la agendada de la franja').toBe('CANCELADA');
      // Una agendada de la franja que aparece después del primer registro (sembrada como dueño): el reintento no debe tocarla.
      const nueva = await conAgendada();
      const auditoriasAntes = await cancelaciones();

      const repetida = await cerrar({ ...cuerpo });

      expect(primera.status, primera.texto).toBe(201);
      expect(repetida.status, repetida.texto).toBe(200);
      expect(cierreDe(repetida, 200).id).toBe(cierreDe(primera, 201).id);
      expect(await estadoDe(nueva.agendada.id), 'el reintento no cancela nada').toBe('AGENDADA');
      expect(await cancelaciones()).toEqual(auditoriasAntes);
      expect(await leerCierres(A())).toHaveLength(1);
    });

    it('un cierre rechazado por CIERRE_SUPERPUESTO no cancela nada ni audita', async () => {
      const { agendada } = await conAgendada();
      await sembrarCierre(esc, { fecha: LUNES_14_DIC, horaInicio: '19:00', horaFin: '20:00' });
      const antes = await leerAgendadaPorId(A(), agendada.id);

      const respuesta = await cerrar();

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'CIERRE_SUPERPUESTO']);
      expect(await leerAgendadaPorId(A(), agendada.id)).toEqual(antes);
      expect(await cancelaciones()).toEqual([]);
      expect(await leerCierres(A())).toHaveLength(1);
    });

    it('un cierre cuyo inicio ya pasó (CIERRE_NO_PERMITIDO) no cancela nada ni audita', async () => {
      const { agendada } = await conAgendada();
      const antes = await leerAgendadaPorId(A(), agendada.id);
      const alInicio = en(ctx, esc, enLima(LUNES_14_DIC, '19:00')).admin;

      const respuesta = await registrarCierreApi(ctx, alInicio, cuerpoCierreDel14());

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'CIERRE_NO_PERMITIDO']);
      expect(await leerAgendadaPorId(A(), agendada.id)).toEqual(antes);
      expect(await cancelaciones()).toEqual([]);
    });

    it('un cierre de la 017 mal pedido (400) no cancela nada ni audita', async () => {
      const { agendada } = await conAgendada();
      const antes = await leerAgendadaPorId(A(), agendada.id);

      const respuesta = await cerrar(cuerpoCierre({ fecha: LUNES_14_DIC, horaInicio: '19:00', horaFin: '19:00' }));

      expect(respuesta.status, respuesta.texto).toBe(400);
      expect(await leerAgendadaPorId(A(), agendada.id)).toEqual(antes);
      expect(await cancelaciones()).toEqual([]);
    });
  });

  describe('anular el cierre después', () => {
    it('no revive la agendada: sigue CANCELADA, la unidad sigue disponible y recepción puede agendar otra', async () => {
      const { alumno, agendada } = await conAgendada({ habilitacion: { cantidad: 1 } });
      const cierre = cierreDe(await cerrar(), 201);

      const anulado = await anularCierreApi(ctx, alAhora().admin, cierre.id);
      const despues = await leerAgendadaPorId(A(), agendada.id);
      const disponiblesTrasAnular = await disponibles(alumno.h.id);
      const otra = await agendarApi(
        ctx,
        alAhora().secretaria,
        alumno.h.id,
        cuerpoAgendar(esc.lunes19.id, LUNES_21_DIC),
      );

      expect(anulado.status, anulado.texto).toBe(200);
      expect(despues.estado).toBe('CANCELADA');
      expect(despues.motivo_cancelacion).toBe(MOTIVO_FERIADO);
      expect(disponiblesTrasAnular).toBe(1);
      expect(agendadaDe(otra).fecha).toBe(LUNES_21_DIC);
      expect(await disponibles(alumno.h.id)).toBe(0);
      expect(await cancelaciones()).toHaveLength(1);
      expect((await leerAgendadas(A())).filter((f) => f.estado === 'AGENDADA')).toHaveLength(1);
    });
  });

  /** Cuántos alumnos ocupan `lunes19` el 14/12 (matrículas del mes más agendadas `AGENDADA`). */
  const ocupacion = () => ocupacionDelDia(A(), esc.lunes19.id, LUNES_14_DIC, AHORA);
});
