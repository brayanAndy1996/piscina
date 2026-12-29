import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { miPanelSchema } from '@aquagestion/contratos';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  anularHabilitacionApi,
  habilitacionDe,
  sembrarHabilitacion,
  rutaRecuperablesDe,
} from '../../utilidades/escenario-recuperables';
import { agendarApi, cuerpoAgendar } from '../../utilidades/escenario-agenda';
import type { Objeto } from '../../utilidades/inscripciones';
import {
  AHORA,
  alumnoDeMarzo,
  cambiarExtras,
  cookieDelAlumno,
  enLima,
  type Escenario045,
  MAR23,
  pedir,
  sesiones,
  verExtras,
} from '../clases-extra/utilidades';
import {
  AHORA_ABRIL,
  alumnoConMarzoCerrado,
  cerrarMarzo,
  cuerpo200,
  pasar,
  prepararEscenarioDe045b,
  RUTA_POR_COMPLETAR,
  RUTA_POR_PROGRAMAR,
} from './utilidades';

// Spec 045b, criterios 25 a 32 (pruebas no protegidas): lo que las protegidas no cubren de las dos lecturas y del pase. El orden (de más a menos, y los empates por apellidos y nombres), el tope de 200 con `hayMas`, los
// `INACTIVO`, los casos que no entran en «Del mes pasado», que la cuenta de la lista, de la ficha y del panel sea la misma, que `GET /api/mi-panel` no cambie y que un pase guardado con una fecha límite más lejana la
// conserve. El reloj es fijo: ninguna depende del día en que se ejecuta.

interface Lista {
  alumnos: Objeto[];
  hayMas: boolean;
}

describe('las listas de «Clases por completar» y el aviso del alumno (criterios 31 y 32)', () => {
  let ctx: AppCarnet;
  let esc: Escenario045;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe045b(ctx, { rutasDeAvisos: true });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  /** Los DNI inventados de los alumnos sembrados en lote, desde este número, sin repetirse entre lotes. */
  let siguienteDni = 40_000_000;

  async function listas(instante = AHORA): Promise<{ esteMes: Lista; mesPasado: Lista }> {
    const cookie = sesiones(ctx, esc, instante).secretaria;
    const cuerpo = cuerpo200(await ctx.http.get(RUTA_POR_COMPLETAR, { cookie }));
    return { esteMes: cuerpo['esteMes'] as Lista, mesPasado: cuerpo['mesPasado'] as Lista };
  }
  const ids = (lista: Lista): unknown[] => lista.alumnos.map((fila) => fila['alumnoId']);

  const sql = (texto: string, valores: unknown[] = []) =>
    ejecutarComo('propietario', texto, [A(), ...valores], { academiaId: A() });

  const desactivar = (alumnoId: string) =>
    sql(`UPDATE alumnos SET estado = 'INACTIVO'::estado_alumno WHERE academia_id = $1::uuid AND id = $2::uuid`, [
      alumnoId,
    ]);

  /**
   * `cantidad` alumnos con una matrícula de marzo sin horario (F = le quedan) y 12 clases, con `usadas` = `g % modulo`, sembrados en tres sentencias. Con `finalizada`, la matrícula queda `FINALIZADA`.
   */
  async function sembrarMuchos(cantidad: number, opciones: { modulo?: number; finalizada?: boolean } = {}) {
    const marca = randomUUID().slice(0, 8);
    const desde = siguienteDni;
    siguienteDni += cantidad;
    await sql(
      `WITH a AS (
         INSERT INTO alumnos (id, academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, nivel, estado, creado_en, actualizado_en)
         SELECT gen_random_uuid(), $1::uuid, ($2::int + g)::text, 'Alumno', 'Lista ' || lpad(g::text, 4, '0') || ' ' || $3::text, '2000-01-01'::date, '987654321',
                'BASICO'::nivel_natacion, 'ALUMNO_ACTIVO'::estado_alumno, now(), now()
           FROM generate_series(1, $4::int) AS g
         RETURNING id, apellidos
       ), c AS (
         INSERT INTO cobros (id, academia_id, alumno_id, plan_id, anio, mes, meses, precio_plan, monto_calculado, creado_en, actualizado_en)
         SELECT gen_random_uuid(), $1::uuid, a.id, $5::uuid, 2027, 3, 1, 120, 120, now(), now() FROM a
         RETURNING id, alumno_id
       )
       INSERT INTO matriculas (id, academia_id, alumno_id, plan_id, cobro_id, anio, mes, fecha_inicio, fecha_fin, clases_totales, clases_usadas, estado, reserva_vence_en,
                               creado_en, actualizado_en)
       SELECT gen_random_uuid(), $1::uuid, c.alumno_id, $5::uuid, c.id, 2027, 3, '2027-03-01'::date, '2027-03-31'::date, 12,
              (substring(a.apellidos FROM 7 FOR 4)::int % $6::int)::smallint, 'VIGENTE'::estado_matricula, NULL, '2027-02-25T15:00:00Z'::timestamptz, now()
         FROM c JOIN a ON a.id = c.alumno_id`,
      [desde, marca, cantidad, esc.e.plan.id, opciones.modulo ?? 1],
    );
    if (opciones.finalizada) {
      await sql(
        `UPDATE matriculas SET estado = 'FINALIZADA'::estado_matricula WHERE academia_id = $1::uuid AND alumno_id IN
           (SELECT id FROM alumnos WHERE academia_id = $1::uuid AND apellidos LIKE '%' || $2::text)`,
        [marca],
      );
    }
  }

  it('«Este mes» va de más a menos clases por programar y, si empatan, por apellidos', async () => {
    const tres = await alumnoDeMarzo(esc, { usadas: 4, apellidos: 'Zapata' });
    const cinco = await alumnoDeMarzo(esc, { usadas: 2, apellidos: 'Yupanqui' });
    const tresB = await alumnoDeMarzo(esc, { usadas: 4, apellidos: 'Alva' });
    const uno = await alumnoDeMarzo(esc, { usadas: 6, apellidos: 'Bravo' });
    await alumnoDeMarzo(esc, { usadas: 12 });

    const { esteMes } = await listas();

    expect(ids(esteMes)).toEqual([cinco.alumnoId, tresB.alumnoId, tres.alumnoId, uno.alumnoId]);
    expect(esteMes.alumnos.map((fila) => fila['porAsignar'])).toEqual([5, 3, 3, 1]);
  });

  it('«Del mes pasado» va de más a menos clases sin usar y, si empatan, por apellidos', async () => {
    const poco = await alumnoConMarzoCerrado(esc, { usadas: 11, apellidos: 'Alva' });
    const muchoZ = await alumnoConMarzoCerrado(esc, { usadas: 4, apellidos: 'Zapata' });
    const muchoB = await alumnoConMarzoCerrado(esc, { usadas: 4, apellidos: 'Bravo' });

    const { mesPasado } = await listas(AHORA_ABRIL);

    expect(ids(mesPasado)).toEqual([muchoB.alumnoId, muchoZ.alumnoId, poco.alumnoId]);
    expect(mesPasado.alumnos.map((fila) => fila['noUsadas'])).toEqual([8, 8, 1]);
  });

  it('«Este mes»: con 200, hayMas es false; con uno más, los 200 de más clases y hayMas; los INACTIVO no cuentan', async () => {
    await sembrarMuchos(200, { modulo: 5 });

    const enElTope = (await listas()).esteMes;
    const otro = await alumnoDeMarzo(esc, { usadas: 0, apellidos: 'Inactivo' });
    await desactivar(otro.alumnoId);
    const conUnInactivo = (await listas()).esteMes;
    await sembrarMuchos(1, { modulo: 12 });
    const pasado = (await listas()).esteMes;

    expect([enElTope.alumnos.length, enElTope.hayMas]).toEqual([200, false]);
    expect([conUnInactivo.alumnos.length, conUnInactivo.hayMas]).toEqual([200, false]);
    expect([pasado.alumnos.length, pasado.hayMas]).toEqual([200, true]);
    const faltan = pasado.alumnos.map((fila) => fila['porAsignar'] as number);
    expect(faltan).toEqual([...faltan].sort((a, b) => b - a));
    // El de menos (12 − 11 = 1 por programar) es el que queda fuera.
    expect(Math.min(...faltan)).toBeGreaterThan(1);
  });

  it('«Del mes pasado»: con 201, los 200 de más clases sin usar y hayMas', async () => {
    await sembrarMuchos(200, { modulo: 6, finalizada: true });
    const enElTope = (await listas(AHORA_ABRIL)).mesPasado;
    await sembrarMuchos(1, { modulo: 12, finalizada: true });
    const pasado = (await listas(AHORA_ABRIL)).mesPasado;

    expect([enElTope.alumnos.length, enElTope.hayMas]).toEqual([200, false]);
    expect([pasado.alumnos.length, pasado.hayMas]).toEqual([200, true]);
    const sinUsar = pasado.alumnos.map((fila) => fila['noUsadas'] as number);
    expect(sinUsar).toEqual([...sinUsar].sort((a, b) => b - a));
    expect(Math.min(...sinUsar)).toBeGreaterThan(1);
  });

  it('un INACTIVO no sale en ninguna de las dos listas, y su aviso es 0', async () => {
    const enMarzo = await alumnoDeMarzo(esc, { usadas: 4 });
    const cerrado = await alumnoConMarzoCerrado(esc);
    await desactivar(enMarzo.alumnoId);
    await desactivar(cerrado.alumnoId);

    const deMarzo = await listas();
    const deAbril = await listas(AHORA_ABRIL);
    ctx.reloj.fijar(AHORA);
    const aviso = await ctx.http.get(RUTA_POR_PROGRAMAR, { cookie: cookieDelAlumno(enMarzo, AHORA) });

    expect(ids(deMarzo.esteMes)).toEqual([]);
    expect(ids(deAbril.mesPasado)).toEqual([]);
    expect(cuerpo200(aviso)).toEqual({ hoy: '2027-03-22', hasta: '2027-03-31', porProgramar: 0 });
  });

  it('«Del mes pasado» no muestra el mes sin cerrar, todas usadas ni el M−2; sí cuando el pase se anula, y no el que venció sin usarse', async () => {
    const sinCerrar = await alumnoDeMarzo(esc, { usadas: 4 });
    const todasUsadas = await alumnoConMarzoCerrado(esc, { usadas: 12 });
    const conPase = await alumnoConMarzoCerrado(esc, { usadas: 9 });
    const c = sesiones(ctx, esc, AHORA_ABRIL);
    const pase = habilitacionDe(await pasar(ctx, c.secretaria, conPase.alumnoId), 201);

    const conElPase = (await listas(AHORA_ABRIL)).mesPasado;
    // Venció el 30/04 sin usarse: sigue siendo el pase de ese mes.
    const vencido = (await listas(enLima('2027-04-30', '23:59:59.999'))).mesPasado;
    const cookie = sesiones(ctx, esc, AHORA_ABRIL).secretaria;
    expect((await anularHabilitacionApi(ctx, cookie, pase.id)).status).toBe(200);
    const anulado = (await listas(AHORA_ABRIL)).mesPasado;
    // En mayo, marzo ya es M−2.
    const enMayo = (await listas(enLima('2027-05-01', '10:00'))).mesPasado;

    expect(ids(conElPase)).toEqual([]);
    expect(ids(vencido)).toEqual([]);
    expect(ids(anulado)).toEqual([conPase.alumnoId]);
    expect(ids(enMayo)).toEqual([]);
    expect([sinCerrar.alumnoId, todasUsadas.alumnoId].some((id) => ids(anulado).includes(id))).toBe(false);
    await cerrarMarzo(sinCerrar);
    expect(ids((await listas(AHORA_ABRIL)).mesPasado)).toContain(sinCerrar.alumnoId);
  });

  it('la lista, la ficha y el aviso dicen lo mismo, antes y después de asignar extras', async () => {
    const a = await alumnoDeMarzo(esc, { usadas: 4 });
    const cuentas = async () => {
      const lista = (await listas()).esteMes.alumnos.find((fila) => fila['alumnoId'] === a.alumnoId);
      const cookie = sesiones(ctx, esc, AHORA).secretaria;
      const ficha = cuerpo200(await verExtras(ctx, cookie, a.alumnoId))['mes'] as Objeto;
      const aviso = cuerpo200(await ctx.http.get(RUTA_POR_PROGRAMAR, { cookie: cookieDelAlumno(a, AHORA) }));
      return {
        lista: lista === undefined ? 0 : lista['porAsignar'],
        extras: lista?.['extras'],
        ficha: ficha['porAsignar'],
        aviso: aviso['porProgramar'],
      };
    };

    const antes = await cuentas();
    const cookie = sesiones(ctx, esc, AHORA).secretaria;
    const respuesta = await cambiarExtras(ctx, cookie, a.alumnoId, { asignar: [pedir(esc.jueves18.id, '2027-03-25')] });
    const conUna = await cuentas();
    await cambiarExtras(ctx, cookie, a.alumnoId, {
      asignar: [pedir(esc.martes19.id, MAR23), pedir(esc.sabado18.id, '2027-03-27')],
    });
    const completo = await cuentas();

    expect(respuesta.status, respuesta.texto).toBe(201);
    expect(antes).toEqual({ lista: 3, extras: 0, ficha: 3, aviso: 3 });
    expect(conUna).toEqual({ lista: 2, extras: 1, ficha: 2, aviso: 2 });
    expect(completo).toEqual({ lista: 0, extras: undefined, ficha: 0, aviso: 0 });
  });

  it('GET /api/mi-panel no cambia: las mismas claves, sin las del aviso', async () => {
    const a = await alumnoDeMarzo(esc, { usadas: 4 });
    ctx.reloj.fijar(AHORA);

    const cuerpo = cuerpo200(await ctx.http.get('/api/mi-panel', { cookie: cookieDelAlumno(a, AHORA) }));

    expect(miPanelSchema.safeParse(cuerpo).success).toBe(true);
    expect(JSON.stringify(cuerpo)).not.toMatch(/porProgramar|porAsignar/);
  });

  it('un pase guardado con una fecha límite más lejana (la de antes) la conserva: se ve, se agenda en mayo y se repite igual', async () => {
    const a = await alumnoConMarzoCerrado(esc, { usadas: 9 });
    const clave = randomUUID();
    await sembrarHabilitacion(esc, {
      alumnoId: a.alumnoId,
      matriculaOrigenId: a.matriculaId,
      cantidad: 2,
      fechaLimite: '2027-05-31',
      autorizadoEn: enLima('2027-04-01', '09:00'),
      claveIdempotencia: clave,
      motivo: 'Pase de antes',
    });
    const c = sesiones(ctx, esc, AHORA_ABRIL);

    const ficha = cuerpo200(await ctx.http.get(rutaRecuperablesDe(a.alumnoId), { cookie: c.secretaria }));
    const [habilitacion] = ficha['claseRecuperables'] as Objeto[];
    const reintento = await pasar(ctx, c.secretaria, a.alumnoId, {
      claveIdempotencia: clave,
      cantidad: 2,
      fechaLimite: '2027-05-31',
      motivo: 'Pase de antes',
    });
    // El lunes 03/05 a las 18:00, pasado el fin de abril.
    const agendada = await agendarApi(
      ctx,
      c.secretaria,
      habilitacion?.['id'] as string,
      cuerpoAgendar(esc.e.lunes.id, '2027-05-03'),
    );

    expect(habilitacion).toMatchObject({ fechaLimite: '2027-05-31', estadoVisible: 'VIGENTE', disponibles: 2 });
    expect(habilitacionDe(reintento, 200).fechaLimite).toBe('2027-05-31');
    expect(agendada.status, agendada.texto).toBe(201);
    expect((await listas(AHORA_ABRIL)).mesPasado.alumnos).toEqual([]);
  });
});
