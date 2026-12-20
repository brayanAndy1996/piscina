import { Inject, Injectable } from '@nestjs/common';
import { type RespuestaDashboard, respuestaDashboardSchema, type NivelNatacion } from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { aDecimal, aTextoMonto } from '../../comun/dinero';
import { fechaDeBaseONula, hoyEnLima } from '../../comun/fechas';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { sumarIngresosPorMetodo } from '../caja';
import { claseVigenteEnMesSql } from '../clases';
import { leerConfiguracion } from '../configuracion';
import { contarOcupacion } from '../matriculas';
import {
  agruparPorMes,
  leerMensualidadesParaEstado,
  mesAnterior,
  mesDeTexto,
  mesSiguiente,
  primerDiaDelMes,
} from '../mensualidades';
import {
  armarClases,
  contarAlumnos,
  type ClaseLeida,
  ingresosParaLaRespuesta,
  inicioDePorVencer,
} from './dominio/indicadores';
import type { SesionVerificada } from '../autenticacion/tipos';

interface FilaDePagos {
  cantidad: number;
  monto: string;
  mas_antiguo_en: Date | null;
}

interface FilaDeClase {
  id: string;
  nivel: NivelNatacion;
  dia_semana: number;
  hora_inicio: string;
  hora_fin: string;
  aforo: number;
  nombres: string;
  apellidos: string;
}

/**
 * El dashboard del administrador (spec 032; HU-32, D-42). Una sola lectura de la academia de la sesión: una transacción `REPEATABLE READ` (una sola foto de la
 * base, criterio 7), sin bloqueos de filas, sin escribir y sin auditar. Reutiliza las lecturas que ya deciden cada cifra en su pantalla (DT-2 a DT-7):
 * `sumarIngresosPorMetodo` de la caja, `leerMensualidadesParaEstado` y `agruparPorMes` de las mensualidades, `claseVigenteEnMesSql` y `contarOcupacion`
 * de las clases y las matrículas, y `leerConfiguracion` (`diasPorVencer`). Cada consulta lleva `academia_id = tx.academiaId` y la RLS lo refuerza (criterio 5).
 * La respuesta solo lleva agregados y los nombres del entrenador de cada clase (criterio 6). «Ahora» es el reloj de la aplicación; hoy y M son los de Lima.
 */
@Injectable()
export class DashboardService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(DashboardService.name);
  }

  async leer(sesion: SesionVerificada): Promise<RespuestaDashboard> {
    const ahora = this.reloj.ahora();
    const hoy = hoyEnLima(ahora);
    const mes = hoy.slice(0, 7);
    const mesEnCurso = mesDeTexto(mes);
    const dia1 = primerDiaDelMes(mesEnCurso);

    const lectura = await this.baseDatos.conAcademia(
      sesion.usuario.academiaId,
      async (tx) => {
        const configuracion = await leerConfiguracion(tx, { registro: this.registro });
        const ingresosDelDia = await sumarIngresosPorMetodo(tx, hoy, hoy);
        const ingresosDelMes = await sumarIngresosPorMetodo(tx, dia1, hoy);

        const pagos = await tx.cliente.$queryRaw<FilaDePagos[]>`
          SELECT count(*)::int AS cantidad, coalesce(sum(monto), 0)::text AS monto, min(registrado_en) AS mas_antiguo_en
            FROM pagos
           WHERE academia_id = ${tx.academiaId}::uuid AND estado = 'PENDIENTE_VERIFICACION'::estado_pago`;

        const mensualidades = await leerMensualidadesParaEstado(
          tx,
          [mesAnterior(mesEnCurso), mesEnCurso, mesSiguiente(mesEnCurso)],
          null,
        );

        const clases = await tx.cliente.$queryRaw<FilaDeClase[]>`
          SELECT c.id::text AS id, c.nivel::text AS nivel, c.dia_semana::int AS dia_semana,
                 to_char(c.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(c.hora_fin, 'HH24:MI') AS hora_fin,
                 c.aforo::int AS aforo, u.nombres, u.apellidos
            FROM clases c
            JOIN usuarios u ON u.academia_id = c.academia_id AND u.id = c.entrenador_id
           WHERE c.academia_id = ${tx.academiaId}::uuid AND ${claseVigenteEnMesSql('c', mesEnCurso)}`;
        const ocupacion = await contarOcupacion(
          tx,
          clases.map((clase) => clase.id),
          mesEnCurso,
          ahora,
        );
        return { configuracion, ingresosDelDia, ingresosDelMes, pagos, mensualidades, clases, ocupacion };
      },
      { aislamiento: 'RepeatableRead' },
    );

    const { diasPorVencer } = lectura.configuracion;
    const alumnos = contarAlumnos({
      hoy,
      mes,
      diasPorVencer,
      porAlumno: agruparPorMes(lectura.mensualidades),
    });
    const [pagos] = lectura.pagos;
    const leidas: ClaseLeida[] = lectura.clases.map((clase) => ({
      id: clase.id,
      nivel: clase.nivel,
      diaSemana: clase.dia_semana,
      horaInicio: clase.hora_inicio,
      horaFin: clase.hora_fin,
      aforo: clase.aforo,
      nombres: clase.nombres,
      apellidos: clase.apellidos,
    }));

    return respuestaDashboardSchema.parse({
      hoy,
      mes,
      generadoEn: ahora.toISOString(),
      ingresos: {
        dia: ingresosParaLaRespuesta(lectura.ingresosDelDia),
        mes: ingresosParaLaRespuesta(lectura.ingresosDelMes),
      },
      alumnos: { ...alumnos, porVencerDesde: inicioDePorVencer(mes, diasPorVencer) },
      pagosPorVerificar: {
        cantidad: pagos?.cantidad ?? 0,
        monto: aTextoMonto(aDecimal(pagos?.monto ?? '0')),
        masAntiguoEn: fechaDeBaseONula(pagos?.mas_antiguo_en ?? null)?.toISOString() ?? null,
      },
      ocupacion: { clases: armarClases(leidas, lectura.ocupacion) },
    });
  }
}
