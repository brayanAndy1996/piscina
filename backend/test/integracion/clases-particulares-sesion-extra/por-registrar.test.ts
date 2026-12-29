// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 14; D-43 punto 9 y P3, aprobada por Bryan el 22/12/2026): no hay particulares en domingo; las sembradas de ese día van al lunes. No cambia ninguna comprobación.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { enLima } from '../../utilidades/escenario-asistencia';
import {
  CLAVES_DE_LA_CLASE,
  type ClaseApi,
  codigoDe,
  instantaneaCompleta,
  sembrarClase,
  sesionesEn,
} from '../../utilidades/escenario-clases-particulares';
import {
  type Escenario016b,
  prepararEscenarioDe016b,
  registrarAsistenciaApi,
  sembrarClaseRealizada,
} from '../../utilidades/escenario-sesion-particular';
import type { RespuestaApi } from '../../utilidades/inscripciones';

// Criterio 35 (prueba obligatoria, 4.4): `GET /api/clases-particulares/por-registrar` (`REGISTRAR_ASISTENCIA`: `ADMIN` y `SECRETARIA`) responde `{ clasesParticulares, hayMas }` con las `PAGADA` de hoy y de días anteriores, de la más antigua a la más
// próxima (fecha, hora de inicio e id), como mucho 200; no escribe ni audita. «Hoy» es la fecha de Lima del reloj de la API, también con el proceso en otra zona. Sin pruebas protegidas: las escribe quien implementa la 016b.
// Lecturas elegidas: (1) una `PAGADA` de hoy que todavía no empieza sí está (la lista no mira la ventana: eso lo decide el registro); (2) una `PAGADA` futura no; (3) con exactamente 200 `hayMas` es falso y con 201 es verdadero y la lista trae las 200 primeras;
// (4) el elemento es `claseParticularSchema`, con el último pago confirmado y sin el DNI.

interface ListaApi {
  clasesParticulares: ClaseApi[];
  hayMas: boolean;
}

const ZONA_ORIGINAL = process.env['TZ'];
const HOY = '2026-12-03';
const MEDIODIA = enLima(HOY, '12:00:00.000');

describe.each(['UTC', 'Asia/Tokyo'])('las clases por registrar con el proceso en TZ=%s (criterio 35)', (zona) => {
  let ctx: AppCarnet;
  let esc: Escenario016b;

  beforeAll(async () => {
    process.env['TZ'] = zona;
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    process.env['TZ'] = zona;
    esc = await prepararEscenarioDe016b(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  const A = () => esc.e.A.id;
  const pedir = (cookie: string | undefined): Promise<RespuestaApi> =>
    ctx.http.get('/api/clases-particulares/por-registrar', { cookie });
  const lista = async (instante: Date = MEDIODIA, rol: 'secretaria' | 'admin' = 'secretaria'): Promise<ListaApi> => {
    const respuesta = await pedir(sesionesEn(ctx, esc, instante)[rol]);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(Object.keys(respuesta.body ?? {}).sort()).toEqual(['clasesParticulares', 'hayMas']);
    return respuesta.body as unknown as ListaApi;
  };
  const ids = (resultado: ListaApi) => resultado.clasesParticulares.map((clase) => clase.id);

  it('solo aparecen las PAGADA: una CREADA, AUTORIZADA, REALIZADA o CANCELADA nunca', async () => {
    const pagada = await sembrarClase(esc, { estado: 'PAGADA', fecha: '2026-12-01', horaInicio: '08:00' });
    await sembrarClase(esc, { estado: 'CREADA', fecha: '2026-12-01', horaInicio: '09:00' });
    await sembrarClase(esc, { estado: 'AUTORIZADA', fecha: '2026-12-01', horaInicio: '10:00' });
    await sembrarClaseRealizada(esc, { fecha: '2026-12-01', horaInicio: '11:00' });
    await sembrarClase(esc, { estado: 'CANCELADA', fecha: '2026-12-01', horaInicio: '12:00' });

    const resultado = await lista();

    expect(ids(resultado)).toEqual([pagada.id]);
    expect(resultado.hayMas).toBe(false);
  });

  it('trae las de hoy y las de días anteriores, de la más antigua a la más próxima, y no las futuras', async () => {
    const hoyTarde = await sembrarClase(esc, { estado: 'PAGADA', fecha: HOY, horaInicio: '18:00' });
    const hoyTemprano = await sembrarClase(esc, { estado: 'PAGADA', fecha: HOY, horaInicio: '09:00' });
    const antigua = await sembrarClase(esc, { estado: 'PAGADA', fecha: '2026-10-05', horaInicio: '17:00' });
    const ayer = await sembrarClase(esc, { estado: 'PAGADA', fecha: '2026-12-02', horaInicio: '08:00' });
    await sembrarClase(esc, { estado: 'PAGADA', fecha: '2026-12-04', horaInicio: '08:00' });
    await sembrarClase(esc, { estado: 'PAGADA', fecha: '2027-03-01', horaInicio: '08:00' });

    const resultado = await lista();

    expect(ids(resultado)).toEqual([antigua.id, ayer.id, hoyTemprano.id, hoyTarde.id]);
  });

  it('una PAGADA de hoy que todavía no empieza sí está: la lista no mira la ventana', async () => {
    const luego = await sembrarClase(esc, { estado: 'PAGADA', fecha: HOY, horaInicio: '19:00' });

    expect(ids(await lista(enLima(HOY, '08:00:00.000')))).toEqual([luego.id]);
  });

  it('«hoy» es el de Lima: a las 23:59:59.999 del 3/12 (en UTC ya es el 4/12) la del 4/12 no está; a las 00:00 del 4/12, sí', async () => {
    const manana = await sembrarClase(esc, { estado: 'PAGADA', fecha: '2026-12-04', horaInicio: '10:00' });
    const hoy = await sembrarClase(esc, { estado: 'PAGADA', fecha: HOY, horaInicio: '10:00' });

    const antes = await lista(enLima(HOY, '23:59:59.999'));
    const despues = await lista(enLima('2026-12-04', '00:00:00.000'));

    expect(ids(antes)).toEqual([hoy.id]);
    expect(ids(despues)).toEqual([hoy.id, manana.id]);
  });

  it('cada elemento es la clase completa (claseParticularSchema), con su pago confirmado y sin el DNI de la persona', async () => {
    const clase = await sembrarClase(esc, {
      estado: 'PAGADA',
      fecha: '2026-12-02',
      horaInicio: '16:00',
      duracionMinutos: 45,
      precio: '80',
    });

    const respuesta = await pedir(sesionesEn(ctx, esc, MEDIODIA).secretaria);

    const [elemento] = (respuesta.body as unknown as ListaApi).clasesParticulares;
    expect(Object.keys(elemento ?? {}).sort()).toEqual(CLAVES_DE_LA_CLASE);
    expect(elemento).toMatchObject({
      id: clase.id,
      alumno: { id: clase.alumnoId },
      entrenador: { id: esc.e.entrenadorA.id },
      fecha: '2026-12-02',
      horaInicio: '16:00',
      horaFin: '16:45',
      precio: '80.00',
      estado: 'PAGADA',
      ultimoPago: { estado: 'CONFIRMADO', metodo: 'EFECTIVO', monto: '80.00' },
    });
    expect(respuesta.texto).not.toContain('"dni"');
  });

  it('una clase registrada sale de la lista', async () => {
    const clase = await sembrarClase(esc, { estado: 'PAGADA', fecha: '2026-12-02', horaInicio: '08:00' });
    const otra = await sembrarClase(esc, { estado: 'PAGADA', fecha: '2026-12-02', horaInicio: '09:00' });
    expect(ids(await lista())).toEqual([clase.id, otra.id]);

    const registro = await registrarAsistenciaApi(ctx, sesionesEn(ctx, esc, MEDIODIA).secretaria, clase.id, {
      claveIdempotencia: randomUUID(),
      horaLlegada: '08:05',
      motivo: 'La secretaria no estaba en la entrada',
    });

    expect(registro.status, registro.texto.slice(0, 300)).toBe(201);
    expect(ids(await lista())).toEqual([otra.id]);
  });

  it('solo ve las de su academia', async () => {
    const deA = await sembrarClase(esc, { estado: 'PAGADA', fecha: '2026-12-02' });
    await sembrarClase(esc, { academia: 'B', estado: 'PAGADA', fecha: '2026-12-02', entrenadorId: esc.entrenadorB.id });

    const deAdminB = await pedir(sesionesEn(ctx, esc, MEDIODIA).adminB);

    expect(ids(await lista())).toEqual([deA.id]);
    expect((deAdminB.body as unknown as ListaApi).clasesParticulares).toHaveLength(1);
    expect(deAdminB.texto).not.toContain(deA.id);
  });

  describe('permisos', () => {
    it('el administrador y la secretaria ven la misma lista; el entrenador y el alumno reciben 403 SIN_PERMISO; sin sesión, 401', async () => {
      await sembrarClase(esc, { estado: 'PAGADA', fecha: '2026-12-02' });
      const sesiones = sesionesEn(ctx, esc, MEDIODIA);

      expect(await lista(MEDIODIA, 'admin')).toEqual(await lista(MEDIODIA, 'secretaria'));
      for (const rol of ['entrenador', 'alumno'] as const) {
        const respuesta = await pedir(sesiones[rol]);
        expect([respuesta.status, codigoDe(respuesta)], rol).toEqual([403, 'SIN_PERMISO']);
      }
      const sinSesion = await pedir(undefined);
      expect([sinSesion.status, codigoDe(sinSesion)]).toEqual([401, 'NO_AUTENTICADO']);
    });

    it('con parámetros en la dirección (academiaId, hasta) responde la lista de siempre: ninguno cambia nada', async () => {
      const clase = await sembrarClase(esc, { estado: 'PAGADA', fecha: '2026-12-02' });

      const respuesta = await ctx.http.get(
        `/api/clases-particulares/por-registrar?academiaId=${esc.e.B.id}&hasta=2020-01-01`,
        { cookie: sesionesEn(ctx, esc, MEDIODIA).secretaria },
      );

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      expect((respuesta.body as unknown as ListaApi).clasesParticulares.map((c) => c.id)).toEqual([clase.id]);
    });
  });

  it('es una lectura: no escribe, no audita y no deja archivos', async () => {
    await sembrarClase(esc, { estado: 'PAGADA', fecha: '2026-12-02' });
    const antes = await instantaneaCompleta(ctx, esc);

    await lista();
    await lista(MEDIODIA, 'admin');

    expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    expect(await leerAuditoriaDeAcademia(A())).toEqual([]);
  });
});

describe('el tope de 200 de las clases por registrar (criterio 35)', () => {
  let ctx: AppCarnet;
  let esc: Escenario016b;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe016b(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  /** El día `n` después del 1/5/2026, como `AAAA-MM-DD` (aritmética de calendario sin zona). */
  const dia = (n: number): string => new Date(Date.UTC(2026, 4, 1 + n)).toISOString().slice(0, 10);

  /** La fecha y la hora de la clase número `n`: no hay particulares en domingo (038a), la de ese día va el lunes una hora antes, así se conserva el orden. */
  const cuando = (n: number): { fecha: string; horaInicio: string } =>
    new Date(`${dia(n)}T12:00:00Z`).getUTCDay() === 0
      ? { fecha: dia(n + 1), horaInicio: '09:00' }
      : { fecha: dia(n), horaInicio: '10:00' };

  it('con 200 pagadas trae las 200 y hayMas es false; con 201 trae las 200 más antiguas y hayMas es true', async () => {
    const sembradas: string[] = [];
    for (let i = 0; i < 200; i++) {
      sembradas.push((await sembrarClase(esc, { estado: 'PAGADA', ...cuando(i) })).id);
    }
    const cookie = sesionesEn(ctx, esc, MEDIODIA).secretaria;
    const pedir = async () =>
      (await ctx.http.get('/api/clases-particulares/por-registrar', { cookie })).body as unknown as ListaApi;

    const exacto = await pedir();
    await sembrarClase(esc, { estado: 'PAGADA', ...cuando(200) });
    const conUna = await pedir();

    expect(exacto.clasesParticulares.map((c) => c.id)).toEqual(sembradas);
    expect(exacto.hayMas).toBe(false);
    expect(conUna.clasesParticulares.map((c) => c.id)).toEqual(sembradas);
    expect(conUna.hayMas).toBe(true);
  }, 240_000);
});
