import { randomUUID } from 'node:crypto';
import type { APIRequestContext } from '@playwright/test';
import sharp from 'sharp';
import { dniInventado } from '../ayudas-caja';
import { llamar } from '../capturas/sembrar';
import { conLaAcademia } from './sembrar-evaluaciones';
import { type DatosDeLasFotos, sembrarMultimedia } from './sembrar-multimedia';
import { hoyEnLima } from './sembrar-panel';

// Sembrador de la E2E de la vista por clase y la asistencia de hoy del entrenador (historia 025b, criterio 39). Parte del escenario de la multimedia
// (`sembrar-multimedia.ts`: academia propia con nombre único, administrador, secretaria, el entrenador Ernesto con su clase de hoy de 18:00 a 19:00 con
// Valentina y Diego pagados, todo por SQL y con datos inventados) y le suma:
//   - una clase más de Ernesto (otro día, de 17:00 a 18:00), para que una inscripción de 2 veces por semana tenga dos días distintos sin depender del día en que corre;
//   - una inscripción nueva hecha como la persona, por la API pública y sin sesión, en la clase de hoy y esa otra, con su comprobante de Yape subido: queda en
//     verificación (el pago pendiente) y la persona sigue siendo un cliente, sin carnet (RN-05);
//   - la asistencia de hoy de Valentina, escrita por SQL como si la hubiera registrado la secretaria: la API de las E2E no fija el reloj y solo se puede
//     marcar con la clase en curso (como en la E2E de la 020), así que la hora de llegada es fija (18:04) y no depende de cuándo corre la prueba.
// Cada escritura corre con `app.academia_id` de la academia; lo que se lee filtra por `academia_id`.

const NOMBRES_DE_LA_SOLICITANTE = { nombres: 'Mía Fernanda', apellidos: 'Salas Pinto' };

export interface DatosDeLaVistaPorClase extends DatosDeLasFotos {
  /** La clase de hoy de 18:00 a 19:00 de Ernesto. */
  claseId: string;
  /** El nombre del día de hoy en Lima, en minúsculas («lunes»), y con mayúscula («Lunes»). */
  nombreDelDia: string;
  nombreDelDiaCapitalizado: string;
  /** Los dos meses de la vista: el de hoy en Lima y el siguiente, como los escribe la cabecera («Noviembre de 2026»). */
  mesEnCurso: string;
  mesSiguiente: string;
  /** La inscripción nueva con el Yape en verificación: ya es un cliente con el cupo reservado en la clase. */
  cliente: { nombres: string; apellidos: string; dni: string; codigo: string };
  /** La hora a la que llegó Valentina cuando la secretaria registra su asistencia de hoy. */
  horaDeLlegada: string;
}

const NOMBRES_DE_LOS_DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'] as const;

function nombreDelMes(anio: number, mes: number): string {
  const texto = new Intl.DateTimeFormat('es-PE', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(anio, mes - 1, 1)),
  );
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

interface Formulario {
  mes: string;
  planes: { id: string; nivelesAplicables: string[] }[];
  clases: { id: string; cuposRestantes: number }[];
  consentimientos: { version: string };
}

/** Siembra el escenario. `publico` es un cliente de la API sin sesión (la inscripción y el comprobante son públicos, D-05). */
export async function sembrarListaPorClase(publico: APIRequestContext): Promise<DatosDeLaVistaPorClase> {
  const datos = await sembrarMultimedia();
  const hoy = hoyEnLima();
  const [anio = 0, mes = 1, dia = 1] = hoy.split('-').map(Number);
  const diaDeHoy = ((new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay() + 6) % 7) + 1;
  const otroDia = ((diaDeHoy + 2) % 7) + 1;

  const { claseId, otraClaseId } = await conLaAcademia(datos.academiaId, async (cliente) => {
    const delEntrenador = await cliente.query<{ id: string }>(
      'SELECT id::text AS id FROM usuarios WHERE academia_id = $1::uuid AND dni = $2',
      [datos.academiaId, datos.entrenador.dni],
    );
    const entrenadorId = delEntrenador.rows[0]?.id;
    const deHoy = await cliente.query<{ id: string }>(
      `SELECT id::text AS id FROM clases
        WHERE academia_id = $1::uuid AND entrenador_id = $2::uuid AND dia_semana = $3 AND hora_inicio = '18:00'::time`,
      [datos.academiaId, entrenadorId, diaDeHoy],
    );
    const id = deHoy.rows[0]?.id;
    if (!entrenadorId || !id) throw new Error('la semilla no trae la clase de hoy de 18:00 a 19:00 del entrenador');
    const otra = await cliente.query<{ id: string }>(
      `INSERT INTO clases (academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id, aforo)
       VALUES ($1::uuid, 'BASICO', $2, '17:00'::time, '18:00'::time, $3::uuid, 20) RETURNING id::text AS id`,
      [datos.academiaId, otroDia, entrenadorId],
    );
    const otraId = otra.rows[0]?.id;
    if (!otraId) throw new Error('no se pudo crear la otra clase de la inscripción');
    // Las cuentas entran con su DNI como clave, sin el cambio obligatorio (como la E2E de la lista).
    await cliente.query('UPDATE usuarios SET debe_cambiar_clave = false WHERE academia_id = $1::uuid', [
      datos.academiaId,
    ]);
    return { claseId: id, otraClaseId: otraId };
  });

  // La inscripción nueva, como la persona: formulario, cotización, solicitud y comprobante de Yape (con el token de su solicitud).
  const nombreCorto = datos.nombreCorto;
  const formulario = await llamar<Formulario>(publico.get(`/api/a/${nombreCorto}/inscripcion`), 'formulario');
  const plan = formulario.planes[0];
  if (!plan) throw new Error('no hay planes vigentes');
  for (const id of [claseId, otraClaseId]) {
    const clase = formulario.clases.find((candidata) => candidata.id === id);
    if (!clase || clase.cuposRestantes < 1)
      throw new Error('la clase elegida no está en el formulario o no tiene cupo');
  }
  const cotizacion = await llamar<{ cotizacion: { monto: string } }>(
    publico.post(`/api/a/${nombreCorto}/inscripcion/cotizacion`, {
      data: { planId: plan.id, nivel: 'BASICO', claseIds: [claseId, otraClaseId], mes: formulario.mes },
    }),
    'cotización',
  );
  const dni = dniInventado();
  const creada = await llamar<{ solicitud: { codigo: string; token: string } }>(
    publico.post(`/api/a/${nombreCorto}/inscripcion`, {
      data: {
        claveIdempotencia: randomUUID(),
        alumno: {
          ...NOMBRES_DE_LA_SOLICITANTE,
          dni,
          fechaNacimiento: '1994-06-15',
          telefono: '987000111',
          nivel: 'BASICO',
        },
        fichaMedica: {
          tipoSangre: 'O_POSITIVO',
          contactoEmergencia: { nombre: 'Marta Huamán Rojas', telefono: '988777666' },
        },
        inscripcion: {
          planId: plan.id,
          claseIds: [claseId, otraClaseId],
          mes: formulario.mes,
          montoMostrado: cotizacion.cotizacion.monto,
        },
        consentimientos: { version: formulario.consentimientos.version, datosPersonales: true, deslinde: true },
      },
    }),
    'inscripción',
  );
  const imagen = await sharp({ create: { width: 360, height: 640, channels: 3, background: '#f4f4f5' } })
    .jpeg()
    .toBuffer();
  await llamar(
    publico.put(`/api/a/${nombreCorto}/solicitudes/comprobante`, {
      data: imagen,
      headers: {
        'Content-Type': 'image/jpeg',
        'X-Token-Solicitud': creada.solicitud.token,
        'X-Pago-Datos': JSON.stringify({
          claveIdempotencia: randomUUID(),
          metodo: 'YAPE',
          numeroOperacion: `LC${randomUUID().slice(0, 6).toUpperCase()}`,
          monto: cotizacion.cotizacion.monto,
          fechaOperacion: hoy,
        }),
      },
    }),
    'subir el comprobante de Yape',
  );

  return {
    ...datos,
    claseId,
    nombreDelDia: NOMBRES_DE_LOS_DIAS[diaDeHoy - 1] ?? 'lunes',
    nombreDelDiaCapitalizado: (NOMBRES_DE_LOS_DIAS[diaDeHoy - 1] ?? 'lunes').replace(/^./, (letra) =>
      letra.toUpperCase(),
    ),
    mesEnCurso: nombreDelMes(anio, mes),
    mesSiguiente: nombreDelMes(mes === 12 ? anio + 1 : anio, mes === 12 ? 1 : mes + 1),
    cliente: { ...NOMBRES_DE_LA_SOLICITANTE, dni, codigo: creada.solicitud.codigo },
    horaDeLlegada: '18:04',
  };
}

/**
 * La asistencia de hoy de Valentina en la clase de las 18:00, como si la secretaria la hubiera registrado (`registrado_por` es la secretaria): una fila
 * `NORMAL`, `PUNTUAL` y de método `MANUAL` con su hora de llegada en Lima, y la clase descontada de su mensualidad.
 */
export async function registrarLaAsistenciaDeHoy(datos: DatosDeLaVistaPorClase): Promise<void> {
  const hoy = hoyEnLima();
  await conLaAcademia(datos.academiaId, async (cliente) => {
    const secretaria = await cliente.query<{ id: string }>(
      'SELECT id::text AS id FROM usuarios WHERE academia_id = $1::uuid AND dni = $2',
      [datos.academiaId, datos.secretaria.dni],
    );
    const matricula = await cliente.query<{ id: string }>(
      `SELECT m.id::text AS id FROM matriculas m
         JOIN matricula_clases mc ON mc.academia_id = m.academia_id AND mc.matricula_id = m.id
        WHERE m.academia_id = $1::uuid AND m.alumno_id = $2::uuid AND mc.clase_id = $3::uuid AND m.estado = 'VIGENTE'
        ORDER BY m.anio DESC, m.mes DESC LIMIT 1`,
      [datos.academiaId, datos.alumnoConAlergia.id, datos.claseId],
    );
    const secretariaId = secretaria.rows[0]?.id;
    const matriculaId = matricula.rows[0]?.id;
    if (!secretariaId || !matriculaId) throw new Error('no se encontró a la secretaria o la mensualidad de Valentina');
    await cliente.query(
      `INSERT INTO asistencias (academia_id, alumno_id, matricula_id, clase_id, fecha, llegada_en, registrado_en, metodo, estado_llegada,
                                registrado_por, clave_idempotencia)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::date, (($5::date + $6::time) AT TIME ZONE 'America/Lima'),
               (($5::date + $6::time) AT TIME ZONE 'America/Lima'), 'MANUAL', 'PUNTUAL', $7::uuid, $8::uuid)`,
      [
        datos.academiaId,
        datos.alumnoConAlergia.id,
        matriculaId,
        datos.claseId,
        hoy,
        datos.horaDeLlegada,
        secretariaId,
        randomUUID(),
      ],
    );
    await cliente.query(
      'UPDATE matriculas SET clases_usadas = clases_usadas + 1 WHERE academia_id = $1::uuid AND id = $2::uuid',
      [datos.academiaId, matriculaId],
    );
  });
}
