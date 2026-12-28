// spec: 036-auditoria-avanzada (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppReportes } from '../../utilidades/reportes';
import { crearUsuarioDePrueba } from '../../utilidades/usuarios';
import {
  cerrarApp036,
  CLAVES_DE_FILA,
  CLAVES_DE_LISTA,
  cookieDe,
  crearApp036,
  crearEscenario036,
  detalle,
  enLima,
  type Escenario036,
  exigirRutas036,
  IP_036,
  listaDe,
  MARZO,
  PATRON_UUID,
  pedirAuditoria,
  sembrar,
} from './utilidades';

// Criterio 6 (crítico, RNF-05): qué trae cada fila, y que la lista nunca lleva valores, motivos, IP, DNI ni códigos.
// Criterio 7 (crítico, RNF-12, D-42 punto 7): fechas de Lima, en cualquier zona del proceso.
// Fija: `fechaHora` es un instante ISO; el 400 de una fecha es `SOLICITUD_INVALIDA` con `detalles.errores[].campo` (como los reportes de la 033).

let ctx: AppReportes | undefined;
let e: Escenario036;
const app = (): AppReportes => ctx!;

describe('criterio 6: qué trae cada fila', () => {
  beforeAll(async () => {
    ctx = await crearApp036();
  });
  afterAll(async () => {
    await cerrarApp036(ctx);
  });
  beforeEach(async () => {
    e = await crearEscenario036();
  });

  it('el ejemplo de la spec: «08/03/2027 17:20 · Rosa Alvarez, Secretaria · Pagos · Aprobó un pago · Pago de marzo de 2027 · Camila Huaman»', async () => {
    exigirRutas036(app().app);
    const rosa = await crearUsuarioDePrueba({
      academiaId: e.A.id,
      rol: 'SECRETARIA',
      nombres: 'Rosa',
      apellidos: 'Alvarez',
    });
    const id = await sembrar({
      academiaId: e.A.id,
      accion: 'PAGO_APROBADO',
      fechaHora: enLima('2027-03-08', '17:20:00.000'),
      actorId: rosa.id,
      entidad: 'pago',
      entidadId: e.x.pagoId,
      antes: { estado: 'PENDIENTE_VERIFICACION' },
      despues: {
        estado: 'CONFIRMADO',
        numeroTicket: 16,
        cobroId: e.x.cobroId,
        periodo: { desde: '2027-03', hasta: '2027-03', cantidad: 1 },
      },
    });

    const respuesta = await pedirAuditoria(app(), cookieDe(e.adminA));
    const lista = listaDe(respuesta);

    expect(Object.keys(lista).sort()).toEqual([...CLAVES_DE_LISTA].sort());
    expect(lista).toMatchObject({ desde: '2027-03-01', hasta: '2027-03-08', hayMas: false });
    expect(lista.operaciones).toHaveLength(1);
    expect(lista.operaciones[0]).toEqual({
      id,
      fechaHora: '2027-03-08T22:20:00.000Z',
      quien: { nombre: 'Rosa Alvarez', rol: 'Secretaria', inactivo: false },
      tipo: 'Pagos',
      operacion: 'Aprobó un pago',
      sobre: 'Pago de marzo de 2027',
      alumno: { id: e.x.alumnoId, nombres: 'Camila', apellidos: 'Huaman', inactivo: false },
    });
    expect(respuesta.cacheControl).toContain('no-store');
  });

  it('la lista nunca lleva valores, motivos, IP, DNI, códigos ni ids que no sean del registro o del alumno', async () => {
    exigirRutas036(app().app);
    const muestras = [
      {
        accion: 'MATRICULA_MONTO_AJUSTADO',
        entidad: 'cobro',
        entidadId: e.x.cobroId,
        motivo: 'Motivo del ajuste 4711',
        antes: { montoAjustado: null, total: '123.45' },
        despues: { montoAjustado: '98.76', total: '98.76' },
      },
      {
        accion: 'USUARIO_CREADO',
        entidad: 'usuario',
        entidadId: e.secretariaA.id,
        despues: {
          id: e.secretariaA.id,
          dni: e.secretariaA.dni,
          nombres: 'Lucia',
          apellidos: 'Benites',
          rol: 'SECRETARIA',
          estado: 'ACTIVO',
        },
      },
      {
        accion: 'CAJA_INGRESO_REGISTRADO',
        entidad: 'movimiento_caja',
        entidadId: e.x.movimientoId,
        despues: {
          cajaId: e.cajaId,
          numero: 3,
          concepto: 'MENSUALIDAD',
          metodo: 'EFECTIVO',
          monto: '120.00',
          alumnoId: e.x.alumnoId,
          pagoId: e.x.pagoId,
        },
      },
      {
        accion: 'MATRICULA_HORARIO_CAMBIADO',
        entidad: 'matricula',
        entidadId: e.x.matriculaId,
        motivo: 'Tiene asma y cambia',
        antes: { horario: [{ diaSemana: 1, horaInicio: '18:00', nivel: 'BASICO' }] },
        despues: { horario: [{ diaSemana: 2, horaInicio: '19:00', nivel: 'BASICO' }] },
      },
      {
        accion: 'PAGO_APROBADO',
        entidad: 'pago',
        entidadId: e.x.pagoId,
        antes: { estado: 'PENDIENTE_VERIFICACION' },
        despues: { estado: 'CONFIRMADO', numeroTicket: 16, cobroId: e.x.cobroId },
      },
      {
        accion: 'SOLICITUD_INSCRIPCION_CREADA',
        entidad: 'solicitud_inscripcion',
        entidadId: e.x.solicitudId,
        despues: { codigo: e.x.codigo, planId: e.planId, montoCalculado: '240.00' },
      },
    ];
    for (const muestra of muestras) await sembrar({ academiaId: e.A.id, actorId: e.adminA.id, ...muestra });

    const respuesta = await pedirAuditoria(app(), cookieDe(e.adminA), MARZO);
    const lista = listaDe(respuesta);

    expect(lista.operaciones).toHaveLength(muestras.length);
    for (const fila of lista.operaciones) expect(Object.keys(fila).sort()).toEqual([...CLAVES_DE_FILA].sort());
    for (const prohibido of [
      'S/',
      '123.45',
      '98.76',
      '120.00',
      'Motivo del ajuste',
      'asma',
      IP_036,
      e.x.dni,
      e.secretariaA.dni,
      e.x.codigo,
      'movimiento_caja',
      'PAGO_APROBADO',
      'EFECTIVO',
      'motivo',
      'datos',
      '"ip"',
    ]) {
      expect(respuesta.texto, prohibido).not.toContain(prohibido);
    }
    const permitidos = new Set([...lista.operaciones.map((f) => f.id), e.x.alumnoId]);
    for (const id of respuesta.texto.match(PATRON_UUID) ?? [])
      expect(permitidos.has(id), `id ${id} a la vista`).toBe(true);
  });
});

describe('criterio 7: fechas de Lima', () => {
  const AHORA_ABRIL = enLima('2027-04-01', '10:00:00.000');
  let admin = '';
  let marzo = '';
  let abril = '';
  let haceUnAnio = '';
  let fueraDelAnio = '';
  const tzOriginal = process.env['TZ'];

  beforeAll(async () => {
    ctx = await crearApp036(AHORA_ABRIL);
  });
  afterAll(async () => {
    process.env['TZ'] = tzOriginal;
    await cerrarApp036(ctx);
  });
  beforeEach(async () => {
    process.env['TZ'] = tzOriginal;
    e = await crearEscenario036();
    admin = cookieDe(e.adminA, AHORA_ABRIL);
    const en = (fechaHora: Date): Promise<string> =>
      sembrar({
        academiaId: e.A.id,
        accion: 'CAJA_ABIERTA',
        actorId: e.adminA.id,
        fechaHora,
        entidad: 'caja',
        entidadId: e.cajaId,
      });
    marzo = await en(enLima('2027-03-31', '23:59:59.999'));
    abril = await en(enLima('2027-04-01', '00:00:00.000'));
    haceUnAnio = await en(enLima('2026-04-02', '00:00:00.000'));
    fueraDelAnio = await en(enLima('2026-04-01', '23:59:59.999'));
  });

  const ids = async (consulta: string): Promise<string[]> =>
    listaDe(await pedirAuditoria(app(), admin, consulta)).operaciones.map((f) => f.id);

  it.each(['UTC', 'Asia/Tokyo', 'Pacific/Honolulu'])(
    'con el proceso en TZ=%s, los bordes del día son los de Lima',
    async (zona) => {
      exigirRutas036(app().app);
      process.env['TZ'] = zona;
      try {
        expect(await ids('desde=2027-03-01&hasta=2027-03-31')).toEqual([marzo]);
        expect(await ids('desde=2027-04-01')).toEqual([abril]);
        expect(await ids('desde=2027-04-01&hasta=2027-04-01')).toEqual([abril]);
        const porDefecto = listaDe(await pedirAuditoria(app(), admin));
        expect([porDefecto.desde, porDefecto.hasta]).toEqual(['2027-04-01', '2027-04-01']);
        expect(porDefecto.operaciones.map((f) => f.id)).toEqual([abril]);
        expect(porDefecto.operaciones[0]!.fechaHora).toBe('2027-04-01T05:00:00.000Z');
        expect(await ids('desde=2026-04-02&hasta=2027-04-01')).toEqual([abril, marzo, haceUnAnio]);
        expect(await ids('desde=2026-04-02&hasta=2027-04-01')).not.toContain(fueraDelAnio);
      } finally {
        process.env['TZ'] = tzOriginal;
      }
    },
  );

  it('los instantes guardados dentro de los datos también se escriben con la fecha de Lima', async () => {
    exigirRutas036(app().app);
    const id = await sembrar({
      academiaId: e.A.id,
      accion: 'CARNET_QR_REGENERADO',
      actorId: e.adminA.id,
      entidad: 'alumno',
      entidadId: e.x.alumnoId,
      antes: { qrGeneradoEn: '2027-01-01T04:59:59.999Z' },
      despues: { qrGeneradoEn: '2027-04-01T04:59:59.999Z' },
    });
    process.env['TZ'] = 'Asia/Tokyo';
    try {
      const d = await detalle(app(), admin, id);
      expect(d.datos).toHaveLength(1);
      expect(d.datos[0]!.antes).toMatch(/31\/12\/2026/);
      expect(d.datos[0]!.despues).toMatch(/31\/03\/2027/);
    } finally {
      process.env['TZ'] = tzOriginal;
    }
  });

  it.each([
    ['desde=2026-04-01&hasta=2027-04-01', 'desde'],
    ['desde=2027-04-02', 'desde'],
    ['hasta=2027-04-02', 'hasta'],
    ['desde=2027-04-01&hasta=2027-03-31', 'desde'],
    ['desde=2027-02-29', 'desde'],
    ['desde=basura', 'desde'],
    ['desde=01/03/2027', 'desde'],
    ['desde=', 'desde'],
    ['hasta=2027-3-1', 'hasta'],
    ['desde=2027-03-01&hasta=2027-04-31', 'hasta'],
  ])('«%s» es un 400 en %s', async (consulta, campo) => {
    exigirRutas036(app().app);
    const r = await pedirAuditoria(app(), admin, consulta);
    const cuerpo = r.body as { codigo?: string; detalles?: { errores?: { campo: string }[] } };
    expect([r.status, cuerpo.codigo], r.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
    expect(cuerpo.detalles?.errores?.map((x) => x.campo)).toContain(campo);
    expect(r.texto).not.toContain('operaciones');
  });
});
