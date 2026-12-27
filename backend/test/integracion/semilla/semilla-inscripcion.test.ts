// Actualizada por la 039b (spec 039-cobro, criterio 18, aprobada por Bryan): en las respuestas de un cobro, `mes` pasa a `periodo: { desde, hasta, cantidad }`; con un mes, `desde` y `hasta` son ese mes.
// Actualizada por la 039b (spec 039-cobro, criterios 15 y 17, aprobada por Bryan): el precio, el monto y la solicitud se leen del cobro. No cambia lo que se comprueba.
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 1; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): `matricula_horarios` (y la vista `horarios_con_clase` para leer la clase) reemplaza a `matricula_clases` en las consultas y listas de tablas de este archivo. No se quitó ni se debilitó ninguna comprobación.
// Actualizada por la 039c (spec 039-cobro, criterio 29; D-43 punto 6, aprobada por Bryan el 23/12/2026): la cotización, el envío y la renovación piden `meses`; los cuerpos llevan 1.
// Actualizada por la 039c (spec 039-cobro, criterio 53, aprobada por Bryan el 23/12/2026): la semilla suma a `delfines` un alumno con tres meses pagados y otro con un mes futuro (7 alumnos y 9 matrículas; las solicitudes siguen en 3).
// Actualizada por la 045b (spec 045-clases-extra, criterio 34): la semilla suma a `delfines` la alumna de «Clases por completar», con la matrícula del mes anterior y la del mes en curso (11 alumnos y 15 matrículas).
import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dniInventado } from '../../utilidades/usuarios';
import { ejecutarComo, limpiarBase } from '../../utilidades/base-datos';
import { ejecutarComando } from '../../utilidades/comandos';
import { leerAcademias } from '../../utilidades/datos';
import { leerClases } from '../../utilidades/planes-clases';
import {
  type AppInscripciones,
  buscarTextoEnBase,
  cargarContratos,
  contarFilasDeInscripciones,
  crearAppInscripciones,
  fechaEnLima,
  instanteEnLima,
  instantaneaDeInscripciones,
  leerMatriculas,
  leerSolicitudes,
  type Objeto,
  rutaPublica,
} from '../../utilidades/inscripciones';
import { Decimal } from '../../../src/infraestructura/prisma';
import { totalDelCobro } from '../../../src/modulos/matriculas/dominio/cobro';

// Spec 005, criterio 47 (base, a, b y d; ataque ronda 1 y respuesta R1). Prueba no protegida. Cubre:
//  - a) con `RELOJ` fijo en el día 1 del mes en curso a las 00:00 de Lima, se puede completar una inscripción con cada plan de ejemplo
//    de `delfines` (cotización y envío con una selección de las clases sembradas responden 200 y 201);
//  - b) cada matrícula sembrada tiene `veces_por_semana` clases del nivel del alumno, una por día, en los días y franjas del plan, con
//    `clases_totales` igual a las clases del plan y `monto_calculado` igual a `totalDelCobro(...)` (039, criterios 1 y 2: precio fijo);
//  - d) las matrículas sembradas son del mes en curso y ninguna reserva sembrada pasa del fin de su mes;
//  - base) ejecutar la semilla dos veces no duplica alumnos, solicitudes ni matrículas ni reactiva una clase desactivada, `tiburones`
//    queda sin solicitudes y ningún token se guarda en claro ni se imprime.

const TIMEOUT = 120_000;
const VARIABLES = {
  SUPERADMIN_CORREO: 'superadmin@aquagestion.test',
  SUPERADMIN_NOMBRE: 'Superadmin de desarrollo',
  SUPERADMIN_CLAVE: 'clave-de-desarrollo-123',
};

interface PlanFormulario {
  id: string;
  nombre: string;
  vecesPorSemana: number;
  diasPermitidos: number[];
  franjasPermitidas: string[];
  nivelesAplicables: string[];
}
interface HoraFormulario {
  diaSemana: number;
  horaInicio: string;
  cuposRestantes: number;
}

/** Los textos de ejemplo de los que la semilla deriva el hash de cada token (seed.ts): nunca deben guardarse ni imprimirse. */
const TEXTOS_DE_TOKEN = [
  'semilla-delfines-solicitud-1',
  'semilla-delfines-solicitud-2',
  'semilla-delfines-solicitud-3',
] as const;

describe('semilla: inscripción con cada plan de ejemplo y reservas dentro del mes (criterio 47)', () => {
  let ctx: AppInscripciones;
  let delfinesId: string;

  beforeAll(async () => {
    await limpiarBase();
    const resultado = ejecutarComando('db:semilla', VARIABLES);
    expect(resultado.estado, resultado.salida).toBe(0);
    const academia = (await leerAcademias()).find((fila) => fila.nombre_corto === 'delfines');
    if (!academia) throw new Error('Falta la academia delfines.');
    delfinesId = academia.id;
    const hoy = fechaEnLima(new Date());
    ctx = await crearAppInscripciones({ ahora: instanteEnLima(`${hoy.mesTexto}-01`, '00:00') });
  }, TIMEOUT);
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  it(
    'criterio 47 a: con cada plan de ejemplo, una selección de las horas sembradas se cotiza (200) y se envía (201)',
    async () => {
      const contratos = await cargarContratos();
      const formulario = await ctx.http.get(rutaPublica('delfines', '/inscripcion'));
      expect(formulario.status, formulario.texto).toBe(200);
      const planes = formulario.body?.['planes'] as PlanFormulario[];
      const horas = formulario.body?.['horas'] as HoraFormulario[];
      expect(planes).toHaveLength(2);

      for (const plan of planes) {
        // Los primeros días del plan a las 18:00, la hora con clases de Básico de la semilla, que además tiene cupo.
        const dias = plan.diasPermitidos.slice(0, plan.vecesPorSemana);
        const horaInicio = '18:00';
        expect(plan.franjasPermitidas, plan.nombre).toContain(horaInicio);
        for (const dia of dias) {
          expect(
            horas.some((hora) => hora.diaSemana === dia && hora.horaInicio === horaInicio),
            `cupo del día ${dia} para ${plan.nombre}`,
          ).toBe(true);
        }
        const horario = dias.map((diaSemana) => ({ diaSemana, horaInicio }));

        const cotizacion = await ctx.http.post(rutaPublica('delfines', '/inscripcion/cotizacion'), {
          planId: plan.id,
          nivel: 'BASICO',
          horario,
          meses: 1,
        });
        expect(cotizacion.status, `${plan.nombre}: ${cotizacion.texto}`).toBe(200);
        const { periodo, monto } = (cotizacion.body?.['cotizacion'] ?? {}) as Objeto;

        const envio = await ctx.http.post(rutaPublica('delfines', '/inscripcion'), {
          claveIdempotencia: randomUUID(),
          alumno: {
            nombres: 'Camila',
            apellidos: 'Quispe Rojas',
            dni: dniInventado(),
            fechaNacimiento: '1995-05-20',
            telefono: '987654321',
            nivel: 'BASICO',
          },
          fichaMedica: {
            tipoSangre: contratos.TIPOS_SANGRE[0],
            contactoEmergencia: { nombre: 'Rosa Quispe', telefono: '912345678' },
          },
          inscripcion: {
            planId: plan.id,
            horario,
            mes: (periodo as { desde: string }).desde,
            meses: 1,
            montoMostrado: monto,
          },
          consentimientos: { version: contratos.VERSION_CONSENTIMIENTOS, datosPersonales: true, deslinde: true },
        });
        expect(envio.status, `${plan.nombre}: ${envio.texto}`).toBe(201);
      }
    },
    TIMEOUT,
  );

  it(
    'criterio 47 b: cada matrícula sembrada tiene veces_por_semana clases del nivel del alumno, una por día, en los días y franjas del plan, y su monto es el del cálculo',
    async () => {
      const { rows: matriculas } = await ejecutarComo(
        'propietario',
        `SELECT m.id::text AS id, m.clases_totales::int AS clases_totales, p.clases_por_mes::int AS clases_por_mes,
                co.precio_plan::text AS precio_plan, co.monto_calculado::text AS monto_calculado, a.nivel::text AS nivel_alumno,
                p.veces_por_semana::int AS veces_por_semana, p.dias_permitidos::int[] AS dias_permitidos,
                ARRAY(SELECT to_char(f, 'HH24:MI') FROM unnest(p.franjas_permitidas) AS f) AS franjas_permitidas,
                ARRAY(SELECT c.nivel::text || '|' || c.dia_semana::int || '|' || to_char(c.hora_inicio, 'HH24:MI')
                        FROM horarios_con_clase mc
                        JOIN clases c ON c.academia_id = mc.academia_id AND c.id = mc.clase_id
                       WHERE mc.academia_id = m.academia_id AND mc.matricula_id = m.id
                       ORDER BY c.dia_semana) AS clases
           FROM matriculas m
           JOIN cobros co ON co.academia_id = m.academia_id AND co.id = m.cobro_id
           JOIN alumnos a ON a.academia_id = m.academia_id AND a.id = m.alumno_id
           JOIN planes p ON p.academia_id = m.academia_id AND p.id = m.plan_id
          WHERE m.academia_id = $1::uuid AND co.solicitud_id IS NOT NULL`,
        [delfinesId],
        { academiaId: delfinesId },
      );

      expect(matriculas.length).toBeGreaterThanOrEqual(3);
      for (const fila of matriculas as {
        id: string;
        clases_totales: number;
        clases_por_mes: number;
        precio_plan: string;
        monto_calculado: string;
        nivel_alumno: string;
        veces_por_semana: number;
        dias_permitidos: number[];
        franjas_permitidas: string[];
        clases: string[];
      }[]) {
        const clases = fila.clases.map((texto) => {
          const [nivel = '', dia = '', hora = ''] = texto.split('|');
          return { nivel, dia: Number(dia), hora };
        });
        expect(clases, 'tantas clases como veces por semana').toHaveLength(fila.veces_por_semana);
        expect(
          clases.every((clase) => clase.nivel === fila.nivel_alumno),
          'todas del nivel del alumno',
        ).toBe(true);
        expect(new Set(clases.map((clase) => clase.dia)).size, 'una por día').toBe(clases.length);
        expect(
          clases.every((clase) => fila.dias_permitidos.includes(clase.dia)),
          'en los días del plan',
        ).toBe(true);
        expect(
          clases.every((clase) => fila.franjas_permitidas.includes(clase.hora)),
          'en las franjas del plan',
        ).toBe(true);
        expect(fila.clases_totales).toBe(fila.clases_por_mes);
        expect(fila.monto_calculado).toBe(
          totalDelCobro({ precioPlan: new Decimal(fila.precio_plan), meses: 1 }).toFixed(2),
        );
      }
    },
    TIMEOUT,
  );

  it(
    'criterio 47: tiburones queda sin solicitudes, matrículas ni alumnos clientes de ejemplo',
    async () => {
      const tiburones = (await leerAcademias()).find((fila) => fila.nombre_corto === 'tiburones');
      if (!tiburones) throw new Error('Falta la academia tiburones.');

      const cuentas = await contarFilasDeInscripciones(tiburones.id);

      expect(await leerSolicitudes(tiburones.id)).toEqual([]);
      expect(cuentas.solicitudes_inscripcion).toBe(0);
      expect(cuentas.matriculas).toBe(0);
      expect(cuentas.alumnos).toBe(0);
    },
    TIMEOUT,
  );

  it(
    'criterio 47 d: ninguna reserva sembrada pasa del fin de su mes, y las matrículas de ejemplo son del mes en curso',
    async () => {
      const hoy = fechaEnLima(new Date());
      const matriculas = (await leerMatriculas(delfinesId)).filter((fila) => fila.solicitud_id !== null);

      expect(matriculas.length).toBeGreaterThanOrEqual(3);
      for (const matricula of matriculas) {
        expect([matricula.anio, matricula.mes]).toEqual([hoy.anio, hoy.mes]);
        if (matricula.reserva_vence_en === null) continue;
        // El inicio del mes siguiente en Lima (UTC-5): la reserva es anterior.
        const limite = Date.UTC(matricula.anio, matricula.mes, 1, 5, 0, 0, 0);
        expect(matricula.reserva_vence_en.getTime()).toBeLessThan(limite);
      }
    },
    TIMEOUT,
  );
});

describe('semilla: repetirla y los tokens (criterio 47)', () => {
  let delfinesId: string;
  let salidaPrimera = '';

  beforeAll(async () => {
    await limpiarBase();
    const resultado = ejecutarComando('db:semilla', VARIABLES);
    expect(resultado.estado, resultado.salida).toBe(0);
    salidaPrimera = resultado.salida;
    const academia = (await leerAcademias()).find((fila) => fila.nombre_corto === 'delfines');
    if (!academia) throw new Error('Falta la academia delfines.');
    delfinesId = academia.id;
  }, TIMEOUT);

  it(
    'criterio 47: ejecutarla dos veces no duplica alumnos, solicitudes ni matrículas (nada cambia) y no reactiva una clase desactivada',
    async () => {
      const antes = await contarFilasDeInscripciones(delfinesId);
      // 3 clientes con solicitud; sin solicitud: la alumna de la clase recuperable (018a, criterio 16), la sin entrenador asignado y, desde la 039c (criterio 53), uno con tres meses pagados y otro con un mes futuro.
      // Desde la 043a (criterio 21), las tres cuentas de pagos pendientes: con aviso (1 matrícula liberada), bloqueada (1) y por reactivar (2).
      // Desde la 045b (criterio 34), la alumna de «Clases por completar» (2 matrículas).
      expect(antes.alumnos).toBe(11);
      expect(antes.solicitudes_inscripcion).toBe(3);
      expect(antes.matriculas).toBe(15);
      await ejecutarComo(
        'propietario',
        `UPDATE clases SET activo = false WHERE academia_id = $1::uuid AND nivel = 'BASICO' AND dia_semana = 1 AND hora_inicio = '18:00'`,
        [delfinesId],
        { academiaId: delfinesId },
      );
      const clasesAntes = await leerClases(delfinesId);
      const filasAntes = await instantaneaDeInscripciones(delfinesId);

      const segunda = ejecutarComando('db:semilla', VARIABLES);

      expect(segunda.estado, segunda.salida).toBe(0);
      expect(await contarFilasDeInscripciones(delfinesId)).toEqual(antes);
      expect(await instantaneaDeInscripciones(delfinesId), 'ninguna fila de inscripción cambia').toBe(filasAntes);
      const clasesDespues = await leerClases(delfinesId);
      expect(clasesDespues).toHaveLength(clasesAntes.length);
      expect(
        clasesDespues.find(
          (clase) => clase.nivel === 'BASICO' && clase.dia_semana === 1 && clase.hora_inicio.startsWith('18:00'),
        ),
        'la clase desactivada sigue desactivada',
      ).toMatchObject({ activo: false });
    },
    TIMEOUT,
  );

  it(
    'criterio 47: ningún token se guarda en claro ni se imprime (solo el hash de 32 bytes)',
    async () => {
      const segunda = ejecutarComando('db:semilla', VARIABLES);
      expect(segunda.estado, segunda.salida).toBe(0);

      for (const texto of TEXTOS_DE_TOKEN) {
        const hash = createHash('sha256').update(texto).digest('hex');
        for (const salida of [salidaPrimera, segunda.salida]) {
          expect(salida).not.toContain(texto);
          expect(salida).not.toContain(hash);
        }
        expect(await buscarTextoEnBase(delfinesId, texto), `el texto "${texto}" no está en la base`).toBe(0);
      }
      const { rows } = await ejecutarComo(
        'propietario',
        `SELECT octet_length(token_hash)::int AS largo FROM solicitudes_inscripcion WHERE academia_id = $1::uuid`,
        [delfinesId],
        { academiaId: delfinesId },
      );
      expect(rows).toHaveLength(3);
      for (const fila of rows as { largo: number }[]) expect(fila.largo).toBe(32);
    },
    TIMEOUT,
  );
});
