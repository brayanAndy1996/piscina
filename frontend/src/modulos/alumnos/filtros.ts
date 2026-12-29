import { z } from 'zod';
import {
  type ConsultaListaAlumnosEntrada,
  estadoConCarnetSchema,
  filtroDeMensualidadSchema,
  horaBloqueSchema,
  nivelNatacionSchema,
  PAGINA_MAXIMA_LISTA,
} from '@aquagestion/contratos';

/**
 * Los filtros de la lista de alumnos tal como viajan en la dirección de la página (spec 025a, criterio 15; DT-11):
 * `?estado=…&nivel=…&mensualidad=…&foto=con|sin&pagina=…`. El texto buscado **no** está aquí: nunca va en la dirección. Un valor desconocido se
 * ignora (queda como «Todos»); una dirección manipulada no rompe la pantalla. La 025b suma la vista por clase: `?clase={id}` (un UUID) y
 * `&mes=siguiente` (solo con clase; sin él vale el mes en curso). La 038b suma la vista por día y hora (criterio 39): `?dia=1..6&hora=HH:00`, que
 * con `&grupo={nivel}` es la clase o el grupo sin entrenador de ese nivel, y sin él toda la hora; excluyente con `clase`.
 */
export interface FiltrosDeLaLista {
  estado: string;
  nivel: string;
  mensualidad: string;
  foto: '' | 'con' | 'sin';
  pagina: number;
  /** El id de la clase de la vista por clase, o `''` para «Todas» (criterio 30). Un valor que no es UUID se ignora. */
  clase: string;
  /** El mes de la vista por clase o por hora: `''` es el mes en curso. Solo vale con una de las dos. */
  mes: '' | 'siguiente';
  /** El día (`'1'` a `'6'`) y la hora de la vista por día y hora, o `''`. Van juntos. */
  dia: string;
  hora: string;
  /** El nivel de la vista por día y hora; `''` es toda la hora. */
  grupo: string;
}

export const SIN_FILTROS: FiltrosDeLaLista = {
  estado: '',
  nivel: '',
  mensualidad: '',
  foto: '',
  pagina: 1,
  clase: '',
  mes: '',
  dia: '',
  hora: '',
  grupo: '',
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
  const dia = !clase && /^[1-6]$/.test(parametros.get('dia') ?? '') ? (parametros.get('dia') as string) : '';
  const hora = dia ? valido(horaBloqueSchema, parametros.get('hora')) : '';
  const conHora = hora !== '';
  return {
    estado: valido(estadoConCarnetSchema, parametros.get('estado')),
    nivel: valido(nivelNatacionSchema, parametros.get('nivel')),
    mensualidad: valido(filtroDeMensualidadSchema, parametros.get('mensualidad')),
    foto: foto === 'con' || foto === 'sin' ? foto : '',
    pagina: pagina >= 1 && pagina <= PAGINA_MAXIMA_LISTA ? pagina : 1,
    clase,
    mes: (clase || conHora) && parametros.get('mes') === 'siguiente' ? 'siguiente' : '',
    dia: conHora ? dia : '',
    hora,
    grupo: conHora ? valido(nivelNatacionSchema, parametros.get('grupo')) : '',
  };
}

/** Solo lo elegido: lo que vale «Todos» y la página 1 no van en la dirección. */
export function aParametros(filtros: FiltrosDeLaLista): URLSearchParams {
  const parametros = new URLSearchParams();
  if (filtros.clase) {
    parametros.set('clase', filtros.clase);
    if (filtros.mes) parametros.set('mes', filtros.mes);
  } else if (filtros.dia && filtros.hora) {
    parametros.set('dia', filtros.dia);
    parametros.set('hora', filtros.hora);
    if (filtros.grupo) parametros.set('grupo', filtros.grupo);
    if (filtros.mes) parametros.set('mes', filtros.mes);
  }
  if (filtros.estado) parametros.set('estado', filtros.estado);
  if (filtros.nivel) parametros.set('nivel', filtros.nivel);
  if (filtros.mensualidad) parametros.set('mensualidad', filtros.mensualidad);
  if (filtros.foto) parametros.set('foto', filtros.foto);
  if (filtros.pagina > 1) parametros.set('pagina', String(filtros.pagina));
  return parametros;
}

/** Los filtros que «Quitar filtros» reinicia: todos menos la clase (o la hora) y su mes, que son la vista y no un filtro. */
export function sinFiltrosDeLaClase(filtros: FiltrosDeLaLista): FiltrosDeLaLista {
  const { clase, mes, dia, hora, grupo } = filtros;
  return { ...SIN_FILTROS, clase, mes, dia, hora, grupo };
}

/** ¿Se está viendo una clase o una hora, y no toda la lista? */
export function esVistaPorClase(filtros: FiltrosDeLaLista): boolean {
  return filtros.clase !== '' || filtros.dia !== '';
}

export function hayFiltros(filtros: FiltrosDeLaLista): boolean {
  return filtros.estado !== '' || filtros.nivel !== '' || filtros.mensualidad !== '' || filtros.foto !== '';
}

/** El cuerpo de `POST /api/alumnos/lista`: solo lo elegido. `texto` es lo que se aplicó con «Buscar» (ya recortado) o `null`. */
export function consultaDe(filtros: FiltrosDeLaLista, texto: string | null): ConsultaListaAlumnosEntrada {
  const estado = estadoConCarnetSchema.safeParse(filtros.estado);
  const nivel = nivelNatacionSchema.safeParse(filtros.nivel);
  const mensualidad = filtroDeMensualidadSchema.safeParse(filtros.mensualidad);
  const hora = horaBloqueSchema.safeParse(filtros.hora);
  const grupo = nivelNatacionSchema.safeParse(filtros.grupo);
  const mes = filtros.mes ? { mes: 'SIGUIENTE' as const } : {};
  const horario =
    filtros.dia && hora.success
      ? {
          horario: {
            diaSemana: Number(filtros.dia) as 1 | 2 | 3 | 4 | 5 | 6,
            horaInicio: hora.data,
            ...(grupo.success ? { nivel: grupo.data } : {}),
          },
          ...mes,
        }
      : {};
  return {
    ...(texto ? { texto } : {}),
    ...(estado.success ? { estado: estado.data } : {}),
    ...(nivel.success ? { nivel: nivel.data } : {}),
    ...(mensualidad.success ? { mensualidad: mensualidad.data } : {}),
    ...(filtros.foto ? { conFoto: filtros.foto === 'con' } : {}),
    ...(filtros.clase ? { claseId: filtros.clase, ...mes } : horario),
    pagina: filtros.pagina,
  };
}
