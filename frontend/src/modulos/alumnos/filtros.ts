import { z } from 'zod';
import {
  type ConsultaListaAlumnosEntrada,
  estadoConCarnetSchema,
  filtroDeMensualidadSchema,
  nivelNatacionSchema,
  PAGINA_MAXIMA_LISTA,
} from '@aquagestion/contratos';

/**
 * Los filtros de la lista de alumnos tal como viajan en la dirección de la página (spec 025a, criterio 15; DT-11):
 * `?estado=…&nivel=…&mensualidad=…&foto=con|sin&pagina=…`. El texto buscado **no** está aquí: nunca va en la dirección. Un valor desconocido se
 * ignora (queda como «Todos»); una dirección manipulada no rompe la pantalla. La 025b suma la vista por clase: `?clase={id}` (un UUID) y
 * `&mes=siguiente` (solo con clase; sin él vale el mes en curso).
 */
export interface FiltrosDeLaLista {
  estado: string;
  nivel: string;
  mensualidad: string;
  foto: '' | 'con' | 'sin';
  pagina: number;
  /** El id de la clase de la vista por clase, o `''` para «Todas» (criterio 30). Un valor que no es UUID se ignora. */
  clase: string;
  /** El mes de la vista por clase: `''` es el mes en curso. Solo vale con una clase. */
  mes: '' | 'siguiente';
}

export const SIN_FILTROS: FiltrosDeLaLista = {
  estado: '',
  nivel: '',
  mensualidad: '',
  foto: '',
  pagina: 1,
  clase: '',
  mes: '',
};

const claseSchema = z.uuid();

function valido(esquema: { safeParse: (valor: unknown) => { success: boolean } }, valor: string | null): string {
  return valor !== null && esquema.safeParse(valor).success ? valor : '';
}

export function leerFiltros(parametros: URLSearchParams): FiltrosDeLaLista {
  const foto = parametros.get('foto');
  const textoDePagina = parametros.get('pagina') ?? '';
  const pagina = /^[0-9]{1,5}$/.test(textoDePagina) ? Number(textoDePagina) : 1;
  const clase = valido(claseSchema, parametros.get('clase'));
  return {
    estado: valido(estadoConCarnetSchema, parametros.get('estado')),
    nivel: valido(nivelNatacionSchema, parametros.get('nivel')),
    mensualidad: valido(filtroDeMensualidadSchema, parametros.get('mensualidad')),
    foto: foto === 'con' || foto === 'sin' ? foto : '',
    pagina: pagina >= 1 && pagina <= PAGINA_MAXIMA_LISTA ? pagina : 1,
    clase,
    mes: clase && parametros.get('mes') === 'siguiente' ? 'siguiente' : '',
  };
}

/** Solo lo elegido: lo que vale «Todos» y la página 1 no van en la dirección. */
export function aParametros(filtros: FiltrosDeLaLista): URLSearchParams {
  const parametros = new URLSearchParams();
  if (filtros.clase) {
    parametros.set('clase', filtros.clase);
    if (filtros.mes) parametros.set('mes', filtros.mes);
  }
  if (filtros.estado) parametros.set('estado', filtros.estado);
  if (filtros.nivel) parametros.set('nivel', filtros.nivel);
  if (filtros.mensualidad) parametros.set('mensualidad', filtros.mensualidad);
  if (filtros.foto) parametros.set('foto', filtros.foto);
  if (filtros.pagina > 1) parametros.set('pagina', String(filtros.pagina));
  return parametros;
}

/** Los filtros que «Quitar filtros» reinicia: todos menos la clase y su mes, que son la vista y no un filtro. */
export function sinFiltrosDeLaClase(filtros: FiltrosDeLaLista): FiltrosDeLaLista {
  return { ...SIN_FILTROS, clase: filtros.clase, mes: filtros.mes };
}

export function hayFiltros(filtros: FiltrosDeLaLista): boolean {
  return filtros.estado !== '' || filtros.nivel !== '' || filtros.mensualidad !== '' || filtros.foto !== '';
}

/** El cuerpo de `POST /api/alumnos/lista`: solo lo elegido. `texto` es lo que se aplicó con «Buscar» (ya recortado) o `null`. */
export function consultaDe(filtros: FiltrosDeLaLista, texto: string | null): ConsultaListaAlumnosEntrada {
  const estado = estadoConCarnetSchema.safeParse(filtros.estado);
  const nivel = nivelNatacionSchema.safeParse(filtros.nivel);
  const mensualidad = filtroDeMensualidadSchema.safeParse(filtros.mensualidad);
  return {
    ...(texto ? { texto } : {}),
    ...(estado.success ? { estado: estado.data } : {}),
    ...(nivel.success ? { nivel: nivel.data } : {}),
    ...(mensualidad.success ? { mensualidad: mensualidad.data } : {}),
    ...(filtros.foto ? { conFoto: filtros.foto === 'con' } : {}),
    ...(filtros.clase ? { claseId: filtros.clase, ...(filtros.mes ? { mes: 'SIGUIENTE' as const } : {}) } : {}),
    pagina: filtros.pagina,
  };
}
