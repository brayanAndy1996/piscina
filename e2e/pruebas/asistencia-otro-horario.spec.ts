// Actualizada por la 038a (spec 038-cupo-por-hora, criterios 5, 6 y 14; D-43 punto 9, P3 y P4, aprobada por Bryan el 22/12/2026): siembra o lee el horario de la matrícula (`matricula_horarios`, `horarios_con_clase`) en vez de `matricula_clases`; las asistencias y faltas sembradas llevan `nivel` y `hora_inicio`; sin domingo y con las horas de 06:00 a 20:00. No cambia lo que comprueban las pruebas que la usan.
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16, 23, 31 y 41; D-43 punto 9): las clases se siembran sin aforo, el horario se elige por día y hora y el cupo es por hora. No cambia lo que comprueba.
import { randomBytes, randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { ingresarYCambiarClave, verificarSinDesplazamientoHorizontal } from '../ayudas-caja';
import { conLaAcademia, sembrarEvaluaciones, type DatosDeLasEvaluaciones } from '../utilidades/sembrar-evaluaciones';
import { diaDeClase, SQL_COPIAR_HORARIO } from '../utilidades/horarios';

// Historia 020, criterio 36 (E2E no protegida): una asistencia autorizada en otro horario muestra «Autorizada fuera de horario» en la ficha del
// alumno (secretaria, en PC) y en «Mi asistencia» del panel del alumno (celular). La fila `FUERA_HORARIO` se siembra por SQL: el flujo en vivo (la
// alerta del escaneo, el diálogo y el POST) no va aquí porque la API de las E2E no fija el reloj y solo se puede autorizar con una clase en curso
// (DT-9); lo cubren la integración y las pruebas de componentes. Cada corrida siembra su propia academia (el escenario de 013).

const ETIQUETA = 'Autorizada fuera de horario';
const clave = () => `Clave-nueva-${randomBytes(4).toString('hex')}`;
const dos = (n: number) => String(n).padStart(2, '0');

interface AutorizadaSembrada {
  /** El mes de la autorizada (`AAAA-MM`): siempre el anterior al de hoy en Lima. */
  mes: string;
  /** Su fecha como la muestra la web (`DD/MM/AAAA`). */
  fechaTexto: string;
}

/**
 * Siembra la autorizada de la alumna el día 14 del mes anterior, en una clase de 12:00 a 13:00 que no es de su matrícula (llegó a las 12:10 y la
 * registró la secretaria). Una asistencia no se puede actualizar ni borrar (sin política de UPDATE ni de DELETE), así que se inserta una fila nueva;
 * el escenario ya usa el día de ayer (o el 15 del mes anterior, el día 1), y el día 14 del mes anterior nunca choca con eso ni con «una por día».
 * Va en el mes anterior para que no dependa del día en que corre la prueba: no hay un «día pasado» fijo dentro del mes en curso (el 2 solo tiene el 1).
 */
async function sembrarLaAutorizada(datos: DatosDeLasEvaluaciones): Promise<AutorizadaSembrada> {
  const alumna = datos.alumnoConAlergia;
  const [anioEnCurso = 0, mesEnCurso = 1] = datos.mesEnCurso.split('-').map(Number);
  const [anio, mes] = mesEnCurso === 1 ? [anioEnCurso - 1, 12] : [anioEnCurso, mesEnCurso - 1];
  const fecha = `${anio}-${dos(mes)}-14`;
  const diaDeLaSemana = diaDeClase(((new Date(Date.UTC(anio, mes - 1, 14)).getUTCDay() + 6) % 7) + 1);
  const ultimoDia = new Date(Date.UTC(anio, mes, 0)).getUTCDate();

  await conLaAcademia(datos.academiaId, async (cliente) => {
    const idDe = async (dni: string) => {
      const { rows } = await cliente.query<{ id: string }>(
        'SELECT id::text AS id FROM usuarios WHERE academia_id = $1::uuid AND dni = $2',
        [datos.academiaId, dni],
      );
      if (!rows[0]) throw new Error('No se encontró al usuario del escenario.');
      return rows[0].id;
    };
    const secretariaId = await idDe(datos.secretaria.dni);
    const entrenadorId = await idDe(datos.entrenador.dni);

    // La matrícula de la alumna del mes anterior: la del escenario si ya la trae (el día 1) o una nueva `FINALIZADA`, con el mismo plan y sus clases.
    const vigente = await cliente.query<{ id: string; plan_id: string }>(
      `SELECT id::text AS id, plan_id::text AS plan_id FROM matriculas
        WHERE academia_id = $1::uuid AND alumno_id = $2::uuid AND anio = $3 AND mes = $4`,
      [datos.academiaId, alumna.id, anio, mes],
    );
    let matriculaId = vigente.rows[0]?.id;
    if (!matriculaId) {
      const delMesEnCurso = await cliente.query<{ id: string; plan_id: string }>(
        `SELECT id::text AS id, plan_id::text AS plan_id FROM matriculas
          WHERE academia_id = $1::uuid AND alumno_id = $2::uuid AND anio = $3 AND mes = $4`,
        [datos.academiaId, alumna.id, anioEnCurso, mesEnCurso],
      );
      const base = delMesEnCurso.rows[0];
      if (!base) throw new Error('El escenario no trae la matrícula del mes en curso.');
      const nueva = await cliente.query<{ id: string }>(
        `INSERT INTO matriculas (academia_id, alumno_id, plan_id, anio, mes, fecha_inicio, fecha_fin, clases_totales, clases_usadas,
                                 es_proporcional, precio_plan, clases_por_mes_plan, monto_calculado, estado)
         VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6::date, $7::date, 8, 1, false, 80.00, 8, 80.00, 'VIGENTE')
         RETURNING id::text AS id`,
        [
          datos.academiaId,
          alumna.id,
          base.plan_id,
          anio,
          mes,
          `${anio}-${dos(mes)}-01`,
          `${anio}-${dos(mes)}-${dos(ultimoDia)}`,
        ],
      );
      matriculaId = nueva.rows[0]?.id;
      // Las clases de una matrícula solo cambian mientras está abierta: se copian las de la del mes en curso antes de finalizarla.
      await cliente.query(SQL_COPIAR_HORARIO, [datos.academiaId, matriculaId, base.id]);
      await cliente.query(
        "UPDATE matriculas SET estado = 'FINALIZADA' WHERE academia_id = $1::uuid AND id = $2::uuid",
        [datos.academiaId, matriculaId],
      );
    }

    const clase = await cliente.query<{ id: string }>(
      `INSERT INTO clases (academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id)
       VALUES ($1::uuid, 'BASICO', $2, '12:00', '13:00', $3::uuid) RETURNING id::text AS id`,
      [datos.academiaId, diaDeLaSemana, entrenadorId],
    );
    await cliente.query(
      `INSERT INTO asistencias (academia_id, alumno_id, matricula_id, clase_id, fecha, llegada_en, registrado_en, metodo, estado_llegada,
                                registrado_por, clave_idempotencia, tipo, nivel, hora_inicio)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::date, (($5::date + '12:10'::time) AT TIME ZONE 'America/Lima'),
               (($5::date + '12:10'::time) AT TIME ZONE 'America/Lima'), 'MANUAL', 'PUNTUAL', $6::uuid, $7::uuid, 'FUERA_HORARIO',
               (SELECT nivel FROM clases WHERE id = $4::uuid), (SELECT hora_inicio FROM clases WHERE id = $4::uuid))`,
      [datos.academiaId, alumna.id, matriculaId, clase.rows[0]?.id, fecha, secretariaId, randomUUID()],
    );
  });

  return { mes: `${anio}-${dos(mes)}`, fechaTexto: `14/${dos(mes)}/${anio}` };
}

test('la asistencia autorizada en otro horario muestra su etiqueta en la ficha de recepción y en «Mi asistencia» del alumno', async ({
  page,
}) => {
  // Entra dos veces: si la corrida ya gastó los ingresos del minuto, `pulsarIngresar` espera a que se libere el límite.
  test.setTimeout(180_000);
  const datos = await sembrarEvaluaciones();
  const autorizada = await sembrarLaAutorizada(datos);
  const alumna = datos.alumnoConAlergia;
  const nombreDeLaAlumna = `${alumna.nombres} ${alumna.apellidos}`;

  // 1. La secretaria abre la ficha de la alumna: en «Asistencia» (mes anterior), la fila del día lleva la etiqueta ámbar antes del estado, y solo esa.
  await ingresarYCambiarClave(page, datos.nombreCorto, datos.secretaria.dni, clave());
  await page.goto(`/panel/alumnos/${alumna.id}`);
  await expect(page.getByRole('article', { name: `Carnet de ${nombreDeLaAlumna}` })).toBeVisible();
  const seccionDeRecepcion = page.getByRole('region', { name: 'Asistencia', exact: true });
  await expect(seccionDeRecepcion.getByLabel('Mes')).toBeVisible();
  await seccionDeRecepcion.getByLabel('Mes').selectOption('anterior');
  const filaDeRecepcion = seccionDeRecepcion.getByRole('listitem').filter({ hasText: autorizada.fechaTexto });
  await expect(filaDeRecepcion).toHaveCount(1);
  await expect(filaDeRecepcion).toContainText('Clase de 12:00 a 13:00');
  await expect(filaDeRecepcion.getByText(ETIQUETA, { exact: true })).toBeVisible();
  await expect(filaDeRecepcion).toContainText('Puntual');
  await expect(seccionDeRecepcion.getByText(ETIQUETA, { exact: true })).toHaveCount(1);
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page).toHaveURL(new RegExp(`/a/${datos.nombreCorto}/ingresar$`));

  // 2. La alumna entra con su DNI y ve la misma etiqueta en «Mi asistencia», sin desbordar a 360 px (el panel se usa desde el celular).
  await ingresarYCambiarClave(page, datos.nombreCorto, alumna.dni, clave());
  const asistencia = page.getByRole('region', { name: 'Mi asistencia' });
  await expect(asistencia.getByLabel('Mes')).toBeVisible();
  await asistencia.getByLabel('Mes').selectOption(autorizada.mes);
  const dia = asistencia
    .getByRole('list', { name: /^Asistencia de / })
    .getByRole('listitem')
    .filter({ hasText: autorizada.fechaTexto });
  await expect(dia).toHaveCount(1);
  await expect(dia).toContainText('Clase de 12:00 a 13:00');
  await expect(dia.getByText(ETIQUETA, { exact: true })).toBeVisible();
  await verificarSinDesplazamientoHorizontal(page);

  // 3. Solo lectura (D-14): el panel de la alumna no ofrece autorizar ni editar nada.
  await expect(page.getByRole('main').locator('input, textarea')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /autorizar/i })).toHaveCount(0);
});
