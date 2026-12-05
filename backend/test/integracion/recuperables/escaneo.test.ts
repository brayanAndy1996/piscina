// spec: 018-clases-recuperables (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  asistenciasDe,
  CLAVES_DEL_RECHAZO,
  CLAVES_DEL_RESULTADO,
  clasesUsadasDe,
  codigoDeRespuesta,
  en,
  enLima,
  type EscenarioDeAsistencia,
  marcar,
  marcarManual,
  type Via,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  CLAVES_DE_RECUPERABLES_DEL_ESCANEO,
  crearAlumnoDeDiciembreConOrigen,
  crearAlumnoSoloConOrigen,
  leerHabilitacionPorId,
  OCTUBRE,
  prepararEscenarioDe018a,
  sembrarHabilitacion,
  sembrarMatriculaDeOrigen,
} from '../../utilidades/escenario-recuperables';
import type { Objeto, RespuestaApi } from '../../utilidades/inscripciones';

// Criterio 12 (prueba obligatoria, HU-35: «Recuperables: 2, vencen el 15/11»): `resultadoAsistenciaSchema` y `rechazoAsistenciaSchema` suman la clave opcional `recuperables` (`{ disponibles, vencenEl }`), que solo aparece si el alumno tiene al menos una habilitación con estado visible `VIGENTE` y disponibles mayores que 0: la suma de sus disponibles y la fecha límite más próxima entre ellas. Sin habilitaciones, las respuestas de la 009 y la 017 no cambian de claves (DT-10). Se lee en la misma transacción del marcado, después de «ahora»; no cambia ningún código ni el orden de las validaciones. Los 404 no la llevan. Criterio 3: el escaneo solo
// muestra las habilitaciones del alumno escaneado. Criterio 18: habilitar no cambia nada de la matrícula ni de la asistencia.
// Lecturas estrictas elegidas: (1) el reloj va en el lunes 14/12/2026 a las 18:05 de Lima (la clase de los lunes de las 18:00, 5 minutos después de empezar: `PUNTUAL` con los 10 minutos de tolerancia) y el alumno tiene la matrícula de diciembre `VIGENTE` y la de noviembre `FINALIZADA` con 4 no usadas (el origen de sus habilitaciones); (2) `recuperables` va en el cuerpo (201) y en `detalles` (409), con `disponibles` entero y `vencenEl` `AAAA-MM-DD`; (3) con el mismo código en el mismo caso con y sin habilitaciones se prueba que el orden de las validaciones no cambia; (4) los casos de rechazo son los de la 009 que un alumno con recuperables puede tener:
// `ASISTENCIA_YA_REGISTRADA`, `FUERA_DE_HORARIO`, `MENSUALIDAD_NO_VIGENTE` y `SIN_CLASES_RESTANTES`; (5) un reintento con la misma clave (200, `repetida`) no se prueba: la spec no fija si repite la clave; (6) la fecha límite de hoy todavía cuenta (el estado visible es `VIGENTE` hasta el fin del día de Lima).

const LUNES_14 = enLima('2026-12-14', '18:05');
const FUERA_DE_HORA = enLima('2026-12-14', '16:00');
const CLAVES_CON_RECUPERABLES_DEL_RESULTADO = [...CLAVES_DEL_RESULTADO, 'recuperables'].sort();
const CLAVES_CON_RECUPERABLES_DEL_RECHAZO = [...CLAVES_DEL_RECHAZO, 'recuperables'].sort();

describe('«Recuperables: N, vencen el …» al escanear (criterio 12)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe018a(ctx);
    ctx.reloj.fijar(LUNES_14);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const secretaria = (instante = LUNES_14) => en(ctx, esc, instante).secretaria;
  const cuerpoDe = (respuesta: Pick<RespuestaApi, 'body'>): Objeto => respuesta.body ?? {};
  const detallesDeRechazo = (respuesta: Pick<RespuestaApi, 'body'>): Objeto =>
    (cuerpoDe(respuesta)['detalles'] ?? {}) as Objeto;

  describe.each<Via>(['QR', 'MANUAL'])('por la vía %s', (via) => {
    it('el resultado trae recuperables { disponibles, vencenEl } con una habilitación VIGENTE, y el resto de las claves de hoy', async () => {
      const alumno = await crearAlumnoDeDiciembreConOrigen(ctx, esc);
      await sembrarHabilitacion(esc, {
        alumnoId: alumno.alumnoId,
        matriculaOrigenId: alumno.origenId,
        cantidad: 2,
        fechaLimite: '2026-12-20',
      });

      const respuesta = await marcar(ctx, via, secretaria(), alumno);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      expect(Object.keys(cuerpoDe(respuesta)).sort()).toEqual(CLAVES_CON_RECUPERABLES_DEL_RESULTADO);
      const recuperables = cuerpoDe(respuesta)['recuperables'] as Objeto;
      expect(Object.keys(recuperables).sort()).toEqual(CLAVES_DE_RECUPERABLES_DEL_ESCANEO);
      expect(recuperables).toEqual({ disponibles: 2, vencenEl: '2026-12-20' });
      expect(cuerpoDe(respuesta)['clases']).toEqual({ usadas: 1, totales: 12, restantes: 11 });
    });

    it('sin habilitaciones, el resultado tiene exactamente las claves de hoy (sin recuperables)', async () => {
      const alumno = await crearAlumnoDeDiciembreConOrigen(ctx, esc);

      const respuesta = await marcar(ctx, via, secretaria(), alumno);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      expect(Object.keys(cuerpoDe(respuesta)).sort()).toEqual([...CLAVES_DEL_RESULTADO].sort());
      expect(respuesta.texto).not.toContain('recuperables');
    });
  });

  it('suma los disponibles de todas las habilitaciones VIGENTE y muestra la fecha límite más próxima entre ellas (la de M−1 y una de M−2 todavía vigente)', async () => {
    const alumno = await crearAlumnoDeDiciembreConOrigen(ctx, esc);
    const octubre = await sembrarMatriculaDeOrigen(esc, { alumnoId: alumno.alumnoId, mes: OCTUBRE });
    await sembrarHabilitacion(esc, {
      alumnoId: alumno.alumnoId,
      matriculaOrigenId: alumno.origenId,
      cantidad: 2,
      fechaLimite: '2026-12-20',
    });
    await sembrarHabilitacion(esc, {
      alumnoId: alumno.alumnoId,
      matriculaOrigenId: octubre,
      cantidad: 3,
      usadas: 1,
      fechaLimite: '2026-12-18',
    });

    const respuesta = await marcar(ctx, 'QR', secretaria(), alumno);

    expect(cuerpoDe(respuesta)['recuperables']).toEqual({ disponibles: 4, vencenEl: '2026-12-18' });
  });

  it('solo cuentan las VIGENTE con disponibles: ni la ANULADA, ni la VENCIDA (ayer), ni la AGOTADA aunque su fecha sea más próxima; la fecha límite de hoy sí cuenta', async () => {
    const alumno = await crearAlumnoDeDiciembreConOrigen(ctx, esc);
    const octubre = await sembrarMatriculaDeOrigen(esc, { alumnoId: alumno.alumnoId, mes: OCTUBRE });
    const septiembre = await sembrarMatriculaDeOrigen(esc, { alumnoId: alumno.alumnoId, mes: { anio: 2026, mes: 9 } });
    await sembrarHabilitacion(esc, {
      alumnoId: alumno.alumnoId,
      matriculaOrigenId: alumno.origenId,
      cantidad: 2,
      usadas: 2,
      fechaLimite: '2026-12-15',
    });
    await sembrarHabilitacion(esc, {
      alumnoId: alumno.alumnoId,
      matriculaOrigenId: octubre,
      cantidad: 1,
      estado: 'ANULADA',
      fechaLimite: '2026-12-15',
    });
    await sembrarHabilitacion(esc, {
      alumnoId: alumno.alumnoId,
      matriculaOrigenId: septiembre,
      cantidad: 1,
      fechaLimite: '2026-12-13',
    });
    const deHoy = await sembrarMatriculaDeOrigen(esc, { alumnoId: alumno.alumnoId, mes: { anio: 2026, mes: 8 } });
    await sembrarHabilitacion(esc, {
      alumnoId: alumno.alumnoId,
      matriculaOrigenId: deHoy,
      cantidad: 1,
      fechaLimite: '2026-12-14',
    });

    const respuesta = await marcar(ctx, 'QR', secretaria(), alumno);

    expect(cuerpoDe(respuesta)['recuperables']).toEqual({ disponibles: 1, vencenEl: '2026-12-14' });
  });

  it('sin habilitaciones que cuenten (ANULADA, VENCIDA o AGOTADA), la clave no aparece', async () => {
    const alumno = await crearAlumnoDeDiciembreConOrigen(ctx, esc);
    const octubre = await sembrarMatriculaDeOrigen(esc, { alumnoId: alumno.alumnoId, mes: OCTUBRE });
    const septiembre = await sembrarMatriculaDeOrigen(esc, { alumnoId: alumno.alumnoId, mes: { anio: 2026, mes: 9 } });
    await sembrarHabilitacion(esc, {
      alumnoId: alumno.alumnoId,
      matriculaOrigenId: alumno.origenId,
      estado: 'ANULADA',
    });
    await sembrarHabilitacion(esc, {
      alumnoId: alumno.alumnoId,
      matriculaOrigenId: octubre,
      fechaLimite: '2026-12-13',
    });
    await sembrarHabilitacion(esc, {
      alumnoId: alumno.alumnoId,
      matriculaOrigenId: septiembre,
      cantidad: 2,
      usadas: 2,
      fechaLimite: '2026-12-31',
    });

    const respuesta = await marcar(ctx, 'QR', secretaria(), alumno);

    expect(respuesta.status).toBe(201);
    expect(Object.keys(cuerpoDe(respuesta)).sort()).toEqual([...CLAVES_DEL_RESULTADO].sort());
  });

  it('marcar con recuperables no cambia la habilitación (usadas, estado) y descuenta una clase de la matrícula de diciembre, no la de noviembre', async () => {
    const alumno = await crearAlumnoDeDiciembreConOrigen(ctx, esc);
    const habilitacion = await sembrarHabilitacion(esc, {
      alumnoId: alumno.alumnoId,
      matriculaOrigenId: alumno.origenId,
      cantidad: 2,
    });
    const antes = await leerHabilitacionPorId(A(), habilitacion.id);

    const respuesta = await marcar(ctx, 'QR', secretaria(), alumno);

    expect(respuesta.status).toBe(201);
    expect(await leerHabilitacionPorId(A(), habilitacion.id)).toEqual(antes);
    expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(1);
    expect(await clasesUsadasDe(A(), alumno.origenId)).toBe(8);
    expect(await asistenciasDe(A(), alumno.alumnoId)).toHaveLength(1);
  });

  describe('los rechazos 409 también llevan recuperables, con el mismo código que sin habilitaciones', () => {
    async function conYSin(
      preparar: () => Promise<{ alumno: Awaited<ReturnType<typeof crearAlumnoDeDiciembreConOrigen>>; instante: Date }>,
      codigo: string,
    ): Promise<void> {
      const { alumno, instante } = await preparar();
      const sin = await marcar(ctx, 'QR', secretaria(instante), alumno);
      expect([sin.status, codigoDeRespuesta(sin)], sin.texto.slice(0, 300)).toEqual([409, codigo]);
      expect(Object.keys(detallesDeRechazo(sin)).sort()).toEqual([...CLAVES_DEL_RECHAZO].sort());
      await sembrarHabilitacion(esc, {
        alumnoId: alumno.alumnoId,
        matriculaOrigenId: alumno.origenId,
        cantidad: 2,
        fechaLimite: '2026-12-20',
      });

      const con = await marcar(ctx, 'QR', secretaria(instante), alumno);

      expect([con.status, codigoDeRespuesta(con)], con.texto.slice(0, 300)).toEqual([409, codigo]);
      expect(Object.keys(detallesDeRechazo(con)).sort()).toEqual(CLAVES_CON_RECUPERABLES_DEL_RECHAZO);
      expect(detallesDeRechazo(con)['recuperables']).toEqual({ disponibles: 2, vencenEl: '2026-12-20' });
    }

    it('ASISTENCIA_YA_REGISTRADA (una segunda lectura con otra clave)', async () => {
      await conYSin(async () => {
        const alumno = await crearAlumnoDeDiciembreConOrigen(ctx, esc);
        expect((await marcar(ctx, 'QR', secretaria(), alumno)).status).toBe(201);
        return { alumno, instante: LUNES_14 };
      }, 'ASISTENCIA_YA_REGISTRADA');
    });

    it('FUERA_DE_HORARIO (a las 16:00, dos horas antes de la clase)', async () => {
      await conYSin(
        async () => ({ alumno: await crearAlumnoDeDiciembreConOrigen(ctx, esc), instante: FUERA_DE_HORA }),
        'FUERA_DE_HORARIO',
      );
    });

    it('MENSUALIDAD_NO_VIGENTE (sin matrícula de diciembre: el alumno no renovó)', async () => {
      await conYSin(async () => {
        const alumno = await crearAlumnoSoloConOrigen(ctx, esc, { estadoDelAlumno: 'ALUMNO_VENCIDO' });
        return { alumno: { ...alumno, origenId: alumno.matriculaId }, instante: LUNES_14 };
      }, 'MENSUALIDAD_NO_VIGENTE');
    });

    it('SIN_CLASES_RESTANTES (las 12 clases de diciembre usadas)', async () => {
      await conYSin(async () => {
        const alumno = await crearAlumnoDeDiciembreConOrigen(ctx, esc, { clasesUsadas: 12 });
        return { alumno, instante: LUNES_14 };
      }, 'SIN_CLASES_RESTANTES');
    });
  });

  describe('los 404 no la llevan, y solo se muestran las del alumno escaneado', () => {
    it('un alumno que no existe (por la vía manual) o un QR desconocido responde 404 sin recuperables', async () => {
      const alumno = await crearAlumnoDeDiciembreConOrigen(ctx, esc);
      await sembrarHabilitacion(esc, { alumnoId: alumno.alumnoId, matriculaOrigenId: alumno.origenId });

      const manual = await marcarManual(ctx, secretaria(), randomUUID());
      const qr = await ctx.http.post(
        '/api/asistencias/qr',
        { contenido: 'AQ1:token-que-no-existe', claveIdempotencia: randomUUID() },
        { cookie: secretaria() },
      );

      for (const respuesta of [manual, qr]) {
        expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(404);
        expect(respuesta.texto).not.toContain('recuperables');
      }
    });

    it('cada alumno ve solo las suyas: los disponibles de otro alumno de A no se suman, y un alumno de B ve las de B', async () => {
      const uno = await crearAlumnoDeDiciembreConOrigen(ctx, esc);
      const otro = await crearAlumnoDeDiciembreConOrigen(ctx, esc);
      const deB = await crearAlumnoDeDiciembreConOrigen(ctx, esc, { academia: 'B' });
      await sembrarHabilitacion(esc, {
        alumnoId: uno.alumnoId,
        matriculaOrigenId: uno.origenId,
        cantidad: 1,
        fechaLimite: '2026-12-21',
      });
      await sembrarHabilitacion(esc, {
        alumnoId: otro.alumnoId,
        matriculaOrigenId: otro.origenId,
        cantidad: 3,
        fechaLimite: '2026-12-22',
      });
      await sembrarHabilitacion(esc, {
        academia: 'B',
        alumnoId: deB.alumnoId,
        matriculaOrigenId: deB.origenId,
        cantidad: 4,
        fechaLimite: '2026-12-23',
      });
      const cookies = en(ctx, esc, LUNES_14);

      const delUno = await marcar(ctx, 'QR', cookies.secretaria, uno);
      const delOtro = await marcar(ctx, 'QR', cookies.secretaria, otro);
      const delDeB = await marcar(ctx, 'QR', cookies.secretariaB, deB);

      expect(cuerpoDe(delUno)['recuperables']).toEqual({ disponibles: 1, vencenEl: '2026-12-21' });
      expect(cuerpoDe(delOtro)['recuperables']).toEqual({ disponibles: 3, vencenEl: '2026-12-22' });
      expect(delDeB.status, delDeB.texto.slice(0, 300)).toBe(201);
      expect(cuerpoDe(delDeB)['recuperables']).toEqual({ disponibles: 4, vencenEl: '2026-12-23' });
    });
  });
});
