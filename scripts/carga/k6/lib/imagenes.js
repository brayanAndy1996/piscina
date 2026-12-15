// Las imágenes de prueba (spec 026, criterio 39) vistas desde k6. Los archivos los genera `backend/carga/imagenes.ts` y el lanzador pasa la carpeta en
// `IMAGENES`. Se guardan una sola vez en un `SharedArray` (en base64) y cada usuario virtual decodifica a un `ArrayBuffer` solo las que usa: un
// `open(..., 'b')` por usuario virtual copiaría 10 MB por usuario.
import encoding from 'k6/encoding';
import { SharedArray } from 'k6/data';
import { rutaParaOpen } from './ruta.js';

const NOMBRES = [
  { nombre: 'foto-celular', archivo: 'foto-celular.jpg', tipo: 'image/jpeg' },
  { nombre: 'foto-peor-caso', archivo: 'foto-peor-caso.jpg', tipo: 'image/jpeg' },
  { nombre: 'captura-yape', archivo: 'captura-yape.png', tipo: 'image/png' },
];

/**
 * Lee las imágenes de la carpeta. Debe llamarse desde el contexto de inicio. Devuelve `obtener(nombre) -> { tipo, datos: ArrayBuffer }`.
 * @param {string[]} [solo] los nombres que se van a usar (por defecto, las tres)
 */
export function cargarImagenes(solo) {
  const carpeta = rutaParaOpen(__ENV.IMAGENES || '../../../resultados-carga/imagenes');
  const quiero = NOMBRES.filter((n) => !solo || solo.includes(n.nombre));
  const guardadas = new SharedArray(`imagenes-${quiero.map((n) => n.nombre).join('+')}`, () =>
    quiero.map((n) => ({
      nombre: n.nombre,
      tipo: n.tipo,
      base64: encoding.b64encode(open(`${carpeta}/${n.archivo}`, 'b')),
    })),
  );
  const decodificadas = {};
  return {
    obtener(nombre) {
      if (!decodificadas[nombre]) {
        let fila = null;
        for (let i = 0; i < guardadas.length; i += 1) if (guardadas[i].nombre === nombre) fila = guardadas[i];
        if (!fila) throw new Error(`No se cargó la imagen ${nombre}.`);
        decodificadas[nombre] = { tipo: fila.tipo, datos: encoding.b64decode(fila.base64) };
      }
      return decodificadas[nombre];
    },
  };
}
