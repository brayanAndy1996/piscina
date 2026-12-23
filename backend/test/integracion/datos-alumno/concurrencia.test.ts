// spec: 042-edicion-datos-alumno (pruebas protegidas)
import type { NestExpressApplication } from '@nestjs/platform-express';
import pg from 'pg';
import type request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo, urlPropietarioPruebas } from '../../utilidades/base-datos';
import { LIMITE_DE_SEGURIDAD_MS } from '../../utilidades/carreras';
import {
  type AlumnoSembrado042,
  auditoriaDeEdiciones,
  type CambiosDelCuerpo042,
  cookie042,
  crearApp042,
  crearEscenario042,
  cuerpoDesde,
  enviarDatos,
  fotoDeDatos,
  leerDatos,
  sembrarAlumno042,
} from '../../utilidades/datos-alumno-042';
import type { AppInscripciones, EscenarioInscripcion } from '../../utilidades/inscripciones';
import { crearUsuarioDePrueba, dniInventado, leerUsuario, type UsuarioDePrueba } from '../../utilidades/usuarios';

// Criterios 11 (dos personas a la vez) y 10 (dos envíos iguales a la vez).

let aplicacion: AppInscripciones;
let app: NestExpressApplication;
let e: EscenarioInscripcion;
let secretaria2: UsuarioDePrueba;
let x: AlumnoSembrado042;

beforeAll(async () => {
  aplicacion = await crearApp042();
  app = aplicacion.app;
});
afterAll(async () => {
  await aplicacion.app.close();
});
beforeEach(async () => {
  e = await crearEscenario042();
  secretaria2 = await crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'SECRETARIA' });
  x = await sembrarAlumno042(e, { menor: true });
});

const s = () => cookie042(e.secretariaA);
const s2 = () => cookie042(secretaria2);

/**
 * Retiene la fila del alumno en una transacción propia, lanza las peticiones, espera a que todas queden esperando ese bloqueo (directa o
 * transitivamente) o a que alguna responda, y la libera. Así las peticiones se cruzan siempre, sin depender de tiempos.
 */
async function conAlumnoRetenido(
  alumnoId: string,
  enviar: (() => request.Test)[],
): Promise<{ respuestas: request.Response[]; todasEsperaron: boolean }> {
  const retenedor = new pg.Client({ connectionString: urlPropietarioPruebas() });
  const vigia = new pg.Client({ connectionString: urlPropietarioPruebas() });
  await retenedor.connect();
  await vigia.connect();
  try {
    await retenedor.query('BEGIN');
    await retenedor.query("SELECT set_config('app.academia_id', $1, true)", [e.A.id]);
    const { rows } = await retenedor.query('SELECT pg_backend_pid() AS pid');
    const pid = (rows[0] as { pid: number }).pid;
    await retenedor.query('SELECT id FROM alumnos WHERE id = $1::uuid FOR UPDATE', [alumnoId]);

    let terminadas = 0;
    const peticiones = enviar.map((crear) => {
      const peticion = Promise.resolve(crear()).finally(() => {
        terminadas += 1;
      });
      peticion.catch(() => undefined);
      return peticion;
    });
    let todasEsperaron = false;
    const limite = Date.now() + LIMITE_DE_SEGURIDAD_MS;
    while (terminadas === 0 && Date.now() < limite) {
      const cadena = await vigia.query(
        `WITH RECURSIVE cadena(pid) AS (
           SELECT pid FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))
           UNION
           SELECT a.pid FROM pg_stat_activity a JOIN cadena c ON c.pid = ANY(pg_blocking_pids(a.pid)))
         SELECT count(*)::int AS n FROM cadena`,
        [pid],
      );
      if ((cadena.rows[0] as { n: number }).n >= peticiones.length) {
        todasEsperaron = true;
        break;
      }
      await new Promise((resolver) => setTimeout(resolver, 5));
    }
    await retenedor.query('ROLLBACK');
    return { respuestas: await Promise.all(peticiones), todasEsperaron };
  } finally {
    await retenedor.query('ROLLBACK').catch(() => undefined);
    await retenedor.end();
    await vigia.end();
  }
}

const codigoDeRespuesta = (r: request.Response): unknown => (r.body as { codigo?: unknown }).codigo;

describe('criterio 11: dos personas a la vez', () => {
  it('criterio 11: S guarda el celular y S2, con la versión que abrió, las alergias: 409 DATOS_CAMBIARON sin escribir nada', async () => {
    const abiertoPorS = await leerDatos(app, x.id, s());
    const abiertoPorS2 = await leerDatos(app, x.id, s2());
    await enviarDatos(app, x.id, cuerpoDesde(abiertoPorS, { alumno: { telefono: '911222333' } }), s()).expect(200);
    const antes = await fotoDeDatos(e.A.id);

    const respuesta = await enviarDatos(
      app,
      x.id,
      cuerpoDesde(abiertoPorS2, { fichaMedica: { alergias: 'Polvo' } }),
      s2(),
    );

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(409);
    expect(codigoDeRespuesta(respuesta)).toBe('DATOS_CAMBIARON');
    expect(await fotoDeDatos(e.A.id)).toEqual(antes);
  });

  it.each<[string, () => CambiosDelCuerpo042]>([
    ['el DNI ya lo tiene una secretaria', () => ({ alumno: { dni: e.secretariaA.dni } })],
    ['un menor se quedaría sin apoderado', () => ({ apoderado: null })],
    ['la fecha es futura', () => ({ alumno: { fechaNacimiento: '2027-01-01' } })],
  ])('criterio 11: con la versión vieja se responde DATOS_CAMBIARON antes que si %s', async (_caso, cambios) => {
    const leidos = await leerDatos(app, x.id, s());
    await enviarDatos(app, x.id, cuerpoDesde(leidos, { alumno: { telefono: '911222333' } }), s()).expect(200);
    const antes = await fotoDeDatos(e.A.id);

    const respuesta = await enviarDatos(app, x.id, cuerpoDesde(leidos, cambios()), s2());

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(409);
    expect(codigoDeRespuesta(respuesta)).toBe('DATOS_CAMBIARON');
    expect(await fotoDeDatos(e.A.id)).toEqual(antes);
  });

  it.each([
    ['el nivel', "UPDATE alumnos SET nivel = 'AVANZADO' WHERE id = $1::uuid"],
    ['la foto', "UPDATE alumnos SET foto_clave = 'academias/x/alumnos/y/foto-otra.jpg' WHERE id = $1::uuid"],
    ['el estado', "UPDATE alumnos SET estado = 'ALUMNO_VENCIDO' WHERE id = $1::uuid"],
    [
      'el horario (las clases usadas de su matrícula)',
      'UPDATE matriculas SET clases_usadas = 3 WHERE alumno_id = $1::uuid',
    ],
  ])('criterio 11: un cambio de %s entre abrir y guardar no produce 409', async (_caso, sql) => {
    const leidos = await leerDatos(app, x.id, s());
    await ejecutarComo('propietario', sql, [x.id], { academiaId: e.A.id });

    const respuesta = await enviarDatos(app, x.id, cuerpoDesde(leidos, { alumno: { telefono: '911222333' } }), s());

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  });

  it.each<[string, CambiosDelCuerpo042, CambiosDelCuerpo042]>([
    ['el celular y las alergias', { alumno: { telefono: '911222333' } }, { fichaMedica: { alergias: 'Polvo' } }],
    ['los nombres y el apoderado', { alumno: { nombres: 'Valentina' } }, { apoderado: { telefono: '944555666' } }],
  ])('criterio 11: cruzadas, %s: un 200 y un 409, y queda solo lo del 200', async (_caso, deS, deS2) => {
    const leidos = await leerDatos(app, x.id, s());
    const cuerpos = [cuerpoDesde(leidos, deS), cuerpoDesde(leidos, deS2)];

    const { respuestas, todasEsperaron } = await conAlumnoRetenido(x.id, [
      () => enviarDatos(app, x.id, cuerpos[0], s()),
      () => enviarDatos(app, x.id, cuerpos[1], s2()),
    ]);

    expect(todasEsperaron, 'las dos escrituras deben esperar la fila del alumno').toBe(true);
    expect(respuestas.map((r) => r.status).sort()).toEqual([200, 409]);
    const perdedora = respuestas.find((r) => r.status === 409)!;
    expect(codigoDeRespuesta(perdedora)).toBe('DATOS_CAMBIARON');
    const ganadora = respuestas.findIndex((r) => r.status === 200);
    const despues = await leerDatos(app, x.id, s());
    expect(cuerpoDesde(despues, { version: leidos.version })).toEqual(cuerpos[ganadora]);
    expect(await auditoriaDeEdiciones(e.A.id)).toHaveLength(1);
  });

  it('criterio 11: en 10 rondas de dos ediciones distintas simultáneas hay siempre un 200 y un 409, sin 500 ni 40P01', async () => {
    for (let ronda = 0; ronda < 10; ronda++) {
      const leidos = await leerDatos(app, x.id, s());
      const digito = String(ronda).padStart(3, '0');
      const deS: CambiosDelCuerpo042 =
        ronda % 2 === 0
          ? { alumno: { telefono: `911222${digito}` } }
          : { alumno: { nombres: `Valentina ${'x'.repeat(ronda)}`, dni: dniInventado() } };
      const deS2: CambiosDelCuerpo042 =
        ronda % 3 === 0
          ? { fichaMedica: { alergias: `Polvo ${ronda}` } }
          : { apoderado: { telefono: `944555${digito}` } };

      const respuestas = await Promise.all([
        enviarDatos(app, x.id, cuerpoDesde(leidos, deS), s()),
        enviarDatos(app, x.id, cuerpoDesde(leidos, deS2), s2()),
      ]);

      expect(
        respuestas.map((r) => r.status).sort(),
        `ronda ${ronda}: ${respuestas.map((r) => JSON.stringify(r.body)).join(' ')}`,
      ).toEqual([200, 409]);
      expect(codigoDeRespuesta(respuestas.find((r) => r.status === 409)!)).toBe('DATOS_CAMBIARON');
    }
    expect(await auditoriaDeEdiciones(e.A.id)).toHaveLength(10);
  });
});

describe('criterio 10: dos envíos iguales a la vez', () => {
  it.each<[string, () => CambiosDelCuerpo042, number]>([
    ['un cambio de celular', () => ({ alumno: { telefono: '911222333' } }), 0],
    ['un cambio de DNI', () => ({ alumno: { dni: dniInventado() } }), 1],
  ])(
    'criterio 10: %s enviado dos veces a la vez deja una sola edición y una sola entrada',
    async (_caso, cambios, versionEsperada) => {
      const leidos = await leerDatos(app, x.id, s());
      const cuerpo = cuerpoDesde(leidos, cambios());

      const { respuestas, todasEsperaron } = await conAlumnoRetenido(x.id, [
        () => enviarDatos(app, x.id, cuerpo, s()),
        () => enviarDatos(app, x.id, cuerpo, s()),
      ]);

      expect(todasEsperaron, 'las dos peticiones deben cruzarse').toBe(true);
      expect(
        respuestas.map((r) => r.status),
        JSON.stringify(respuestas.map((r) => r.body as unknown)),
      ).toEqual([200, 200]);
      const cuantos = respuestas.map((r) => (r.body as { cambios: string[] }).cambios.length).sort();
      expect(cuantos).toEqual([0, 1]);
      expect(await auditoriaDeEdiciones(e.A.id)).toHaveLength(1);
      expect((await leerUsuario(e.A.id, x.cuenta!.id))?.version_token).toBe(versionEsperada);
    },
  );
});
