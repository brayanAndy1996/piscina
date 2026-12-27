// spec: 045-clases-extra (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  asistenciasDe,
  comprobarSinErrores,
  marcar,
  rechazoDe,
  resultadoDe,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { registrarPosterior } from '../../utilidades/escenario-faltas';
import { conRetencion, type RespuestaApi } from '../../utilidades/inscripciones';
import { abrirRetenedor, conLimite, esperarEspera, observar } from '../../utilidades/planes-clases';
import {
  alumnoDeMarzo,
  type AlumnoExtra,
  cambiarExtras,
  codigoDe,
  enLima,
  type Escenario045,
  extrasDe,
  MAR23,
  MIE24,
  prepararEscenarioDe045,
  sembrarExtra,
  sesiones,
  usadasDe,
} from './utilidades';

// Criterio 15 (crítico): la misma clave responde 200 con la misma asistencia y `claseExtra`; en otra clase del mismo día hace falta otra clave. Dos lecturas a la vez de la misma extra: 201 y `ASISTENCIA_YA_REGISTRADA`, un
// descuento. Registrar después la de las 18:00 y marcar la extra de las 19:00 a la vez, con una clase por usar: una entra y la otra, `SIN_CLASES_RESTANTES`. Quitar una extra y marcarla en el borde de su inicio: gana una. Sin
// 500 ni `40P01`.
// Lectura de la spec: el 200 repetido no lleva `siguienteClase` («solo en el 201 del marcado»).

describe('reintentos y carreras con clases extra (criterio 15)', () => {
  let ctx: AppCarnet;
  let esc: Escenario045;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe045(ctx, { rutas: false });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const secretaria = (fecha: string, hora: string) => sesiones(ctx, esc, enLima(fecha, hora)).secretaria;
  /** LMV 18:00 con una extra el miércoles 24/03 a las 19:00. */
  async function conExtra(usadas = 0): Promise<{ a: AlumnoExtra; extraId: string }> {
    const a = await alumnoDeMarzo(esc, { usadas });
    const extraId = await sembrarExtra(esc, a, esc.miercoles19.id, MIE24);
    return { a, extraId };
  }

  it('la misma clave responde 200 repetida con la misma asistencia y claseExtra, sin siguienteClase y sin descontar otra vez', async () => {
    const { a } = await conExtra();
    const clave = randomUUID();
    const cookie = secretaria(MIE24, '19:05');

    const primera = resultadoDe(await marcar(ctx, 'QR', cookie, a, { claveIdempotencia: clave }));
    const respuesta = await marcar(ctx, 'QR', cookie, a, { claveIdempotencia: clave });

    const repetida = resultadoDe(respuesta, 200);
    expect(repetida.repetida).toBe(true);
    expect(repetida.asistencia).toEqual(primera.asistencia);
    expect(respuesta.body?.['claseExtra']).toBe(true);
    expect(respuesta.body?.['siguienteClase']).toBeUndefined();
    expect(await usadasDe(a)).toBe(1);
  });

  it('la clave de la clase de las 18:00 no registra la extra de las 19:00; con otra clave, sí', async () => {
    const { a } = await conExtra();
    const clave = randomUUID();
    const primera = resultadoDe(await marcar(ctx, 'QR', secretaria(MIE24, '18:05'), a, { claveIdempotencia: clave }));

    const reuso = await marcar(ctx, 'QR', secretaria(MIE24, '19:05'), a, { claveIdempotencia: clave });

    expect([200, 409], reuso.texto).toContain(reuso.status);
    if (reuso.status === 200) expect((reuso.body?.['asistencia'] as { id: string }).id).toBe(primera.asistencia.id);
    else expect(codigoDe(reuso)).toBe('CLAVE_YA_USADA');
    expect(await asistenciasDe(A(), a.alumnoId)).toHaveLength(1);

    const otra = await marcar(ctx, 'QR', secretaria(MIE24, '19:05'), a);

    expect(otra.status, otra.texto).toBe(201);
    expect(await usadasDe(a)).toBe(2);
  });

  /** Envía las peticiones en orden de llegada con la matrícula retenida y exige que esperen. */
  async function cruzar(a: AlumnoExtra, enviar: (() => Promise<RespuestaApi>)[]): Promise<RespuestaApi[]> {
    const { resultados, todasEsperaron } = await conRetencion({
      academiaId: A(),
      retener: async (retenedor) => {
        await retenedor.consultar(
          `SELECT id FROM matriculas WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE`,
          [A(), a.matriculaId],
        );
      },
      enviar,
      enOrden: true,
      liberar: 'COMMIT',
    });
    expect(todasEsperaron, resultados.map((r) => r.texto.slice(0, 200)).join(' / ')).toBe(true);
    comprobarSinErrores(resultados);
    return resultados;
  }

  it('dos lecturas a la vez de la misma extra: 201 y ASISTENCIA_YA_REGISTRADA, una asistencia y un descuento', async () => {
    const { a } = await conExtra();
    const cookie = secretaria(MIE24, '19:05');

    const [primera, segunda] = (await cruzar(a, [
      () => marcar(ctx, 'QR', cookie, a),
      () => marcar(ctx, 'MANUAL', cookie, a),
    ])) as [RespuestaApi, RespuestaApi];

    expect(primera.status, primera.texto).toBe(201);
    rechazoDe(segunda, 'ASISTENCIA_YA_REGISTRADA', 'AMARILLA');
    expect(await asistenciasDe(A(), a.alumnoId)).toHaveLength(1);
    expect(await usadasDe(a)).toBe(1);
  });

  it.each([
    ['el registro posterior llega primero', true],
    ['la extra llega primero', false],
  ])(
    'registrar después la de las 18:00 y marcar la extra con una clase por usar (%s): una entra y la otra SIN_CLASES_RESTANTES',
    async (_nombre, posteriorPrimero) => {
      const { a } = await conExtra(11);
      const cookie = secretaria(MIE24, '19:05');
      const posterior = () => registrarPosterior(ctx, cookie, a.alumnoId, MIE24, '18:10');
      const extra = () => marcar(ctx, 'QR', cookie, a);

      const [primera, segunda] = (await cruzar(a, posteriorPrimero ? [posterior, extra] : [extra, posterior])) as [
        RespuestaApi,
        RespuestaApi,
      ];

      expect(primera.status, primera.texto).toBe(201);
      rechazoDe(segunda, 'SIN_CLASES_RESTANTES', 'ROJA');
      expect(await asistenciasDe(A(), a.alumnoId)).toHaveLength(1);
      expect(await usadasDe(a)).toBe(12);
    },
  );

  it.each([
    ['quitar llega primero', true],
    ['marcar llega primero', false],
  ])(
    'quitar y marcar en el borde del inicio (%s), con la hora ya en las 19:00 al decidir: se marca y quitar responde RECUPERACION_YA_EMPEZO',
    async (_nombre, quitarPrimero) => {
      const { a, extraId } = await conExtra();
      // Las sesiones se firman antes del inicio; la espera cruza las 19:00.
      const cookie = secretaria(MIE24, '18:59:59.999');
      const retenedor = await abrirRetenedor(A());
      try {
        await retenedor.consultar(`SELECT id FROM alumnos WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE`, [
          A(),
          a.alumnoId,
        ]);
        const quitar = () => cambiarExtras(ctx, cookie, a.alumnoId, { quitar: [extraId] });
        const leer = () => marcar(ctx, 'QR', cookie, a);
        const enviar = quitarPrimero ? [quitar, leer] : [leer, quitar];
        const peticiones = [];
        for (const [i, peticion] of enviar.entries()) {
          peticiones.push(observar(peticion()));
          const espero = await esperarEspera(
            async () => (await retenedor.sesionesEsperando()) >= i + 1,
            peticiones,
            'las peticiones ni respondieron ni quedaron esperando al alumno.',
          );
          expect(espero, 'cada petición debía esperar al alumno').toBe(true);
        }
        ctx.reloj.fijar(enLima(MIE24, '19:00'));
        await retenedor.liberar('COMMIT');
        const respuestas = await conLimite(
          Promise.all(peticiones.map((p) => p.resultado)),
          'Límite de seguridad: las peticiones no respondieron tras soltar.',
        );
        const [deQuitar, deMarcar] = (quitarPrimero ? respuestas : [...respuestas].reverse()) as [
          RespuestaApi,
          RespuestaApi,
        ];

        comprobarSinErrores(respuestas);
        expect(deMarcar.status, deMarcar.texto).toBe(201);
        expect(deMarcar.body?.['claseExtra']).toBe(true);
        // Si quitar decide primero, ya empezó; si decide después del marcado, además está asistida.
        expect(deQuitar.status, deQuitar.texto).toBe(409);
        expect(
          quitarPrimero ? ['RECUPERACION_YA_EMPEZO'] : ['RECUPERACION_YA_EMPEZO', 'RECUPERACION_ASISTIDA'],
        ).toContain(codigoDe(deQuitar));
        expect((await extrasDe(a)).map((f) => f.estado)).toEqual(['AGENDADA']);
        expect(await usadasDe(a)).toBe(1);
      } finally {
        await retenedor.liberar('ROLLBACK');
      }
    },
  );

  it('marcar después de quitarla antes del inicio no la marca: la extra quitada ya no es una sesión', async () => {
    const a = await alumnoDeMarzo(esc);
    const extraId = await sembrarExtra(esc, a, esc.e.martes.id, MAR23);
    const quitada = await cambiarExtras(ctx, secretaria(MAR23, '17:59:59.999'), a.alumnoId, { quitar: [extraId] });
    expect(quitada.status, quitada.texto).toBe(200);

    const respuesta = await marcar(ctx, 'QR', secretaria(MAR23, '18:00'), a);

    expect(respuesta.status, respuesta.texto).toBe(409);
    expect(await asistenciasDe(A(), a.alumnoId)).toEqual([]);
  });
});
