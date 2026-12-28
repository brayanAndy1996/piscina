// spec: 035-asistencia-entrenadores (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import type { Objeto } from '../../utilidades/inscripciones';
import {
  alas,
  anular,
  anularCierre,
  crearClase,
  elDia,
  en,
  enLima,
  type Escenario035,
  filaDeAsistencia,
  insertar,
  leer,
  LUNES,
  LUNES_SIGUIENTE,
  manual,
  MARTES,
  prepararEscenario,
  resultado,
  SABADO,
  sembrarAlumno,
  sembrarCierre,
  sembrarRecuperacion,
  validas,
  vuelta,
} from './utilidades';
import {
  abrirCaja035,
  cifrasPorEntrenador,
  cuerpoDe,
  exigirCifrasCoherentes,
  exigirRutas035b,
  lectorDeCarnet,
  lineasDeR6,
  lineasMias,
  type MiAsistencia,
  type RegistroDeR6,
  type RespuestaR6,
  rutaMia,
  rutaR6,
  sembrarDictada,
  sembrarParticularDe016,
} from './utilidades-consultar';

// Criterio 26 (crítico, sobre el 18): en el mismo instante, los registros de R6 de cada día son los de la pantalla «Entrenadores» (criterio 21) y los de «Mi asistencia» (28); las particulares son las `realizadas` de R10 por
// entrenador. Una falta cubierta no sale; una anulada, tampoco. Solo cuentan las sesiones ya terminadas y no cerradas. Reasignar la clase no cambia lo pasado y un entrenador inactivo conserva su historia. Y el 18, h (DT-28):
// quien asistió a esa misma hora en otra sesión no tiene esa falta. Reloj fijo: nada depende del día en que corre.

interface SesionDelDia {
  clase: { horaInicio: string };
  titular: { apellidos: string };
  estado: string;
  asistencia: { tipo: string; entrenador: { apellidos: string } } | null;
}

/**
 * Lo que R6 debe tener de un día según la pantalla de recepción, cuando todas las sesiones terminaron y la tarea ya corrió: `apellidos hora resultado`. Sin marcar, programada, sin alumnos o cerrada no son registros;
 * una reemplazada son dos (la falta del titular y el reemplazo).
 */
function registrosSegunElDia(sesiones: readonly SesionDelDia[]): string[] {
  return sesiones
    .flatMap((s) => {
      const hora = s.clase.horaInicio;
      if (s.estado === 'FALTA') return [`${s.titular.apellidos} ${hora} FALTA`];
      if (s.estado === 'REEMPLAZADA')
        return [`${s.titular.apellidos} ${hora} FALTA`, `${s.asistencia?.entrenador.apellidos} ${hora} REEMPLAZO`];
      if (s.estado === 'REGISTRADA' || s.estado === 'SEGUIDA')
        return [`${s.asistencia?.entrenador.apellidos ?? s.titular.apellidos} ${hora} DICTADA`];
      return [];
    })
    .sort();
}

const cortas = (registros: readonly RegistroDeR6[]): string[] =>
  registros.map((r) => `${r.entrenador.apellidos} ${r.horaInicio} ${r.resultado}`).sort();

/** Lo que «Mi asistencia» debe decir de los registros de R6 de una persona. */
const comoMias = (registros: readonly RegistroDeR6[]): string[] =>
  lineasMias({
    registros: registros.map((r) => ({
      ...r,
      reemplazada: r.reemplazadoPor !== null,
    })),
  });

describe('R6 cuadra con la pantalla de recepción y con «Mi asistencia» (criterio 26)', () => {
  let ctx: AppCarnet;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(() => {
    exigirRutas035b(ctx.app);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const lector = () => lectorDeCarnet(ctx);

  /** R6 del administrador en ese instante; `consulta` por omisión, del 1 del mes a hoy. */
  async function r6(esc: Escenario035, instante: Date, consulta = ''): Promise<RespuestaR6> {
    const cuerpo = await cuerpoDe<RespuestaR6>(lector(), rutaR6(consulta), en(ctx, esc, instante).admin);
    exigirCifrasCoherentes(cuerpo);
    return cuerpo;
  }

  async function mias(esc: Escenario035, instante: Date, quien: 'e1' | 'e2', mes = '2027-03'): Promise<MiAsistencia> {
    const cookie = en(ctx, esc, instante)[quien];
    return cuerpoDe<MiAsistencia>(lector(), rutaMia(mes), cookie);
  }

  async function diaDe(esc: Escenario035, instante: Date, fecha: string): Promise<SesionDelDia[]> {
    const respuesta = await elDia(ctx, en(ctx, esc, instante).secretaria, `?fecha=${fecha}`);
    expect(respuesta.status, respuesta.texto).toBe(200);
    return (respuesta.body as Objeto)['sesiones'] as SesionDelDia[];
  }

  /**
   * Las tres lecturas en el mismo instante: el día de `fecha`, R6 de ese día y «Mi asistencia» de E1 y E2 (salvo `sinMias`), y la de cada uno igual que R6 filtrado por él
   * en el mes hasta hoy (registros y cifras). Devuelve el R6 del día.
   */
  async function exigirCuadre(
    esc: Escenario035,
    instante: Date,
    fecha: string,
    sinMias: readonly ('e1' | 'e2')[] = [],
  ): Promise<RespuestaR6> {
    const sesiones = await diaDe(esc, instante, fecha);
    const delDia = await r6(esc, instante, `?desde=${fecha}&hasta=${fecha}`);
    expect(cortas(delDia.registros), 'R6 es lo que muestra la pantalla de recepción').toEqual(
      registrosSegunElDia(sesiones),
    );
    for (const quien of ['e1', 'e2'] as const) {
      if (sinMias.includes(quien)) continue;
      const delMes = await r6(esc, instante, `?entrenadorId=${esc[quien].id}`);
      const suyas = await mias(esc, instante, quien);
      expect(lineasMias(suyas), `«Mi asistencia» de ${quien} es lo de R6`).toEqual(comoMias(delMes.registros));
      const { particulares, ...cifras } = delMes.totales;
      void particulares;
      expect(suyas.totales, `los totales de ${quien}`).toMatchObject(cifras);
    }
    return delDia;
  }

  it('el ejemplo del criterio 25: E1 llega tarde a c1, E2 lo cubre en c2 y E1 no vuelve; y las particulares son las realizadas de R10', async () => {
    const esc = await prepararEscenario(ctx);
    await abrirCaja035(esc);
    await sembrarParticularDe016(esc, esc.e2.id, LUNES, '08:00');
    await sembrarParticularDe016(esc, esc.e1.id, LUNES, '09:00', 'AUTORIZADA');
    await sembrarParticularDe016(esc, esc.e1.id, '2027-02-22', '09:00');
    await sembrarDictada(esc, esc.c1, '2027-02-22');
    // Un periodo en el que E2 solo tiene una particular: también debe salir en «Por entrenador».
    await sembrarParticularDe016(esc, esc.e2.id, '2027-02-23', '09:00');
    resultado(await leer(ctx, alas(ctx, esc, '17:15').secretaria, esc.qr.e1));
    resultado(
      await manual(ctx, alas(ctx, esc, '18:05').secretaria, {
        entrenadorId: esc.e2.id,
        claseId: esc.c2.id,
        reemplazo: true,
      }),
    );
    await vuelta(ctx, enLima(LUNES, '20:05'));
    const instante = enLima(LUNES, '20:10');

    const cuerpo = await exigirCuadre(esc, instante, LUNES);

    expect(lineasDeR6(cuerpo)).toEqual([
      'Flores 2027-03-08 18:00 REEMPLAZO 18:05 - MANUAL -',
      'Quispe 2027-03-08 17:00 DICTADA 17:15 TARDE QR -',
      'Quispe 2027-03-08 18:00 FALTA - - - Flores',
      'Quispe 2027-03-08 19:00 FALTA - - - -',
    ]);
    expect(cifrasPorEntrenador(cuerpo)).toEqual([
      'Flores dictadas=0 reemplazos=1 tardanzas=0 faltas=0 reemplazadas=0 particulares=1',
      'Quispe dictadas=1 reemplazos=0 tardanzas=1 faltas=2 reemplazadas=1 particulares=0',
    ]);
    const registroDeC2 = cuerpo.registros.find((r) => r.resultado === 'REEMPLAZO');
    expect(registroDeC2).toMatchObject({
      clase: { id: esc.c2.id, nivel: 'BASICO' },
      horaInicio: '18:00',
      horaFin: '19:00',
      entrenador: { nombres: 'Lucia', apellidos: 'Flores' },
    });
    expect((await mias(esc, instante, 'e1')).totales).toMatchObject({
      dictadas: 1,
      reemplazos: 0,
      tardanzas: 1,
      faltas: 2,
      faltasReemplazadas: 1,
    });

    // Las particulares: las `realizadas` de R10 por entrenador en el mismo periodo, sin las autorizadas ni las de fuera del rango.
    for (const rango of [
      'desde=2027-03-08&hasta=2027-03-08',
      'desde=2027-02-23&hasta=2027-02-23',
      'desde=2027-02-01&hasta=2027-03-08',
    ]) {
      const deR6 = await r6(esc, instante, `?${rango}`);
      const r10 = await ctx.http.get(`/api/reportes/clases-particulares?${rango}`, {
        cookie: en(ctx, esc, instante).admin,
      });
      expect(r10.status, r10.texto).toBe(200);
      const realizadas = (
        r10.body as unknown as { porEntrenador: { entrenador: { apellidos: string }; realizadas: number }[] }
      ).porEntrenador
        .filter((f) => f.realizadas > 0)
        .map((f) => `${f.entrenador.apellidos} ${f.realizadas}`)
        .sort();
      expect(
        deR6.porEntrenador
          .filter((f) => f.particulares > 0)
          .map((f) => `${f.entrenador.apellidos} ${f.particulares}`)
          .sort(),
        rango,
      ).toEqual(realizadas);
    }

    // El periodo: por omisión, del 1 del mes a hoy (febrero no entra); pidiéndolo, sí, y «Mi asistencia» lo muestra en su mes.
    expect((await r6(esc, instante)).registros.some((r) => r.fecha === '2027-02-22')).toBe(false);
    const conFebrero = await r6(esc, instante, '?desde=2027-02-01&hasta=2027-03-08');
    expect(lineasDeR6(conFebrero)).toContain('Quispe 2027-02-22 17:00 DICTADA 17:00 PUNTUAL QR -');
    expect(lineasMias(await mias(esc, instante, 'e1', '2027-02'))).toEqual([
      '2027-02-22 17:00 DICTADA 17:00 PUNTUAL -',
    ]);
  });

  it('lo que sigue en curso no cuenta: ni una marca, ni una seguida, ni un reemplazo hasta que la clase termina', async () => {
    const esc = await prepararEscenario(ctx);
    resultado(await leer(ctx, alas(ctx, esc, '18:05').secretaria, esc.qr.e1));
    await vuelta(ctx, enLima(LUNES, '18:10'));
    const soloFalta = ['Quispe 2027-03-08 17:00 FALTA - - - -'];

    for (const instante of [enLima(LUNES, '18:30'), new Date(enLima(LUNES, '19:00').getTime() - 1)]) {
      expect(lineasDeR6(await r6(esc, instante)), instante.toISOString()).toEqual(soloFalta);
      expect(lineasMias(await mias(esc, instante, 'e1'))).toEqual(['2027-03-08 17:00 FALTA - - -']);
    }
    // En el fin exacto la clase ya terminó, aunque la tarea no haya corrido.
    expect(lineasDeR6(await r6(esc, enLima(LUNES, '19:00')))).toEqual([
      ...soloFalta,
      'Quispe 2027-03-08 18:00 DICTADA 18:05 PUNTUAL QR -',
    ]);

    resultado(
      await manual(ctx, alas(ctx, esc, '19:10').secretaria, {
        entrenadorId: esc.e2.id,
        claseId: esc.c3.id,
        reemplazo: true,
      }),
    );
    expect(lineasDeR6(await r6(esc, enLima(LUNES, '19:30'))).filter((l) => l.includes(' 19:00 '))).toEqual([]);
    expect(lineasMias(await mias(esc, enLima(LUNES, '19:30'), 'e2'))).toEqual([]);

    await vuelta(ctx, enLima(LUNES, '20:05'));
    const cuerpo = await exigirCuadre(esc, enLima(LUNES, '20:10'), LUNES);
    expect(lineasDeR6(cuerpo)).toEqual([
      'Flores 2027-03-08 19:00 REEMPLAZO 19:10 - MANUAL -',
      ...soloFalta,
      'Quispe 2027-03-08 18:00 DICTADA 18:05 PUNTUAL QR -',
      'Quispe 2027-03-08 19:00 FALTA - - - Flores',
    ]);
  });

  it('una anulada no sale: queda la falta, y las demás ya guardadas no cambian', async () => {
    const esc = await prepararEscenario(ctx);
    resultado(await leer(ctx, alas(ctx, esc, '16:55').secretaria, esc.qr.e1));
    await vuelta(ctx, enLima(LUNES, '20:05'));
    const antes = await exigirCuadre(esc, enLima(LUNES, '20:06'), LUNES);
    expect(antes.totales).toMatchObject({ dictadas: 3, faltas: 0 });
    const c2 = (await validas(esc.A.id)).find((f) => f.clase_id === esc.c2.id);

    const anulacion = await anular(ctx, alas(ctx, esc, '20:10').secretaria, c2?.id as string);
    expect(anulacion.status, anulacion.texto).toBe(200);
    const cuerpo = await exigirCuadre(esc, enLima(LUNES, '20:11'), LUNES);

    expect(lineasDeR6(cuerpo)).toEqual([
      'Quispe 2027-03-08 17:00 DICTADA 16:55 PUNTUAL QR -',
      'Quispe 2027-03-08 18:00 FALTA - - - -',
      'Quispe 2027-03-08 19:00 DICTADA 16:55 PUNTUAL QR -',
    ]);
  });

  it('una falta cubierta por una asistencia del titular no sale; al anularla vuelve a contar', async () => {
    const esc = await prepararEscenario(ctx, { horas: ['17:00'] });
    // Terminada y sin marcar, antes de que corra la tarea: todavía no es un registro.
    expect((await r6(esc, enLima(LUNES, '18:02'))).registros).toEqual([]);
    await vuelta(ctx, enLima(LUNES, '18:05'));
    const conFalta = await exigirCuadre(esc, enLima(LUNES, '18:06'), LUNES);
    expect(lineasDeR6(conFalta)).toEqual(['Quispe 2027-03-08 17:00 FALTA - - - -']);

    const registrada = resultado(
      await manual(ctx, alas(ctx, esc, '09:00', MARTES).secretaria, {
        entrenadorId: esc.e1.id,
        claseId: esc.c1.id,
        fecha: LUNES,
        horaLlegada: '17:20',
      }),
    );
    const cubierta = await exigirCuadre(esc, enLima(MARTES, '09:05'), LUNES);
    expect(lineasDeR6(cubierta)).toEqual(['Quispe 2027-03-08 17:00 DICTADA 17:20 TARDE MANUAL -']);
    expect(cubierta.totales).toMatchObject({ dictadas: 1, tardanzas: 1, faltas: 0 });

    const anulacion = await anular(ctx, alas(ctx, esc, '09:10', MARTES).secretaria, registrada.asistencia.id);
    expect(anulacion.status, anulacion.texto).toBe(200);
    const despues = await exigirCuadre(esc, enLima(MARTES, '09:15'), LUNES);
    expect(lineasDeR6(despues)).toEqual(['Quispe 2027-03-08 17:00 FALTA - - - -']);
    expect(despues.totales).toMatchObject({ dictadas: 0, tardanzas: 0, faltas: 1 });
  });

  it('con un reemplazo válido la falta cuenta como reemplazada; anulado el reemplazo, deja de estarlo', async () => {
    const esc = await prepararEscenario(ctx, { horas: ['17:00'] });
    const reemplazo = resultado(
      await manual(ctx, alas(ctx, esc, '17:15').secretaria, {
        entrenadorId: esc.e2.id,
        claseId: esc.c1.id,
        reemplazo: true,
      }),
    );
    await vuelta(ctx, enLima(LUNES, '18:05'));
    const con = await exigirCuadre(esc, enLima(LUNES, '18:06'), LUNES);
    expect(lineasDeR6(con)).toEqual([
      'Flores 2027-03-08 17:00 REEMPLAZO 17:15 - MANUAL -',
      'Quispe 2027-03-08 17:00 FALTA - - - Flores',
    ]);
    expect(con.totales).toMatchObject({ reemplazos: 1, faltas: 1, faltasReemplazadas: 1 });

    const anulacion = await anular(ctx, alas(ctx, esc, '18:10').secretaria, reemplazo.asistencia.id);
    expect(anulacion.status, anulacion.texto).toBe(200);
    const sin = await exigirCuadre(esc, enLima(LUNES, '18:11'), LUNES);

    expect(lineasDeR6(sin)).toEqual(['Quispe 2027-03-08 17:00 FALTA - - - -']);
    expect(cifrasPorEntrenador(sin)).toEqual([
      'Quispe dictadas=0 reemplazos=0 tardanzas=0 faltas=1 reemplazadas=0 particulares=0',
    ]);
  });

  it('una sesión cerrada no cuenta como dictada ni como falta, y al anular el cierre vuelve a contar', async () => {
    const esc = await prepararEscenario(ctx);
    resultado(await leer(ctx, alas(ctx, esc, '16:55').secretaria, esc.qr.e1));
    await vuelta(ctx, enLima(LUNES, '20:05'));
    // La semana siguiente no viene: tres faltas.
    await vuelta(ctx, enLima(LUNES_SIGUIENTE, '20:05'));
    const cierreDeC2 = await sembrarCierre(esc, LUNES, { desde: '18:00', hasta: '19:00' });
    const cierreDelLunes = await sembrarCierre(esc, LUNES_SIGUIENTE);
    const instante = enLima(LUNES_SIGUIENTE, '21:00');

    const conCierre = await exigirCuadre(esc, instante, LUNES);
    expect(cortas(conCierre.registros)).toEqual(['Quispe 17:00 DICTADA', 'Quispe 19:00 DICTADA']);
    expect((await exigirCuadre(esc, instante, LUNES_SIGUIENTE)).registros).toEqual([]);
    expect((await r6(esc, instante)).totales).toMatchObject({ dictadas: 2, faltas: 0 });

    await anularCierre(esc, cierreDeC2);
    await anularCierre(esc, cierreDelLunes);

    expect((await exigirCuadre(esc, instante, LUNES)).totales).toMatchObject({ dictadas: 3 });
    expect((await exigirCuadre(esc, instante, LUNES_SIGUIENTE)).totales).toMatchObject({ faltas: 3 });
    expect((await r6(esc, instante)).totales).toMatchObject({ dictadas: 3, faltas: 3 });
  });

  it('la recuperación de un cierre es una sesión más, con su fecha y sus horas', async () => {
    const esc = await prepararEscenario(ctx, { horas: ['18:00'] });
    const cierre = await sembrarCierre(esc, LUNES, { desde: '18:00', hasta: '19:00' });
    await sembrarRecuperacion(esc, cierre, esc.clases['18:00']!, SABADO, '10:00');
    await vuelta(ctx, enLima(SABADO, '11:05'));
    const instante = enLima(SABADO, '12:00');

    const cuerpo = await exigirCuadre(esc, instante, SABADO);

    expect(lineasDeR6(cuerpo)).toEqual(['Quispe 2027-03-13 10:00 FALTA - - - -']);
    expect(cuerpo.registros[0]).toMatchObject({ horaFin: '11:00', clase: { id: esc.clases['18:00']!.id } });
    expect((await exigirCuadre(esc, instante, LUNES)).registros).toEqual([]);
  });

  it('reasignar o desactivar la clase y desactivar al entrenador no cambian lo pasado', async () => {
    const esc = await prepararEscenario(ctx);
    resultado(await leer(ctx, alas(ctx, esc, '18:05').secretaria, esc.qr.e1));
    await vuelta(ctx, enLima(LUNES, '20:05'));
    const instante = enLima(MARTES, '10:00');
    const esperado = [
      'Quispe 2027-03-08 17:00 FALTA - - - -',
      'Quispe 2027-03-08 18:00 DICTADA 18:05 PUNTUAL QR -',
      'Quispe 2027-03-08 19:00 DICTADA 18:05 PUNTUAL QR -',
    ];
    expect(lineasDeR6(await exigirCuadre(esc, instante, LUNES))).toEqual(esperado);

    await ejecutarComo(
      'propietario',
      `UPDATE clases SET entrenador_id = $2::uuid, activo = id <> $3::uuid, actualizado_en = $4::timestamptz WHERE academia_id = $1::uuid`,
      [esc.A.id, esc.e2.id, esc.c3.id, enLima(LUNES, '21:00')],
      { academiaId: esc.A.id },
    );
    await ejecutarComo(
      'propietario',
      `UPDATE usuarios SET estado = 'INACTIVO' WHERE academia_id = $1::uuid AND id = $2::uuid`,
      [esc.A.id, esc.e1.id],
      { academiaId: esc.A.id },
    );

    // E1 ya no puede entrar: su «Mi asistencia» no se compara; la de E2, que ahora tiene las clases, está vacía.
    const despues = await exigirCuadre(esc, instante, LUNES, ['e1']);
    expect(lineasDeR6(despues)).toEqual(esperado);
    expect(despues.registros.map((r) => r.clase.id).sort()).toEqual([esc.c1.id, esc.c2.id, esc.c3.id].sort());
    expect(lineasDeR6(await r6(esc, instante, `?entrenadorId=${esc.e1.id}`))).toEqual(esperado);
    expect((await mias(esc, instante, 'e2')).registros).toEqual([]);
  });

  it('18, h: quien asistió a esa misma hora en otra sesión no tiene la falta; anulada esa asistencia, vuelve', async () => {
    const esc = await prepararEscenario(ctx, { horas: ['17:00'] });
    const otra = await crearClase(esc.A.id, esc.e2.id, '17:00', { nivel: 'AVANZADO' });
    await sembrarAlumno(esc, [otra.id]);
    await vuelta(ctx, enLima(LUNES, '18:05'));
    // E1 estaba dando la clase de E2: queda anotado como su reemplazo.
    await insertar(
      'propietario',
      'asistencias_entrenador',
      esc.A.id,
      filaDeAsistencia(esc, otra, {
        entrenador_id: esc.e1.id,
        tipo: 'REEMPLAZO',
        estado_llegada: undefined,
        metodo: 'MANUAL',
        motivo: 'Cubrió la otra clase',
      }),
    );
    const instante = enLima(LUNES, '18:10');

    const cuerpo = await exigirCuadre(esc, instante, LUNES);

    expect(lineasDeR6(cuerpo)).toEqual([
      'Flores 2027-03-08 17:00 FALTA - - - Quispe',
      'Quispe 2027-03-08 17:00 REEMPLAZO 16:55 - MANUAL -',
    ]);
    expect(cuerpo.totales).toMatchObject({ faltas: 1, reemplazos: 1, faltasReemplazadas: 1 });

    const reemplazo = (await validas(esc.A.id)).find((f) => f.clase_id === otra.id);
    const anulacion = await anular(ctx, alas(ctx, esc, '18:15').secretaria, reemplazo?.id as string);
    expect(anulacion.status, anulacion.texto).toBe(200);
    const despues = await exigirCuadre(esc, enLima(LUNES, '18:16'), LUNES);

    expect(lineasDeR6(despues)).toEqual([
      'Flores 2027-03-08 17:00 FALTA - - - -',
      'Quispe 2027-03-08 17:00 FALTA - - - -',
    ]);
  });
});
