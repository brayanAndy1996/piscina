import type { DiaSemana, PlanDeInscripcion } from '@aquagestion/contratos';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  borrarBorrador,
  camposDeBorrador,
  claveDelBorrador,
  conSeleccionVigente,
  guardarBorrador,
  hayAlgoEscrito,
  leerBorrador,
  pasoRestaurado,
  recuperarBorrador,
  VIGENCIA_DEL_BORRADOR_MS,
} from './borrador';
import { CAMPOS_INICIALES, type CamposInscripcion } from './campos';
import { SIN_SELECCION } from '../horario/horario';

// Lote 029, cambio 3 (criterios 3.1 a 3.5): el borrador de la inscripción en el `sessionStorage` de la pestaña. Lógica pura y de almacenamiento.

const AHORA = 1_800_000_000_000;
const CLAVE = '6f0f8b5e-1c0a-4f6e-9a63-7a3d1b2c4d5e';

function escrito(extra: Partial<CamposInscripcion['alumno']> = {}): CamposInscripcion {
  return { ...CAMPOS_INICIALES, alumno: { ...CAMPOS_INICIALES.alumno, nombres: 'Lucía', ...extra } };
}

function elegir(dias: DiaSemana[], hora = '') {
  return { ...SIN_SELECCION, dias, hora, porDia: {} };
}

function sinConsentimientos({ quien, alumno, fichaMedica, apoderado, inscripcion }: CamposInscripcion) {
  return { quien, alumno, fichaMedica, apoderado, inscripcion };
}

function guardar(campos: CamposInscripcion = escrito(), paso: 'datos' | 'ficha' | 'plan' | 'resumen' = 'ficha') {
  guardarBorrador('delfines', { claveIdempotencia: CLAVE, paso, campos: sinConsentimientos(campos) }, AHORA);
}

beforeEach(() => {
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe('Borrador: guardar y leer', () => {
  it('guarda con la clave por academia en minúsculas y la forma pedida, sin consentimientos', () => {
    expect(claveDelBorrador('DelFines')).toBe('aquagestion:inscripcion:delfines');
    guardar(escrito());
    const guardado = JSON.parse(sessionStorage.getItem('aquagestion:inscripcion:delfines') ?? 'null') as Record<
      string,
      unknown
    >;
    expect(Object.keys(guardado).sort()).toEqual(['campos', 'claveIdempotencia', 'guardadoEn', 'paso', 'version']);
    expect(guardado['version']).toBe(4);
    expect(guardado['guardadoEn']).toBe(AHORA);
    expect(guardado['claveIdempotencia']).toBe(CLAVE);
    expect(Object.keys(guardado['campos'] as object).sort()).toEqual([
      'alumno',
      'apoderado',
      'fichaMedica',
      'inscripcion',
      'quien',
    ]);
    expect(localStorage.length).toBe(0);
  });

  it('restaura lo guardado: campos, clave y paso', () => {
    guardar(escrito({ dni: '45678912' }), 'plan');
    const leido = leerBorrador('delfines', AHORA + 1000);
    expect(leido?.paso).toBe('plan');
    expect(leido?.claveIdempotencia).toBe(CLAVE);
    expect(leido?.campos.alumno.dni).toBe('45678912');
    expect(camposDeBorrador(leido!.campos).consentimientos).toEqual({
      datosPersonales: false,
      deslinde: false,
      imagen: false,
    });
  });

  it('restaura sin contacto de emergencia (lote 029, criterio 4.5) y con un grado superior (criterio 1.3)', () => {
    guardar(escrito({ gradoColegio: 'UNIVERSIDAD' }));
    const leido = leerBorrador('delfines', AHORA + 1000);
    expect(leido?.campos.alumno.gradoColegio).toBe('UNIVERSIDAD');
    expect(leido?.campos.fichaMedica.contactoEmergencia).toEqual({ nombre: '', telefono: '' });
    const conContactoMedio = escrito();
    guardar({
      ...conContactoMedio,
      fichaMedica: { ...conContactoMedio.fichaMedica, contactoEmergencia: { nombre: 'Marta', telefono: '' } },
    });
    expect(leerBorrador('delfines', AHORA + 1000)?.campos.fichaMedica.contactoEmergencia).toEqual({
      nombre: 'Marta',
      telefono: '',
    });
  });

  it('guarda «Es el apoderado» y lo restaura (lote 037, criterio 4.8)', () => {
    const marcado = escrito();
    guardar({ ...marcado, fichaMedica: { ...marcado.fichaMedica, contactoEsApoderado: true } });
    expect(leerBorrador('delfines', AHORA + 1000)?.campos.fichaMedica.contactoEsApoderado).toBe(true);
  });

  it('otra academia no ve el borrador', () => {
    guardar();
    expect(leerBorrador('otra', AHORA)).toBeNull();
    expect(leerBorrador('DELFINES', AHORA)).not.toBeNull();
  });

  it('sin nada escrito no deja borrador y borra el anterior', () => {
    guardar();
    expect(leerBorrador('delfines', AHORA)).not.toBeNull();
    guardar(CAMPOS_INICIALES);
    expect(sessionStorage.getItem(claveDelBorrador('delfines'))).toBeNull();
  });

  it('la versión distinta, el JSON roto, otra forma o un campo de otro tipo se borran y se ignoran', () => {
    const base = { version: 4, guardadoEn: AHORA, claveIdempotencia: CLAVE, paso: 'ficha', campos: escrito() };
    const casos: unknown[] = [
      // Las versiones anteriores (038c, criterio 50).
      { ...base, version: 1 },
      { ...base, version: 2 },
      { ...base, version: 3 },
      { ...base, paso: 'mes' },
      { ...base, campos: { ...escrito(), quien: 'OTRO' } },
      { ...base, campos: { ...escrito(), fichaMedica: { ...escrito().fichaMedica, contactoEsApoderado: 'si' } } },
      { ...base, paso: 'inventado' },
      { ...base, campos: { alumno: {} } },
      { ...base, campos: { ...escrito(), alumno: { ...escrito().alumno, dni: 45678912 } } },
      { ...base, guardadoEn: 'ayer' },
      ['no', 'es', 'un', 'borrador'],
    ];
    for (const caso of casos) {
      sessionStorage.setItem(claveDelBorrador('delfines'), JSON.stringify(caso));
      expect(leerBorrador('delfines', AHORA)).toBeNull();
      expect(sessionStorage.getItem(claveDelBorrador('delfines'))).toBeNull();
    }
    sessionStorage.setItem(claveDelBorrador('delfines'), '{no es json');
    expect(leerBorrador('delfines', AHORA)).toBeNull();
    expect(sessionStorage.getItem(claveDelBorrador('delfines'))).toBeNull();
  });

  it('un consentimiento guardado por error no se restaura', () => {
    guardar();
    const crudo = JSON.parse(sessionStorage.getItem(claveDelBorrador('delfines')) ?? '{}') as {
      campos: Record<string, unknown>;
    };
    crudo.campos['consentimientos'] = { datosPersonales: true, deslinde: true, imagen: true };
    sessionStorage.setItem(claveDelBorrador('delfines'), JSON.stringify(crudo));
    const leido = leerBorrador('delfines', AHORA);
    expect(leido).not.toBeNull();
    expect(camposDeBorrador(leido!.campos).consentimientos.datosPersonales).toBe(false);
  });

  it('vence a las 2 horas del último cambio', () => {
    guardar();
    expect(leerBorrador('delfines', AHORA + VIGENCIA_DEL_BORRADOR_MS)).not.toBeNull();
    expect(leerBorrador('delfines', AHORA + VIGENCIA_DEL_BORRADOR_MS + 1)).toBeNull();
    expect(sessionStorage.getItem(claveDelBorrador('delfines'))).toBeNull();
  });

  it('borrarBorrador lo quita', () => {
    guardar();
    borrarBorrador('delfines');
    expect(leerBorrador('delfines', AHORA)).toBeNull();
  });
});

describe('Borrador: sin almacenamiento (criterio 3.5)', () => {
  it('un almacenamiento lleno no lanza error', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('lleno', 'QuotaExceededError');
    });
    expect(() => guardar()).not.toThrow();
  });

  it('un almacenamiento que no se puede leer no lanza error y no hay borrador', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('bloqueado', 'SecurityError');
    });
    expect(leerBorrador('delfines', AHORA)).toBeNull();
    expect(() => borrarBorrador('delfines')).not.toThrow();
  });
});

describe('Borrador: qué cuenta como escrito', () => {
  it('los consentimientos y el mes solos no cuentan; la respuesta a quién, un texto, un plan o un día, sí', () => {
    expect(hayAlgoEscrito(CAMPOS_INICIALES)).toBe(false);
    expect(hayAlgoEscrito({ ...CAMPOS_INICIALES, quien: 'MENOR' })).toBe(true);
    expect(
      hayAlgoEscrito({
        ...CAMPOS_INICIALES,
        inscripcion: { ...CAMPOS_INICIALES.inscripcion, mes: '2026-12' },
        consentimientos: { datosPersonales: true, deslinde: true, imagen: true },
      }),
    ).toBe(false);
    expect(hayAlgoEscrito(escrito({ nombres: '   ' }))).toBe(false);
    expect(hayAlgoEscrito(escrito())).toBe(true);
    expect(
      hayAlgoEscrito({
        ...CAMPOS_INICIALES,
        inscripcion: { ...CAMPOS_INICIALES.inscripcion, seleccion: elegir([1]) },
      }),
    ).toBe(true);
    expect(
      hayAlgoEscrito({
        ...CAMPOS_INICIALES,
        fichaMedica: { ...CAMPOS_INICIALES.fichaMedica, contactoEmergencia: { nombre: 'Marta', telefono: '' } },
      }),
    ).toBe(true);
  });
});

describe('Borrador: el paso al restaurar (criterio 3.3; 038c, criterio 50)', () => {
  const HOY = '2026-11-20';
  const de = (quien: CamposInscripcion['quien'], fechaNacimiento: string): CamposInscripcion => ({
    ...escrito({ fechaNacimiento }),
    quien,
  });
  const ADULTO = de('MAYOR', '2000-05-10');
  const MENOR = de('MENOR', '2014-05-10');

  it('lo posterior al plan vuelve al plan; un paso que no existe vuelve a Datos', () => {
    expect(pasoRestaurado('foto', ADULTO, HOY)).toBe('plan');
    expect(pasoRestaurado('resumen', ADULTO, HOY)).toBe('plan');
    expect(pasoRestaurado('ficha', ADULTO, HOY)).toBe('ficha');
    expect(pasoRestaurado('apoderado', ADULTO, HOY)).toBe('datos');
    expect(pasoRestaurado('apoderado', MENOR, HOY)).toBe('apoderado');
  });

  it('sin responder a quién se inscribe se empieza por ahí', () => {
    expect(pasoRestaurado('plan', de('', '2000-05-10'), HOY)).toBe('quien');
  });

  it('con una edad que no cuadra con lo respondido, no se salta más allá de los datos', () => {
    expect(pasoRestaurado('plan', de('MENOR', '2000-05-10'), HOY)).toBe('datos');
    expect(pasoRestaurado('ficha', de('MAYOR', '2014-05-10'), HOY)).toBe('datos');
    expect(pasoRestaurado('apoderado', de('MENOR', '2000-05-10'), HOY)).toBe('apoderado');
  });

  it('recuperarBorrador junta lo anterior: el adulto con paso de apoderado vuelve a Datos y el del resumen, al plan', () => {
    guardar(ADULTO, 'resumen');
    expect(recuperarBorrador('delfines', { hoy: HOY }, AHORA)?.paso).toBe('plan');
    sessionStorage.clear();
    guardarBorrador(
      'delfines',
      { claveIdempotencia: CLAVE, paso: 'apoderado', campos: sinConsentimientos(ADULTO) },
      AHORA,
    );
    const recuperado = recuperarBorrador('delfines', { hoy: HOY }, AHORA);
    expect(recuperado?.paso).toBe('datos');
    expect(recuperado?.claveIdempotencia).toBe(CLAVE);
  });
});

describe('Borrador: el plan y el mes contra la oferta (criterio 3.3; 038c, criterio 50)', () => {
  const plan = (id: string, extra: Partial<PlanDeInscripcion> = {}): PlanDeInscripcion => ({
    id,
    nombre: id,
    vecesPorSemana: 2,
    clasesPorMes: 8,
    duracionMinutos: 60,
    precio: '90.00',
    diasPermitidos: [1, 3],
    franjasPermitidas: ['18:00'],
    nivelesAplicables: ['BASICO'],
    vigenciaInicio: null,
    meses: ['2026-11', '2026-12'],
    ...extra,
  });
  const seleccion = (planId: string, mes = ''): CamposInscripcion => ({
    ...escrito({ nivel: 'BASICO' }),
    inscripcion: { planId, seleccion: elegir([1, 3], '18:00'), mes, meses: 1 },
  });

  it('sin cambios devuelve el mismo objeto, con el mes elegido o sin él', () => {
    const campos = seleccion('p1', '2026-12');
    expect(conSeleccionVigente(campos, { planes: [plan('p1')] })).toBe(campos);
    const sinMes = seleccion('p1');
    expect(conSeleccionVigente(sinMes, { planes: [plan('p1')] })).toBe(sinMes);
  });

  it.each<[string, PlanDeInscripcion]>([
    ['ya no está', plan('p2')],
    ['no aplica al nivel', plan('p1', { nivelesAplicables: ['AVANZADO'] })],
    ['ya no tiene meses', plan('p1', { meses: [] })],
  ])('un plan que %s descarta el plan, el mes y el horario', (_caso, ofrecido) => {
    const resultado = conSeleccionVigente(seleccion('p1', '2026-11'), { planes: [ofrecido] });
    expect(resultado.inscripcion).toEqual({ planId: '', seleccion: SIN_SELECCION, mes: '', meses: 1 });
    expect(resultado.alumno.nombres).toBe('Lucía');
  });

  it('un mes que ya no es del plan se quita solo: el plan y el horario se conservan', () => {
    const resultado = conSeleccionVigente(seleccion('p1', '2026-11'), {
      planes: [plan('p1', { meses: ['2026-12'] })],
    });
    expect(resultado.inscripcion).toEqual({ planId: 'p1', seleccion: elegir([1, 3], '18:00'), mes: '', meses: 1 });
  });

  it('la cantidad baja a los meses seguidos que quedan (039, criterio 49)', () => {
    const campos = seleccion('p1', '2026-11');
    campos.inscripcion.meses = 3;
    const resultado = conSeleccionVigente(campos, { planes: [plan('p1')] });
    expect(resultado.inscripcion.meses).toBe(2);
    expect(resultado.inscripcion.mes).toBe('2026-11');
  });
});
