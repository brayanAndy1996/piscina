import { Injectable } from '@nestjs/common';
import {
  type BandejaDeAprobaciones,
  bandejaDeAprobacionesSchema,
  type PendienteDeAprobacion,
  type TipoDeAprobacion,
  TOPE_DE_APROBACIONES,
} from '@aquagestion/contratos';
import { BaseDatos, type TransaccionAcademia } from '../../infraestructura/prisma';
import { type ComentarioPendiente, leerComentariosPendientes } from '../comentarios';
import {
  type EvaluacionPendiente,
  leerEvaluacionesPendientes,
  leerPendientes,
  type PendienteLeida,
} from '../evaluaciones';
import { type FotoPendiente, leerFotosPendientes } from '../multimedia';
import { textoDelMes } from '../mensualidades/dominio/ventana';

/**
 * La bandeja única de aprobaciones (spec 041a, criterio 22, y 041b, criterio 46; D-43): los cambios de nivel, las evaluaciones, los comentarios y las fotos `PENDIENTE` de la academia, de la más antigua a la más nueva y
 * luego por id, como mucho 200. Una transacción `REPEATABLE READ`: lee hasta 201 de cada tipo y el total de cada uno (también con filtro), y los mezcla en memoria, así todo sale de la
 * misma foto de la base. Sin DNI ni ficha médica: del alumno, nombre y nivel; del entrenador, el nombre.
 */
@Injectable()
export class BandejaService {
  constructor(private readonly baseDatos: BaseDatos) {}

  async leer(academiaId: string, tipo: TipoDeAprobacion | undefined): Promise<BandejaDeAprobaciones> {
    const limite = TOPE_DE_APROBACIONES + 1;
    const quiere = (uno: TipoDeAprobacion) => tipo === undefined || tipo === uno;
    const leido = await this.baseDatos.conAcademia(
      academiaId,
      async (tx) => ({
        totales: await contar(tx),
        niveles: quiere('NIVEL') ? await leerPendientes(tx, limite) : [],
        evaluaciones: quiere('EVALUACION') ? await leerEvaluacionesPendientes(tx, limite) : [],
        comentarios: quiere('COMENTARIO') ? await leerComentariosPendientes(tx, limite) : [],
        fotos: quiere('FOTO') ? await leerFotosPendientes(tx, limite) : [],
      }),
      { aislamiento: 'RepeatableRead' },
    );
    const todas = [
      ...leido.niveles.map(deNivel),
      ...leido.evaluaciones.map(deEvaluacion),
      ...leido.comentarios.map(deComentario),
      ...leido.fotos.map(deFoto),
    ].sort((a, b) => Date.parse(a.creadaEn) - Date.parse(b.creadaEn) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return bandejaDeAprobacionesSchema.parse({
      pendientes: todas.slice(0, TOPE_DE_APROBACIONES),
      hayMas: todas.length > TOPE_DE_APROBACIONES,
      totales: leido.totales,
    });
  }
}

/** Cuántas pendientes hay de cada tipo en la academia. */
async function contar(tx: TransaccionAcademia): Promise<Record<TipoDeAprobacion, number>> {
  const filas = await tx.cliente.$queryRaw<
    { niveles: number; evaluaciones: number; comentarios: number; fotos: number }[]
  >`
    SELECT (SELECT count(*)::int FROM solicitudes_cambio_nivel WHERE academia_id = ${tx.academiaId}::uuid AND estado = 'PENDIENTE') AS niveles,
           (SELECT count(*)::int FROM propuestas_evaluacion WHERE academia_id = ${tx.academiaId}::uuid AND estado = 'PENDIENTE') AS evaluaciones,
           (SELECT count(*)::int FROM comentarios_alumno WHERE academia_id = ${tx.academiaId}::uuid AND estado = 'PENDIENTE') AS comentarios,
           (SELECT count(*)::int FROM multimedia WHERE academia_id = ${tx.academiaId}::uuid AND estado = 'PENDIENTE') AS fotos`;
  const fila = filas[0];
  return {
    NIVEL: fila?.niveles ?? 0,
    EVALUACION: fila?.evaluaciones ?? 0,
    COMENTARIO: fila?.comentarios ?? 0,
    FOTO: fila?.fotos ?? 0,
  };
}

function deNivel(fila: PendienteLeida): PendienteDeAprobacion {
  return {
    id: fila.id,
    tipo: 'NIVEL',
    creadaEn: fila.creadaEn.toISOString(),
    alumno: {
      id: fila.alumnoId,
      nombres: fila.alumnoNombres,
      apellidos: fila.alumnoApellidos,
      nivel: fila.alumnoNivel,
    },
    entrenador: { nombres: fila.entrenadorNombres, apellidos: fila.entrenadorApellidos },
    nivelActual: fila.nivelActual,
    nivelPropuesto: fila.nivelPropuesto,
    motivo: fila.motivo,
  };
}

function deEvaluacion(fila: EvaluacionPendiente): PendienteDeAprobacion {
  const mes = textoDelMes(fila);
  return {
    id: fila.id,
    tipo: 'EVALUACION',
    creadaEn: fila.creadaEn.toISOString(),
    alumno: fila.alumno,
    entrenador: fila.entrenador,
    evaluacion: contenido(mes, fila.propuesta),
    confirmada: fila.confirmada === null ? null : contenido(mes, fila.confirmada),
  };
}

function contenido(mes: string, campos: EvaluacionPendiente['propuesta']) {
  return {
    mes,
    crol: campos.crol,
    espalda: campos.espalda,
    pecho: campos.pecho,
    mariposa: campos.mariposa,
    resistencia: campos.resistencia,
    respiracion: campos.respiracion,
    tiempo25m: campos.tiempo25m,
    tiempo50m: campos.tiempo50m,
    observaciones: campos.observaciones,
  };
}

function deComentario(fila: ComentarioPendiente): PendienteDeAprobacion {
  return {
    id: fila.id,
    tipo: 'COMENTARIO',
    creadaEn: fila.creadaEn.toISOString(),
    alumno: fila.alumno,
    entrenador: fila.entrenador,
    texto: fila.texto,
  };
}

/** La foto se pide a su ruta de siempre con el `id` de la tarjeta: aquí solo van su mes y su tamaño. */
function deFoto(fila: FotoPendiente): PendienteDeAprobacion {
  return {
    id: fila.id,
    tipo: 'FOTO',
    creadaEn: fila.creadaEn.toISOString(),
    alumno: fila.alumno,
    entrenador: fila.entrenador,
    foto: { mes: textoDelMes(fila), ancho: fila.ancho, alto: fila.alto },
  };
}
