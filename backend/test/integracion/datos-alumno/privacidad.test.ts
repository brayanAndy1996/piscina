// spec: 042-edicion-datos-alumno (pruebas protegidas)
import type { NestExpressApplication } from '@nestjs/platform-express';
import ExcelJS from 'exceljs';
import type request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AHORA_042,
  type AlumnoSembrado042,
  cookie042,
  crearApp042,
  crearEscenario042,
  cuerpoDesde,
  type CuerpoDeEdicion042,
  enviarDatos,
  exigirRutasDeDatos,
  leerDatos,
  sembrarAlumno042,
} from '../../utilidades/datos-alumno-042';
import {
  type DatosUnicos,
  provocarFallo,
  quitarFallo,
  sembrarAlumnoUnico,
  textosLibresDe,
  todosLosValoresDe,
} from '../../utilidades/datos-alumno-042-menores';
import type { AppInscripciones, EscenarioInscripcion } from '../../utilidades/inscripciones';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';
import { extraerTextoPdf } from '../../utilidades/pdf';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { cookieDeUsuario, pedir, rutasRegistradas } from '../../utilidades/usuarios';

// Criterio 27 (Ley 29733): los valores anteriores no salen en ninguna respuesta, y en el registro técnico no salen ni los anteriores ni los
// nuevos, tampoco con un 400, un 409 o un fallo de la base.

/** El cuerpo de una respuesta como texto, también si es un PDF o una hoja de cálculo. */
async function textoDe(peticion: request.Test): Promise<{ status: number; texto: string }> {
  const respuesta = await peticion.buffer(true).parse((flujo, listo) => {
    const trozos: Buffer[] = [];
    flujo.on('data', (trozo: Buffer) => trozos.push(trozo));
    flujo.on('end', () => listo(null, Buffer.concat(trozos)));
  });
  const cuerpo = respuesta.body as Buffer;
  const tipo = String(respuesta.headers['content-type'] ?? '');
  let texto = `${JSON.stringify(respuesta.headers)}\n${cuerpo.toString('utf8')}`;
  if (respuesta.status === 200 && tipo.includes('application/pdf')) texto += extraerTextoPdf(cuerpo).texto;
  if (respuesta.status === 200 && tipo.includes('spreadsheetml')) {
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(cuerpo as unknown as Parameters<typeof libro.xlsx.load>[0]);
    libro.eachSheet((hoja) => hoja.eachRow((fila) => (texto += JSON.stringify(fila.values))));
  }
  return { status: respuesta.status, texto };
}

/** Todas las rutas GET de la API, con cada identificador del alumno en los parámetros. Devuelve lo que respondieron a esa sesión. */
async function recorrer(
  app: NestExpressApplication,
  x: AlumnoSembrado042,
  cookie: string,
): Promise<{ ruta: string; status: number; texto: string }[]> {
  const identificadores = [x.id, x.solicitudId!, x.matriculaId!, x.cuenta!.id];
  const rutas = new Set<string>();
  for (const [metodo, patron] of rutasRegistradas(app)) {
    if (metodo !== 'GET' || patron.includes('*')) continue;
    for (const id of identificadores) {
      rutas.add(patron.replace(':nombreCorto', 'academia-a').replace(':numero', '1').replace(/:\w+/g, id));
    }
  }
  const respuestas: { ruta: string; status: number; texto: string }[] = [];
  for (const ruta of rutas) {
    respuestas.push({ ruta, ...(await textoDe(pedir(app, 'get', ruta, { cookie }))) });
  }
  return respuestas;
}

/** Las rutas y los valores que aparecen donde no deben (vacío si no hay fugas). */
function fugas(respuestas: { ruta: string; texto: string }[], valores: string[]): string[] {
  return respuestas.flatMap(({ ruta, texto }) =>
    valores.filter((valor) => texto.includes(valor)).map((valor) => `${ruta}: ${valor}`),
  );
}

const enteros = (leidosVersion: string, datos: DatosUnicos): CuerpoDeEdicion042 => ({
  version: leidosVersion,
  alumno: datos.alumno,
  fichaMedica: datos.fichaMedica,
  apoderado: datos.apoderado,
});

afterEach(quitarFallo);

// La primera aplicación del proceso fija el destino del registro para todas las demás: las dos de este archivo se crean con el mismo.
const { destino, lineas } = crearDestinoDeRegistro();

describe('criterio 27: ninguna respuesta trae los valores anteriores', () => {
  let aplicacion: AppInscripciones;
  let app: NestExpressApplication;
  let e: EscenarioInscripcion;

  beforeAll(async () => {
    aplicacion = await crearApp042({ nivelRegistro: 'trace', destinoRegistro: destino });
    app = aplicacion.app;
  });
  afterAll(async () => {
    await aplicacion.app.close();
  });
  beforeEach(async () => {
    await quitarFallo();
    e = await crearEscenario042();
  });

  it('criterio 27: después de editar todo, ni AD, S, el entrenador, el alumno, otro alumno ni el Superadmin los reciben en ninguna ruta', async () => {
    exigirRutasDeDatos(app);
    const { x, antes, despues } = await sembrarAlumnoUnico(e);
    const otro = await sembrarAlumno042(e);
    const secretaria = cookie042(e.secretariaA);
    const viejos = textosLibresDe(antes);

    // Control del recorrido: antes de editar, sí encuentra los valores de ahora.
    const previas = await recorrer(app, x, secretaria);
    expect(fugas(previas, [antes.alumno.dni]).length).toBeGreaterThan(0);
    expect(fugas(previas, [antes.fichaMedica.alergias!]).length).toBeGreaterThan(0);

    const leidos = await leerDatos(app, x.id, secretaria);
    const edicion = await enviarDatos(app, x.id, enteros(leidos.version, despues), secretaria);
    expect(edicion.status, JSON.stringify(edicion.body)).toBe(200);
    expect(fugas([{ ruta: 'PUT', texto: edicion.text }], viejos)).toEqual([]);

    const sesiones = {
      administrador: cookie042(e.adminA),
      secretaria,
      entrenador: cookie042(e.entrenadorA),
      alumno: cookieDeUsuario(x.cuenta!, AHORA_042, {}, 1),
      otroAlumno: cookie042(otro.cuenta!),
      superadmin: cookieDeSesion(e.superadmin, AHORA_042),
    };
    for (const [quien, cookie] of Object.entries(sesiones)) {
      const respuestas = await recorrer(app, x, cookie);
      expect(fugas(respuestas, viejos), quien).toEqual([]);
      if (quien === 'secretaria' || quien === 'alumno') {
        expect(fugas(respuestas, [despues.alumno.dni]).length, `${quien}: debe ver los datos nuevos`).toBeGreaterThan(
          0,
        );
      }
    }
  }, 120_000);

  it('criterio 27: tampoco los traen el 400, los 409, la respuesta sin cambios ni el 500', async () => {
    const { x, antes, despues } = await sembrarAlumnoUnico(e);
    const secretaria = cookie042(e.secretariaA);
    const viejos = textosLibresDe(antes);
    const leidos = await leerDatos(app, x.id, secretaria);
    await enviarDatos(app, x.id, enteros(leidos.version, despues), secretaria).expect(200);
    const ahora = await leerDatos(app, x.id, secretaria);

    const respuestas = [
      await enviarDatos(app, x.id, { ...cuerpoDesde(ahora), nivel: 'BASICO' }, secretaria),
      await enviarDatos(app, x.id, cuerpoDesde(leidos, { alumno: { telefono: '911222333' } }), secretaria),
      await enviarDatos(app, x.id, cuerpoDesde(ahora, { alumno: { dni: e.secretariaA.dni } }), secretaria),
      await enviarDatos(app, x.id, cuerpoDesde(ahora), secretaria),
    ];
    await provocarFallo('alumnos', 'UPDATE');
    respuestas.push(
      await enviarDatos(app, x.id, cuerpoDesde(ahora, { alumno: { telefono: '911222333' } }), secretaria),
    );

    expect(respuestas.map((r) => r.status)).toEqual([400, 409, 409, 200, 500]);
    for (const respuesta of respuestas) {
      expect(fugas([{ ruta: String(respuesta.status), texto: respuesta.text }], viejos)).toEqual([]);
    }
    const [invalida, vieja, ocupado, , fallida] = respuestas.map((r) => r.text);
    for (const texto of [invalida, vieja, ocupado, fallida]) {
      expect(fugas([{ ruta: 'error', texto: texto! }], textosLibresDe(despues))).toEqual([]);
    }
  });
});

describe('criterio 27: el registro técnico no trae los valores anteriores ni los nuevos', () => {
  let aplicacion: AppInscripciones;
  let app: NestExpressApplication;
  let e: EscenarioInscripcion;

  beforeAll(async () => {
    aplicacion = await crearApp042({ nivelRegistro: 'trace', destinoRegistro: destino });
    app = aplicacion.app;
  });
  afterAll(async () => {
    await aplicacion.app.close();
  });
  beforeEach(async () => {
    await quitarFallo();
    e = await crearEscenario042();
  });

  it('criterio 27: ni al leer, ni al guardar, ni con un 400, un 409 o un fallo de la base que lleva la fila en su mensaje', async () => {
    const { x, antes, despues } = await sembrarAlumnoUnico(e);
    const secretaria = cookie042(e.secretariaA);
    lineas.length = 0;
    const leidos = await leerDatos(app, x.id, secretaria);
    const completo = enteros(leidos.version, despues);

    const estados: number[] = [];
    const enviar = async (cuerpo: unknown) => {
      estados.push((await enviarDatos(app, x.id, cuerpo, secretaria)).status);
    };
    for (const [tabla, momento] of [
      ['alumnos', 'UPDATE'],
      ['fichas_medicas', 'UPDATE'],
      ['cambios_datos_alumno', 'INSERT'],
    ] as const) {
      await provocarFallo(tabla, momento);
      await enviar(completo);
      await quitarFallo();
    }
    await enviar({ ...completo, nivel: 'BASICO' });
    await enviar({ ...completo, alumno: { ...completo.alumno, telefono: '123' } });
    await enviar({ ...completo, version: '0'.repeat(64) });
    await enviar({ ...completo, alumno: { ...completo.alumno, dni: e.secretariaA.dni } });
    await enviar(completo);

    expect(estados).toEqual([500, 500, 500, 400, 400, 409, 409, 200]);
    const registro = lineas.join('\n');
    expect(registro, 'el registro debe tener los errores de los fallos provocados').toContain('Error no controlado');
    for (const valor of [...todosLosValoresDe(antes), ...todosLosValoresDe(despues)]) {
      expect(registro).not.toContain(valor);
    }
  });
});
