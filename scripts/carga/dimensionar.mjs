// `npm run carga:dimensionar -- --mixto <carpeta> --mixto-x3 <carpeta> --subidas <carpeta> --estres <carpeta> [--tamano-12-meses-mb N] [--almacen <carpeta>]`:
// arma la sección «Dimensionamiento» (spec 026, criterio 49) desde los `informe.json` de las corridas de `mixto-pico` ×1, `mixto-pico` ×3, `subidas` y
// `estres`, y la escribe en la salida estándar (y en `--salida` si se da). `--almacen` es la carpeta `almacen` de una corrida con subidas, de donde sale el
// tamaño medio de cada tipo de archivo (clasificados por su ruta real). El tamaño de la base de 12 meses sale del informe de PostgreSQL de la corrida sembrada con
// 12 meses de historia (`--meses-historia 12`); `--tamano-12-meses-mb` lo da a mano si ninguna corrida lo está. No escribe en la base ni pide confirmación.
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { cargarEnv } from '../lib/entorno.mjs';
import { esPuntoDeEntrada } from '../lib/punto-de-entrada.mjs';
import { comprobarNodeEnv, mensajeYCodigo } from './lib/guardas.mjs';
import {
  avisosDeLasCorridas,
  clasificarArchivoDelAlmacen,
  dimensionar,
  problemasDeLasCorridas,
  seccionDeDimensionamiento,
  tamanoDeLaBaseDe12Meses,
} from './lib/dimensionamiento.mjs';

const TAMANO_POR_DEFECTO = { foto: 300 * 1024, comprobante: 250 * 1024, multimedia: 400 * 1024, miniatura: 20 * 1024 };

/**
 * El tamaño medio (bytes) de los archivos del almacén por tipo, clasificados por su ruta real (`clasificarArchivoDelAlmacen`): la foto del alumno, el
 * comprobante y la multimedia, que son dos archivos (la foto y su miniatura) por cada elemento. Lo que no se encontró en el almacén usa el valor por
 * defecto y se devuelve en `sinMedir`, para decirlo en la salida.
 * @returns {{ tamanoFoto: number, tamanoComprobante: number, tamanoMultimedia: number, sinMedir: string[], archivos: Record<string, number> }}
 */
export function tamanosMediosDelAlmacen(carpeta) {
  const suma = { foto: [0, 0], comprobante: [0, 0], multimedia: [0, 0], miniatura: [0, 0] };
  const recorrer = (directorio) => {
    for (const entrada of fs.readdirSync(directorio, { withFileTypes: true })) {
      const ruta = path.join(directorio, entrada.name);
      if (entrada.isDirectory()) recorrer(ruta);
      else {
        const tipo = clasificarArchivoDelAlmacen(path.relative(carpeta, ruta));
        if (tipo === null) continue;
        suma[tipo][0] += fs.statSync(ruta).size;
        suma[tipo][1] += 1;
      }
    }
  };
  recorrer(carpeta);
  const sinMedir = Object.keys(suma).filter((tipo) => suma[tipo][1] === 0);
  const medio = (tipo) => (suma[tipo][1] > 0 ? Math.round(suma[tipo][0] / suma[tipo][1]) : TAMANO_POR_DEFECTO[tipo]);
  return {
    tamanoFoto: medio('foto'),
    tamanoComprobante: medio('comprobante'),
    // Cada elemento de multimedia guarda la foto y su miniatura.
    tamanoMultimedia: medio('multimedia') + medio('miniatura'),
    sinMedir,
    archivos: Object.fromEntries(Object.entries(suma).map(([tipo, [, n]]) => [tipo, n])),
  };
}

const leerInforme = (carpeta) => JSON.parse(fs.readFileSync(path.join(carpeta, 'informe.json'), 'utf8'));
const peticionesDe = (informe) => informe.tipos.reduce((suma, t) => suma + t.peticiones, 0);

export function principal(argv, env = process.env) {
  try {
    cargarEnv(env);
    // Criterio 4: ningún comando carga:* corre con NODE_ENV=production, aunque este solo lea informes.
    comprobarNodeEnv(env);
    const { values } = parseArgs({
      args: argv,
      options: {
        mixto: { type: 'string' },
        'mixto-x3': { type: 'string' },
        subidas: { type: 'string' },
        estres: { type: 'string' },
        'tamano-12-meses-mb': { type: 'string' },
        almacen: { type: 'string' },
        salida: { type: 'string' },
      },
      strict: true,
    });
    for (const obligatoria of ['mixto', 'mixto-x3', 'subidas', 'estres']) {
      if (!values[obligatoria]) throw new Error(`Falta --${obligatoria}.`);
    }
    const mixto = leerInforme(path.resolve(values.mixto));
    const mixtoX3 = leerInforme(path.resolve(values['mixto-x3']));
    const subidas = leerInforme(path.resolve(values.subidas));
    const estres = leerInforme(path.resolve(values.estres));
    // Cada carpeta debe ser del escenario que su opción pide: si no, la sección se arma con cifras de otra corrida.
    const problemas = problemasDeLasCorridas({ mixto, 'mixto-x3': mixtoX3, subidas, estres });
    if (problemas.length > 0) throw new Error(problemas.join('\n'));
    let tamano;
    let deDondeSale = null;
    if (values['tamano-12-meses-mb'] !== undefined) {
      tamano = Number(values['tamano-12-meses-mb']);
      if (!(tamano > 0)) throw new Error('--tamano-12-meses-mb debe ser un número mayor que 0.');
    } else {
      const encontrada = tamanoDeLaBaseDe12Meses([
        { nombre: 'mixto-pico ×1', informe: mixto },
        { nombre: 'mixto-pico ×3', informe: mixtoX3 },
        { nombre: 'subidas', informe: subidas },
        { nombre: 'estrés', informe: estres },
      ]);
      if (!encontrada) {
        throw new Error(
          'Ninguna de las corridas se sembró con 12 meses de historia (--meses-historia 12): corre una así o pasa --tamano-12-meses-mb.',
        );
      }
      tamano = encontrada.mb;
      deDondeSale = encontrada.de;
    }
    const archivosMedidos = values.almacen ? tamanosMediosDelAlmacen(path.resolve(values.almacen)) : null;
    const segundosDe = (informe) => informe.duracionDeK6Segundos;
    const resultado = dimensionar({
      mixto: { peticiones: peticionesDe(mixto), segundos: segundosDe(mixto) },
      mixtoX3: {
        cpuMediaPct: mixtoX3.proceso.cpuMediaPct,
        segundos: segundosDe(mixtoX3),
        peticiones: peticionesDe(mixtoX3),
      },
      subidas: { rssMaximaMb: subidas.proceso.rssMaximaMb },
      estres: { capacidad: estres.capacidad?.ultimoEscalonQueCumple ?? null },
      pool: mixto.parametros.pool,
      base: { tamano12MesesMb: tamano, crecimientoPorAnioMb: tamano, ...(deDondeSale ? { de: deDondeSale } : {}) },
      archivos: archivosMedidos
        ? archivosMedidos
        : {
            tamanoFoto: TAMANO_POR_DEFECTO.foto,
            tamanoComprobante: TAMANO_POR_DEFECTO.comprobante,
            tamanoMultimedia: TAMANO_POR_DEFECTO.multimedia + TAMANO_POR_DEFECTO.miniatura,
          },
    });
    const avisos = avisosDeLasCorridas({ mixto, 'mixto-x3': mixtoX3, subidas, estres });
    const texto = `${seccionDeDimensionamiento(resultado)}${
      avisos.length > 0 ? `\n### Avisos de las corridas\n\n${avisos.map((a) => `- ${a}`).join('\n')}\n` : ''
    }`;
    for (const aviso of avisos) console.error(`Aviso: ${aviso}`);
    if (!archivosMedidos) {
      console.error('Aviso: sin --almacen se usan los tamaños de archivo por defecto, que no son medidos.');
    } else if (archivosMedidos.sinMedir.length > 0) {
      console.error(
        `Aviso: en el almacén no hubo archivos de tipo ${archivosMedidos.sinMedir.join(', ')}: se usó el tamaño por defecto para ellos.`,
      );
    }
    if (values.salida) fs.writeFileSync(values.salida, texto);
    console.log(texto);
    return 0;
  } catch (error) {
    const { mensaje, codigo } = mensajeYCodigo(error);
    console.error(mensaje);
    return codigo === 1 ? 2 : codigo;
  }
}

if (esPuntoDeEntrada(import.meta.url)) {
  process.exitCode = principal(process.argv.slice(2));
}
