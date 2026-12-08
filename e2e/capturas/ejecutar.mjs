// Ejecuta las capturas de pantalla de la historia 021 (criterio 46; DT-11): `npm run capturas -w @aquagestion/e2e -- <etiqueta>`.
// Escrito en Node para que funcione igual en Windows, Mac y Linux (CLAUDE.md): sin `cp`, `rm` ni `mkdir -p`.
// La etiqueta (`antes`, `despues`…) nombra la carpeta de salida, `e2e/capturas/salida/<etiqueta>/`, que git ignora.

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const etiqueta = process.argv[2];
if (process.argv.length !== 3 || !etiqueta || !/^[a-z0-9-]+$/.test(etiqueta)) {
  console.error(
    'Uso: npm run capturas -w @aquagestion/e2e -- <etiqueta>   (la etiqueta solo lleva a-z, 0-9 y guion; por ejemplo «antes» o «despues»)',
  );
  process.exit(2);
}

const carpetaE2e = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const raiz = path.resolve(carpetaE2e, '..');
// En Windows `npm` y `npx` son archivos .cmd y solo se encuentran con shell; las dos órdenes son fijas (la etiqueta ya está validada y va por el entorno, no en la línea).
const conShell = process.platform === 'win32';

function correr(orden, argumentos, opciones) {
  return new Promise((resolver) => {
    const proceso = spawn(orden, argumentos, { stdio: 'inherit', shell: conShell, ...opciones });
    proceso.on('error', (error) => {
      console.error(`No se pudo ejecutar «${orden}»: ${error.message}`);
      resolver(1);
    });
    proceso.on('close', (codigo) => resolver(codigo ?? 1));
  });
}

// La API usa los contratos compilados: se compilan antes, como hace `npm run e2e`.
const compilacion = await correr('npm', ['run', 'build', '-w', '@aquagestion/contratos'], { cwd: raiz });
if (compilacion !== 0) process.exit(compilacion);

const codigo = await correr('npx', ['playwright', 'test', '-c', 'playwright.capturas.config.ts', '--trace', 'off'], {
  cwd: carpetaE2e,
  env: { ...process.env, CAPTURAS_ETIQUETA: etiqueta },
});
process.exit(codigo);
