// spec: 035-asistencia-entrenadores (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { cookieDeSesion, crearSuperadminDePrueba } from '../../utilidades/superadmins';
import {
  codigo,
  en,
  enLima,
  type Escenario035,
  filaDeAsistencia,
  instantanea,
  insertar,
  LUNES,
  LUNES_SIGUIENTE,
  prepararEscenario,
} from './utilidades';
import {
  anulada,
  cuerpoDe,
  exigirRutas035b,
  lectorDeCarnet,
  lineasMias,
  type MiAsistencia,
  RUTA_MI_ASISTENCIA,
  rutaMia,
  SIN_CIFRAS,
  sembrarDictada,
  sembrarFaltaDe,
  sembrarReemplazo,
} from './utilidades-consultar';

// Criterio 28 (crítico, P-7, RNF-05): `GET /api/mi-horario/mi-asistencia?mes=` da al entrenador de la sesión sus propios registros y totales de M o M−1: fecha, clase, llegada, puntual o tarde, falta y si alguien lo reemplazó,
// sin decir quién ni el motivo. Otro mes, 400. Un `?entrenadorId=` no cambia nada. Solo lectura; los demás roles, 403. Cómo cuadra con R6 y con la pantalla de recepción, en `r6-cuadre.test.ts`.

const AHORA = enLima('2027-03-18', '10:00');
const FEBRERO = '2027-02-22';
const MOTIVOS = ['MOTIVO-SECRETO-DEL-REEMPLAZO', 'MOTIVO-SECRETO-A-MANO', 'MOTIVO-SECRETO-ANULACION'];

const DE_E1_EN_MARZO = [
  '2027-03-08 17:00 FALTA - - reemplazada',
  '2027-03-08 18:00 DICTADA 18:20 TARDE -',
  '2027-03-08 19:00 FALTA - - -',
  '2027-03-15 17:00 DICTADA 17:00 PUNTUAL -',
];

describe('«Mi asistencia» del entrenador (criterio 28)', () => {
  let ctx: AppCarnet;
  let esc: Escenario035;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    exigirRutas035b(ctx.app);
    esc = await prepararEscenario(ctx);
    // E1 en marzo: una falta que cubrió E2, una tarde, una anulada con su falta y una a mano; y una de febrero.
    await sembrarFaltaDe(esc.c1, LUNES);
    await sembrarReemplazo(esc, esc.c1, LUNES, esc.e2, MOTIVOS[0]);
    await sembrarDictada(esc, esc.c2, LUNES, { llegada: '18:20', tarde: true });
    await insertar(
      'propietario',
      'asistencias_entrenador',
      esc.A.id,
      filaDeAsistencia(esc, esc.c3, anulada(esc, LUNES, MOTIVOS[2] as string)),
    );
    await sembrarFaltaDe(esc.c3, LUNES);
    await sembrarDictada(esc, esc.c1, LUNES_SIGUIENTE, { motivo: MOTIVOS[1] });
    await sembrarDictada(esc, esc.c2, FEBRERO, { llegada: '17:55' });
    // B.
    await sembrarFaltaDe(esc.claseB, LUNES);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const lector = () => lectorDeCarnet(ctx);
  const cookies = (instante: Date = AHORA) => en(ctx, esc, instante);
  const mia = (cookie: string, mes = '2027-03', resto = '') =>
    cuerpoDe<MiAsistencia>(lector(), rutaMia(mes, resto), cookie);

  it('el entrenador ve sus registros y totales del mes: la tardanza, las faltas y que alguien lo reemplazó, sin las anuladas', async () => {
    const cuerpo = await mia(cookies().e1);

    expect(cuerpo.mes).toBe('2027-03');
    expect(lineasMias(cuerpo)).toEqual(DE_E1_EN_MARZO);
    expect(cuerpo.totales).toMatchObject({
      dictadas: 2,
      reemplazos: 0,
      tardanzas: 1,
      faltas: 2,
      faltasReemplazadas: 1,
    });
    expect(cuerpo.registros.find((r) => r.horaInicio === '18:00')).toMatchObject({
      fecha: LUNES,
      horaFin: '19:00',
      clase: { id: esc.c2.id, nivel: 'BASICO' },
    });
  });

  it('quien cubrió ve su reemplazo, y nada del titular', async () => {
    const respuesta = await ctx.http.get(rutaMia('2027-03'), { cookie: cookies().e2 });

    expect(respuesta.status, respuesta.texto).toBe(200);
    const cuerpo = respuesta.body as unknown as MiAsistencia;
    expect(lineasMias(cuerpo)).toEqual(['2027-03-08 17:00 REEMPLAZO 17:00 - -']);
    expect(cuerpo.totales).toMatchObject({ reemplazos: 1, dictadas: 0, faltas: 0 });
    expect(respuesta.texto).not.toMatch(/Quispe|Mario/);
  });

  it('no dice quién reemplazó ni ningún motivo, y no trae DNI, QR ni ids de personas', async () => {
    const respuesta = await ctx.http.get(rutaMia('2027-03'), { cookie: cookies().e1 });

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(respuesta.cacheControl).toContain('no-store');
    for (const secreto of [
      'Flores',
      'Lucia',
      'Sofia',
      'Huaman',
      'Zegarra',
      esc.e2.id,
      esc.secretaria.id,
      esc.e1.dni,
      esc.e2.dni,
      esc.qr.e1.slice(5),
      ...MOTIVOS,
    ]) {
      expect(respuesta.texto, `no sale «${secreto}»`).not.toContain(secreto);
    }
    expect(respuesta.texto).not.toMatch(/"(reemplazadoPor|motivo|motivoAnulacion|registradoPor|dni|token)"/);
  });

  it('ningún parámetro lo cambia por los datos de otro', async () => {
    const normal = await mia(cookies().e1);

    for (const resto of [
      `&entrenadorId=${esc.e2.id}`,
      `&entrenadorId=${esc.e1B.id}`,
      `&entrenadorId=${randomUUID()}`,
      '&entrenadorId=basura',
      `&academiaId=${esc.B.id}`,
    ]) {
      const otra = await mia(cookies().e1, '2027-03', resto);
      expect(otra.registros, resto).toEqual(normal.registros);
      expect(otra.totales, resto).toEqual(normal.totales);
    }
  });

  it('el entrenador de B ve solo lo de B', async () => {
    const cuerpo = await mia(cookies().e1B);

    expect(lineasMias(cuerpo)).toEqual(['2027-03-08 17:00 FALTA - - -']);
    expect(cuerpo.registros[0]?.clase.id).toBe(esc.claseB.id);
  });

  it('el mes anterior vale; un mes sin registros sale vacío', async () => {
    const febrero = await mia(cookies().e1, '2027-02');

    expect(febrero.mes).toBe('2027-02');
    expect(lineasMias(febrero)).toEqual(['2027-02-22 18:00 DICTADA 17:55 PUNTUAL -']);
    expect(febrero.totales).toMatchObject({ dictadas: 1, faltas: 0 });
    const deE2 = await mia(cookies().e2, '2027-02');
    expect(deE2.registros).toEqual([]);
    const { particulares, ...cifras } = SIN_CIFRAS;
    void particulares;
    expect(deE2.totales).toMatchObject(cifras);
  });

  it('otro mes o uno mal escrito es 400', async () => {
    for (const mes of ['2027-01', '2027-04', '2026-03', '2027-13', '2027-3', 'marzo', '2027-03-01']) {
      const respuesta = await ctx.http.get(rutaMia(mes), { cookie: cookies().e1 });
      expect([respuesta.status, codigo(respuesta)], mes).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(respuesta.cacheControl, mes).toContain('no-store');
    }
  });

  it('el mes en curso y el anterior son los de Lima', async () => {
    // 31/03 a las 23:30 de Lima ya es abril en UTC: el mes sigue siendo marzo.
    const antes = cookies(enLima('2027-03-31', '23:30')).e1;
    expect((await ctx.http.get(rutaMia('2027-02'), { cookie: antes })).status).toBe(200);
    expect((await ctx.http.get(rutaMia('2027-04'), { cookie: antes })).status).toBe(400);

    const despues = cookies(enLima('2027-04-01', '00:00')).e1;
    expect((await ctx.http.get(rutaMia('2027-02'), { cookie: despues })).status).toBe(400);
    expect(lineasMias(await mia(despues, '2027-03'))).toEqual(DE_E1_EN_MARZO);
  });

  it('solo el entrenador: los demás roles, 403; sin sesión o con la del Superadmin, 401', async () => {
    const superadmin = cookieDeSesion(await crearSuperadminDePrueba(), AHORA);
    const conSesion = cookies();

    for (const quien of ['admin', 'secretaria', 'alumno', 'adminB', 'secretariaB'] as const) {
      const respuesta = await ctx.http.get(rutaMia('2027-03'), { cookie: conSesion[quien] });
      expect([respuesta.status, codigo(respuesta)], quien).toEqual([403, 'SIN_PERMISO']);
      expect(respuesta.cacheControl, quien).toContain('no-store');
      expect(respuesta.texto, quien).not.toMatch(/registros|Quispe/);
    }
    for (const cookie of [undefined, superadmin]) {
      const respuesta = await ctx.http.get(rutaMia('2027-03'), { cookie });
      expect([respuesta.status, codigo(respuesta)]).toEqual([401, 'NO_AUTENTICADO']);
    }
  });

  it('es de solo lectura: HEAD, POST, PUT, PATCH y DELETE responden 404, y nada escribe ni audita', async () => {
    const antes = await instantanea(esc);
    const cookie = cookies().e1;

    await mia(cookie);
    for (const metodo of ['HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'] as const) {
      const respuesta = await ctx.http.enviar(metodo, RUTA_MI_ASISTENCIA, {
        cookie,
        cuerpo: metodo === 'HEAD' ? undefined : {},
      });
      expect(respuesta.status, `${metodo}: ${respuesta.texto}`).toBe(404);
    }

    expect(await instantanea(esc)).toBe(antes);
  });
});
