// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 14; D-43 punto 9 y P3): no hay particulares en domingo; las sembradas de ese día van al lunes. No cambia ninguna comprobación.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { enLima, type Objeto } from '../../utilidades/caja';
import { sembrarClase, sembrarPersona } from '../../utilidades/escenario-clases-particulares';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { camposDelError, crearAppReportes, type AppReportes } from '../../utilidades/reportes';
import { AHORA_034 } from '../../utilidades/reportes-034';
import { R10, rutaDe034b, sembrar034b, type Sembrado034b } from '../../utilidades/reportes-034b';

// Spec 034b, criterios 11 d, 23 y 24 (pruebas obligatorias no protegidas, contra PostgreSQL real): R10 cuadra con la lista de la 016 (`GET /api/clases-particulares`) sin su tope de 500 y con el mismo último pago,
// una clase en verificación no es cobrada y el periodo admite fechas futuras hasta hoy + 12 meses − 1 día. Los criterios críticos (acceso, aislamiento, archivos) los cubren las pruebas protegidas de esta carpeta.

interface FilaDe016 {
  fecha: string;
  horaInicio: string;
  horaFin: string;
  duracionMinutos: number;
  alumno: { nombres: string; apellidos: string };
  entrenador: { nombres: string; apellidos: string };
  estado: string;
  precio: string;
  ultimoPago: { metodo: string; estado: string; monto: string } | null;
}

describe('R10 cuadra con la lista de la 016 (criterios 23 y 24)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let s: Sembrado034b;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_034 });
    e = await crearEscenarioDePagos();
    s = await sembrar034b(e);
    cookies = cookiesDePagos(e, AHORA_034);
  });
  beforeEach(() => {
    ctx.reloj.fijar(AHORA_034);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const r10 = (consulta: string, cookie = cookies.admin) => ctx.http.get(rutaDe034b(R10, undefined, consulta), cookie);
  const lista016 = async (consulta: string, cookie = cookies.admin): Promise<FilaDe016[]> => {
    const respuesta = await ctx.http.get(`/api/clases-particulares?${consulta}`, cookie);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect((respuesta.body as Objeto)['hayMas']).toBe(false);
    return (respuesta.body as Objeto)['clasesParticulares'] as FilaDe016[];
  };
  const comoFilaDeR10 = (fila: FilaDe016): Objeto => ({
    fecha: fila.fecha,
    horaInicio: fila.horaInicio,
    horaFin: fila.horaFin,
    duracionMinutos: fila.duracionMinutos,
    alumno: { nombres: fila.alumno.nombres, apellidos: fila.alumno.apellidos },
    entrenador: { nombres: fila.entrenador.nombres, apellidos: fila.entrenador.apellidos },
    estado: fila.estado,
    precio: fila.precio,
    pago:
      fila.ultimoPago === null
        ? null
        : { metodo: fila.ultimoPago.metodo, estado: fila.ultimoPago.estado, monto: fila.ultimoPago.monto },
  });

  it('las filas son las de GET /api/clases-particulares para el mismo rango, con el mismo estado, el mismo orden y el mismo último pago', async () => {
    const delReporte = await r10('desde=2026-11-01&hasta=2026-12-31');
    const delaLista = await lista016('desde=2026-11-01&hasta=2026-12-31');

    expect(delReporte.status, delReporte.texto.slice(0, 300)).toBe(200);
    expect(delaLista.length, 'premisa: hay clases sembradas').toBe(s.A.particulares.length);
    expect(delReporte.body?.['clases']).toEqual(delaLista.map(comoFilaDeR10));
  });

  it('con un estado, las filas son las de la lista de la 016 con ese estado', async () => {
    for (const estado of ['CREADA', 'AUTORIZADA', 'PAGADA', 'REALIZADA', 'CANCELADA']) {
      const delReporte = await r10(`desde=2026-11-01&hasta=2026-12-31&estado=${estado}`);
      const delaLista = await lista016(`desde=2026-11-01&hasta=2026-12-31&estado=${estado}`);

      expect(delReporte.status, `${estado}: ${delReporte.texto.slice(0, 300)}`).toBe(200);
      expect(delaLista.length, `premisa: hay una ${estado}`).toBeGreaterThan(0);
      expect(delReporte.body?.['clases'], estado).toEqual(delaLista.map(comoFilaDeR10));
      expect(delReporte.body?.['filtros'], estado).toEqual({ estado });
    }
  });

  it('una clase en verificación (autorizada con su Yape pendiente) sale con ese último pago, no es cobrada y no suma a lo cobrado; las canceladas cuentan como generadas', async () => {
    const respuesta = await r10('desde=2026-11-01&hasta=2026-12-31');

    const clases = respuesta.body?.['clases'] as Objeto[];
    const enVerificacion = clases.find((clase) => (clase['alumno'] as Objeto)['apellidos'] === 'Salas Medina');
    expect(enVerificacion).toMatchObject({
      estado: 'AUTORIZADA',
      precio: '60.00',
      pago: { metodo: 'YAPE', estado: 'PENDIENTE_VERIFICACION', monto: '60.00' },
    });
    expect(respuesta.body?.['totales']).toEqual({
      generadas: 6,
      autorizadas: 4,
      cobradas: 2,
      realizadas: 1,
      canceladas: 1,
      montoCobrado: '130.00',
    });
  });

  it('sin el tope de 500: con 520 clases en el rango, la lista de la 016 trae 500 y dice que hay más, y R10 trae las 520 (y las suyas) con sus totales', async () => {
    const persona = await sembrarPersona(e.A.id, { nombres: 'Persona', apellidos: 'De la masa' });
    await ejecutarComo(
      'propietario',
      `INSERT INTO clases_particulares (id, academia_id, alumno_id, entrenador_id, fecha, hora_inicio, duracion_minutos, precio, estado, creado_por, creado_en,
                                        autorizada_por, autorizada_en, clave_idempotencia, actualizado_en)
       SELECT gen_random_uuid(), $1::uuid, $2::uuid, $3::uuid, DATE '2027-03-01' + (n % 25) + (extract(isodow FROM DATE '2027-03-01' + (n % 25)) = 7)::int, TIME '10:00', 60, 50, 'AUTORIZADA'::estado_clase_particular, $4::uuid,
              TIMESTAMPTZ '2026-11-10 10:00:00-05', $4::uuid, TIMESTAMPTZ '2026-11-10 11:00:00-05', gen_random_uuid(), TIMESTAMPTZ '2026-11-10 10:00:00-05'
         FROM generate_series(0, 519) AS n`,
      [e.A.id, persona.id, e.entrenadorA.id, e.adminA.id],
      { academiaId: e.A.id },
    );

    const de016 = await ctx.http.get('/api/clases-particulares?desde=2027-03-01&hasta=2027-03-31', cookies.admin);
    const delReporte = await r10('desde=2027-03-01&hasta=2027-03-31');

    expect(de016.status, de016.texto.slice(0, 300)).toBe(200);
    expect(((de016.body as Objeto)['clasesParticulares'] as unknown[]).length).toBe(500);
    expect((de016.body as Objeto)['hayMas']).toBe(true);
    expect(delReporte.status, delReporte.texto.slice(0, 300)).toBe(200);
    expect((delReporte.body?.['clases'] as unknown[]).length).toBe(520);
    expect(delReporte.body?.['totales']).toMatchObject({ generadas: 520, autorizadas: 520, cobradas: 0 });
    expect(delReporte.body?.['porEntrenador']).toHaveLength(1);
  });
});

describe('R10 con fechas futuras (criterio 11 d)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_034 });
    e = await crearEscenarioDePagos();
    cookies = cookiesDePagos(e, AHORA_034);
    // Una clase por fecha de interés: el último día del mes de hoy, el primero del siguiente, una futura, la última que admite el periodo y la que ya no.
    for (const fecha of ['2026-11-30', '2026-12-01', '2027-03-10', '2027-11-10', '2027-11-11']) {
      await sembrarClase({ e }, { fecha, horaInicio: '09:00', estado: 'AUTORIZADA', precio: '40' });
    }
  });
  beforeEach(() => {
    ctx.reloj.fijar(AHORA_034);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const fechasDe = async (consulta: string, ahora?: Date): Promise<(string | undefined)[]> => {
    if (ahora !== undefined) ctx.reloj.fijar(ahora);
    const cookie = ahora === undefined ? cookies.admin : cookiesDePagos(e, ahora).admin;
    const respuesta = await ctx.http.get(rutaDe034b(R10, undefined, consulta), cookie);
    expect(respuesta.status, `${consulta}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
    return [
      respuesta.body?.['desde'] as string,
      respuesta.body?.['hasta'] as string,
      ...(respuesta.body?.['clases'] as Objeto[]).map((clase) => clase['fecha'] as string),
    ];
  };

  it('sin hasta, el último día del mes de hoy (una clase de ese día entra y una del mes siguiente no); sin desde, el día 1 del mes de hasta', async () => {
    expect(await fechasDe('')).toEqual(['2026-11-01', '2026-11-30', '2026-11-30']);
    expect(await fechasDe('hasta=2026-12-31')).toEqual(['2026-12-01', '2026-12-31', '2026-12-01']);
  });

  it('con hasta futuro (hasta hoy + 12 meses − 1 día) la clase futura entra; un día más es un 400 en hasta', async () => {
    expect(await fechasDe('desde=2027-03-01&hasta=2027-03-31')).toEqual(['2027-03-01', '2027-03-31', '2027-03-10']);
    expect(await fechasDe('desde=2027-11-01&hasta=2027-11-10')).toEqual(['2027-11-01', '2027-11-10', '2027-11-10']);
    expect(await fechasDe('desde=2026-11-11&hasta=2027-11-10')).toEqual([
      '2026-11-11',
      '2027-11-10',
      '2026-11-30',
      '2026-12-01',
      '2027-03-10',
      '2027-11-10',
    ]);
    const demasiado = await ctx.http.get(
      rutaDe034b(R10, undefined, 'desde=2027-11-01&hasta=2027-11-11'),
      cookies.admin,
    );
    expect([demasiado.status, camposDelError(demasiado)]).toEqual([400, ['hasta']]);
  });

  it('el periodo se mueve con el reloj de Lima: el 31/12/2026 a las 23:59 el mes de hoy es diciembre y el 01/01/2027 a las 00:00 ya es enero', async () => {
    expect((await fechasDe('', enLima('2026-12-31', '23:59'))).slice(0, 3)).toEqual([
      '2026-12-01',
      '2026-12-31',
      '2026-12-01',
    ]);
    expect((await fechasDe('', enLima('2027-01-01', '00:00'))).slice(0, 2)).toEqual(['2027-01-01', '2027-01-31']);
  });
});
