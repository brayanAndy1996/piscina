// spec: 042-edicion-datos-alumno (pruebas protegidas)
import { VERSION_CONSENTIMIENTOS } from '@aquagestion/contratos';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AHORA_042,
  type AlumnoSembrado042,
  type CambiosDelCuerpo042,
  cookie042,
  crearApp042,
  crearEscenario042,
  cuerpoDesde,
  type DatosLeidos042,
  enviarDatos,
  fotoDeDatos,
  leerDatos,
  sembrarAlumno042,
} from '../../utilidades/datos-alumno-042';
import { apoderadoNuevo, cambiosAMenor, consentimientosDe } from '../../utilidades/datos-alumno-042-menores';
import {
  type AppInscripciones,
  camposConError,
  type EscenarioInscripcion,
  type Objeto,
} from '../../utilidades/inscripciones';

// Criterio 24 (bordes de America/Lima con TZ=Asia/Tokyo). La medianoche de Lima del 15/12/2026 son las 05:00Z: en Tokio y en UTC ya es
// 15 un rato antes, así que un cálculo con la zona del proceso o con la fecha UTC falla aquí.

const VISPERA = new Date('2026-12-15T04:59:59.999Z');
const MEDIANOCHE = new Date('2026-12-15T05:00:00.000Z');
/** Cumple 18 el 15/12/2026. */
const CUMPLE_EL_15 = '2008-12-15';

const ZONA_ORIGINAL = process.env['TZ'];
let aplicacion: AppInscripciones;
let app: NestExpressApplication;
let e: EscenarioInscripcion;

beforeAll(async () => {
  process.env['TZ'] = 'Asia/Tokyo';
  aplicacion = await crearApp042();
  app = aplicacion.app;
});
afterAll(async () => {
  await aplicacion.app.close();
  if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
  else process.env['TZ'] = ZONA_ORIGINAL;
});
beforeEach(async () => {
  process.env['TZ'] = 'Asia/Tokyo';
  aplicacion.reloj.fijar(AHORA_042);
  e = await crearEscenario042();
});

/** Mueve el reloj y devuelve una sesión de secretaria firmada en ese instante. */
function en(instante: Date): string {
  aplicacion.reloj.fijar(instante);
  return cookie042(e.secretariaA, instante);
}

const leerEn = (instante: Date, x: AlumnoSembrado042): Promise<DatosLeidos042> => leerDatos(app, x.id, en(instante));

async function guardarEn(
  instante: Date,
  x: AlumnoSembrado042,
  leidos: DatosLeidos042,
  cambios: CambiosDelCuerpo042,
): Promise<request.Response> {
  return enviarDatos(app, x.id, cuerpoDesde(leidos, cambios), en(instante));
}

async function exigir400En(
  instante: Date,
  x: AlumnoSembrado042,
  cambios: CambiosDelCuerpo042,
  campo: string,
): Promise<void> {
  const leidos = await leerEn(instante, x);
  const antes = await fotoDeDatos(e.A.id);

  const respuesta = await guardarEn(instante, x, leidos, cambios);

  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(400);
  expect(camposConError({ body: respuesta.body as Objeto })).toContain(campo);
  expect(await fotoDeDatos(e.A.id)).toEqual(antes);
}

async function exigir200En(instante: Date, x: AlumnoSembrado042, cambios: CambiosDelCuerpo042): Promise<void> {
  const leidos = await leerEn(instante, x);
  const respuesta = await guardarEn(instante, x, leidos, cambios);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
}

describe('criterio 24: bordes de Lima con TZ=Asia/Tokyo', () => {
  it('control: el proceso corre en Tokio, donde la víspera de Lima ya es el día 15', () => {
    expect(new Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('Asia/Tokyo');
    expect(VISPERA.getDate()).toBe(15);
    expect(MEDIANOCHE.getTime() - VISPERA.getTime()).toBe(1);
  });

  it('criterio 24: «hoy» es la fecha de Lima', async () => {
    const x = await sembrarAlumno042(e);

    expect((await leerEn(VISPERA, x)).hoy).toBe('2026-12-14');
    expect((await leerEn(MEDIANOCHE, x)).hoy).toBe('2026-12-15');
  });

  it('criterio 24: a las 23:59:59.999 de la víspera de sus 18 es menor (no se le quita el apoderado)', async () => {
    const x = await sembrarAlumno042(e, { menor: true, fechaNacimiento: CUMPLE_EL_15 });

    await exigir400En(VISPERA, x, { apoderado: null }, 'apoderado');
  });

  it('criterio 24: el cumpleaños cae entre abrir y guardar y decide la hora de guardar: a las 00:00 ya es mayor', async () => {
    const x = await sembrarAlumno042(e, { menor: true, fechaNacimiento: CUMPLE_EL_15 });
    const leidos = await leerEn(VISPERA, x);

    const respuesta = await guardarEn(MEDIANOCHE, x, leidos, { apoderado: null });

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect((await leerEn(MEDIANOCHE, x)).apoderado).toBeNull();
  });

  it('criterio 24: poner la fecha de quien cumple 18 mañana es pasar a ser menor (pide la confirmación)', async () => {
    const x = await sembrarAlumno042(e, { apoderado: true });

    await exigir400En(VISPERA, x, { alumno: { fechaNacimiento: CUMPLE_EL_15 } }, 'confirmacionDelApoderado');
    await exigir200En(VISPERA, x, {
      alumno: { fechaNacimiento: CUMPLE_EL_15 },
      confirmacionDelApoderado: { version: VERSION_CONSENTIMIENTOS },
    });
  });

  it('criterio 24: la misma fecha a las 00:00 ya es de un mayor: no pide apoderado ni confirmación', async () => {
    const x = await sembrarAlumno042(e);
    const consentimientos = await consentimientosDe(e.A.id, x.id);

    await exigir400En(MEDIANOCHE, x, { apoderado: apoderadoNuevo() }, 'apoderado');
    await exigir200En(MEDIANOCHE, x, { alumno: { fechaNacimiento: CUMPLE_EL_15 } });

    expect(await consentimientosDe(e.A.id, x.id)).toEqual(consentimientos);
  });

  it('criterio 24: nacida un 29 de febrero, el 28 de un año no bisiesto a las 23:59:59.999 sigue siendo menor y el 1 de marzo ya es mayor', async () => {
    const x = await sembrarAlumno042(e, { menor: true, fechaNacimiento: '2008-02-29' });
    const ultimoDeFebrero = new Date('2026-03-01T04:59:59.999Z');
    const primeroDeMarzo = new Date('2026-03-01T05:00:00.000Z');

    await exigir400En(ultimoDeFebrero, x, { apoderado: null }, 'apoderado');
    await exigir200En(primeroDeMarzo, x, { apoderado: null });
  });

  it('criterio 24: la fecha de mañana en Lima es futura (400) y a las 00:00 ya se acepta', async () => {
    const x = await sembrarAlumno042(e);
    const cambios = cambiosAMenor({ alumno: { fechaNacimiento: '2026-12-15' } });

    await exigir400En(VISPERA, x, cambios, 'alumno.fechaNacimiento');
    await exigir200En(MEDIANOCHE, x, cambios);
  });

  it('criterio 24: cien años justos se aceptan y un día más es 400, contando con la fecha de Lima', async () => {
    const x = await sembrarAlumno042(e);
    const otro = await sembrarAlumno042(e);
    const tercero = await sembrarAlumno042(e);

    await exigir200En(VISPERA, x, { alumno: { fechaNacimiento: '1926-12-14' } });
    await exigir400En(VISPERA, otro, { alumno: { fechaNacimiento: '1926-12-13' } }, 'alumno.fechaNacimiento');
    await exigir400En(MEDIANOCHE, tercero, { alumno: { fechaNacimiento: '1926-12-14' } }, 'alumno.fechaNacimiento');
  });
});
