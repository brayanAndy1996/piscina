import { randomBytes, randomUUID } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import { dniInventado } from '../ayudas-caja';
import { sqlMatriculaConCobro } from './cobros';
import { type DatosDeLaAcademiaDeCobro, sembrarAcademiaDeCobro } from './sembrar-academia-de-cobro';
import { sembrarCupos } from './sembrar-cupos';
import { conLaAcademia } from './sembrar-evaluaciones';

// Siembra de la E2E de la asistencia sin pago (historia 043b, criterio 39). La academia es la de cobro (nombre único por corrida) con una alumna cuyo único
// mes pagado es el anterior y cuyo horario es «hoy, a la hora en curso de Lima»: así el escáner la deja pasar cuando hay clase. Todo con datos inventados.

const dos = (n: number) => String(n).padStart(2, '0');

export interface AhoraEnLima {
  anio: number;
  mes: number;
  dia: number;
  hora: number;
  minuto: number;
  /** 1 lunes a 7 domingo. */
  diaSemana: number;
}

export function ahoraEnLima(): AhoraEnLima {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Lima',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date())
      .map((p) => [p.type, p.value]),
  );
  const [anio, mes, dia] = [Number(partes['year']), Number(partes['month']), Number(partes['day'])];
  return {
    anio,
    mes,
    dia,
    hora: Number(partes['hour']),
    minuto: Number(partes['minute']),
    diaSemana: ((new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay() + 6) % 7) + 1,
  };
}

/** La hora de la clase en curso, con margen para llegar a escanear dentro de ella, o `null` si no hay clase (domingo, de noche o al terminar la hora). */
export function horaDeClaseEnCurso(ahora: AhoraEnLima): number | null {
  return ahora.diaSemana !== 7 && ahora.hora >= 6 && ahora.hora <= 20 && ahora.minuto < 54 ? ahora.hora : null;
}

export interface DatosDeSinPago extends DatosDeLaAcademiaDeCobro {
  alumna: { id: string; nombres: string; apellidos: string; dni: string; contenidoQr: string };
  /** El día (1 a 6) y la hora de su horario. */
  diaSemana: number;
  hora: number;
}

export async function sembrarAlumnaSinPagar(): Promise<DatosDeSinPago> {
  const datos = await sembrarAcademiaDeCobro();
  const ahora = ahoraEnLima();
  const hora = horaDeClaseEnCurso(ahora) ?? 18;
  const diaSemana = ahora.diaSemana === 7 ? 1 : ahora.diaSemana;
  const horaTexto = `${dos(hora)}:00`;
  const [anio, mes] = ahora.mes === 1 ? [ahora.anio - 1, 12] : [ahora.anio, ahora.mes - 1];
  const ultimoDia = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  const token = randomBytes(32).toString('base64url');
  const alumna = {
    id: randomUUID(),
    nombres: 'Daniela',
    apellidos: 'Vargas Paredes',
    dni: dniInventado(),
    contenidoQr: `AQ1:${token}`,
  };
  const claveHash = await hash(alumna.dni);

  await conLaAcademia(datos.academiaId, async (tx) => {
    // La academia de cobro trae clases de 18:00; a otra hora se agregan las de esa hora con el mismo entrenador y se le da cupo.
    if (hora !== 18) {
      await tx.query(
        `INSERT INTO clases (academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id)
         SELECT academia_id, nivel, dia_semana, $2::time, ($2::time + INTERVAL '1 hour'), entrenador_id FROM clases
          WHERE academia_id = $1::uuid AND hora_inicio = '18:00'::time`,
        [datos.academiaId, horaTexto],
      );
      await sembrarCupos(tx, datos.academiaId, [horaTexto]);
      await tx.query('UPDATE planes SET franjas_permitidas = ARRAY[$2]::time(0)[] WHERE academia_id = $1::uuid', [
        datos.academiaId,
        horaTexto,
      ]);
    }
    const usuario = await tx.query<{ id: string }>(
      `INSERT INTO usuarios (academia_id, dni, nombres, apellidos, rol, clave_hash, debe_cambiar_clave)
       VALUES ($1::uuid, $2, $3, $4, 'ALUMNO'::rol_usuario, $5, true) RETURNING id::text AS id`,
      [datos.academiaId, alumna.dni, alumna.nombres, alumna.apellidos, claveHash],
    );
    await tx.query(
      `INSERT INTO alumnos (id, academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, nivel, estado, usuario_id, qr_token, qr_generado_en)
       VALUES ($1::uuid, $2::uuid, $3, $4, $5, '1990-05-15'::date, '987654321', 'BASICO', 'ALUMNO_VENCIDO', $6::uuid, $7, now())`,
      [alumna.id, datos.academiaId, alumna.dni, alumna.nombres, alumna.apellidos, usuario.rows[0]?.id, token],
    );
    const matricula = await tx.query<{ id: string }>(
      sqlMatriculaConCobro({
        academia: '$1',
        alumno: '$2',
        plan: '$3',
        anio: '$4',
        mes: '$5',
        inicio: '$6',
        fin: '$7',
        clasesTotales: '4',
        clasesUsadas: '0',
        monto: '400',
        estado: "'VIGENTE'",
      }),
      [
        datos.academiaId,
        alumna.id,
        datos.plan.id,
        anio,
        mes,
        `${anio}-${dos(mes)}-01`,
        `${anio}-${dos(mes)}-${ultimoDia}`,
      ],
    );
    // El horario solo cambia mientras la matrícula está abierta: se agrega antes de finalizarla.
    await tx.query(
      `INSERT INTO matricula_horarios (academia_id, matricula_id, dia_semana, hora_inicio, nivel)
       VALUES ($1::uuid, $2::uuid, $3, $4::time, 'BASICO'::nivel_natacion)`,
      [datos.academiaId, matricula.rows[0]?.id, diaSemana, horaTexto],
    );
    await tx.query("UPDATE matriculas SET estado = 'FINALIZADA' WHERE academia_id = $1::uuid AND id = $2::uuid", [
      datos.academiaId,
      matricula.rows[0]?.id,
    ]);
  });

  return { ...datos, alumna, diaSemana, hora };
}

/**
 * Sin clase en curso (domingo o de noche) el escáner no puede dejar pasar: la asistencia sin pago de hoy se escribe con las mismas filas que la API, con su
 * detalle y una clase usada del permiso (en domingo, un día en que la API no la registraría), para que lo demás del recorrido (avisar, cobrar y descontar) se pruebe a cualquier hora.
 */
export async function sembrarAsistenciaSinPagoDeHoy(datos: DatosDeSinPago): Promise<void> {
  const ahora = ahoraEnLima();
  const fecha = `${ahora.anio}-${dos(ahora.mes)}-${dos(ahora.dia)}`;
  await conLaAcademia(datos.academiaId, async (tx) => {
    const permiso = await tx.query<{ id: string }>(
      `UPDATE permisos_sin_pago SET usadas = usadas + 1 WHERE academia_id = $1::uuid AND alumno_id = $2::uuid AND anio = $3 AND mes = $4
       RETURNING id::text AS id`,
      [datos.academiaId, datos.alumna.id, ahora.anio, ahora.mes],
    );
    const asistencia = await tx.query<{ id: string }>(
      `INSERT INTO asistencias (academia_id, alumno_id, fecha, llegada_en, registrado_en, metodo, estado_llegada, registrado_por, clave_idempotencia,
                                tipo, nivel, hora_inicio)
       SELECT $1::uuid, $2::uuid, $3::date, now(), now(), 'QR', 'PUNTUAL', u.id, $4::uuid, 'SIN_PAGO', 'BASICO', $5::time
         FROM usuarios u WHERE u.academia_id = $1::uuid AND u.dni = $6 RETURNING id::text AS id`,
      [datos.academiaId, datos.alumna.id, fecha, randomUUID(), `${dos(datos.hora)}:00`, datos.secretaria.dni],
    );
    await tx.query(
      `INSERT INTO asistencias_sin_pago (academia_id, asistencia_id, alumno_id, permiso_id) VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid)`,
      [datos.academiaId, asistencia.rows[0]?.id, datos.alumna.id, permiso.rows[0]?.id],
    );
  });
}
