// `npm run carga:dimensionar -- --mixto <carpeta> --mixto-x3 <carpeta> --subidas <carpeta> --estres <carpeta> --tamano-12-meses-mb N [--almacen <carpeta>]`:
// arma la sección «Dimensionamiento» (spec 026, criterio 49) desde los `informe.json` de las corridas de `mixto-pico` ×1, `mixto-pico` ×3, `subidas` y
// `estres`, y la escribe en la salida estándar (y en `--salida` si se da). `--almacen` es la carpeta `almacen` de una corrida con subidas, de donde sale el
// tamaño medio de cada tipo de archivo. No escribe en la base ni pide confirmación.
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { esPuntoDeEntrada } from '../lib/punto-de-entrada.mjs';
import { dimensionar, seccionDeDimensionamiento } from './lib/dimensionamiento.mjs';

const TAMANO_POR_DEFECTO = { foto: 300 * 1024, comprobante: 250 * 1024, multimedia: 400 * 1024 };

/** El tamaño medio (bytes) de los archivos del almacén por tipo, por el prefijo del nombre (`foto-`, `comprobante-`, el resto es multimedia). */
export function tamanosMediosDelAlmacen(carpeta) {
  const suma = { foto: [0, 0], comprobante: [0, 0], multimedia: [0, 0] };
  const recorrer = (directorio) => {
    for (const entrada of fs.readdirSync(directorio, { withFileTypes: true })) {
      const ruta = path.join(directorio, entrada.name);
      if (entrada.isDirectory()) recorrer(ruta);
      else {
        const tipo = entrada.name.startsWith('foto-')
          ? 'foto'
          : entrada.name.startsWith('comprobante-')
            ? 'comprobante'
            : 'multimedia';
        suma[tipo][0] += fs.statSync(ruta).size;
        suma[tipo][1] += 1;
      }
    }
  };
  recorrer(carpeta);
  const medio = (tipo) => (suma[tipo][1] > 0 ? Math.round(suma[tipo][0] / suma[tipo][1]) : TAMANO_POR_DEFECTO[tipo]);
  return { tamanoFoto: medio('foto'), tamanoComprobante: medio('comprobante'), tamanoMultimedia: medio('multimedia') };
}

const leerInforme = (carpeta) => JSON.parse(fs.readFileSync(path.join(carpeta, 'informe.json'), 'utf8'));
const peticionesDe = (informe) => informe.tipos.reduce((suma, t) => suma + t.peticiones, 0);

export function principal(argv) {
  try {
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
    for (const obligatoria of ['mixto', 'mixto-x3', 'subidas', 'estres', 'tamano-12-meses-mb']) {
      if (!values[obligatoria]) throw new Error(`Falta --${obligatoria}.`);
    }
    const mixto = leerInforme(path.resolve(values.mixto));
    const mixtoX3 = leerInforme(path.resolve(values['mixto-x3']));
    const subidas = leerInforme(path.resolve(values.subidas));
    const estres = leerInforme(path.resolve(values.estres));
    const tamano = Number(values['tamano-12-meses-mb']);
    if (!(tamano > 0)) throw new Error('--tamano-12-meses-mb debe ser un número mayor que 0.');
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
      base: { tamano12MesesMb: tamano, crecimientoPorAnioMb: tamano },
      archivos: values.almacen
        ? tamanosMediosDelAlmacen(path.resolve(values.almacen))
        : {
            tamanoFoto: TAMANO_POR_DEFECTO.foto,
            tamanoComprobante: TAMANO_POR_DEFECTO.comprobante,
            tamanoMultimedia: TAMANO_POR_DEFECTO.multimedia,
          },
    });
    const texto = seccionDeDimensionamiento(resultado);
    if (values.salida) fs.writeFileSync(values.salida, texto);
    console.log(texto);
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 2;
  }
}

if (esPuntoDeEntrada(import.meta.url)) {
  process.exitCode = principal(process.argv.slice(2));
}
