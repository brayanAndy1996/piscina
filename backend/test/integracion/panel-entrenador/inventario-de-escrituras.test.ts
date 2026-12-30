// spec: 012-panel-entrenador (pruebas protegidas)
// Actualizada por la 047a (spec 047-carnets, criterio 9 y «Pruebas protegidas existentes que cambian»; D-44 punto 2, aprobada por Bryan el 30/12/2026): `PERMITIDAS_AL_ENTRENADOR` suma `PUT /api/mi-carnet-entrenador/foto` (su propia foto, la única escritura nueva que se le abre). No se quitó ni se cambió nada más.
// Actualizada por la 030 (spec 030-caja-por-turnos, criterio 7 y «Pruebas protegidas existentes que cambian»; D-39): la escritura `POST /api/cajas/:p/reapertura` (eliminada) se reemplaza por `POST /api/cajas/:p/ajustes` (permiso AJUSTAR_CAJA, solo ADMIN) en el inventario de escrituras. No se cambió nada más.
// Actualizada por la 013 (spec 013-evaluaciones-nivel, criterio 5 y A1, aprobado por Bryan el 29/11/2026): `PERMITIDAS_AL_ENTRENADOR` pasa de `['POST /api/sesion/clave']` a las tres escrituras del entrenador (`POST /api/mis-alumnos/:p/recomendacion-nivel`, `POST /api/sesion/clave` y `PUT /api/mis-alumnos/:p/evaluacion`: HU-21 y la matriz le dan la evaluación y la recomendación). Las escrituras nuevas de recepción (`POST /api/cambios-de-nivel/:p/aprobacion` y `.../rechazo`) no dejan pasar al entrenador, así que esta misma prueba las pide con su sesión y exige 4xx sin cambios. No se quitó ni se cambió nada más.
// Actualizada por la 014 (spec 014-multimedia, criterio 7 y A1, aprobado por Bryan el 30/11/2026): `PERMITIDAS_AL_ENTRENADOR` pasa de tres a las cinco escrituras del entrenador (suma `DELETE /api/multimedia/:p` y `POST /api/multimedia/alumnos/:p`: HU-22 y la matriz le dan la subida y el borrado de las fotos que sube). La escritura nueva de recepción (`POST /api/alumnos/:p/consentimiento-imagen`) no deja pasar al entrenador, así que esta misma prueba la pide con su sesión y exige 4xx sin cambios. No se quitó ni se cambió nada más.
// Actualizada por la 041a (spec 041-entrenador-aprobaciones, criterio 30): `PERMITIDAS_AL_ENTRENADOR` suma `POST /api/mis-alumnos/:p/comentarios` y `POST /api/mis-alumnos/buscar` (no escribe). Las resoluciones nuevas de recepción no dejan pasar al entrenador, así que esta misma prueba las pide con su sesión y exige 4xx sin cambios).
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { DiscoveryService, MetadataScanner, ModulesContainer } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { puede } from '@aquagestion/contratos';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CLAVE_PERMISO, CLAVE_SOLO_SESION } from '../../../src/modulos/autenticacion/permiso.decorator';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import { instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';
import { leerPagos } from '../../utilidades/pagos';
import { rutasRegistradas } from '../../utilidades/usuarios';

// Criterio 9 (crítico, sección 2.1, DR-5): la cuenta del entrenador solo cambia su contraseña. Una prueba recorre todos los manejadores de la aplicación real con un método distinto de `GET`, `HEAD` y `OPTIONS`, fuera de `/api/a/…`, `/api/plataforma/…` y `/api/salud`, y sin `DELETE /api/sesion` (como el criterio 15 de 011): el único que el guard de permisos deja pasar al rol `ENTRENADOR` (por `@SoloSesion()` o por un
// `@Permiso` cuya fila tiene celda para `ENTRENADOR`) es `POST /api/sesion/clave`; cada uno de los demás, pedido con la sesión de un entrenador (cambio de clave hecho), sin cuerpo o con `{}` y con los parámetros de la dirección llenos con ids que existen en su academia (un alumno suyo, su matrícula, su clase, un pago, la caja), responde 4xx y no cambia ninguna fila. Si una historia futura (013, 014) agrega una
// escritura que deja pasar al entrenador, esta prueba falla hasta que su spec la agregue a la lista (`PERMITIDAS_AL_ENTRENADOR`, DT-18).
// Lecturas estrictas elegidas: el inventario sale de la metadata de Nest (`DiscoveryService` y `MetadataScanner`), con la misma regla del guard (lo declarado en el manejador manda sobre lo de la clase); se contrasta con las rutas que de verdad están registradas en Express, para que un manejador que el inventario no vea haga fallar la prueba y no pasar vacía (y hay un mínimo de escrituras encontradas); `HEAD` y
// `OPTIONS` no son escrituras; los ids de la dirección se prueban uno por uno (también el de un alumno de otro entrenador, el de uno de B, el de un pago pendiente, el de la caja, uno que no existe y uno que no es UUID); «no cambia ninguna fila» es la instantánea de todas las tablas de A y de B. La copia del inventario es de este archivo: la prueba de la 011 no se toca (DT-18).

const PERMITIDAS_AL_ENTRENADOR = [
  'DELETE /api/multimedia/:p',
  'POST /api/mis-alumnos/:p/comentarios',
  'POST /api/mis-alumnos/:p/recomendacion-nivel',
  'POST /api/mis-alumnos/buscar',
  'POST /api/multimedia/alumnos/:p',
  'POST /api/sesion/clave',
  'PUT /api/mi-carnet-entrenador/foto',
  'PUT /api/mis-alumnos/:p/evaluacion',
];
/** Las escrituras que existen hoy y que el inventario tiene que ver (si no las ve, la metadata de Nest cambió y la prueba no puede pasar vacía). */
const ESCRITURAS_QUE_EXISTEN_HOY = [
  'POST /api/asistencias/qr',
  'POST /api/asistencias/manual',
  'POST /api/asistencias/posterior',
  'POST /api/solicitudes/:p/pago-efectivo',
  'POST /api/solicitudes/:p/ajuste-monto',
  'POST /api/pagos/:p/aprobacion',
  'POST /api/pagos/:p/rechazo',
  'POST /api/cajas',
  'POST /api/cajas/:p/cierre',
  'POST /api/cajas/:p/egresos',
  'POST /api/cajas/:p/ajustes',
  'POST /api/matriculas/:p/horario',
  'POST /api/alumnos/:p/renovacion/efectivo',
  'PUT /api/alumnos/:p/renovacion/comprobante',
  'POST /api/alumnos/:p/carnet/qr',
  'PUT /api/alumnos/:p/foto',
  'POST /api/usuarios/:p/restablecer-clave',
  'POST /api/sesion/clave',
];

interface Manejador {
  metodo: string;
  /** La ruta completa con sus parámetros como `:id`. */
  ruta: string;
  /** La misma ruta con todos los parámetros como `:p`, para comparar. */
  clave: string;
  permiso: string | undefined;
  soloSesion: boolean;
  dejaPasarAlEntrenador: boolean;
  nombre: string;
}

const comoLista = (valor: unknown): string[] =>
  Array.isArray(valor) ? valor.map(String) : typeof valor === 'string' ? [valor] : [''];
const normalizarParametros = (ruta: string): string => ruta.replaceAll(/:[A-Za-z0-9_]+/g, ':p');
const unir = (...partes: string[]): string =>
  `/${partes
    .flatMap((parte) => parte.split('/'))
    .filter((parte) => parte !== '')
    .join('/')}`;

/** Todos los manejadores de ruta de la aplicación, leídos de la metadata de Nest (`@Controller`, `@Get`/`@Post`/…, `@Permiso`, `@SoloSesion`), con la regla del guard de permisos. */
function inventariar(app: NestExpressApplication): Manejador[] {
  const descubridor = new DiscoveryService(app.get(ModulesContainer));
  const escaner = new MetadataScanner();
  const manejadores: Manejador[] = [];
  for (const envoltorio of descubridor.getControllers()) {
    const instancia = envoltorio.instance as object | undefined;
    const clase = envoltorio.metatype;
    if (!instancia || typeof clase !== 'function') continue;
    for (const nombre of escaner.getAllMethodNames(Object.getPrototypeOf(instancia) as object)) {
      const manejador = (instancia as Record<string, unknown>)[nombre];
      if (typeof manejador !== 'function') continue;
      const codigoDeMetodo = Reflect.getMetadata(METHOD_METADATA, manejador) as number | undefined;
      if (codigoDeMetodo === undefined) continue;
      // Igual que `PermisosGuard`: se mira primero el manejador y después la clase; el primero que declare algo manda.
      let permiso: string | undefined;
      let soloSesion = false;
      for (const destino of [manejador, clase]) {
        permiso = Reflect.getMetadata(CLAVE_PERMISO, destino) as string | undefined;
        soloSesion = (Reflect.getMetadata(CLAVE_SOLO_SESION, destino) as boolean | undefined) === true;
        if (permiso !== undefined || soloSesion) break;
      }
      const dejaPasarAlEntrenador = soloSesion || (permiso !== undefined && puede('ENTRENADOR', permiso));
      const delControlador = comoLista(Reflect.getMetadata(PATH_METADATA, clase));
      const delManejador = comoLista(Reflect.getMetadata(PATH_METADATA, manejador));
      for (const base of delControlador) {
        for (const propia of delManejador) {
          const ruta = unir('api', base, propia);
          manejadores.push({
            metodo: RequestMethod[codigoDeMetodo] ?? String(codigoDeMetodo),
            ruta,
            clave: normalizarParametros(ruta),
            permiso,
            soloSesion,
            dejaPasarAlEntrenador,
            nombre: `${clase.name}.${nombre}`,
          });
        }
      }
    }
  }
  return manejadores;
}

const esEscritura = (metodo: string): boolean => !['GET', 'HEAD', 'OPTIONS'].includes(metodo);
const estaExenta = (m: Pick<Manejador, 'metodo' | 'ruta'>): boolean =>
  /^\/api\/(a|plataforma|salud)(\/|$)/.test(m.ruta) || (m.metodo === 'DELETE' && m.ruta === '/api/sesion');

describe('el inventario de manejadores de escritura y el entrenador (criterio 9)', () => {
  let ctx: AppCarnet;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it('el inventario ve las escrituras que existen hoy (mínimo de manejadores) y coincide con las rutas registradas en Express', () => {
    const manejadores = inventariar(ctx.app);
    const escrituras = manejadores.filter((m) => esEscritura(m.metodo));
    const delInventario = new Set(escrituras.map((m) => `${m.metodo} ${m.clave}`));

    expect(
      escrituras.length,
      'la metadata de Nest no dio manejadores: la prueba no puede pasar vacía',
    ).toBeGreaterThanOrEqual(ESCRITURAS_QUE_EXISTEN_HOY.length);
    for (const esperada of ESCRITURAS_QUE_EXISTEN_HOY) {
      expect(delInventario.has(esperada), `el inventario no ve «${esperada}»`).toBe(true);
    }
    const deExpress = new Set(
      rutasRegistradas(ctx.app)
        .filter(
          ([metodo, ruta]) =>
            esEscritura(metodo) && ruta.startsWith('/api/') && !ruta.includes('{') && !ruta.includes('*'),
        )
        .map(([metodo, ruta]) => `${metodo} ${normalizarParametros(ruta)}`),
    );
    expect([...delInventario].sort(), 'lo que Nest declara es lo que Express registró').toEqual([...deExpress].sort());
  });

  it('los únicos manejadores de escritura que el guard deja pasar al rol ENTRENADOR son los de PERMITIDAS_AL_ENTRENADOR (hoy, solo POST /api/sesion/clave)', () => {
    const quePasan = inventariar(ctx.app)
      .filter((m) => esEscritura(m.metodo) && !estaExenta(m) && m.dejaPasarAlEntrenador)
      .map((m) => `${m.metodo} ${m.clave}`)
      .sort();

    expect(quePasan).toEqual(PERMITIDAS_AL_ENTRENADOR);
  });
});

describe('lo que un entrenador logra con cada escritura (criterio 9)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let suyo: AlumnoDeAsistencia;
  let deOtro: AlumnoDeAsistencia;
  let deB: AlumnoDeAsistencia;
  let enVerificacion: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    suyo = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], nombres: 'Alma', apellidos: 'InventarioZq' });
    deOtro = await crearAlumnoDe012(esc, { claseIds: [esc.c2.id], nombres: 'Beto', apellidos: 'InventarioZq' });
    deB = await crearAlumnoDe012(esc, { claseIds: [esc.e.lunesB.id], academia: 'B', nombres: 'Cora' });
    enVerificacion = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], matricula: 'EN_VERIFICACION' });
    sesiones = sesionesDe012(ctx, esc);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it('cada escritura, pedida por un entrenador sin cuerpo o con {} y con cada id de su academia en la dirección, responde 4xx y no cambia ninguna fila', async () => {
    const pedidas = inventariar(ctx.app).filter(
      (m) =>
        esEscritura(m.metodo) &&
        !estaExenta(m) &&
        !m.dejaPasarAlEntrenador &&
        !PERMITIDAS_AL_ENTRENADOR.includes(`${m.metodo} ${m.clave}`),
    );
    const pagos = await leerPagos(esc.e.A.id);
    const ids = [
      suyo.alumnoId,
      suyo.matriculaId,
      suyo.usuarioId,
      suyo.solicitudId,
      esc.E1.id,
      esc.c1.id,
      esc.cajaA,
      pagos[0]?.id ?? randomUUID(),
      enVerificacion.alumnoId,
      enVerificacion.matriculaId,
      esc.e.plan.id,
      deOtro.alumnoId,
      deB.alumnoId,
      randomUUID(),
      'no-es-un-uuid',
    ];
    expect(pagos.length, 'hay un pago pendiente que intentar aprobar').toBeGreaterThanOrEqual(1);
    expect(pedidas.length, 'hay escrituras que pedir').toBeGreaterThanOrEqual(25);
    const antes = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);
    const fallas: string[] = [];

    for (const manejador of pedidas) {
      const conParametros = manejador.ruta.includes(':');
      for (const id of conParametros ? ids : [undefined]) {
        const ruta = id === undefined ? manejador.ruta : manejador.ruta.replaceAll(/:[A-Za-z0-9_]+/g, id);
        for (const cuerpo of [undefined, {}] as const) {
          const respuesta = await pedirCrudo(ctx.app, manejador.metodo, ruta, { cookie: sesiones.e1, cuerpo });
          if (respuesta.status < 400 || respuesta.status >= 500) {
            fallas.push(
              `${manejador.metodo} ${ruta} (${manejador.nombre}) ${cuerpo === undefined ? 'sin cuerpo' : 'con {}'}: HTTP ${respuesta.status}`,
            );
          }
        }
      }
    }

    expect(fallas, 'ninguna escritura puede dar 2xx ni error del servidor a un entrenador').toEqual([]);
    expect(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]), 'ninguna fila cambió').toEqual(antes);
  }, 240_000);
});
