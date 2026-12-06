// spec: 018-clases-recuperables (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as contratos from './index';

// Criterio 38 (prueba obligatoria, 018b): en `recuperables.ts`: `ESTADOS_RECUPERACION_AGENDADA`, `agendarRecuperacionSchema` (`{ claseId, fecha, claveIdempotencia }`), `cancelarRecuperacionSchema` (`{ motivo }`, 3 a 200 visibles), `recuperacionAgendadaSchema` (`{ id, fecha, horaInicio, horaFin, nivel, estadoVisible }`), `ofertaDeRecuperacionSchema` (`{ fecha, clases }`), `detalleClaseRecuperableSchema` (la habilitación con sus agendadas), `misRecuperacionesSchema` (`{ hoy, recuperaciones }`) y
// `recuperacionesDelEntrenadorSchema` (`{ hoy, recuperaciones }`); en `asistencia.ts`, `recuperacionAgendada?` en `resultadoAsistenciaSchema` (`{ mesOrigen, fechaLimite }`) y en los registros de `asistenciaDelMesSchema` (`{ mesOrigen }`). Todos estrictos.
// Lecturas estrictas elegidas: (1) los esquemas se leen con una comprobación previa para que, antes de implementarlos, la prueba falle con un mensaje claro y no con un error de tipos; (2) `ESTADOS_RECUPERACION_AGENDADA` es `AGENDADA` y `CANCELADA` (los de la tabla) y el estado visible, uno de `PENDIENTE`, `ASISTIDA`, `FALTA` o `CANCELADA`; (3) las fechas son `AAAA-MM-DD` válidas y las horas `HH:MM`; (4) la spec no fija la forma de cada clase de la oferta
// más que `id`, las horas, `cuposRestantes` (entero no negativo) y `entrenador { nombres, apellidos }`: se prueba con esas claves, que sea estricta y que ni el DNI ni un campo ajeno entren; (5) el detalle admite `agendadas` dentro de `claseRecuperable` o junto a ella (la spec dice «la habilitación con sus agendadas»): vale con que una de las dos formas se acepte y con que ninguna acepte un campo de más; (6) la forma de la clase de cada
// recuperación del entrenador no está fijada: se acepta con `clase { horaInicio, horaFin, nivel }` o con esas tres claves planas junto a `fecha` y `alumno`; (7) el panel del alumno y el del entrenador no llevan ids, DNI, motivo de cancelación ni quién agendó.

interface Esquema {
  safeParse: (valor: unknown) => { success: boolean; data?: unknown };
}

function exportado<T>(nombre: string): T {
  const valor = (contratos as unknown as Record<string, unknown>)[nombre];
  if (valor === undefined) {
    throw new Error(`Falta la funcionalidad de la 018b: @aquagestion/contratos no exporta ${nombre}.`);
  }
  return valor as T;
}

const esquema = (nombre: string): Esquema => exportado<Esquema>(nombre);
const vale = (nombre: string, valor: unknown): boolean => esquema(nombre).safeParse(valor).success;
const sin = (objeto: Record<string, unknown>, ...claves: string[]): Record<string, unknown> => {
  const copia = { ...objeto };
  for (const clave of claves) delete copia[clave];
  return copia;
};

const agendada = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: randomUUID(),
  fecha: '2026-12-14',
  horaInicio: '19:00',
  horaFin: '20:00',
  nivel: 'BASICO',
  estadoVisible: 'PENDIENTE',
  ...sobre,
});
const entrenador = { nombres: 'Elena', apellidos: 'Rojas' };
const alumno = { nombres: 'Lucia', apellidos: 'Vargas' };

describe('ESTADOS_RECUPERACION_AGENDADA (criterio 38)', () => {
  it('son AGENDADA y CANCELADA', () => {
    expect([...exportado<readonly string[]>('ESTADOS_RECUPERACION_AGENDADA')]).toEqual(['AGENDADA', 'CANCELADA']);
  });
});

describe('agendarRecuperacionSchema (criterios 25 y 38)', () => {
  const cuerpo = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
    claseId: randomUUID(),
    fecha: '2026-12-14',
    claveIdempotencia: randomUUID(),
    ...sobre,
  });

  it('acepta el cuerpo completo', () => {
    expect(vale('agendarRecuperacionSchema', cuerpo())).toBe(true);
  });

  it.each([
    ['sin claseId', sin(cuerpo(), 'claseId')],
    ['sin fecha', sin(cuerpo(), 'fecha')],
    ['sin clave', sin(cuerpo(), 'claveIdempotencia')],
    ['claseId que no es UUID', cuerpo({ claseId: 'no-es-uuid' })],
    ['clave que no es UUID', cuerpo({ claveIdempotencia: 'x' })],
    ['fecha con otro formato', cuerpo({ fecha: '14/12/2026' })],
    ['fecha imposible', cuerpo({ fecha: '2026-02-30' })],
    ['fecha con hora', cuerpo({ fecha: '2026-12-14T19:00:00Z' })],
    ['fecha nula', cuerpo({ fecha: null })],
    ['un campo de más', cuerpo({ alumnoId: randomUUID() })],
    ['la academia', cuerpo({ academiaId: randomUUID() })],
  ])('rechaza %s', (_caso, valor) => {
    expect(vale('agendarRecuperacionSchema', valor)).toBe(false);
  });
});

describe('cancelarRecuperacionSchema (criterios 26 y 38)', () => {
  it('acepta un motivo de 3 y de 200 caracteres', () => {
    expect(vale('cancelarRecuperacionSchema', { motivo: 'abc' })).toBe(true);
    expect(vale('cancelarRecuperacionSchema', { motivo: 'm'.repeat(200) })).toBe(true);
    expect(vale('cancelarRecuperacionSchema', { motivo: 'La familia viaja ese día' })).toBe(true);
  });

  it.each([
    ['sin motivo', {}],
    ['motivo de 2 caracteres', { motivo: 'ab' }],
    ['motivo de 201 caracteres', { motivo: 'm'.repeat(201) }],
    ['motivo de solo espacios', { motivo: '      ' }],
    ['motivo nulo', { motivo: null }],
    ['motivo numérico', { motivo: 123 }],
    ['un campo de más', { motivo: 'Motivo válido', claveIdempotencia: randomUUID() }],
  ])('rechaza %s', (_caso, valor) => {
    expect(vale('cancelarRecuperacionSchema', valor)).toBe(false);
  });
});

describe('recuperacionAgendadaSchema (criterio 38)', () => {
  it('acepta cada estado visible y rechaza otro', () => {
    for (const estadoVisible of ['PENDIENTE', 'ASISTIDA', 'FALTA', 'CANCELADA']) {
      expect(vale('recuperacionAgendadaSchema', agendada({ estadoVisible })), estadoVisible).toBe(true);
    }
    expect(vale('recuperacionAgendadaSchema', agendada({ estadoVisible: 'AGENDADA' }))).toBe(false);
    expect(vale('recuperacionAgendadaSchema', agendada({ estadoVisible: 'pendiente' }))).toBe(false);
  });

  it.each([
    ['sin id', sin(agendada(), 'id')],
    ['sin fecha', sin(agendada(), 'fecha')],
    ['sin hora de inicio', sin(agendada(), 'horaInicio')],
    ['sin hora de fin', sin(agendada(), 'horaFin')],
    ['sin nivel', sin(agendada(), 'nivel')],
    ['sin estado visible', sin(agendada(), 'estadoVisible')],
    ['id que no es UUID', agendada({ id: 'x' })],
    ['fecha con otro formato', agendada({ fecha: '14-12-2026' })],
    ['hora con segundos', agendada({ horaInicio: '19:00:00' })],
    ['nivel inexistente', agendada({ nivel: 'EXPERTO' })],
    ['el motivo de la cancelación', agendada({ motivoCancelacion: 'Viaje' })],
    ['quién agendó', agendada({ agendadaPor: randomUUID() })],
  ])('rechaza %s', (_caso, valor) => {
    expect(vale('recuperacionAgendadaSchema', valor)).toBe(false);
  });
});

describe('ofertaDeRecuperacionSchema (criterios 24 y 38)', () => {
  const clase = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: randomUUID(),
    horaInicio: '19:00',
    horaFin: '20:00',
    cuposRestantes: 20,
    entrenador,
    ...sobre,
  });
  const oferta = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
    fecha: '2026-12-14',
    clases: [clase()],
    ...sobre,
  });

  it('acepta la oferta con clases, con 0 cupos y vacía', () => {
    expect(vale('ofertaDeRecuperacionSchema', oferta())).toBe(true);
    expect(vale('ofertaDeRecuperacionSchema', oferta({ clases: [clase({ cuposRestantes: 0 })] }))).toBe(true);
    expect(vale('ofertaDeRecuperacionSchema', oferta({ clases: [] }))).toBe(true);
  });

  it.each([
    ['sin fecha', sin(oferta(), 'fecha')],
    ['sin clases', sin(oferta(), 'clases')],
    ['con fecha con otro formato', oferta({ fecha: '14/12/2026' })],
    ['con cupos negativos', oferta({ clases: [clase({ cuposRestantes: -1 })] })],
    ['con cupos decimales', oferta({ clases: [clase({ cuposRestantes: 1.5 })] })],
    ['con cupos como texto', oferta({ clases: [clase({ cuposRestantes: '5' })] })],
    ['una clase sin cupos', oferta({ clases: [sin(clase(), 'cuposRestantes')] })],
    ['una clase sin entrenador', oferta({ clases: [sin(clase(), 'entrenador')] })],
    ['un entrenador con el DNI', oferta({ clases: [clase({ entrenador: { ...entrenador, dni: '47811902' } })] })],
    ['un entrenador con el id', oferta({ clases: [clase({ entrenador: { ...entrenador, id: randomUUID() } })] })],
    ['una clase con el DNI de un alumno', oferta({ clases: [clase({ dni: '47811902' })] })],
    ['un campo de más', oferta({ habilitacionId: randomUUID() })],
  ])('rechaza %s', (_caso, valor) => {
    expect(vale('ofertaDeRecuperacionSchema', valor)).toBe(false);
  });
});

describe('detalleClaseRecuperableSchema (criterios 24 y 38)', () => {
  const habilitacion = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: randomUUID(),
    mesOrigen: '2026-11',
    cantidad: 2,
    usadas: 0,
    disponibles: 2,
    fechaLimite: '2026-12-31',
    motivo: 'Viaje por trabajo',
    estadoVisible: 'VIGENTE',
    autorizadoEn: '2026-12-01T16:00:00.000Z',
    autorizadoPor: { nombres: 'Rosa', apellidos: 'Paredes' },
    anulacion: null,
    ...sobre,
  });
  const dentro = (agendadas: unknown[], extra: Record<string, unknown> = {}) => ({
    claseRecuperable: { ...habilitacion(), agendadas, ...extra },
  });
  const junto = (agendadas: unknown[], extra: Record<string, unknown> = {}) => ({
    claseRecuperable: habilitacion(),
    agendadas,
    ...extra,
  });
  const algunaFormaVale = (armar: (agendadas: unknown[]) => unknown, agendadas: unknown[]): boolean =>
    vale('detalleClaseRecuperableSchema', armar(agendadas));

  it('acepta la habilitación con sus agendadas (dentro de claseRecuperable o junto a ella), con y sin agendadas', () => {
    for (const agendadas of [[], [agendada(), agendada({ estadoVisible: 'CANCELADA' })]]) {
      expect(
        algunaFormaVale(dentro, agendadas) || algunaFormaVale(junto, agendadas),
        `una forma debe aceptar ${agendadas.length} agendadas`,
      ).toBe(true);
    }
  });

  it('ninguna forma acepta un campo de más en la respuesta ni en una agendada, ni una agendada con un estado que no existe', () => {
    const conAjena = [agendada({ motivoCancelacion: 'Viaje' })];
    const conEstadoRaro = [agendada({ estadoVisible: 'AGENDADA' })];
    const formaDeLaHabilitacion = algunaFormaVale(dentro, [agendada()]) ? dentro : junto;
    expect(algunaFormaVale(formaDeLaHabilitacion, [agendada()])).toBe(true);
    expect(vale('detalleClaseRecuperableSchema', formaDeLaHabilitacion([agendada()], { dni: '47811902' }))).toBe(false);
    expect(vale('detalleClaseRecuperableSchema', formaDeLaHabilitacion(conAjena))).toBe(false);
    expect(vale('detalleClaseRecuperableSchema', formaDeLaHabilitacion(conEstadoRaro))).toBe(false);
  });
});

describe('misRecuperacionesSchema (criterios 36 y 38)', () => {
  const item = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
    fecha: '2026-12-14',
    horaInicio: '19:00',
    horaFin: '20:00',
    nivel: 'BASICO',
    entrenador,
    estadoVisible: 'PENDIENTE',
    ...sobre,
  });
  const panel = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
    hoy: '2026-12-09',
    recuperaciones: [item()],
    ...sobre,
  });

  it('acepta el panel con recuperaciones de cada estado y vacío', () => {
    expect(vale('misRecuperacionesSchema', panel())).toBe(true);
    expect(vale('misRecuperacionesSchema', panel({ recuperaciones: [] }))).toBe(true);
    for (const estadoVisible of ['PENDIENTE', 'ASISTIDA', 'FALTA', 'CANCELADA']) {
      expect(vale('misRecuperacionesSchema', panel({ recuperaciones: [item({ estadoVisible })] })), estadoVisible).toBe(
        true,
      );
    }
  });

  it.each([
    ['sin hoy', sin(panel(), 'hoy')],
    ['sin recuperaciones', sin(panel(), 'recuperaciones')],
    ['con hoy con otro formato', panel({ hoy: '09/12/2026' })],
    ['con un campo de más', panel({ alumnoId: randomUUID() })],
    ['con el id de la agendada', panel({ recuperaciones: [item({ id: randomUUID() })] })],
    ['con el motivo de la cancelación', panel({ recuperaciones: [item({ motivoCancelacion: 'Viaje' })] })],
    ['sin entrenador', panel({ recuperaciones: [sin(item(), 'entrenador')] })],
    ['con el DNI del entrenador', panel({ recuperaciones: [item({ entrenador: { ...entrenador, dni: '1' } })] })],
    ['con un estado que no existe', panel({ recuperaciones: [item({ estadoVisible: 'AGENDADA' })] })],
    ['con un nivel que no existe', panel({ recuperaciones: [item({ nivel: 'EXPERTO' })] })],
  ])('rechaza %s', (_caso, valor) => {
    expect(vale('misRecuperacionesSchema', valor)).toBe(false);
  });
});

describe('recuperacionesDelEntrenadorSchema (criterios 37 y 38)', () => {
  const conClaseAnidada = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
    fecha: '2026-12-14',
    clase: { horaInicio: '19:00', horaFin: '20:00', nivel: 'BASICO' },
    alumno,
    ...sobre,
  });
  const conClasePlana = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
    fecha: '2026-12-14',
    horaInicio: '19:00',
    horaFin: '20:00',
    nivel: 'BASICO',
    alumno,
    ...sobre,
  });
  const lista = (recuperaciones: unknown[], sobre: Record<string, unknown> = {}) => ({
    hoy: '2026-12-09',
    recuperaciones,
    ...sobre,
  });

  it('acepta la lista vacía y la recuperación con la hora y el nivel de la clase y el alumno { nombres, apellidos }', () => {
    expect(vale('recuperacionesDelEntrenadorSchema', lista([]))).toBe(true);
    expect(
      vale('recuperacionesDelEntrenadorSchema', lista([conClaseAnidada()])) ||
        vale('recuperacionesDelEntrenadorSchema', lista([conClasePlana()])),
      'una de las dos formas de la clase debe aceptarse',
    ).toBe(true);
  });

  it('no deja pasar ids, DNI, ficha médica ni apoderado del alumno, ni un campo de más', () => {
    const forma = vale('recuperacionesDelEntrenadorSchema', lista([conClaseAnidada()]))
      ? conClaseAnidada
      : conClasePlana;
    expect(vale('recuperacionesDelEntrenadorSchema', lista([forma()]))).toBe(true);
    for (const ajeno of [
      { alumno: { ...alumno, dni: '47811902' } },
      { alumno: { ...alumno, id: randomUUID() } },
      { alumno: { ...alumno, fichaMedica: {} } },
      { alumno: { ...alumno, apoderado: { nombres: 'Rosa' } } },
      { alumnoId: randomUUID() },
      { id: randomUUID() },
      { motivoCancelacion: 'Viaje' },
    ]) {
      expect(vale('recuperacionesDelEntrenadorSchema', lista([forma(ajeno)])), JSON.stringify(ajeno)).toBe(false);
    }
    expect(vale('recuperacionesDelEntrenadorSchema', lista([forma()], { entrenadorId: randomUUID() }))).toBe(false);
    expect(vale('recuperacionesDelEntrenadorSchema', lista([sin(forma(), 'alumno')]))).toBe(false);
    expect(vale('recuperacionesDelEntrenadorSchema', lista([sin(forma(), 'fecha')]))).toBe(false);
    expect(vale('recuperacionesDelEntrenadorSchema', { recuperaciones: [] })).toBe(false);
  });
});

describe('recuperacionAgendada en la asistencia (criterio 38)', () => {
  const resultado = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
    asistencia: {
      id: randomUUID(),
      fecha: '2026-12-14',
      horaLlegada: '19:05',
      llegadaEn: '2026-12-15T00:05:00.000Z',
      estadoLlegada: 'PUNTUAL',
      metodo: 'QR',
      registroPosterior: false,
    },
    alumno: { id: randomUUID(), nombres: 'Valeria', apellidos: 'Mendoza Salas', nivel: 'BASICO', foto: null },
    clase: { id: randomUUID(), nivel: 'BASICO', diaSemana: 1, horaInicio: '19:00', horaFin: '20:00' },
    clases: { usadas: 7, totales: 12, restantes: 5 },
    repetida: false,
    ...sobre,
  });
  const consulta = (registro: Record<string, unknown>): Record<string, unknown> => ({
    mes: '2026-12',
    matricula: { clasesTotales: 12, clasesUsadas: 7, clasesRestantes: 5 },
    registros: [registro],
  });
  const registroDeAsistencia = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
    tipo: 'ASISTENCIA',
    fecha: '2026-12-14',
    clase: { horaInicio: '19:00', horaFin: '20:00' },
    horaLlegada: '19:05',
    estadoLlegada: 'PUNTUAL',
    metodo: 'QR',
    registroPosterior: false,
    faltaCubierta: false,
    ...sobre,
  });
  const registroDeFalta = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
    tipo: 'FALTA',
    fecha: '2026-12-14',
    clase: { horaInicio: '19:00', horaFin: '20:00' },
    ...sobre,
  });

  it('resultadoAsistenciaSchema acepta recuperacionAgendada { mesOrigen, fechaLimite } y sigue valiendo sin ella', () => {
    const conAgendada = resultado({ recuperacionAgendada: { mesOrigen: '2026-11', fechaLimite: '2026-12-31' } });

    expect(vale('resultadoAsistenciaSchema', conAgendada)).toBe(true);
    expect(vale('resultadoAsistenciaSchema', resultado())).toBe(true);
  });

  it('resultadoAsistenciaSchema es estricto con recuperacionAgendada: sin fechaLimite, con un campo de más o con otro formato, no entra', () => {
    const buena = { mesOrigen: '2026-11', fechaLimite: '2026-12-31' };
    expect(vale('resultadoAsistenciaSchema', resultado({ recuperacionAgendada: buena }))).toBe(true);

    for (const mala of [
      { mesOrigen: '2026-11' },
      { fechaLimite: '2026-12-31' },
      { ...buena, habilitacionId: randomUUID() },
      { ...buena, mesOrigen: '11/2026' },
      { ...buena, fechaLimite: '31/12/2026' },
      null,
    ]) {
      expect(vale('resultadoAsistenciaSchema', resultado({ recuperacionAgendada: mala })), JSON.stringify(mala)).toBe(
        false,
      );
    }
  });

  it('asistenciaDelMesSchema acepta recuperacionAgendada { mesOrigen } en el registro de asistencia y en el de falta, y sigue valiendo sin ella', () => {
    const agendadaDelRegistro = { mesOrigen: '2026-11' };

    expect(
      vale('asistenciaDelMesSchema', consulta(registroDeAsistencia({ recuperacionAgendada: agendadaDelRegistro }))),
    ).toBe(true);
    expect(
      vale('asistenciaDelMesSchema', consulta(registroDeFalta({ recuperacionAgendada: agendadaDelRegistro }))),
    ).toBe(true);
    expect(vale('asistenciaDelMesSchema', consulta(registroDeAsistencia()))).toBe(true);
    expect(vale('asistenciaDelMesSchema', consulta(registroDeFalta()))).toBe(true);
  });

  it('asistenciaDelMesSchema es estricto con recuperacionAgendada del registro: sin mesOrigen, con un campo de más o con otro formato, no entra', () => {
    expect(
      vale(
        'asistenciaDelMesSchema',
        consulta(registroDeAsistencia({ recuperacionAgendada: { mesOrigen: '2026-11' } })),
      ),
    ).toBe(true);

    for (const mala of [{}, { mesOrigen: '2026-11', fechaLimite: '2026-12-31' }, { mesOrigen: 'noviembre' }, null]) {
      expect(
        vale('asistenciaDelMesSchema', consulta(registroDeAsistencia({ recuperacionAgendada: mala }))),
        `asistencia ${JSON.stringify(mala)}`,
      ).toBe(false);
      expect(
        vale('asistenciaDelMesSchema', consulta(registroDeFalta({ recuperacionAgendada: mala }))),
        `falta ${JSON.stringify(mala)}`,
      ).toBe(false);
    }
  });
});
