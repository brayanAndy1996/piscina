import {
  colorSchema,
  type ColoresElegidos,
  type FondosElegidos,
  type FormaDeFondo,
  tonoDeHover,
} from '@aquagestion/contratos';
import { useLayoutEffect } from 'react';

/**
 * Los colores de cada academia en la web (spec 048a, criterios 13 a 15). No hay tokens aparte: se cambia el valor de los de `estilos.css`
 * (el color de los botones y su tono con el cursor encima, y el de los encabezados), así que botones, enlaces, menú, casillas y anillo de
 * foco cambian solos.
 */

export type VariablesDeApariencia = Partial<
  Record<'--color-aqua-profundo' | '--color-aqua-oscuro' | '--color-encabezado', string>
>;

/** Solo un `#` con seis hexadecimales llega a una variable de estilo: cualquier otra cosa se ignora. */
function colorValido(color: string | undefined): string | null {
  const leido = colorSchema.safeParse(color);
  return leido.success ? leido.data : null;
}

/** Las variables que reemplazan a las de siempre: solo las de lo que la academia tiene elegido. */
export function variablesDeApariencia(apariencia: ColoresElegidos | undefined): VariablesDeApariencia {
  const botones = colorValido(apariencia?.colorBotones);
  const encabezados = colorValido(apariencia?.colorEncabezados);
  return {
    ...(botones ? { '--color-aqua-profundo': botones, '--color-aqua-oscuro': tonoDeHover(botones) } : {}),
    ...(encabezados ? { '--color-encabezado': encabezados } : {}),
  };
}

/**
 * Pone los colores de la academia en la raíz del documento (los diálogos y menús flotantes también los ven) y los quita al cambiar de
 * academia o al salir de la página, así nunca quedan los de otra. En `useLayoutEffect`: el primer dibujo ya sale con ellos.
 */
export function useAparienciaDeAcademia(apariencia: ColoresElegidos | undefined): void {
  const botones = apariencia?.colorBotones;
  const encabezados = apariencia?.colorEncabezados;
  useLayoutEffect(() => {
    const variables = variablesDeApariencia({
      ...(botones === undefined ? {} : { colorBotones: botones }),
      ...(encabezados === undefined ? {} : { colorEncabezados: encabezados }),
    });
    const { style } = document.documentElement;
    for (const [nombre, valor] of Object.entries(variables)) style.setProperty(nombre, valor);
    return () => {
      for (const nombre of Object.keys(variables)) style.removeProperty(nombre);
    };
  }, [botones, encabezados]);
}

/** La dirección pública de una imagen de fondo (spec 048b). La versión en la consulta evita reutilizar en la pestaña la imagen anterior. */
export function direccionDelFondo(nombreCorto: string, forma: FormaDeFondo, version: string): string {
  return `/api/a/${encodeURIComponent(nombreCorto)}/fondo/${forma}?v=${encodeURIComponent(version)}`;
}

/** Si la academia tiene alguna imagen de fondo: con ella, lo escrito va sobre superficies opacas (criterio 36). */
export function hayFondos(fondos: FondosElegidos | undefined): boolean {
  return Boolean(fondos?.escritorio || fondos?.celular);
}
