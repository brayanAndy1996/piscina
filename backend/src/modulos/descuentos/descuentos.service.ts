import { Inject, Injectable } from '@nestjs/common';
import {
  type ActualizarDescuento,
  type CrearDescuento,
  type Descuento,
  esValorDeDescuento,
  mensajeDeValorDeDescuento,
  type RespuestaDescuentos,
  type TipoDescuento,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { aTextoMonto } from '../../comun/dinero';
import { ErrorNegocio } from '../../comun/errores';
import { MENSAJE_SOLICITUD_INVALIDA } from '../../comun/validacion';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import {
  BaseDatos,
  Decimal,
  restriccionDeUnicidadViolada,
  type TransaccionAcademia,
} from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { AuditoriaService } from '../auditoria';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { bloquearDescuentos, contarUsos } from './aplicacion';
import { codigoDescuentoDuplicado, noEncontrado, planesNoEncontrados, usosMenoresQueLosUsados } from './errores';
import { leerDescuentosConUsos } from './lectura';

/** La restricción única que, al chocar, dice que el texto del código ya existe en la academia (criterio 6). */
const RESTRICCION_DEL_TEXTO = 'descuentos_academia_id_codigo_key';

/** Los campos de un código como se auditan: los nombres de la API (camelCase), con el valor como texto con dos decimales. */
interface DatosAuditados {
  codigo: string;
  descripcion: string | null;
  tipo: TipoDescuento;
  valor: string;
  fechaInicio: string;
  fechaFin: string;
  usosMaximos: number;
  usosPorAlumno: number | null;
  planIds: string[] | null;
  activo: boolean;
}

/** El mismo conjunto de planes, sin importar el orden. */
function mismosPlanes(a: readonly string[] | null, b: readonly string[] | null): boolean {
  if (a === null || b === null) return a === b;
  const ordenadas = [...a].map((id) => id.toLowerCase()).sort();
  const otras = [...b].map((id) => id.toLowerCase()).sort();
  return ordenadas.length === otras.length && ordenadas.every((id, i) => id === otras[i]);
}

function solicitudInvalida(campo: string, mensaje: string): ErrorNegocio {
  return new ErrorNegocio(400, 'SOLICITUD_INVALIDA', MENSAJE_SOLICITUD_INVALIDA, { errores: [{ campo, mensaje }] });
}

/**
 * Gestión de los códigos de descuento por el administrador (spec 015, criterios 6 a 10; HU-10, RN-12, RN-22). La academia sale siempre de la sesión. Toda escritura
 * empieza con `bloquearActorVigente` (DT-5 de 002, criterio 5) y audita en la misma transacción; un rechazo no escribe ni audita. El valor es un `Decimal` en el código y
 * `numeric(10,2)` en la base; viaja como texto con dos decimales (D-03). El estado del código se calcula al leer con la fecha de Lima de `RELOJ`. Sin caché.
 */
@Injectable()
export class DescuentosService {
  constructor(
    private readonly baseDatos: BaseDatos,
    private readonly auditoria: AuditoriaService,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(DescuentosService.name);
  }

  /** `GET /api/descuentos` (criterio 8): una lectura; no bloquea, no escribe y no audita. */
  async listar(academiaId: string): Promise<RespuestaDescuentos> {
    return this.baseDatos.conAcademia(academiaId, (tx) => leerDescuentosConUsos(tx, this.reloj.ahora(), null));
  }

  /**
   * `POST /api/descuentos` (criterios 6, 7 y 10): `bloquearActorVigente`, los planes (409 `PLANES_NO_ENCONTRADOS`), el `INSERT` y `DESCUENTO_CREADO`. El texto ya normalizado
   * lo decide el índice único `descuentos_academia_id_codigo_key`, también con dos altas simultáneas: el 409 se decide después del `ROLLBACK`, por el nombre de la restricción.
   */
  async crear(sesion: SesionVerificada, datos: CrearDescuento, ip: string | null): Promise<Descuento> {
    const actor = actorDeSesion(sesion);
    try {
      return await this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
        await bloquearActorVigente(
          tx,
          { id: actor.id, versionToken: actor.versionToken },
          { registro: this.registro, ip },
        );
        const planIds = datos.planIds === null ? null : datos.planIds.map((id) => id.toLowerCase());
        if (planIds !== null) await this.exigirPlanes(tx, planIds);
        const ahora = this.reloj.ahora();
        const valor = aTextoMonto(new Decimal(datos.valor));
        const activo = datos.activo ?? true;
        const descripcion = datos.descripcion ?? null;
        const creados = await tx.cliente.$queryRaw<{ id: string }[]>`
          INSERT INTO descuentos (id, academia_id, codigo, descripcion, tipo, valor, fecha_inicio, fecha_fin, usos_maximos, usos_por_alumno, plan_ids, activo,
                                  creado_por, creado_en, actualizado_en)
          VALUES (gen_random_uuid(), ${tx.academiaId}::uuid, ${datos.codigo}, ${descripcion}, ${datos.tipo}::tipo_descuento, ${valor}::numeric(10,2),
                  ${datos.fechaInicio}::date, ${datos.fechaFin}::date, ${datos.usosMaximos}::int, ${datos.usosPorAlumno}::smallint, ${planIds}::uuid[], ${activo},
                  ${actor.id}::uuid, ${ahora}::timestamptz, ${ahora}::timestamptz)
          RETURNING id::text AS id`;
        const creado = creados[0];
        if (!creado) throw new Error('La inserción del código no devolvió ninguna fila.');
        const despues: DatosAuditados = {
          codigo: datos.codigo,
          descripcion,
          tipo: datos.tipo,
          valor,
          fechaInicio: datos.fechaInicio,
          fechaFin: datos.fechaFin,
          usosMaximos: datos.usosMaximos,
          usosPorAlumno: datos.usosPorAlumno,
          planIds,
          activo,
        };
        await this.auditoria.registrarEnAcademia(tx, {
          actorTipo: 'USUARIO',
          actorId: actor.id,
          accion: 'DESCUENTO_CREADO',
          entidad: 'descuento',
          entidadId: creado.id,
          datosDespues: despues,
          ip,
        });
        return this.leer(tx, creado.id, ahora);
      });
    } catch (error) {
      // Dos altas con el mismo texto a la vez, o un texto ya usado (también por un inactivo): lo decide el índice único.
      if (restriccionDeUnicidadViolada(error) === RESTRICCION_DEL_TEXTO) throw codigoDescuentoDuplicado();
      throw error;
    }
  }

  /**
   * `PATCH /api/descuentos/{id}` (criterios 9 y 10): `bloquearActorVigente`, el código con `FOR UPDATE`, los usos con «ahora» y la escritura. Orden de los errores: 404 (id que no
   * es UUID, inexistente o de otra academia, con el mismo cuerpo), 400 del resultado completo (el valor contra el tipo, las fechas contra las guardadas), 409
   * `PLANES_NO_ENCONTRADOS` y 409 `USOS_MENORES_QUE_LOS_USADOS`. Sin cambios, no escribe ni audita. Lo editado vale solo para lo que se aplique después: las matrículas con el
   * descuento aplicado conservan su tipo y su valor.
   */
  async actualizar(
    sesion: SesionVerificada,
    idPedido: string,
    pedido: ActualizarDescuento,
    ip: string | null,
  ): Promise<Descuento> {
    const actor = actorDeSesion(sesion);
    return this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
      await bloquearActorVigente(
        tx,
        { id: actor.id, versionToken: actor.versionToken },
        { registro: this.registro, ip },
      );
      if (!PATRON_UUID.test(idPedido)) throw noEncontrado();
      const id = idPedido.toLowerCase();
      const [guardado] = await bloquearDescuentos(tx, [id]);
      if (!guardado) throw noEncontrado();

      const antes: DatosAuditados = {
        codigo: guardado.codigo,
        descripcion: guardado.descripcion,
        tipo: guardado.tipo,
        valor: aTextoMonto(guardado.valor),
        fechaInicio: guardado.fechaInicio,
        fechaFin: guardado.fechaFin,
        usosMaximos: guardado.usosMaximos,
        usosPorAlumno: guardado.usosPorAlumno,
        planIds: guardado.planIds === null ? null : [...guardado.planIds],
        activo: guardado.activo,
      };
      // El resultado completo: lo pedido sobre lo guardado.
      const despues: DatosAuditados = {
        ...antes,
        descripcion: pedido.descripcion !== undefined ? pedido.descripcion : antes.descripcion,
        tipo: pedido.tipo ?? antes.tipo,
        valor: pedido.valor !== undefined ? aTextoMonto(new Decimal(pedido.valor)) : antes.valor,
        fechaInicio: pedido.fechaInicio ?? antes.fechaInicio,
        fechaFin: pedido.fechaFin ?? antes.fechaFin,
        usosMaximos: pedido.usosMaximos ?? antes.usosMaximos,
        usosPorAlumno: pedido.usosPorAlumno !== undefined ? pedido.usosPorAlumno : antes.usosPorAlumno,
        planIds:
          pedido.planIds !== undefined
            ? pedido.planIds === null
              ? null
              : pedido.planIds.map((planId) => planId.toLowerCase())
            : antes.planIds,
        activo: pedido.activo ?? antes.activo,
      };
      // 400: el valor contra el tipo (el pedido o el guardado) y las fechas contra las guardadas.
      if (
        (pedido.valor !== undefined || pedido.tipo !== undefined) &&
        !esValorDeDescuento(despues.tipo, pedido.valor ?? antes.valor.replace(/\.00$/, ''))
      ) {
        throw solicitudInvalida('valor', mensajeDeValorDeDescuento(despues.tipo));
      }
      if (despues.fechaFin < despues.fechaInicio) {
        throw solicitudInvalida(
          pedido.fechaFin === undefined ? 'fechaInicio' : 'fechaFin',
          'La fecha final no puede ser anterior a la fecha inicial.',
        );
      }
      // 409: los planes que no son de la academia.
      if (pedido.planIds !== undefined && pedido.planIds !== null) await this.exigirPlanes(tx, despues.planIds ?? []);
      const ahora = this.reloj.ahora();
      // 409: los usos máximos nunca por debajo de los usos de «ahora».
      if (pedido.usosMaximos !== undefined) {
        const { usos } = await contarUsos(tx, id, ahora);
        if (pedido.usosMaximos < usos) throw usosMenoresQueLosUsados(usos);
      }

      const cambiados = (Object.keys(antes) as (keyof DatosAuditados)[]).filter((campo) =>
        campo === 'planIds'
          ? !mismosPlanes(antes.planIds, despues.planIds)
          : campo === 'valor'
            ? !new Decimal(antes.valor).equals(new Decimal(despues.valor))
            : antes[campo] !== despues[campo],
      );
      if (cambiados.length === 0) return this.leer(tx, id, ahora);

      await tx.cliente.$executeRaw`
        UPDATE descuentos
           SET descripcion = ${despues.descripcion}, tipo = ${despues.tipo}::tipo_descuento, valor = ${despues.valor}::numeric(10,2),
               fecha_inicio = ${despues.fechaInicio}::date, fecha_fin = ${despues.fechaFin}::date, usos_maximos = ${despues.usosMaximos}::int,
               usos_por_alumno = ${despues.usosPorAlumno}::smallint, plan_ids = ${despues.planIds}::uuid[], activo = ${despues.activo},
               actualizado_en = ${ahora}::timestamptz
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id}::uuid`;
      const soloAntes: Record<string, unknown> = {};
      const soloDespues: Record<string, unknown> = {};
      for (const campo of cambiados) {
        soloAntes[campo] = antes[campo];
        soloDespues[campo] = despues[campo];
      }
      await this.auditoria.registrarEnAcademia(tx, {
        actorTipo: 'USUARIO',
        actorId: actor.id,
        accion: 'DESCUENTO_ACTUALIZADO',
        entidad: 'descuento',
        entidadId: id,
        datosAntes: soloAntes,
        datosDespues: soloDespues,
        ip,
      });
      return this.leer(tx, id, ahora);
    });
  }

  /** Un código con su estado y sus usos, leído dentro de la transacción de quien lo escribió. */
  private async leer(tx: TransaccionAcademia, id: string, ahora: Date): Promise<Descuento> {
    const { descuentos } = await leerDescuentosConUsos(tx, ahora, { id });
    const descuento = descuentos[0];
    if (!descuento) throw new Error('El código no se encuentra después de escribirlo.');
    return descuento;
  }

  /** Los planes elegidos tienen que ser de la academia: si falta alguno, 409 `PLANES_NO_ENCONTRADOS` con los que faltan, en el orden pedido. */
  private async exigirPlanes(tx: TransaccionAcademia, planIds: readonly string[]): Promise<void> {
    const existentes = await tx.cliente.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM planes WHERE academia_id = ${tx.academiaId}::uuid AND id = ANY(${[...planIds]}::uuid[])`;
    const hay = new Set(existentes.map((fila) => fila.id));
    const faltan = planIds.filter((id) => !hay.has(id));
    if (faltan.length > 0) throw planesNoEncontrados(faltan);
  }
}
