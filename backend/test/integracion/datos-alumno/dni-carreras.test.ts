// spec: 042-edicion-datos-alumno (pruebas protegidas)
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type AlumnoSembrado042,
  auditoriaDeEdiciones,
  cookie042,
  crearApp042,
  crearEscenario042,
  fotoDeDatos,
  sembrarAlumno042,
} from '../../utilidades/datos-alumno-042';
import {
  detalles,
  exigirDnisCoherentes,
  prepararCambioDeDni,
  type Resp,
  resumen,
  retenerDni,
  retenerEscrituras,
} from '../../utilidades/datos-alumno-042-dni';
import {
  type AppInscripciones,
  conRetencion,
  cuerpoInscripcion,
  type EscenarioInscripcion,
  leerAlumnos,
  rutaPublica,
} from '../../utilidades/inscripciones';
import type { Retenedor } from '../../utilidades/planes-clases';
import { crearUsuarioDePrueba, dniInventado, leerUsuarios, type UsuarioDePrueba } from '../../utilidades/usuarios';

// Criterio 17: carreras por un DNI, deterministas y en los dos órdenes. La prueba retiene las escrituras (o el bloqueo consultivo del
// DNI), envía las operaciones una tras otra esperando a que cada una quede en la cola y recién entonces suelta.

let ctx: AppInscripciones;
let app: NestExpressApplication;
let e: EscenarioInscripcion;
let secretaria2: UsuarioDePrueba;
let x: AlumnoSembrado042;

beforeAll(async () => {
  ctx = await crearApp042();
  app = ctx.app;
});
afterAll(async () => {
  await ctx?.http.cerrar();
});
beforeEach(async () => {
  e = await crearEscenario042();
  secretaria2 = await crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'SECRETARIA' });
  x = await sembrarAlumno042(e);
});

const s = () => cookie042(e.secretariaA);
const s2 = () => cookie042(secretaria2);

/** Envía en orden (la primera llega primero a la cola) y devuelve las respuestas en el orden de `enviar`, ya sin 500 ni DNI repetido. */
async function cruzar(
  retener: (retenedor: Retenedor) => Promise<void>,
  enviar: (() => Promise<Resp>)[],
): Promise<Resp[]> {
  const { resultados, todasEsperaron } = await conRetencion({
    academiaId: e.A.id,
    retener,
    enviar,
    enOrden: true,
    liberar: 'COMMIT',
  });
  expect(todasEsperaron, `las operaciones debían cruzarse: ${resultados.map((r) => r.texto).join(' ')}`).toBe(true);
  for (const r of resultados) expect(r.status, r.texto).toBeLessThan(500);
  await exigirDnisCoherentes(e.A.id);
  return resultados;
}

const enOrden = <T>(primeroElCambio: boolean, cambio: T, otra: T): T[] =>
  primeroElCambio ? [cambio, otra] : [otra, cambio];
const separar = <T>(primeroElCambio: boolean, [a, b]: T[]): [T, T] => (primeroElCambio ? [a!, b!] : [b!, a!]);
const ORDENES = [
  ['el cambio llega primero', true],
  ['la otra operación llega primero', false],
] as const;

describe('criterio 17: dos alumnos pasan a N a la vez', () => {
  it.each(['X llega primero', 'Y llega primero'])('criterio 17: %s: un 200 y un 409 DNI_EN_USO', async (orden) => {
    const y = await sembrarAlumno042(e);
    const n = dniInventado();
    const deX = await prepararCambioDeDni(app, x.id, s(), n);
    const deY = await prepararCambioDeDni(app, y.id, s2(), n);

    const respuestas = await cruzar(retenerEscrituras, orden === 'X llega primero' ? [deX, deY] : [deY, deX]);

    expect(respuestas.map(resumen)).toEqual([
      [200, undefined],
      [409, 'DNI_EN_USO'],
    ]);
    expect(detalles(respuestas[1]!)).toEqual({ en: 'ALUMNO' });
    expect((await leerAlumnos(e.A.id)).filter((a) => a.dni === n)).toHaveLength(1);
    expect(await auditoriaDeEdiciones(e.A.id)).toHaveLength(1);
  });
});

describe('criterio 17: editar a N y una inscripción con N a la vez', () => {
  const vias = [
    ['pública', undefined],
    ['de recepción', 'secretaria'],
  ] as const;

  describe.each(vias)('inscripción %s', (_via, quien) => {
    it.each(ORDENES)('criterio 17: %s: gana una sola', async (_orden, primeroElCambio) => {
      const n = dniInventado();
      const cuerpo = await cuerpoInscripcion(e, { sobre: { alumno: { dni: n } } });
      const cookie = quien ? s2() : undefined;
      const inscribir = async (): Promise<Resp> => {
        const r = await ctx.http.post(rutaPublica('academia-a', '/inscripcion'), cuerpo, { cookie });
        return { status: r.status, body: r.body ?? {}, texto: r.texto };
      };
      const cambiar = await prepararCambioDeDni(app, x.id, s(), n);

      const resultados = await cruzar(retenerEscrituras, enOrden(primeroElCambio, cambiar, inscribir));
      const [cambio, inscripcion] = separar(primeroElCambio, resultados);

      if (primeroElCambio) {
        expect(resumen(cambio)).toEqual([200, undefined]);
        expect(resumen(inscripcion), inscripcion.texto).toEqual([409, 'DNI_YA_REGISTRADO']);
      } else {
        expect(inscripcion.status, inscripcion.texto).toBe(201);
        expect(resumen(cambio), cambio.texto).toEqual([409, 'DNI_EN_USO']);
        expect(detalles(cambio)).toEqual({ en: 'INSCRIPCION' });
      }
      expect((await leerAlumnos(e.A.id)).filter((a) => a.dni === n)).toHaveLength(1);
    });
  });
});

describe('criterio 17: editar a N y crear a un trabajador con N a la vez', () => {
  it.each(ORDENES)('criterio 17: %s: gana una sola', async (_orden, primeroElCambio) => {
    const n = dniInventado();
    const crear = async (): Promise<Resp> => {
      const r = await ctx.http.post(
        '/api/usuarios',
        { dni: n, nombres: 'Persona', apellidos: 'De Prueba', rol: 'ENTRENADOR' },
        { cookie: cookie042(e.adminA) },
      );
      return { status: r.status, body: r.body ?? {}, texto: r.texto };
    };
    const cambiar = await prepararCambioDeDni(app, x.id, s(), n);

    const resultados = await cruzar(retenerEscrituras, enOrden(primeroElCambio, cambiar, crear));
    const [cambio, creacion] = separar(primeroElCambio, resultados);

    if (primeroElCambio) {
      expect(resumen(cambio)).toEqual([200, undefined]);
      expect(resumen(creacion), creacion.texto).toEqual([409, 'DNI_EN_USO']);
    } else {
      expect(creacion.status, creacion.texto).toBe(201);
      expect(resumen(cambio), cambio.texto).toEqual([409, 'DNI_EN_USO']);
      expect(detalles(cambio)).toEqual({ en: 'PERSONAL' });
    }
    const conN = [...(await leerAlumnos(e.A.id)), ...(await leerUsuarios(e.A.id)).filter((u) => u.rol !== 'ALUMNO')];
    expect(conN.filter((fila) => fila.dni === n)).toHaveLength(1);
  });
});

describe('criterio 17: X pasa de V a N mientras Y pasa de N a V', () => {
  // Con dos DNI, quien los bloquee en un orden distinto para cada persona se cruza si la prueba retiene uno de los dos.
  it.each([
    ['V', 'X'],
    ['V', 'Y'],
    ['N', 'X'],
    ['N', 'Y'],
  ] as const)(
    'criterio 17: con el DNI %s retenido y %s primero: ninguno queda repetido y no hay 40P01',
    async (retenido, primero) => {
      const y = await sembrarAlumno042(e);
      const deX = await prepararCambioDeDni(app, x.id, s(), y.dni);
      const deY = await prepararCambioDeDni(app, y.id, s2(), x.dni);
      const antes = await fotoDeDatos(e.A.id);

      const respuestas = await cruzar(
        retenerDni(e.A.id, retenido === 'V' ? x.dni : y.dni),
        primero === 'X' ? [deX, deY] : [deY, deX],
      );

      expect(respuestas.map(resumen)).toEqual([
        [409, 'DNI_EN_USO'],
        [409, 'DNI_EN_USO'],
      ]);
      expect(respuestas.map(detalles)).toEqual([{ en: 'ALUMNO' }, { en: 'ALUMNO' }]);
      expect(await fotoDeDatos(e.A.id)).toEqual(antes);
    },
  );
});

describe('criterio 17: V queda libre', () => {
  it('criterio 17: una inscripción con V que espera a que termine el cambio de V a N se acepta después', async () => {
    const n = dniInventado();
    const cuerpo = await cuerpoInscripcion(e, { sobre: { alumno: { dni: x.dni } } });
    const inscribir = async (): Promise<Resp> => {
      const r = await ctx.http.post(rutaPublica('academia-a', '/inscripcion'), cuerpo);
      return { status: r.status, body: r.body ?? {}, texto: r.texto };
    };
    const cambiar = await prepararCambioDeDni(app, x.id, s(), n);

    const [cambio, inscripcion] = await cruzar(retenerEscrituras, [cambiar, inscribir]);

    expect(resumen(cambio!)).toEqual([200, undefined]);
    expect(inscripcion!.status, inscripcion!.texto).toBe(201);
    const alumnos = await leerAlumnos(e.A.id);
    expect(alumnos.find((a) => a.id === x.id)?.dni).toBe(n);
    expect(alumnos.filter((a) => a.dni === x.dni)).toHaveLength(1);
  });
});
