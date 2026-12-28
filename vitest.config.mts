import os from 'node:os';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// Las pruebas corren siempre en UTC, en cualquier sistema operativo (spec 000, criterio 16): así, cualquier código
// que dependa de la zona del servidor en vez de America/Lima falla en las pruebas. Se fija aquí, antes de crear los
// procesos de prueba (pool 'forks'), que heredan esta variable de entorno.
process.env['TZ'] = 'UTC';

// NestJS necesita los metadatos de los decoradores, que esbuild/oxc no emiten: el backend usa SWC.
const swcNest = () =>
  swc.vite({
    jsc: {
      target: 'es2023',
      parser: { syntax: 'typescript', decorators: true },
      transform: { legacyDecorator: true, decoratorMetadata: true },
      keepClassNames: true,
    },
    module: { type: 'es6' },
  });

const comun = { environment: 'node' as const, env: { TZ: 'UTC' } };

// Las pruebas del backend nunca escriben en `backend/almacenamiento` (spec 005, criterio 63): su `ALMACEN_DIRECTORIO` es un directorio temporal
// fuera del repositorio, que `global-setup-almacen.ts` crea y borra (el prefijo `aqua-almacen-` es el que ese archivo exige para borrarlo).
// El número del proceso evita que dos ejecuciones a la vez compartan el directorio.
const almacenDePruebas = path.join(os.tmpdir(), `aqua-almacen-${process.pid}`);
const comunBackend = { ...comun, env: { ...comun.env, ALMACEN_DIRECTORIO: almacenDePruebas } };
const globalSetupAlmacen = './test/utilidades/global-setup-almacen.ts';

export default defineConfig({
  test: {
    pool: 'forks',
    // En la integración continua, una prueba con `.only` hace fallar la ejecución.
    allowOnly: !process.env['CI'],
    projects: [
      {
        root: 'packages/contratos',
        test: {
          ...comun,
          name: 'contratos',
          include: ['src/**/*.test.ts'],
          // Como `backend-unit`: las pruebas que recorren años de instantes superan los 5 s por defecto en la CI de Windows.
          testTimeout: 30_000,
        },
      },
      {
        root: 'eslint',
        test: {
          ...comun,
          name: 'eslint',
          include: ['*.test.mjs'],
          // Varias pruebas pasan ESLint por todo backend/src; en la CI de Windows superan los 5 s por defecto.
          testTimeout: 60_000,
          // Un archivo por vez: la ronda 13 crea y borra carpetas zz-r13-* dentro de backend/src mientras otras
          // pruebas pasan ESLint por esa carpeta (criterio 96), y en paralelo ESLint podía leer un archivo ya borrado.
          fileParallelism: false,
        },
      },
      {
        root: 'scripts',
        test: {
          ...comun,
          name: 'scripts',
          include: ['test/**/*.test.mjs'],
          exclude: ['test/integracion/**', 'test/integracion-aislada/**'],
          // Algunas pruebas crean repositorios git temporales y ejecutan git muchas veces (más lento en Windows).
          testTimeout: 60_000,
        },
      },
      {
        root: 'scripts',
        test: {
          ...comun,
          name: 'scripts-integracion',
          include: ['test/integracion/**/*.test.mjs'],
          fileParallelism: false,
          sequence: { groupOrder: 1 },
          testTimeout: 60_000,
        },
      },
      {
        // Pruebas que modifican el rol compartido `aquagestion_app` (spec 001, criterio 103): una API de pruebas que arrancara
        // mientras el rol tiene valores por defecto propios seria rechazada. Corren en serie y despues de todos los demas
        // proyectos (`sequence.groupOrder` 2; las pruebas de integracion, que usan el servidor de PostgreSQL, tienen 1), sin dejar de formar parte de `npm test`.
        root: 'scripts',
        test: {
          ...comun,
          name: 'scripts-aislado',
          include: ['test/integracion-aislada/**/*.test.mjs'],
          fileParallelism: false,
          testTimeout: 60_000,
          sequence: { groupOrder: 2 },
        },
      },
      {
        root: 'frontend',
        plugins: [react()],
        test: {
          name: 'frontend',
          environment: 'jsdom',
          env: { TZ: 'UTC' },
          include: ['src/**/*.test.{ts,tsx}'],
          setupFiles: ['./src/pruebas-preparacion.ts'],
          // Más que `asyncUtilTimeout`: así una espera agotada dice qué faltaba en pantalla.
          testTimeout: 20_000,
        },
      },
      {
        root: 'backend',
        plugins: [swcNest()],
        test: {
          ...comunBackend,
          name: 'backend-unit',
          include: ['src/**/*.test.ts', 'test/utilidades/**/*.test.ts', 'carga/**/*.test.ts'],
          // Las pruebas de propiedades recorren dos años de instantes; en la CI de Windows superan los 5 s por defecto.
          testTimeout: 30_000,
          globalSetup: [globalSetupAlmacen],
        },
      },
      {
        root: 'backend',
        plugins: [swcNest()],
        test: {
          ...comunBackend,
          name: 'backend-integracion',
          include: ['test/integracion/**/*.test.ts'],
          sequence: { groupOrder: 1 },
          // Valida DATABASE_URL_PRUEBAS (criterio 19) y migra la base de pruebas antes de cualquier prueba.
          globalSetup: ['./test/utilidades/global-setup-compartido.ts', globalSetupAlmacen],
          // Una sola base de datos: los archivos de prueba no corren en paralelo.
          fileParallelism: false,
          testTimeout: 30_000,
          // Algunos beforeAll preparan escenarios grandes (por ejemplo, la instantanea de todas las tablas del negocio en
          // configuracion/mismo-trabajo-en-base): con cada tabla nueva tardan mas y superaban los 10 s por defecto.
          hookTimeout: 60_000,
        },
      },
      {
        // Pruebas que cambian valores compartidos con otras conexiones (spec 001, criterio 107: ALTER DATABASE, ALTER ROLE ALL y
        // ALTER SYSTEM). Corren en serie y despues de todos los proyectos que usan PostgreSQL (`sequence.groupOrder` 3: las de
        // integracion tienen 1 y las que modifican el rol de la app, 2), sin dejar de formar parte de `npm test`.
        root: 'backend',
        plugins: [swcNest()],
        test: {
          ...comunBackend,
          name: 'backend-aislado',
          include: ['test/integracion-aislada/**/*.test.ts'],
          globalSetup: ['./test/utilidades/global-setup-compartido.ts', globalSetupAlmacen],
          fileParallelism: false,
          sequence: { groupOrder: 3 },
          testTimeout: 30_000,
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
