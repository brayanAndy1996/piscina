// spec: 047-carnets (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearCajaDePrueba } from '../../utilidades/caja';
import { sembrarCobro, sembrarPagoPendiente } from '../../utilidades/cobros';
import { rutaAprobacion } from '../../utilidades/escenario-pagos-007b';
import { actualizarUsuario } from '../../utilidades/usuarios';
import { crearUsuario, type Escenario035, sembrarQr } from '../asistencia-entrenadores/utilidades';
import { jpegDeColor, sembrarFoto } from '../carnet-entrenador/utilidades';
import {
  type AlumnoSembrado,
  type AppLote,
  color,
  contexto,
  contratos047b,
  crearApp047b,
  enA,
  enLima,
  GeneradorDeCarnetsEspia,
  HOY,
  idDeTarjeta,
  personaDeTarjeta,
  prepararEscenario047b,
  RUTA_PDF,
  RUTA_RESUMEN,
  resumenDe,
  sembrarAlumnos,
  sembrarPermisoSinPago,
  sesiones,
  type TarjetaDelLote,
} from './utilidades';

// Criterios 29 y 31 (críticos; D-44.9, D-45.3 y 5, DT-6): a quién trae la descarga. Hoy es 12/01/2027.

describe('quién entra en la descarga de todos (criterios 29 y 31)', () => {
  const generador = new GeneradorDeCarnetsEspia();
  let ctx: AppLote;
  let esc: Escenario035;

  beforeAll(async () => {
    ctx = await crearApp047b({ generador });
  });
  beforeEach(async () => {
    generador.restablecer();
    esc = await prepararEscenario047b(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrar();
  });

  async function descargar(): Promise<TarjetaDelLote[]> {
    const respuesta = await ctx.get(RUTA_PDF, sesiones(ctx, esc).secretaria);
    expect(respuesta.status, contexto(respuesta)).toBe(200);
    return generador.ultima().tarjetas;
  }
  const resumen = async () => resumenDe(await ctx.get(RUTA_RESUMEN, sesiones(ctx, esc).secretaria));
  const alumnosDe = (tarjetas: TarjetaDelLote[]) =>
    tarjetas.filter((t) => t.tipo === 'ALUMNO').map((t) => personaDeTarjeta(t).apellidos);

  /** La tabla del criterio 29: apellidos `Caso X`, para que el orden sea el de las letras. */
  async function sembrarTabla() {
    const foto = await jpegDeColor(600, 720, color(0));
    const [a, b, c, d1, d2, vencido, inactivo, e1, e2, f, reserva, h, i] = await sembrarAlumnos(ctx, enA(esc), [
      { apellidos: 'Caso A', foto },
      { apellidos: 'Caso B', foto, meses: [{ anio: 2027, mes: 1, desdeDia: 20 }] },
      {
        apellidos: 'Caso C',
        foto,
        meses: [
          { anio: 2027, mes: 1 },
          { anio: 2027, mes: 2 },
        ],
      },
      { apellidos: 'Caso D1 sin foto' },
      { apellidos: 'Caso D2 sin QR', foto, qr: false },
      { apellidos: 'Caso Va vencido', foto, estado: 'ALUMNO_VENCIDO' },
      { apellidos: 'Caso Vb inactivo', foto, estado: 'INACTIVO' },
      {
        apellidos: 'Caso E1',
        estado: 'ALUMNO_VENCIDO',
        meses: [{ anio: 2026, mes: 12, estado: 'FINALIZADA' }],
      },
      // La tarea de cierre de mes no corrió: diciembre sigue `VIGENTE`, y aun así no sale.
      { apellidos: 'Caso E2', meses: [{ anio: 2026, mes: 12 }] },
      { apellidos: 'Caso F', meses: [{ anio: 2027, mes: 2 }] },
      { apellidos: 'Caso G2 reserva', meses: [{ anio: 2027, mes: 1, estado: 'RESERVADA' }] },
      { apellidos: 'Caso H', estado: 'ALUMNO_VENCIDO', meses: [{ anio: 2026, mes: 12, estado: 'FINALIZADA' }] },
      { apellidos: 'Caso I', meses: [{ anio: 2027, mes: 1, estado: 'CANCELADA' }] },
    ]);
    await sembrarPermisoSinPago(esc.A.id, (h as AlumnoSembrado).id, esc.secretaria.id);
    const enRevision = await sembrarCobro({
      academiaId: esc.A.id,
      planId: esc.planA.id,
      claseIds: [esc.c1.id],
      desde: { anio: 2027, mes: 1 },
      meses: 1,
      estado: 'RESERVADA',
      nombres: 'Persona',
      apellidos: 'Caso G1 en revision',
      creadoEn: enLima('2027-01-10', '09:00'),
      reservaVenceEn: null,
    });
    const pendiente = await sembrarPagoPendiente(enRevision, { fechaOperacion: '2027-01-10' });
    const todos = { a, b, c, d1, d2, vencido, inactivo, e1, e2, f, reserva, h, i };
    return { alumnos: todos as Record<keyof typeof todos, AlumnoSembrado>, pendiente };
  }

  const ENTRAN = [
    'Caso A',
    'Caso B',
    'Caso C',
    'Caso D1 sin foto',
    'Caso D2 sin QR',
    'Caso Va vencido',
    'Caso Vb inactivo',
  ];

  it('criterio 29: entran los de la tabla que pagaron enero, cada uno una vez, sin mirar `alumnos.estado`; los demás, no', async () => {
    await sembrarTabla();

    const tarjetas = await descargar();

    expect(alumnosDe(tarjetas)).toEqual(ENTRAN);
    expect(new Set(tarjetas.map(idDeTarjeta)).size, 'nadie dos veces').toBe(tarjetas.length);
  });

  it('criterio 29: b sale aunque su primera clase sea el 20/01, y c sale una vez con los datos de enero', async () => {
    const sembrados = await sembrarTabla();

    const tarjetas = await descargar();
    const matriculaDe = (id: string) => {
      const tarjeta = tarjetas.find((t) => idDeTarjeta(t) === id);
      expect(tarjeta?.tipo, 'sale como alumno').toBe('ALUMNO');
      return tarjeta?.tipo === 'ALUMNO' ? tarjeta.carnet.matricula : null;
    };

    expect(matriculaDe(sembrados.alumnos.b.id)).toMatchObject({ desde: '2027-01-20', hasta: '2027-01-31' });
    expect(matriculaDe(sembrados.alumnos.c.id)).toMatchObject({ desde: '2027-01-01', hasta: '2027-01-31' });
  });

  it('criterio 29: d sale con su aviso: sin foto, `foto: null`; sin QR, `qr` y `contenidoQr` nulos', async () => {
    const sembrados = await sembrarTabla();

    const tarjetas = await descargar();
    const de = (id: string) => tarjetas.find((t) => idDeTarjeta(t) === id);

    expect(de(sembrados.alumnos.d1.id)?.carnet.foto).toBeNull();
    expect(de(sembrados.alumnos.d1.id)?.contenidoQr).toBe(sembrados.alumnos.d1.contenidoQr);
    expect(de(sembrados.alumnos.d2.id)?.carnet.qr).toBeNull();
    expect(de(sembrados.alumnos.d2.id)?.contenidoQr).toBeNull();
    expect(de(sembrados.alumnos.d2.id)?.carnet.foto).not.toBeNull();
  });

  it('criterio 29: el resumen cuenta a los mismos, con su mes, los sin foto y sin QR y una sola parte', async () => {
    await sembrarTabla();

    const cuerpo = await resumen();

    // Sin foto: d1 y los dos entrenadores. Sin QR: d2.
    expect(cuerpo).toEqual({
      mes: '2027-01',
      alumnos: 7,
      entrenadores: 2,
      sinFoto: 3,
      sinQr: 1,
      conDorso: false,
      partes: [{ parte: 1, cantidad: 9 }],
    });
  });

  it('criterio 29: al aprobar el Yape de g, sale en la siguiente descarga y en el resumen', async () => {
    const sembrados = await sembrarTabla();
    await crearCajaDePrueba(esc.A.id, esc.secretaria.id, { fecha: HOY, abierta_en: enLima(HOY, '07:00') });
    expect(alumnosDe(await descargar())).not.toContain('Caso G1 en revision');

    const aprobacion = await fetch(
      `http://127.0.0.1:${(ctx.app.getHttpServer().address() as { port: number }).port}${rutaAprobacion(sembrados.pendiente.pagoId)}`,
      {
        method: 'POST',
        headers: { cookie: sesiones(ctx, esc).secretaria, 'content-type': 'application/json' },
        body: '{}',
      },
    );
    expect(aprobacion.status, await aprobacion.clone().text()).toBe(200);

    expect(alumnosDe(await descargar())).toEqual([...ENTRAN.slice(0, 5), 'Caso G1 en revision', ...ENTRAN.slice(5)]);
    expect((await resumen()).alumnos).toBe(8);
  });

  it('criterio 31: entran todos los entrenadores activos, con o sin clases, foto o QR, después de los alumnos; ni desactivados ni personal', async () => {
    await sembrarAlumnos(ctx, enA(esc), [{ apellidos: 'Zzz Ultimo por apellidos' }]);
    await sembrarFoto(ctx, esc.A.id, esc.e1.id);
    const sinNada = await crearUsuario(esc.A.id, 'ENTRENADOR', 'Carla', 'Alva');
    const desactivado = await crearUsuario(esc.A.id, 'ENTRENADOR', 'Dario', 'Baca');
    await sembrarQr(esc.A.id, desactivado.id);
    await sembrarFoto(ctx, esc.A.id, desactivado.id);
    await actualizarUsuario(esc.A.id, desactivado.id, { estado: 'INACTIVO' });

    const tarjetas = await descargar();

    expect(tarjetas.map((t) => [t.tipo, personaDeTarjeta(t).apellidos])).toEqual([
      ['ALUMNO', 'Zzz Ultimo por apellidos'],
      ['ENTRENADOR', 'Alva'],
      ['ENTRENADOR', 'Flores'],
      ['ENTRENADOR', 'Quispe'],
    ]);
    const ids = tarjetas.map(idDeTarjeta);
    for (const id of [desactivado.id, esc.admin.id, esc.secretaria.id, esc.e1B.id]) expect(ids).not.toContain(id);
    const carla = tarjetas.find((t) => idDeTarjeta(t) === sinNada.id);
    expect([carla?.carnet.foto, carla?.carnet.qr, carla?.contenidoQr]).toEqual([null, null, null]);
    expect(await resumen()).toMatchObject({ alumnos: 1, entrenadores: 3, sinFoto: 3, sinQr: 1 });
  });

  it('criterio 31: sin ningún alumno del mes, salen los entrenadores', async () => {
    const tarjetas = await descargar();

    expect(tarjetas.map((t) => t.tipo)).toEqual(['ENTRENADOR', 'ENTRENADOR']);
    expect(await resumen()).toMatchObject({ alumnos: 0, entrenadores: 2, partes: [{ parte: 1, cantidad: 2 }] });
  });

  it('contrato: `TOPE_DE_CARNETS_POR_ARCHIVO` es 180 y `resumenDeCarnetsSchema` es estricto', async () => {
    const { resumen: esquema, tope } = contratos047b();
    const cuerpo = await resumen();

    expect(tope).toBe(180);
    expect(esquema.safeParse(cuerpo).success).toBe(true);
    expect(esquema.safeParse({ ...cuerpo, alumnosDetalle: [] }).success, 'no admite claves de más').toBe(false);
  });
});
