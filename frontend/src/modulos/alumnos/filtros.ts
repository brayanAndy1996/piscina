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
 * ignora (queda como «Todos»); una dirección manipulada no rompe la pantalla.
 */
export interface FiltrosDeLaLista {
  estado: string;
  nivel: string;
  mensualidad: string;
  foto: '' | 'con' | 'sin';
  pagina: number;
}

export const SIN_FILTROS: FiltrosDeLaLista = { estado: '', nivel: '', mensualidad: '', foto: '', pagina: 1 };

function valido(esquema: { safeParse: (valor: unknown) => { success: boolean } }, valor: string | null): string {
  return valor !== null && esquema.safeParse(valor).success ? valor : '';
}

export function leerFiltros(parametros: URLSearchParams): FiltrosDeLaLista {
  const foto = parametros.get('foto');
  const textoDePagina = parametros.get('pagina') ?? '';
  const pagina = /^[0-9]{1,5}$/.test(textoDePagina) ? Number(textoDePagina) : 1;
  return {
    estado: valido(estadoConCarnetSchema, parametros.get('estado')),
    nivel: valido(nivelNatacionSchema, parametros.get('nivel')),
    mensualidad: valido(filtroDeMensualidadSchema, parametros.get('mensualidad')),
    foto: foto === 'con' || foto === 'sin' ? foto : '',
    pagina: pagina >= 1 && pagina <= PAGINA_MAXIMA_LISTA ? pagina : 1,
  };
}

/** Solo lo elegido: lo que vale «Todos» y la página 1 no van en la dirección. */
export function aParametros(filtros: FiltrosDeLaLista): URLSearchParams {
  const parametros = new URLSearchParams();
  if (filtros.estado) parametros.set('estado', filtros.estado);
  if (filtros.nivel) parametros.set('nivel', filtros.nivel);
  if (filtros.mensualidad) parametros.set('mensualidad', filtros.mensualidad);
  if (filtros.foto) parametros.set('foto', filtros.foto);
  if (filtros.pagina > 1) parametros.set('pagina', String(filtros.pagina));
  return parametros;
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
    pagina: filtros.pagina,
  };
}
