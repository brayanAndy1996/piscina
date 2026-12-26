// spec: 031-inscripcion-anticipada (pruebas protegidas)
// Actualizada por la 039c (spec 039-cobro, criterio 41; D-43 punto 6, aprobada por Bryan el 23/12/2026): las aperturas se retiran y enero (M+1) se puede elegir sin abrirlo. Viene de `aperturas-inscripcion/pagar-anticipado.test.ts`: lo que comprueba sigue vigente.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  asistenciasDe,
  clasesUsadasDe,
  en,
  enLima,
  marcar,
  rechazoDe,
  resultadoDe,
  type Via,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet, leerQr } from '../../utilidades/escenario-carnet';
import { ejecutarCierre, ENERO_2027, estadoDeLaMatricula, estadoDelAlumno } from '../../utilidades/escenario-cierre';
import { ejecutarFaltas, inasistenciasDe } from '../../utilidades/escenario-faltas';
import {
  cuerpoParaMes,
  enviarPublico,
  type EscenarioMesSiguiente,
  prepararEscenarioDeMesSiguiente,
} from '../../utilidades/escenario-mes-siguiente';
import { cuerpoCobro, rutaCobro } from '../../utilidades/escenario-pagos';
import { abrirCajaPara, matriculaDelMes } from '../../utilidades/escenario-renovacion';
import { leerAlumnos, leerSolicitudes } from '../../utilidades/inscripciones';
import { leerPagos } from '../../utilidades/pagos';
import { leerUsuarios } from '../../utilidades/usuarios';

// Criterio 21 (crítico, HU-04, RN-14, RN-15, RN-23, DR-2 de 010d): los criterios 9, 11 y 12 de 010d valen para todo el tiempo en que M+1 está abierto. Con `RELOJ` fijo y `TZ=Asia/Tokyo`, un cliente que pagó enero en efectivo el 10/12/2026 pasa a `ALUMNO_ACTIVO` con su usuario y su QR. Las vueltas de la tarea del cierre de mes del 10/12, del 31/12 a las 23:59:59.999 y del 01/01/2027 a las 00:00:00.000 lo dejan `ALUMNO_ACTIVO`. Su marcado en una clase de
// diciembre responde 409 `MENSUALIDAD_NO_VIGENTE` sin descontar, la tarea de faltas no le registra faltas en diciembre y el 01/01 marca su clase de enero dentro del horario.
// Lecturas elegidas: (1) el flujo es el real: el formulario público para enero con el plan de A (S/ 120.00, lunes, miércoles y viernes a las 18:00; enero tiene 13 ocurrencias, tope 12), sin apertura (039c) y el cobro en efectivo de recepción con la caja abierta de hoy (S/ 120.00); (2) «una clase de diciembre» es el lunes 14/12 a las 18:05 de Lima, dentro del horario de la clase, y la tarea de faltas corre ese día a las 19:05 y a las 23:30; (3) «el 01/01 marca su clase de enero» es la clase del viernes (el 01/01/2027
// es viernes) a las 18:05, por las dos vías (QR y manual) y descuenta una clase de la matrícula de enero; (4) se comprueba también que el cliente no pasó a alumno antes de pagar (con la reserva sin pagar sigue `CLIENTE`, sin usuario ni QR).

const ZONA_ORIGINAL = process.env['TZ'];
const T10_DIC = enLima('2026-12-10', '10:00');
const LUNES_14 = '2026-12-14';
const VIERNES_1 = '2027-01-01';
const VUELTA_DEL_10 = T10_DIC;
const VUELTA_ULTIMO_INSTANTE = enLima('2026-12-31', '23:59:59.999');
const VUELTA_DEL_PRIMERO = enLima('2027-01-01', '00:00:00.000');

describe('pagar enero con semanas de anticipación (criterio 21) con el proceso en TZ=Asia/Tokyo', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;
  let cookies: ReturnType<typeof en>;

  beforeAll(async () => {
    process.env['TZ'] = 'Asia/Tokyo';
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    process.env['TZ'] = 'Asia/Tokyo';
    esc = await prepararEscenarioDeMesSiguiente(ctx);
    ctx.correo.mensajes.length = 0;
    cookies = en(ctx, esc, T10_DIC);
    await abrirCajaPara(esc, T10_DIC);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  const A = () => esc.e.A.id;

  /** Un cliente se inscribe a enero por el formulario público el 10/12 (201) y paga en efectivo en recepción (201): devuelve sus ids. */
  async function clienteQuePagoEnero() {
    const cuerpo = await cuerpoParaMes(esc.e, '2027-01');
    const envio = await enviarPublico(ctx, cuerpo);
    expect(envio.status, envio.texto).toBe(201);
    const dni = (cuerpo['alumno'] as { dni: string }).dni;
    const alumno = (await leerAlumnos(A())).find((fila) => fila.dni === dni);
    const solicitud = (await leerSolicitudes(A())).find((fila) => fila.alumno_id === alumno?.id);
    const alumnoId = alumno?.id as string;
    const antesDePagar = {
      estado: await estadoDelAlumno(A(), alumnoId),
      usuarios: (await leerUsuarios(A())).filter((u) => u.dni === dni).length,
    };
    const cobro = await ctx.http.post(rutaCobro(solicitud?.id as string), cuerpoCobro('120.00'), {
      cookie: cookies.secretaria,
    });
    expect(cobro.status, cobro.texto).toBe(201);
    const matricula = await matriculaDelMes(A(), alumnoId, { anio: 2027, mes: 1 });
    return { alumnoId, dni, matriculaId: matricula.id, antesDePagar };
  }

  /** El contenido del QR de un alumno que ya tiene su carnet. */
  async function contenidoDelQr(alumnoId: string): Promise<string> {
    const fila = await leerQr(A(), alumnoId);
    expect(fila.qr_token, 'el alumno debía tener su QR después del pago').not.toBeNull();
    return `AQ1:${fila.qr_token as string}`;
  }

  describe('al pagar', () => {
    it('criterio 21: con la reserva sin pagar sigue como CLIENTE y sin usuario; al pagar enero en efectivo el 10/12 pasa a ALUMNO_ACTIVO con su usuario (rol ALUMNO) y su QR', async () => {
      const { alumnoId, dni, antesDePagar } = await clienteQuePagoEnero();

      expect(antesDePagar).toEqual({ estado: 'CLIENTE', usuarios: 0 });
      expect(await estadoDelAlumno(A(), alumnoId)).toBe('ALUMNO_ACTIVO');
      const usuario = (await leerUsuarios(A())).find((fila) => fila.dni === dni);
      expect(usuario, 'el usuario del alumno').toBeTruthy();
      expect(usuario?.rol).toBe('ALUMNO');
      expect(usuario?.debe_cambiar_clave).toBe(true);
      expect((await leerQr(A(), alumnoId)).qr_token).not.toBeNull();
      expect(await estadoDeLaMatricula(A(), alumnoId, ENERO_2027)).toBe('VIGENTE');
      expect((await leerPagos(A())).map((pago) => [pago.estado, pago.monto])).toEqual([['CONFIRMADO', '120.00']]);
    });
  });

  describe('la tarea del cierre de mes', () => {
    it('criterio 21: queda ALUMNO_ACTIVO después de las vueltas del 10/12, del 31/12 a las 23:59:59.999 y del 01/01/2027 a las 00:00:00.000, con su matrícula de enero VIGENTE', async () => {
      const { alumnoId } = await clienteQuePagoEnero();

      for (const vuelta of [VUELTA_DEL_10, VUELTA_ULTIMO_INSTANTE, VUELTA_DEL_PRIMERO]) {
        await ejecutarCierre(ctx, vuelta);

        expect(await estadoDelAlumno(A(), alumnoId), vuelta.toISOString()).toBe('ALUMNO_ACTIVO');
        expect(await estadoDeLaMatricula(A(), alumnoId, ENERO_2027), vuelta.toISOString()).toBe('VIGENTE');
      }
    });

    it('criterio 21: volver a correr la tarea no cambia nada', async () => {
      const { alumnoId } = await clienteQuePagoEnero();
      await ejecutarCierre(ctx, VUELTA_DEL_10);

      await ejecutarCierre(ctx, VUELTA_DEL_10);
      await ejecutarCierre(ctx, VUELTA_ULTIMO_INSTANTE);

      expect(await estadoDelAlumno(A(), alumnoId)).toBe('ALUMNO_ACTIVO');
    });

    it('criterio 21: quien se inscribió a enero y NO pagó (la reserva sin pagar) no pasa a ALUMNO_ACTIVO ni lo cuenta el cierre: sigue como CLIENTE', async () => {
      const cuerpo = await cuerpoParaMes(esc.e, '2027-01');
      const envio = await enviarPublico(ctx, cuerpo);
      expect(envio.status, envio.texto).toBe(201);
      const alumno = (await leerAlumnos(A())).find((fila) => fila.dni === (cuerpo['alumno'] as { dni: string }).dni);

      await ejecutarCierre(ctx, VUELTA_DEL_10);

      expect(await estadoDelAlumno(A(), alumno?.id as string)).toBe('CLIENTE');
    });
  });

  describe('la asistencia', () => {
    describe.each<Via>(['QR', 'MANUAL'])('el marcado por %s', (via) => {
      it('criterio 21: en una clase de diciembre (el lunes 14/12 a las 18:05) responde 409 MENSUALIDAD_NO_VIGENTE (alerta ROJA), no registra asistencia y no descuenta de la matrícula de enero', async () => {
        const { alumnoId, matriculaId } = await clienteQuePagoEnero();
        const contenido = await contenidoDelQr(alumnoId);
        const cookie = en(ctx, esc, enLima(LUNES_14, '18:05')).secretaria;

        const respuesta = await marcar(ctx, via, cookie, { alumnoId, contenido });

        rechazoDe(respuesta, 'MENSUALIDAD_NO_VIGENTE', 'ROJA');
        expect(await asistenciasDe(A(), alumnoId)).toEqual([]);
        expect(await clasesUsadasDe(A(), matriculaId)).toBe(0);
      });

      it('criterio 21: el 01/01/2027 (viernes) a las 18:05, dentro del horario de su clase, marca (201) y descuenta una clase de la matrícula de enero', async () => {
        const { alumnoId, matriculaId } = await clienteQuePagoEnero();
        const contenido = await contenidoDelQr(alumnoId);
        const cookie = en(ctx, esc, enLima(VIERNES_1, '18:05')).secretaria;

        const respuesta = await marcar(ctx, via, cookie, { alumnoId, contenido });

        const resultado = resultadoDe(respuesta, 201);
        expect(resultado.asistencia).toMatchObject({ fecha: VIERNES_1 });
        expect(await clasesUsadasDe(A(), matriculaId)).toBe(1);
        expect(await asistenciasDe(A(), alumnoId)).toHaveLength(1);
      });
    });

    it('criterio 21: la tarea de faltas del lunes 14/12 (a las 19:05 y a las 23:30) no le registra faltas en diciembre: su única matrícula VIGENTE es la de enero', async () => {
      const { alumnoId } = await clienteQuePagoEnero();
      en(ctx, esc, enLima(LUNES_14, '19:05'));

      await ejecutarFaltas(ctx, enLima(LUNES_14, '19:05'));
      await ejecutarFaltas(ctx, enLima(LUNES_14, '23:30'));

      expect(await inasistenciasDe(A(), alumnoId)).toEqual([]);
    });

    it('criterio 21: la tarea de faltas del 01/01 por la noche (después de la clase del viernes) sí le registra la falta de enero si no marcó', async () => {
      const { alumnoId, matriculaId } = await clienteQuePagoEnero();
      en(ctx, esc, enLima(VIERNES_1, '19:30'));

      await ejecutarFaltas(ctx, enLima(VIERNES_1, '19:30'));

      const faltas = await inasistenciasDe(A(), alumnoId);
      expect(faltas.map((falta) => [falta.fecha, falta.matricula_id])).toEqual([[VIERNES_1, matriculaId]]);
    });
  });
});
