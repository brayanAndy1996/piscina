// spec: 043-pagos-pendientes (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type EscenarioDeAsistencia, leerAsistencias, marcar } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { ponerCupo } from '../../utilidades/cupos-por-hora';
import type { Objeto } from '../../utilidades/inscripciones';
import { estadoYCodigo, ir, irConCaja, pagarEnEfectivo, prepararB, seleccion } from '../cuenta-pago/utilidades-b';
import {
  alumno,
  type AlumnoSinPagar,
  asistir,
  auditorias,
  auditoriasNuevas,
  darPermiso,
  ENERO,
  exigirOk,
  exigirRutasDe043b,
  FEBRERO,
  idInexistente,
  LUN_1,
  LUN_1_MAR,
  LUN_8,
  MARZO,
  MIE_3,
  RUTA_SIN_PAGO,
  rutaAviso,
  sinPago,
  VIE_5,
} from './utilidades';

// Criterios 31 y 32 (críticos, RN-22, D-43 punto 19, D-08, D-37): cada asistencia sin pago deja un pendiente; `GET /api/asistencias/sin-pago` los lista del más antiguo al más nuevo (como mucho 200 con
// `hayMas`), sin DNI ni teléfonos; «Ya avisé» marca exactamente las asistencias pedidas, con quién y cuándo, y audita una vez.

interface PendienteApi {
  alumnoId: string;
  nombres: string;
  apellidos: string;
  nivel: string;
  asistencias: { id: string; fecha: string; horaInicio: string }[];
  permiso: { tope: number; usadas: number } | null;
}

describe('043b: los pendientes de avisar (criterios 31 y 32)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let ana: AlumnoSinPagar;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    exigirRutasDe043b(ctx.app);
    esc = await prepararB(ctx);
    ana = await alumno(esc, { nombres: 'Ana', apellidos: 'Torres Vela' });
    await permitir(ana);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const permitir = (a: AlumnoSinPagar, tope = 4) =>
    darPermiso(ctx, ir(ctx, esc, LUN_1, '10:00').secretaria, a.alumnoId, tope);
  const secretaria = (dia = VIE_5, hora = '20:00') => ir(ctx, esc, dia, hora).secretaria;

  async function lista(cookie = secretaria()): Promise<{ alumnos: PendienteApi[]; hayMas: boolean; texto: string }> {
    const respuesta = await ctx.http.get(RUTA_SIN_PAGO, { cookie });
    const cuerpo = exigirOk(respuesta, 'la lista de pendientes');
    return {
      alumnos: cuerpo['alumnos'] as PendienteApi[],
      hayMas: cuerpo['hayMas'] as boolean,
      texto: respuesta.texto,
    };
  }

  const avisar = (cookie: string, alumnoId: string, asistenciaIds: unknown, sobre: Objeto = {}) =>
    ctx.http.post(rutaAviso(alumnoId), { asistenciaIds, ...sobre }, { cookie });
  const avisadas = async (a: AlumnoSinPagar) => (await sinPago(a)).map((f) => f.avisado_en !== null);

  describe('criterio 31: la lista', () => {
    it('sin asistencias sin pago está vacía', async () => {
      expect(await lista()).toMatchObject({ alumnos: [], hayMas: false });
    });

    it('cada asistencia sin pago deja un pendiente: nombre, nivel, fechas y horas sin avisar y el permiso, sin DNI ni teléfonos', async () => {
      const lunes = await asistir(ctx, esc, ana, LUN_1);
      const miercoles = await asistir(ctx, esc, ana, MIE_3);

      const { alumnos, hayMas, texto } = await lista();

      expect(hayMas).toBe(false);
      expect(alumnos).toHaveLength(1);
      expect(alumnos[0]).toMatchObject({
        alumnoId: ana.alumnoId,
        nombres: 'Ana',
        apellidos: 'Torres Vela',
        nivel: 'BASICO',
        permiso: { tope: 4, usadas: 2 },
      });
      expect(alumnos[0]?.asistencias).toEqual([
        { id: lunes.asistencia.id, fecha: LUN_1, horaInicio: '18:00' },
        { id: miercoles.asistencia.id, fecha: MIE_3, horaInicio: '18:00' },
      ]);
      expect(texto).not.toContain(ana.dni);
      expect(texto).not.toMatch(/"(dni|telefono|whatsapp|celular)"/i);
    });

    it('va del pendiente más antiguo al más nuevo, y al avisar el más antiguo cambia el orden', async () => {
      const beto = await alumno(esc, { nombres: 'Beto', apellidos: 'Zapata' });
      await permitir(beto);
      const primera = await asistir(ctx, esc, beto, LUN_1);
      await asistir(ctx, esc, ana, MIE_3);
      await asistir(ctx, esc, beto, VIE_5);

      expect((await lista()).alumnos.map((a) => a.nombres)).toEqual(['Beto', 'Ana']);

      exigirOk(await avisar(secretaria(), beto.alumnoId, [primera.asistencia.id]), 'avisar');

      expect((await lista()).alumnos.map((a) => a.nombres)).toEqual(['Ana', 'Beto']);
    });

    it('una asistencia sale de la lista al avisarla y el alumno al quedar sin ninguna', async () => {
      const lunes = await asistir(ctx, esc, ana, LUN_1);
      const miercoles = await asistir(ctx, esc, ana, MIE_3);
      const cookie = secretaria();

      exigirOk(await avisar(cookie, ana.alumnoId, [lunes.asistencia.id]), 'avisar el lunes');
      expect((await lista()).alumnos[0]?.asistencias.map((a) => a.id)).toEqual([miercoles.asistencia.id]);

      exigirOk(await avisar(cookie, ana.alumnoId, [miercoles.asistencia.id]), 'avisar el miércoles');
      expect((await lista()).alumnos).toEqual([]);
    });

    it('sale de la lista cuando se descuenta de un mes pagado; pagar solo marzo no la saca', async () => {
      await asistir(ctx, esc, ana, LUN_1);
      const beto = await alumno(esc);
      await permitir(beto);
      await asistir(ctx, esc, beto, LUN_1);
      const cookies = await irConCaja(ctx, esc, LUN_8);

      const febrero = await pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc, { mes: FEBRERO }));
      expect(febrero.status, febrero.texto).toBe(201);
      const marzo = await pagarEnEfectivo(ctx, cookies.secretaria, beto.alumnoId, seleccion(esc, { mes: MARZO }));
      expect(marzo.status, marzo.texto).toBe(201);

      expect((await lista(cookies.secretaria)).alumnos.map((a) => a.alumnoId)).toEqual([beto.alumnoId]);
    });

    it('lo asistido y nunca pagado sigue pendiente el mes siguiente', async () => {
      await asistir(ctx, esc, ana, LUN_1);

      const { alumnos } = await lista(secretaria(LUN_1_MAR, '09:00'));

      expect(alumnos.map((a) => a.alumnoId)).toEqual([ana.alumnoId]);
      expect(alumnos[0]?.asistencias.map((a) => a.fecha)).toEqual([LUN_1]);
    });

    it('como mucho 200, los más antiguos, con hayMas', async () => {
      // 199 alumnos copiados de Ana, cada uno con su permiso y una asistencia sin pago del lunes; con Beto son 200.
      const usuario = esc.e.secretariaA.id;
      await ejecutarComo(
        'propietario',
        `WITH nuevos AS (
           INSERT INTO alumnos
           SELECT (jsonb_populate_record(NULL::alumnos, to_jsonb(a) || jsonb_build_object(
                     'id', gen_random_uuid(), 'dni', (70000000 + n)::text, 'usuario_id', NULL, 'qr_token', NULL, 'qr_generado_en', NULL))).*
             FROM alumnos a CROSS JOIN generate_series(1, 199) AS n
            WHERE a.academia_id = $1::uuid AND a.id = $2::uuid
           RETURNING id),
         permisos AS (
           INSERT INTO permisos_sin_pago (id, academia_id, alumno_id, anio, mes, tope, usadas, concedido_por, concedido_en, actualizado_en)
           SELECT gen_random_uuid(), $1::uuid, id, 2027, 2, 4, 1, $3::uuid, TIMESTAMPTZ '2027-02-01 09:00-05', TIMESTAMPTZ '2027-02-01 09:00-05' FROM nuevos
           RETURNING id, alumno_id),
         asistidas AS (
           INSERT INTO asistencias (id, academia_id, alumno_id, nivel, hora_inicio, fecha, llegada_en, registrado_en, metodo, tipo, estado_llegada, registrado_por, clave_idempotencia)
           SELECT gen_random_uuid(), $1::uuid, alumno_id, 'BASICO', '18:00', DATE '2027-02-01', TIMESTAMPTZ '2027-02-01 18:00-05',
                  TIMESTAMPTZ '2027-02-01 18:00-05', 'QR', 'SIN_PAGO', 'PUNTUAL', $3::uuid, gen_random_uuid() FROM permisos
           RETURNING id, alumno_id)
         INSERT INTO asistencias_sin_pago (academia_id, asistencia_id, alumno_id, permiso_id)
         SELECT $1::uuid, s.id, s.alumno_id, p.id FROM asistidas s JOIN permisos p ON p.alumno_id = s.alumno_id`,
        [ana.academiaId, ana.alumnoId, usuario],
        { academiaId: ana.academiaId },
      );
      // Los 199 ya ocupan esa hora: sin ampliar el cupo, Beto recibiría `HORA_LLENA` (criterio 27).
      await ponerCupo(ana.academiaId, '18:00', 500);
      const beto = await alumno(esc, { nombres: 'Beto', apellidos: 'Zapata' });
      await permitir(beto);
      await asistir(ctx, esc, beto, LUN_1, '18:10');

      const justas = await lista();
      expect([justas.alumnos.length, justas.hayMas]).toEqual([200, false]);

      // Una más, la más nueva: no entra en las 200.
      await asistir(ctx, esc, ana, MIE_3);
      const conMas = await lista();

      expect([conMas.alumnos.length, conMas.hayMas]).toEqual([200, true]);
      expect(conMas.alumnos.map((a) => a.alumnoId)).not.toContain(ana.alumnoId);
      expect(conMas.alumnos.map((a) => a.alumnoId)).toContain(beto.alumnoId);
    });

    it('no envía ningún mensaje, ni al asistir ni al avisar', async () => {
      ctx.correo.mensajes.length = 0;
      const lunes = await asistir(ctx, esc, ana, LUN_1);

      exigirOk(await avisar(secretaria(), ana.alumnoId, [lunes.asistencia.id]), 'avisar');

      expect(ctx.correo.mensajes).toEqual([]);
    });
  });

  describe('criterio 32: «Ya avisé»', () => {
    let lunesId: string;
    let miercolesId: string;

    beforeEach(async () => {
      lunesId = (await asistir(ctx, esc, ana, LUN_1)).asistencia.id;
      miercolesId = (await asistir(ctx, esc, ana, MIE_3)).asistencia.id;
    });

    it.each(['secretaria', 'admin'] as const)(
      'el rol %s marca exactamente esas, con quién y cuándo, y audita una vez',
      async (rol) => {
        const cookies = ir(ctx, esc, VIE_5, '20:00');
        const antes = await auditorias(ana.academiaId);

        exigirOk(await avisar(cookies[rol], ana.alumnoId, [lunesId, miercolesId]), 'avisar');

        const actor = rol === 'admin' ? esc.e.adminA.id : esc.e.secretariaA.id;
        for (const fila of await sinPago(ana)) {
          expect(fila.avisado_por).toBe(actor);
          expect(fila.avisado_en).toEqual(ctx.reloj.ahora());
        }
        const nuevas = await auditoriasNuevas(ana.academiaId, antes);
        expect(nuevas).toMatchObject([{ actor_id: actor }]);
        expect(JSON.stringify(nuevas)).not.toContain(ana.dni);
      },
    );

    it('una que llegó mientras tanto sigue pendiente', async () => {
      const vistas = (await lista()).alumnos[0]?.asistencias.map((a) => a.id) as string[];
      const viernes = (await asistir(ctx, esc, ana, VIE_5)).asistencia.id;

      exigirOk(await avisar(secretaria(), ana.alumnoId, vistas), 'avisar lo visto');

      expect((await lista()).alumnos[0]?.asistencias.map((a) => a.id)).toEqual([viernes]);
      expect((await sinPago(ana)).find((f) => f.asistencia_id === viernes)?.avisado_en).toBeNull();
    });

    it('repetirlo responde 200 sin escribir ni auditar', async () => {
      exigirOk(await avisar(secretaria(), ana.alumnoId, [lunesId]), 'avisar');
      const [filas, registro] = [await sinPago(ana), await auditorias(ana.academiaId)];

      exigirOk(await avisar(secretaria(LUN_8), ana.alumnoId, [lunesId]), 'repetir');

      expect(await sinPago(ana)).toEqual(filas);
      expect(await auditoriasNuevas(ana.academiaId, registro)).toEqual([]);
    });

    it('repetir una ya avisada junto con otra nueva marca solo la nueva y conserva la primera', async () => {
      exigirOk(await avisar(secretaria(), ana.alumnoId, [lunesId]), 'avisar');
      const [lunes] = await sinPago(ana);
      const registro = await auditorias(ana.academiaId);

      exigirOk(await avisar(secretaria(LUN_8), ana.alumnoId, [lunesId, miercolesId]), 'avisar las dos');

      const [primera, segunda] = await sinPago(ana);
      expect(primera).toEqual(lunes);
      expect(segunda?.avisado_en).toEqual(ctx.reloj.ahora());
      expect(await auditoriasNuevas(ana.academiaId, registro)).toHaveLength(1);
    });

    it('dos avisos iguales a la vez: ambos 200, se marca una sola vez y se audita una sola vez', async () => {
      const cookie = secretaria();
      const antes = await auditorias(ana.academiaId);

      const respuestas = await Promise.all([
        avisar(cookie, ana.alumnoId, [lunesId, miercolesId]),
        avisar(cookie, ana.alumnoId, [lunesId, miercolesId]),
      ]);

      expect(respuestas.map((r) => r.status)).toEqual([200, 200]);
      expect(await avisadas(ana)).toEqual([true, true]);
      expect(await auditoriasNuevas(ana.academiaId, antes)).toHaveLength(1);
    });

    it('una ya descontada de un mes pagado sigue siendo una asistencia sin pago: 200', async () => {
      const cookies = await irConCaja(ctx, esc, VIE_5, '20:00');
      const pago = await pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc, { mes: FEBRERO }));
      expect(pago.status, pago.texto).toBe(201);

      exigirOk(await avisar(cookies.secretaria, ana.alumnoId, [lunesId]), 'avisar una descontada');
    });

    it.each(['de otro alumno', 'de la academia B', 'una asistencia NORMAL', 'un id que no existe'] as const)(
      'un id %s entre los pedidos es 404 y no marca ninguna',
      async (caso) => {
        let ajeno: string;
        if (caso === 'un id que no existe') {
          ajeno = idInexistente();
        } else if (caso === 'una asistencia NORMAL') {
          const conMensualidad = await alumno(esc, { pagados: [ENERO, FEBRERO] });
          const cookie = ir(ctx, esc, LUN_8, '18:05').secretaria;
          const normal = await marcar(ctx, 'QR', cookie, conMensualidad);
          expect(normal.status, normal.texto).toBe(201);
          ajeno = (await leerAsistencias(ana.academiaId)).find((f) => f.alumno_id === conMensualidad.alumnoId)
            ?.id as string;
        } else {
          const otro = await alumno(esc, { academia: caso === 'de la academia B' ? 'B' : 'A' });
          const cookies = ir(ctx, esc, LUN_1, '10:00');
          await darPermiso(
            ctx,
            caso === 'de la academia B' ? cookies.secretariaB : cookies.secretaria,
            otro.alumnoId,
            4,
          );
          ajeno = (await asistir(ctx, esc, otro, VIE_5)).asistencia.id;
        }
        const antes = await auditorias(ana.academiaId);

        const respuesta = await avisar(secretaria(), ana.alumnoId, [lunesId, ajeno]);

        expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([404, 'NO_ENCONTRADO']);
        expect(await avisadas(ana)).toEqual([false, false]);
        expect(await auditoriasNuevas(ana.academiaId, antes)).toEqual([]);
      },
    );

    it('la asistencia NORMAL del mismo alumno tampoco vale: 404', async () => {
      const cookies = await irConCaja(ctx, esc, VIE_5, '20:00');
      const pago = await pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc, { mes: FEBRERO }));
      expect(pago.status, pago.texto).toBe(201);
      const marcada = await marcar(ctx, 'QR', ir(ctx, esc, LUN_8, '18:05').secretaria, ana);
      expect(marcada.status, marcada.texto).toBe(201);
      const normalId = (marcada.body?.['asistencia'] as { id: string }).id;

      const respuesta = await avisar(secretaria(LUN_8), ana.alumnoId, [lunesId, normalId]);

      expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([404, 'NO_ENCONTRADO']);
      expect(await avisadas(ana)).toEqual([false, false]);
    });

    it('un alumno de la dirección que no existe es 404', async () => {
      const respuesta = await avisar(secretaria(), idInexistente(), [lunesId]);

      expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([404, 'NO_ENCONTRADO']);
      expect(await avisadas(ana)).toEqual([false, false]);
    });

    it.each([
      ['sin asistenciaIds', {}],
      ['con un texto en vez de la lista', { asistenciaIds: 'x' }],
      ['con un campo de más', { asistenciaIds: [randomUUID()], academiaId: randomUUID() }],
    ])('un cuerpo %s es 400', async (_nombre, cuerpo) => {
      const respuesta = await ctx.http.post(rutaAviso(ana.alumnoId), cuerpo, { cookie: secretaria() });

      expect(respuesta.status, respuesta.texto).toBe(400);
      expect(await avisadas(ana)).toEqual([false, false]);
    });
  });
});
