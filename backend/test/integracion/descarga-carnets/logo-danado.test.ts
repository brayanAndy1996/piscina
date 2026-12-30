// spec: 047-carnets (pruebas protegidas)
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { urlAppPruebas } from '../../utilidades/base-datos';
import { pngSolido, pngTransparente, sembrarLogo, trozoPng } from '../../utilidades/escenario-logo';
import { borrarDirectorio, cargarAlmacen, directorioTemporal } from '../../utilidades/inscripciones-005b';
import { contarPaginasPdf, extraerTextoPdf, tieneFormaDePdf } from '../../utilidades/pdf';
import { claimsDeUsuario, firmarTokenAcademia, NOMBRE_COOKIE_ACADEMIA } from '../../utilidades/usuarios';
import { type Escenario035, sembrarBase } from '../asistencia-entrenadores/utilidades';
import { type AlumnoSembrado, AlmacenEspia, enA, RUTA_PDF, sembrarAlumnos } from './utilidades';

// «Definiciones» de la spec («Sin logo: la academia no tiene logo o su archivo no se puede leer») y criterios 22, 38 y 40: un logo dañado en el almacén no
// puede tumbar la API ni salir como dorso, ni en el lote ni en el PDF individual del alumno (008a).
//
// La API corre como proceso hijo (el `main.js` compilado, como en `arranque/rechazos-proceso.test.ts`), con los generadores reales: si un logo la tumba
// (`pdfkit` descomprime un PNG con transparencia en una llamada de retorno, donde un error no se puede atrapar), se cae el hijo y no la suite. Usa el reloj
// real, así que las mensualidades se siembran en el mes en curso de Lima.

const raiz = path.resolve(__dirname, '..', '..', '..', '..');
const carpetaBackend = path.join(raiz, 'backend');
const TIEMPO_COMPILACION = 240_000;
const TIEMPO_ARRANQUE = 90_000;

// En producción la API exige un secreto que no sea el público de las pruebas.
const SECRETO = randomBytes(48).toString('base64url');

let carpetaSalida = '';
let almacenDir = '';
let almacen: AlmacenEspia;
let hijo: ChildProcess | undefined;
let salida = '';
let puerto = 0;

const vivo = () => hijo !== undefined && hijo.exitCode === null && hijo.signalCode === null;
const cola = () => salida.split('\n').slice(-12).join('\n').slice(-2000);

async function puertoLibre(): Promise<number> {
  return new Promise((resolver, rechazar) => {
    const servidor = net.createServer();
    servidor.once('error', rechazar);
    servidor.listen(0, '127.0.0.1', () => {
      const { port } = servidor.address() as net.AddressInfo;
      servidor.close(() => resolver(port));
    });
  });
}

function compilar(destino: string): void {
  const tsc = path.join(raiz, 'node_modules', 'typescript', 'bin', 'tsc');
  const resultado = spawnSync(
    process.execPath,
    [tsc, '-p', path.join(carpetaBackend, 'tsconfig.build.json'), '--outDir', destino, '--noEmitOnError', 'false'],
    { cwd: carpetaBackend, encoding: 'utf8', timeout: TIEMPO_COMPILACION },
  );
  if (!fs.existsSync(path.join(destino, 'main.js'))) {
    throw new Error(`No se pudo compilar el backend para la prueba.\n${resultado.stdout}\n${resultado.stderr}`);
  }
}

async function arrancar(): Promise<void> {
  if (vivo()) return;
  salida = '';
  puerto = await puertoLibre();
  hijo = spawn(process.execPath, [path.join(carpetaSalida, 'main.js')], {
    cwd: carpetaBackend,
    env: {
      ...process.env,
      DATABASE_URL_APP: urlAppPruebas(),
      JWT_SECRETO: SECRETO,
      SUPERADMIN_CORREO: 'dueno@aquagestion.test',
      SUPERADMIN_NOMBRE: 'Dueño del proceso',
      PUERTO_API: String(puerto),
      NODE_ENV: 'production',
      TAREAS_PROGRAMADAS: 'inactivas',
      ALMACEN_DIRECTORIO: almacenDir,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  hijo.stdout?.on('data', (trozo: Buffer) => (salida += trozo.toString('utf8')));
  hijo.stderr?.on('data', (trozo: Buffer) => (salida += trozo.toString('utf8')));
  const limite = Date.now() + TIEMPO_ARRANQUE - 5_000;
  while (Date.now() < limite && vivo()) {
    try {
      await fetch(`http://127.0.0.1:${puerto}/api/salud`);
      return;
    } catch {
      await new Promise((resolver) => setTimeout(resolver, 250));
    }
  }
  throw new Error(`La API no atendió GET /api/salud.\n${cola()}`);
}

/** El PNG con la misma cabecera y los datos (`IDAT`) alterados: la cabecera zlib es válida y lo que sigue, no. */
function danarDatos(png: Buffer): Buffer {
  const trozos: Buffer[] = [png.subarray(0, 8)];
  for (let posicion = 8; posicion < png.length;) {
    const largo = png.readUInt32BE(posicion);
    const tipo = png.toString('latin1', posicion + 4, posicion + 8);
    if (tipo === 'IDAT') {
      const basura = Buffer.alloc(largo, 0xff);
      basura[0] = 0x78;
      basura[1] = 0x9c;
      trozos.push(trozoPng(tipo, basura));
    } else {
      trozos.push(png.subarray(posicion, posicion + 12 + largo));
    }
    posicion += 12 + largo;
  }
  return Buffer.concat(trozos);
}

const DANADOS: [string, () => Promise<Buffer>][] = [
  [
    'un PNG con transparencia, cabecera válida y datos corruptos',
    async () => {
      const png = await pngTransparente(200, 160);
      expect(png[25], 'control: es un PNG RGBA').toBe(6);
      return danarDatos(png);
    },
  ],
  [
    'un PNG sin transparencia, cabecera válida y datos corruptos',
    async () => {
      const png = await pngSolido(200, 160);
      expect(png[25], 'control: es un PNG RGB').toBe(2);
      return danarDatos(png);
    },
  ],
  ['un archivo que no es un PNG', () => Promise.resolve(Buffer.from('<html>esto no es una imagen</html>'.repeat(20)))],
];

const enLimaHoy = () => new Date(Date.now() - 5 * 3600_000);

describe('un logo dañado en el almacén, con la API en un proceso aparte', () => {
  let esc: Escenario035;
  let alumno: AlumnoSembrado;

  beforeAll(async () => {
    carpetaSalida = path.join(carpetaBackend, 'dist', `pruebas-logo-047b-${randomBytes(4).toString('hex')}`);
    compilar(carpetaSalida);
    almacenDir = directorioTemporal();
    const modulo = await cargarAlmacen();
    almacen = new AlmacenEspia(almacenDir, new modulo.AlmacenArchivosDisco(almacenDir));
  }, TIEMPO_COMPILACION + 30_000);

  beforeEach(async () => {
    esc = await sembrarBase({ conAlumnos: false });
    const hoy = enLimaHoy();
    [alumno] = (await sembrarAlumnos({ almacen }, enA(esc), [
      { apellidos: 'Con Logo Roto', meses: [{ anio: hoy.getUTCFullYear(), mes: hoy.getUTCMonth() + 1 }] },
    ])) as [AlumnoSembrado];
    await arrancar();
  }, TIEMPO_ARRANQUE);

  afterAll(async () => {
    if (hijo !== undefined && vivo()) {
      const salio = new Promise<void>((resolver) => hijo?.once('exit', () => resolver()));
      hijo.kill();
      await Promise.race([salio, new Promise<void>((resolver) => setTimeout(resolver, 10_000))]);
    }
    if (carpetaSalida) fs.rmSync(carpetaSalida, { recursive: true, force: true });
    if (almacenDir) borrarDirectorio(almacenDir);
  });

  async function sembrarLogoDanado(contenido: Buffer): Promise<void> {
    const { clave } = await sembrarLogo(almacenDir, esc.A.id);
    fs.writeFileSync(path.join(almacenDir, ...clave.split('/')), contenido);
  }

  async function descargar(ruta: string): Promise<Buffer> {
    const sesion = firmarTokenAcademia(claimsDeUsuario(esc.secretaria, new Date()), { secreto: SECRETO });
    const cookie = `${NOMBRE_COOKIE_ACADEMIA}=${sesion}`;
    let status: number;
    let tipo: string | null;
    let cuerpo: Buffer;
    try {
      const respuesta = await fetch(`http://127.0.0.1:${puerto}${ruta}`, {
        headers: { cookie },
        signal: AbortSignal.timeout(20_000),
      });
      status = respuesta.status;
      tipo = respuesta.headers.get('content-type');
      cuerpo = Buffer.from(await respuesta.arrayBuffer());
    } catch (error) {
      await new Promise((resolver) => setTimeout(resolver, 500));
      throw new Error(
        `La API no respondió a ${ruta} (${vivo() ? 'sigue viva' : `el proceso terminó con código ${hijo?.exitCode}`}).\n${cola()}`,
        { cause: error },
      );
    }
    expect(status, cuerpo.toString('utf8').slice(0, 300)).toBe(200);
    expect(tipo).toBe('application/pdf');
    expect(tieneFormaDePdf(cuerpo)).toBe(true);
    return cuerpo;
  }

  async function sigueRespondiendo(): Promise<void> {
    await new Promise((resolver) => setTimeout(resolver, 500));
    expect(vivo(), `el proceso de la API terminó.\n${cola()}`).toBe(true);
    expect((await fetch(`http://127.0.0.1:${puerto}/api/salud`)).status).toBe(200);
  }

  it.each(DANADOS)(
    'PDF individual del alumno con %s: 200, sin dorso, y la API sigue respondiendo',
    async (_nombre, logo) => {
      await sembrarLogoDanado(await logo());

      const pdf = await descargar(`/api/alumnos/${alumno.id}/carnet/pdf`);

      const texto = extraerTextoPdf(pdf).texto;
      expect(texto).toContain(alumno.dni);
      expect(texto, 'sin dorso: la instrucción del frente solo').toContain(
        'Recorta por la línea punteada y plastifica.',
      );
      expect(texto).not.toContain('pega el frente y el dorso');
      await sigueRespondiendo();
    },
    60_000,
  );

  it.each(DANADOS)(
    'descarga de todos con %s: 200, solo la hoja de frentes, y la API sigue respondiendo',
    async (_nombre, logo) => {
      await sembrarLogoDanado(await logo());

      const pdf = await descargar(RUTA_PDF);

      expect(extraerTextoPdf(pdf).texto).toContain(alumno.dni);
      expect(contarPaginasPdf(pdf), 'una hoja de frentes, sin hoja de dorsos').toBe(1);
      await sigueRespondiendo();
    },
    60_000,
  );
});
