// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 1; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): `matricula_horarios` (y la vista `horarios_con_clase` para leer la clase) reemplaza a `matricula_clases` en las consultas y listas de tablas de este archivo. No se quitó ni se debilitó ninguna comprobación.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sesionesEn } from '../../utilidades/escenario-clases-particulares';
import {
  ACCION_CIERRE_ANULADO,
  ACCION_CIERRE_REGISTRADO,
  anularCierreApi,
  cierreDe,
  CLAVES_DEL_CIERRE,
  codigoDe,
  cuerpoAnulacion,
  cuerpoCierre,
  type Escenario017,
  leerCierrePorId,
  leerCierres,
  LUNES_23,
  LUNES_30,
  prepararEscenarioDe017,
  registrarCierreApi,
  rutaAnulacionDeCierre,
  sembrarCierre,
} from '../../utilidades/escenario-cierres';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import { IP_RE, type Objeto } from '../../utilidades/inscripciones';

// Criterio 9 (crítico, DR-4): `POST /api/cierres/{id}/anulacion` con `{ motivo }` (3 a 200 caracteres visibles) pasa un `VIGENTE` a `ANULADO` con el actor, «ahora» y el motivo, y responde 200 con `{ cierre }`. Ya `ANULADO`, 200 sin escribir ni auditar. Si el inicio del cierre no es posterior a «ahora», 409 `CIERRE_YA_EMPEZO`. Desde la anulación, sus clases vuelven a ser normales.
// Criterio 10 (la parte de la anulación): `CIERRE_ANULADO` (entidad `cierre`, con su `motivo`), con la IP y sin DNI, en la misma transacción; un 200 de reintento o un rechazo no audita.
// Lecturas estrictas elegidas: (1) el «ahora» por defecto es el miércoles 11/11/2026 a las 10:00 de Lima; (2) el cuerpo de la anulación es estricto (un campo de más, 400); (3) el 200 de un reintento devuelve el cierre tal como quedó con su primera anulación (no pisa el motivo ni «cuándo»); (4) los bordes de Lima de 10:00 y todo el día se prueban
// en `bordes-lima.test.ts`; aquí se prueba el de una franja de las 18:00 y los cierres de un día ya pasado; (5) el orden de rechazo con un cierre que ya está `ANULADO` y además empezó no se fija (la spec no lo dice).

const ZONA_ORIGINAL = process.env['TZ'];

describe('anular un cierre (criterios 9 y 10)', () => {
  let ctx: AppCarnet;
  let esc: Escenario017;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe017(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  const A = () => esc.e.A.id;
  const anular = (id: string, cuerpo: unknown = cuerpoAnulacion(), cookie: string | undefined = esc.cookies.admin) =>
    anularCierreApi(ctx, cookie, id, cuerpo);
  const auditoria = () => leerAuditoriaDeAcademia(A(), ACCION_CIERRE_ANULADO);
  const estadoDelNegocio = async () => {
    const tablas = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);
    const reducido: Record<string, string[]> = {};
    for (const tabla of [
      'asistencias',
      'inasistencias',
      'matriculas',
      'matricula_horarios',
      'clases_particulares',
      'clases',
    ]) {
      reducido[tabla] = tablas[tabla] ?? [];
    }
    return JSON.stringify(reducido);
  };

  describe('el cierre anulado', () => {
    it('200 con { cierre } ANULADO, con la anulación { en, motivo } del instante de «ahora», y lo guarda con el actor', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_23 });

      const respuesta = await anular(cierre.id, cuerpoAnulacion({ motivo: 'Se canceló el mantenimiento' }));

      const anulado = cierreDe(respuesta, 200);
      expect(Object.keys(respuesta.body ?? {})).toEqual(['cierre']);
      expect(Object.keys(anulado).sort()).toEqual(CLAVES_DEL_CIERRE);
      expect(anulado).toMatchObject({
        id: cierre.id,
        fecha: LUNES_23,
        estado: 'ANULADO',
        anulacion: { en: '2026-11-11T15:00:00.000Z', motivo: 'Se canceló el mantenimiento' },
      });
      const fila = await leerCierrePorId(A(), cierre.id);
      expect(fila).toMatchObject({
        estado: 'ANULADO',
        anulado_por: esc.e.adminA.id,
        motivo_anulacion: 'Se canceló el mantenimiento',
        registrado_por: esc.e.adminA.id,
      });
      expect(fila.anulado_en?.toISOString()).toBe('2026-11-11T15:00:00.000Z');
      expect(fila.registrado_en.toISOString()).toBe(cierre.registradoEn.toISOString());
    });

    it('una franja y un cierre de todo el día se anulan igual, y otro administrador de la academia también puede anular', async () => {
      const franja = await sembrarCierre(esc, { fecha: LUNES_23, horaInicio: '10:00', horaFin: '12:00' });
      const diaEntero = await sembrarCierre(esc, { fecha: LUNES_30, todoElDia: true });

      const primera = await anular(franja.id);
      const segunda = await anular(diaEntero.id, cuerpoAnulacion(), esc.cookies.admin2);

      expect(cierreDe(primera, 200).estado).toBe('ANULADO');
      expect(cierreDe(segunda, 200)).toMatchObject({ estado: 'ANULADO', todoElDia: true, horaInicio: null });
      expect((await leerCierrePorId(A(), diaEntero.id)).anulado_por).toBe(esc.e.adminA2.id);
    });

    it('el motivo se guarda sin los espacios de los extremos y acepta de 3 a 200 caracteres visibles', async () => {
      const uno = await sembrarCierre(esc, { fecha: LUNES_23 });
      const dos = await sembrarCierre(esc, { fecha: LUNES_30 });

      const corto = await anular(uno.id, { motivo: '  abc  ' });
      const largo = await anular(dos.id, { motivo: 'x'.repeat(200) });

      expect(cierreDe(corto, 200).anulacion?.motivo).toBe('abc');
      expect(cierreDe(largo, 200).anulacion?.motivo).toBe('x'.repeat(200));
    });

    it('no toca asistencias, faltas, matrículas ni particulares', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_23 });
      const antes = await estadoDelNegocio();

      cierreDe(await anular(cierre.id), 200);

      expect(await estadoDelNegocio()).toBe(antes);
    });

    it('después de anular, se puede registrar otro cierre en la misma franja', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_23, horaInicio: '18:00', horaFin: '19:00' });
      cierreDe(await anular(cierre.id), 200);

      const nuevo = await registrarCierreApi(
        ctx,
        esc.cookies.admin,
        cuerpoCierre({ fecha: LUNES_23, horaInicio: '18:00', horaFin: '19:00' }),
      );

      expect(cierreDe(nuevo, 201).id).not.toBe(cierre.id);
      expect(await leerCierres(A())).toHaveLength(2);
    });
  });

  describe('un cierre que ya está anulado', () => {
    it('200 sin escribir: conserva el motivo y el instante de la primera anulación, y no audita otra vez', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_23 });
      cierreDe(await anular(cierre.id, cuerpoAnulacion({ motivo: 'Primera anulación' })), 200);
      const antes = await leerCierrePorId(A(), cierre.id);
      const auditadas = await auditoria();

      const mas = sesionesEn(ctx, esc, new Date('2026-11-11T16:30:00.000Z')).admin;
      const reintento = await anular(cierre.id, cuerpoAnulacion({ motivo: 'Otro motivo distinto' }), mas);

      expect(cierreDe(reintento, 200)).toMatchObject({
        estado: 'ANULADO',
        anulacion: { en: '2026-11-11T15:00:00.000Z', motivo: 'Primera anulación' },
      });
      expect(await leerCierrePorId(A(), cierre.id)).toEqual(antes);
      expect(await auditoria()).toHaveLength(auditadas.length);
      expect(auditadas).toHaveLength(1);
    });

    it('un cierre sembrado ya anulado también responde 200 sin auditar', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_23, estado: 'ANULADO' });

      const respuesta = await anular(cierre.id);

      expect(cierreDe(respuesta, 200).estado).toBe('ANULADO');
      expect(await auditoria()).toEqual([]);
    });

    it('dos anulaciones a la vez: las dos responden 200, el cierre queda anulado una vez y hay una sola auditoría', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_23 });

      const [a, b] = await Promise.all([
        anular(cierre.id, cuerpoAnulacion({ motivo: 'Motivo del primer clic' })),
        anular(cierre.id, cuerpoAnulacion({ motivo: 'Motivo del segundo clic' })),
      ]);

      expect([a.status, b.status], `${a.texto.slice(0, 200)} | ${b.texto.slice(0, 200)}`).toEqual([200, 200]);
      const filas = await auditoria();
      expect(filas).toHaveLength(1);
      expect(cierreDe(a, 200).anulacion).toEqual(cierreDe(b, 200).anulacion);
      expect((await leerCierrePorId(A(), cierre.id)).motivo_anulacion).toBe(cierreDe(a, 200).anulacion?.motivo);
    });
  });

  describe('un cierre que ya empezó (CIERRE_YA_EMPEZO)', () => {
    it('una franja de las 18:00 se anula a las 17:59:59.999 de Lima y responde CIERRE_YA_EMPEZO a las 18:00:00.000', async () => {
      const dentro = await sembrarCierre(esc, { fecha: LUNES_23, horaInicio: '18:00', horaFin: '19:00' });
      const fuera = await sembrarCierre(esc, { fecha: LUNES_30, horaInicio: '18:00', horaFin: '19:00' });

      const bien = await anular(
        dentro.id,
        cuerpoAnulacion(),
        sesionesEn(ctx, esc, new Date('2026-11-23T22:59:59.999Z')).admin,
      );
      const tarde = await anular(
        fuera.id,
        cuerpoAnulacion(),
        sesionesEn(ctx, esc, new Date('2026-11-30T23:00:00.000Z')).admin,
      );

      expect(cierreDe(bien, 200).estado).toBe('ANULADO');
      expect([tarde.status, codigoDe(tarde)], tarde.texto.slice(0, 300)).toEqual([409, 'CIERRE_YA_EMPEZO']);
      expect((await leerCierrePorId(A(), fuera.id)).estado).toBe('VIGENTE');
    });

    it('un cierre de todo el día de un día ya pasado o de hoy no se anula', async () => {
      const pasado = await sembrarCierre(esc, { fecha: '2026-11-02', todoElDia: true });
      const hoy = await sembrarCierre(esc, { fecha: '2026-11-11', todoElDia: true });

      for (const cierre of [pasado, hoy]) {
        const respuesta = await anular(cierre.id);

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
          409,
          'CIERRE_YA_EMPEZO',
        ]);
        expect((await leerCierrePorId(A(), cierre.id)).estado).toBe('VIGENTE');
      }
      expect(await auditoria()).toEqual([]);
    });

    // Una franja de hoy y un cierre de todo el día de hoy se cruzan (criterio 2), por eso van en casos aparte.
    it('una franja de hoy que ya empezó (las 08:00 cuando son las 10:00) no se anula', async () => {
      const franjaDeHoy = await sembrarCierre(esc, { fecha: '2026-11-11', horaInicio: '08:00', horaFin: '09:00' });

      const respuesta = await anular(franjaDeHoy.id);

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([409, 'CIERRE_YA_EMPEZO']);
      expect((await leerCierrePorId(A(), franjaDeHoy.id)).estado).toBe('VIGENTE');
      expect(await auditoria()).toEqual([]);
    });

    it('una franja de hoy que empieza después de «ahora» (las 15:00 cuando son las 10:00) todavía se anula', async () => {
      const cierre = await sembrarCierre(esc, { fecha: '2026-11-11', horaInicio: '15:00', horaFin: '16:00' });

      const respuesta = await anular(cierre.id);

      expect(cierreDe(respuesta, 200).estado).toBe('ANULADO');
    });
  });

  describe('el motivo y el cuerpo', () => {
    it.each([
      ['sin motivo', {}],
      ['motivo vacío', { motivo: '' }],
      ['motivo de solo espacios', { motivo: '     ' }],
      ['motivo de 2 caracteres', { motivo: 'ab' }],
      ['motivo de 2 caracteres entre espacios', { motivo: '   ab   ' }],
      ['motivo de 201 caracteres', { motivo: 'x'.repeat(201) }],
      ['motivo que no es texto', { motivo: 12345 }],
      ['motivo nulo', { motivo: null }],
      ['un campo de más', { motivo: 'Se canceló el mantenimiento', estado: 'ANULADO' }],
      [
        'un campo de más con el id',
        { motivo: 'Se canceló el mantenimiento', id: '00000000-0000-4000-8000-000000000000' },
      ],
    ])('%s: 400 SOLICITUD_INVALIDA, no anula ni audita', async (_nombre, cuerpo) => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_23 });

      const respuesta = await anular(cierre.id, cuerpo);

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
        400,
        'SOLICITUD_INVALIDA',
      ]);
      expect((await leerCierrePorId(A(), cierre.id)).estado).toBe('VIGENTE');
      expect(await auditoria()).toEqual([]);
    });

    it('sin cuerpo, 400', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_23 });

      const respuesta = await ctx.http.post(rutaAnulacionDeCierre(cierre.id), undefined, { cookie: esc.cookies.admin });

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
        400,
        'SOLICITUD_INVALIDA',
      ]);
      expect((await leerCierrePorId(A(), cierre.id)).estado).toBe('VIGENTE');
    });

    it('el cuerpo inválido se rechaza con 400 aunque el cierre ya haya empezado (el cuerpo se valida antes que el recurso)', async () => {
      const cierre = await sembrarCierre(esc, { fecha: '2026-11-02', todoElDia: true });

      const respuesta = await anular(cierre.id, { motivo: 'ab' });

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
        400,
        'SOLICITUD_INVALIDA',
      ]);
    });
  });

  describe('la auditoría (criterio 10)', () => {
    it('CIERRE_ANULADO: entidad cierre, el actor, la IP y el motivo, sin DNI, y el registro sigue en su propia fila', async () => {
      const cierre = cierreDe(
        await registrarCierreApi(
          ctx,
          esc.cookies.admin,
          cuerpoCierre({ fecha: LUNES_23, motivo: 'MANTENIMIENTO', detalle: 'Cambio del filtro' }),
        ),
        201,
      );

      cierreDe(
        await anular(cierre.id, cuerpoAnulacion({ motivo: 'Se canceló el mantenimiento' }), esc.cookies.admin2),
        200,
      );

      const filas = await auditoria();
      expect(filas).toHaveLength(1);
      const [fila] = filas;
      expect(fila).toMatchObject({
        entidad: 'cierre',
        entidad_id: cierre.id,
        actor_tipo: 'USUARIO',
        actor_id: esc.e.adminA2.id,
      });
      expect(fila?.ip).toMatch(IP_RE);
      const texto = JSON.stringify(fila);
      expect(texto).toContain('Se canceló el mantenimiento');
      expect(texto).toContain('ANULADO');
      expect(texto).not.toContain(esc.e.adminA2.dni);
      expect(texto).not.toContain(esc.e.adminA.dni);
      const registros = await leerAuditoriaDeAcademia(A(), ACCION_CIERRE_REGISTRADO);
      expect(registros).toHaveLength(1);
      expect(registros[0]?.actor_id).toBe(esc.e.adminA.id);
    });

    it('los rechazos (400, 404, CIERRE_YA_EMPEZO) y el 200 de un reintento no auditan', async () => {
      const futuro = await sembrarCierre(esc, { fecha: LUNES_23 });
      const pasado = await sembrarCierre(esc, { fecha: '2026-11-02', todoElDia: true });

      await anular(futuro.id, { motivo: 'ab' });
      await anular('00000000-0000-4000-8000-000000000000');
      await anular(pasado.id);
      expect(await auditoria()).toEqual([]);

      cierreDe(await anular(futuro.id), 200);
      cierreDe(await anular(futuro.id), 200);
      expect(await auditoria()).toHaveLength(1);
    });

    it('anular el cierre de otra academia responde 404 y no toca ni audita nada', async () => {
      const deB = await sembrarCierre(esc, { academia: 'B', fecha: LUNES_23 });

      const respuesta = await anular(deB.id);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(404);
      expect((await leerCierrePorId(esc.e.B.id, deB.id)).estado).toBe('VIGENTE');
      expect(await auditoria()).toEqual([]);
      expect(await leerAuditoriaDeAcademia(esc.e.B.id, ACCION_CIERRE_ANULADO)).toEqual([]);
    });
  });

  it('el cuerpo y las filas de la API nunca traen indefinidos ni campos de otra forma', async () => {
    const cierre = await sembrarCierre(esc, { fecha: LUNES_23 });

    const respuesta = await anular(cierre.id);

    const anulado = cierreDe(respuesta, 200) as unknown as Objeto;
    expect(Object.values(anulado).every((valor) => valor !== undefined)).toBe(true);
    expect(anulado['anulacion']).toEqual({ en: '2026-11-11T15:00:00.000Z', motivo: 'El mantenimiento se canceló' });
  });
});
