// spec: 038-cupo-por-hora (pruebas protegidas)
import { randomBytes } from 'node:crypto';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { dniInventado, ingresarYCambiarClave, verificarSinDesplazamientoHorizontal } from '../ayudas-caja';
import { elegirAQuien, elegirMesCompletoSiSePregunta, mesesCompletos } from '../utilidades/inscripcion';
import { conLaAcademia } from '../utilidades/sembrar-evaluaciones';
import { sembrarInscripcion038c } from '../utilidades/sembrar-038c';

// Historia 038c, criterio 51 (E2E): el formulario nuevo de punta a punta, con el reloj real.
//   a) Un papá inscribe a su hijo (apoderado, datos, sin ficha médica) a un plan que todavía no tiene clases, tres días a la misma hora: sin sesión y
//      desde un celular, para el mes siguiente; en la academia, con la sesión de recepción, para este mes; recepción cobra; el administrador crea la
//      clase desde la grilla; el entrenador ve al niño y se marca su asistencia.
//   b) Recepción inscribe a un adulto con una hora distinta cada día.
// Actualizada por la 039c (spec 039-cobro, criterios 30 y 50): desde el día 15 el mes en curso no se elige en línea y el entrenador solo ve ese mes,
// así que el recorrido hasta la asistencia empieza en recepción y el formulario sin sesión se recorre aparte, con el mes siguiente (cualquier día).
// La API de las E2E no fija el reloj y la asistencia necesita una clase en curso: de lunes a sábado, con clases abiertas (06:00 a 21:00 de Lima), la
// hora elegida es la de ahora y la asistencia se marca. La clase que ya empezó al inscribirse no es de la mensualidad, así que antes de marcar se
// atrasa la inscripción al comienzo del día (como si el papá se hubiera inscrito antes de la clase). Fuera de ese horario la hora es las 07:00,
// recepción solo comprueba que no se registra nada y queda anotado en el reporte (como en la E2E de la 042).

const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'] as const;
const nombreDelDia = (dia: number) => DIAS[dia - 1] as string;
const dos = (n: number) => String(n).padStart(2, '0');
const franja = (hora: number) => `${dos(hora)}:00 a ${dos(hora + 1)}:00`;
const nombreDeLaHora = (hora: number) => new RegExp(`^${franja(hora)}`);
const clave = () => `Clave-nueva-${randomBytes(4).toString('hex')}`;

interface Ahora {
  /** 1 lunes a 7 domingo. */
  dia: number;
  hora: number;
  minuto: number;
  anio: number;
  mes: number;
  diaDelMes: number;
}

function ahoraEnLima(): Ahora {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'America/Lima',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date())
      .map((parte) => [parte.type, Number(parte.value)]),
  ) as Record<string, number>;
  const anio = partes['year']!;
  const mes = partes['month']!;
  const diaDelMes = partes['day']!;
  const semana = new Date(Date.UTC(anio, mes - 1, diaDelMes)).getUTCDay();
  return { dia: semana === 0 ? 7 : semana, hora: partes['hour']!, minuto: partes['minute']!, anio, mes, diaDelMes };
}

/** Si a esos días les queda este mes alguna clase por empezar (la de hoy cuenta solo si todavía no empezó): sin ninguna no hay qué cotizar. */
function quedanClases(ahora: Ahora, dias: readonly number[], hora: number): boolean {
  const ultimo = new Date(Date.UTC(ahora.anio, ahora.mes, 0)).getUTCDate();
  for (let delMes = ahora.diaDelMes; delMes <= ultimo; delMes += 1) {
    const semana = new Date(Date.UTC(ahora.anio, ahora.mes - 1, delMes)).getUTCDay();
    if (dias.includes(semana) && (delMes > ahora.diaDelMes || ahora.hora < hora)) return true;
  }
  return false;
}

/** La hora de una clase en curso, con margen antes de que termine para que la prueba alcance a marcar; `null` si no la hay. */
function horaEnCurso(ahora: Ahora): number | null {
  const final = ahora.hora + (ahora.minuto >= 55 ? 1 : 0);
  if (ahora.dia === 7 || final !== ahora.hora || ahora.hora < 6 || ahora.hora > 20) return null;
  return ahora.hora;
}

// Un control que no aparece falla con su nombre, sin esperar a que se agote la prueba.
test.use({ actionTimeout: 30_000 });

async function nuevaPagina(browser: Browser): Promise<Page> {
  const contexto = await browser.newContext({
    baseURL: test.info().project.use.baseURL as string,
    locale: 'es-PE',
    timezoneId: 'America/Lima',
  });
  return contexto.newPage();
}

async function llenarDatos(pagina: Page, nombres: string, apellidos: string, dni: string, nacimiento: string) {
  await pagina.getByLabel('Nombres', { exact: true }).fill(nombres);
  await pagina.getByLabel('Apellidos', { exact: true }).fill(apellidos);
  await pagina.getByLabel('DNI', { exact: true }).fill(dni);
  await pagina.getByLabel('Fecha de nacimiento').fill(nacimiento);
  await pagina.getByLabel('Celular', { exact: true }).fill('987654321');
}

const titulo = (pagina: Page, nombre: string) => pagina.getByRole('heading', { level: 2, name: nombre, exact: true });

async function elegirPlan(pagina: Page, plan: string) {
  await pagina.getByLabel('Nivel', { exact: true }).selectOption('BASICO');
  await pagina.getByRole('radio', { name: new RegExp(plan) }).check();
}

const marcarDia = (pagina: Page, dia: number) =>
  pagina
    .getByRole('group', { name: nombreDelDia(dia), exact: true })
    .getByRole('checkbox')
    .check();

/** Del paso de la foto a la solicitud registrada; devuelve su código. */
async function enviar(pagina: Page, comprobarResumen: () => Promise<void>): Promise<string> {
  await expect(titulo(pagina, 'Foto (opcional)')).toBeVisible();
  await pagina.getByRole('button', { name: 'Siguiente', exact: true }).click();
  await expect(titulo(pagina, 'Resumen y confirmación')).toBeVisible();
  await comprobarResumen();
  await pagina.getByRole('checkbox', { name: /^Acepto.*tratamiento de datos personales$/ }).check();
  await pagina.getByRole('checkbox', { name: /^Acepto.*deslinde de responsabilidad$/ }).check();
  await pagina.getByRole('button', { name: 'Enviar inscripción', exact: true }).click();
  await expect(pagina.getByRole('heading', { level: 1, name: 'Tu solicitud quedó registrada' })).toBeVisible();
  const texto = await pagina.getByRole('region', { name: 'Tu código' }).innerText();
  const codigo = /AQ-[A-Z0-9-]+/.exec(texto)?.[0];
  expect(codigo).toBeTruthy();
  return codigo as string;
}

interface Horario {
  dia_semana: number;
  hora: string;
}

const horarioDe = (academiaId: string, dni: string) =>
  conLaAcademia(academiaId, async (cliente) => {
    const { rows } = await cliente.query<Horario>(
      `SELECT h.dia_semana::int AS dia_semana, to_char(h.hora_inicio, 'HH24:MI') AS hora
         FROM alumnos a
         JOIN matriculas m ON m.academia_id = a.academia_id AND m.alumno_id = a.id
         JOIN matricula_horarios h ON h.academia_id = m.academia_id AND h.matricula_id = m.id
        WHERE a.academia_id = $1::uuid AND a.dni = $2
        ORDER BY h.dia_semana`,
      [academiaId, dni],
    );
    return rows;
  });

/** Deja la inscripción como hecha al empezar el día `fecha` (`AAAA-MM-DD`, en Lima): antes de cualquier clase de hoy. */
const inscritoAlEmpezarElDia = (academiaId: string, dni: string, fecha: string) =>
  conLaAcademia(academiaId, async (cliente) => {
    const delAlumno = `SELECT m.id FROM matriculas m JOIN alumnos a ON a.academia_id = m.academia_id AND a.id = m.alumno_id
                        WHERE a.academia_id = $1::uuid AND a.dni = $2`;
    const inicio = `($3::date::timestamp AT TIME ZONE 'America/Lima')`;
    await cliente.query(
      `UPDATE matriculas SET creado_en = ${inicio} WHERE academia_id = $1::uuid AND id IN (${delAlumno})`,
      [academiaId, dni, fecha],
    );
    await cliente.query(
      `UPDATE matricula_horarios SET agregada_en = ${inicio}
        WHERE academia_id = $1::uuid AND agregada_en IS NOT NULL AND matricula_id IN (${delAlumno})`,
      [academiaId, dni, fecha],
    );
  });

const asistenciasDe = (academiaId: string, dni: string) =>
  conLaAcademia(academiaId, async (cliente) => {
    const { rows } = await cliente.query<{ hora: string; con_clase: boolean }>(
      `SELECT to_char(s.hora_inicio, 'HH24:MI') AS hora, s.clase_id IS NOT NULL AS con_clase
         FROM asistencias s JOIN alumnos a ON a.academia_id = s.academia_id AND a.id = s.alumno_id
        WHERE s.academia_id = $1::uuid AND a.dni = $2`,
      [academiaId, dni],
    );
    return rows;
  });

/** Del primer paso al plan elegido, para el hijo menor de Marta: apoderado, datos y sin ficha médica. No elige el mes, los días ni la hora. */
async function llenarHastaElPlan(pagina: Page, plan: string, dniDelHijo: string, anio: number) {
  let dniDelPapa = dniInventado();
  while (dniDelPapa === dniDelHijo) dniDelPapa = dniInventado();
  const siguiente = pagina.getByRole('button', { name: 'Siguiente', exact: true });
  await expect(titulo(pagina, '¿A quién inscribes?')).toBeVisible();
  await elegirAQuien(pagina, 'MENOR');
  await siguiente.click();

  await expect(titulo(pagina, 'Apoderado')).toBeVisible();
  await pagina.getByLabel('Nombres del apoderado').fill('Marta');
  await pagina.getByLabel('Apellidos del apoderado').fill('Herrera Campos');
  await pagina.getByLabel('DNI del apoderado').fill(dniDelPapa);
  await pagina.getByLabel('Celular del apoderado').fill('912345678');
  await pagina.getByLabel('Parentesco').selectOption({ index: 1 });
  await siguiente.click();

  await expect(titulo(pagina, 'Datos personales del alumno')).toBeVisible();
  await llenarDatos(pagina, 'Valeria', 'Herrera Campos', dniDelHijo, `${anio - 10}-05-15`);
  await siguiente.click();

  await expect(titulo(pagina, 'Ficha médica')).toBeVisible();
  await pagina.getByRole('button', { name: 'Saltar este paso', exact: true }).click();

  await expect(titulo(pagina, 'Plan y horario')).toBeVisible();
  await elegirPlan(pagina, plan);
}

/** Los mismos días a la misma hora, tal como quedan guardados. */
const aLaMismaHora = (dias: readonly number[], hora: number) =>
  [...dias].sort().map((dia) => ({ dia_semana: dia, hora: `${dos(hora)}:00` }));

test('un papá, sin sesión y desde un celular, inscribe a su hijo para el mes siguiente a un horario sin clase', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const datos = await sembrarInscripcion038c();
  const dniDelHijo = dniInventado();
  const dias = [1, 2, 3];
  const hora = 7;

  const papa = await nuevaPagina(browser);
  await papa.setViewportSize({ width: 360, height: 780 });
  await papa.goto(`/a/${datos.nombreCorto}/inscripcion`);
  await llenarHastaElPlan(papa, datos.planDeTres, dniDelHijo, ahoraEnLima().anio);
  // El mes siguiente completo se elige en línea cualquier día del mes.
  await mesesCompletos(papa).first().check();
  for (const dia of dias) await marcarDia(papa, dia);
  await papa.getByRole('radio', { name: nombreDeLaHora(hora) }).check();
  await verificarSinDesplazamientoHorizontal(papa);
  await papa.getByRole('button', { name: 'Siguiente', exact: true }).click();

  await enviar(papa, async () => {
    await expect(papa.getByRole('main')).toContainText(franja(hora));
  });
  expect(await horarioDe(datos.academiaId, dniDelHijo)).toEqual(aLaMismaHora(dias, hora));
});

test('recepción inscribe a un niño este mes a un horario sin clase y cobra, el administrador crea la clase, el entrenador lo ve y se marca su asistencia', async ({
  browser,
}) => {
  // Entran tres cuentas: si la corrida ya gastó los ingresos del minuto, `pulsarIngresar` espera a que se libere el límite.
  test.setTimeout(240_000);
  const ahora = ahoraEnLima();
  const enCurso = horaEnCurso(ahora);
  const hora = enCurso ?? 7;
  // Tres días seguidos de lunes a sábado desde hoy (desde el lunes si es domingo): hoy está incluido.
  const primerDia = ahora.dia === 7 ? 1 : ahora.dia;
  const dias = [0, 1, 2].map((paso) => ((primerDia - 1 + paso) % 6) + 1);
  // Al final del mes puede no quedar ninguna: el entrenador solo ve el mes en curso, así que no sirve inscribir para el siguiente.
  test.skip(!quedanClases(ahora, dias, hora), 'Omitida: a esos días no les queda ninguna clase este mes en Lima.');
  const datos = await sembrarInscripcion038c();
  const dniDelHijo = dniInventado();
  const hijo = 'Valeria Herrera Campos';

  // 1. Recepción, con su sesión, inscribe al niño desde hoy: desde el día 15 el mes en curso solo se elige así.
  const secretaria = await nuevaPagina(browser);
  await ingresarYCambiarClave(secretaria, datos.nombreCorto, datos.secretaria.dni, clave());
  await secretaria.goto(`/a/${datos.nombreCorto}/inscripcion`);
  await llenarHastaElPlan(secretaria, datos.planDeTres, dniDelHijo, ahora.anio);
  await secretaria.getByRole('radio', { name: /desde hoy/ }).check();
  for (const dia of dias) await marcarDia(secretaria, dia);
  await secretaria.getByRole('radio', { name: nombreDeLaHora(hora) }).check();
  await secretaria.getByRole('button', { name: 'Siguiente', exact: true }).click();

  const codigo = await enviar(secretaria, async () => {
    await expect(secretaria.getByRole('main')).toContainText(franja(hora));
  });
  expect(await horarioDe(datos.academiaId, dniDelHijo)).toEqual(aLaMismaHora(dias, hora));

  // 2. Recepción abre su caja y cobra en efectivo.
  await secretaria.goto('/panel/caja');
  await secretaria.getByLabel('Monto inicial (S/)').fill('100');
  await secretaria.getByRole('button', { name: 'Abrir caja' }).click();
  await expect(secretaria.getByText('Caja abierta con S/ 100.00.')).toBeVisible();
  await secretaria.goto('/panel/solicitudes');
  const solicitud = secretaria.getByRole('article', { name: `Solicitud ${codigo}` });
  await solicitud.getByRole('button', { name: `Cobrar en efectivo la solicitud ${codigo}` }).click();
  const cobro = secretaria.getByRole('dialog', { name: `Cobrar en efectivo: ${codigo}` });
  await cobro.getByRole('button', { name: /^Cobrar S\/ / }).click();
  await expect(secretaria.getByRole('dialog', { name: `Cobro registrado: ${codigo}` })).toContainText('en efectivo');

  // 3. El administrador ve el horario sin entrenador en la grilla y crea la clase de ese día desde ahí.
  const diaDeLaClase = dias[0] as number;
  const administrador = await nuevaPagina(browser);
  await ingresarYCambiarClave(administrador, datos.nombreCorto, datos.administrador.dni, clave());
  await administrador.goto('/panel/clases');
  const grilla = administrador.getByRole('main');
  const pestanaDelDia = grilla.getByRole('tab', { name: new RegExp(`^${nombreDelDia(diaDeLaClase)}`) });
  if ((await pestanaDelDia.count()) > 0 && (await pestanaDelDia.isVisible())) await pestanaDelDia.click();
  await expect(grilla.getByText('Básico · Sin entrenador asignado · 1 alumno').first()).toBeVisible();
  await grilla
    .getByRole('button', {
      name: new RegExp(`^Crear clase.*${nombreDelDia(diaDeLaClase)}.*${dos(hora)}:00`, 'i'),
    })
    .click();
  const formulario = administrador.getByRole('dialog');
  await formulario
    .getByRole('combobox', { name: 'Entrenador' })
    .selectOption({ label: `${datos.entrenador.apellidos}, ${datos.entrenador.nombres}` });
  await formulario.getByRole('button', { name: 'Crear clase' }).click();
  await expect(administrador.getByRole('dialog')).toHaveCount(0);

  // 4. El entrenador ve al niño en la clase nueva.
  const entrenador = await nuevaPagina(browser);
  await ingresarYCambiarClave(entrenador, datos.nombreCorto, datos.entrenador.dni, clave());
  await entrenador.goto('/panel/mi-horario');
  await entrenador.getByRole('tab', { name: 'Semana' }).click();
  const claseDelEntrenador = entrenador.getByRole('button', { name: new RegExp(franja(hora)) });
  await expect(claseDelEntrenador).toContainText('1 alumno');
  await claseDelEntrenador.click();
  await expect(entrenador.getByRole('list', { name: 'Alumnos de la clase' })).toContainText(hijo);

  // 5. Recepción marca su asistencia, si hay una clase en curso.
  if (enCurso === null) {
    test.info().annotations.push({
      type: 'asistencia sin marcar',
      description: 'No hay ninguna clase en curso en America/Lima (domingo o fuera de 06:00 a 21:00): no se marca.',
    });
  } else {
    await inscritoAlEmpezarElDia(
      datos.academiaId,
      dniDelHijo,
      `${ahora.anio}-${dos(ahora.mes)}-${dos(ahora.diaDelMes)}`,
    );
  }
  await secretaria.goto('/panel/asistencia');
  await secretaria.getByRole('button', { name: 'Buscar alumno', exact: true }).click();
  await secretaria.getByLabel('Buscar por DNI o nombre').fill(dniDelHijo);
  await secretaria.getByRole('button', { name: 'Buscar', exact: true }).click();
  await secretaria.getByRole('button', { name: `Registrar asistencia de ${hijo}` }).click();
  if (enCurso === null) {
    await expect(secretaria.getByRole('article', { name: /^Resultado: (No puede ingresar|Atención)/ })).toBeVisible();
    expect(await asistenciasDe(datos.academiaId, dniDelHijo)).toEqual([]);
  } else {
    await expect(secretaria.getByRole('article', { name: 'Resultado: Asistencia registrada' })).toContainText(hijo);
    expect(await asistenciasDe(datos.academiaId, dniDelHijo)).toEqual([{ hora: `${dos(hora)}:00`, con_clase: true }]);
  }
});

test('recepción inscribe a un adulto con una hora distinta cada día', async ({ browser }) => {
  test.setTimeout(180_000);
  const datos = await sembrarInscripcion038c();
  const dni = dniInventado();
  const secretaria = await nuevaPagina(browser);
  await ingresarYCambiarClave(secretaria, datos.nombreCorto, datos.secretaria.dni, clave());
  await secretaria.goto(`/a/${datos.nombreCorto}/inscripcion`);
  const siguiente = secretaria.getByRole('button', { name: 'Siguiente', exact: true });

  await expect(secretaria.getByRole('radio', { name: 'A una persona mayor de edad' })).toBeVisible();
  await elegirAQuien(secretaria, 'MAYOR');
  await siguiente.click();
  await llenarDatos(secretaria, 'Lucía', 'Herrera Campos', dni, '1995-05-15');
  await siguiente.click();
  await expect(titulo(secretaria, 'Ficha médica')).toBeVisible();
  await secretaria.getByRole('button', { name: 'Saltar este paso', exact: true }).click();

  await expect(titulo(secretaria, 'Plan y horario')).toBeVisible();
  await elegirPlan(secretaria, datos.planDeDos);
  // Con la ventana de renovación abierta (fin de mes), el mes siguiente completo: al en curso pueden no quedarle lunes ni jueves.
  await elegirMesCompletoSiSePregunta(secretaria);
  await marcarDia(secretaria, 1);
  await marcarDia(secretaria, 4);
  await secretaria.getByRole('checkbox', { name: /Horas distintas por día/ }).check();
  await secretaria
    .getByRole('group', { name: 'Hora del lunes' })
    .getByRole('radio', { name: nombreDeLaHora(7) })
    .check();
  await secretaria
    .getByRole('group', { name: 'Hora del jueves' })
    .getByRole('radio', { name: nombreDeLaHora(18) })
    .check();
  await siguiente.click();

  await enviar(secretaria, async () => {
    await expect(secretaria.getByRole('main')).toContainText(franja(7));
    await expect(secretaria.getByRole('main')).toContainText(franja(18));
  });
  expect(await horarioDe(datos.academiaId, dni)).toEqual([
    { dia_semana: 1, hora: '07:00' },
    { dia_semana: 4, hora: '18:00' },
  ]);
});
