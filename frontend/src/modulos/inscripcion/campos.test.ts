import type { DiaSemana, PlanDeInscripcion } from '@aquagestion/contratos';
import { describe, expect, it } from 'vitest';
import {
  CAMPOS_INICIALES,
  type CamposInscripcion,
  construirEnvio,
  esMenor,
  fichaSaltada,
  hayAlgoEnLaFicha,
  incoherenciaDeEdad,
  mesDeLaInscripcion,
  mesesDeLaRacha,
  mesesPosibles,
  textoDelMesCerrado,
  motivoNoElegible,
  nuevaClaveDeEnvio,
  pasoDeCampo,
  pasosDeInscripcion,
  validarPaso,
} from './campos';
import { SIN_SELECCION } from '../horario/horario';

const PLAN: PlanDeInscripcion = {
  id: 'a1111111-1111-4111-8111-111111111111',
  nombre: 'Plan 2 veces',
  vecesPorSemana: 2,
  clasesPorMes: 8,
  duracionMinutos: 60,
  precio: '90.00',
  diasPermitidos: [1, 3],
  franjasPermitidas: ['17:00', '18:00'],
  nivelesAplicables: ['BASICO'],
  vigenciaInicio: null,
  meses: ['2026-11'],
};

function elegir(dias: DiaSemana[], hora = '') {
  return { ...SIN_SELECCION, dias, hora, porDia: {} };
}

function campos(extra: Partial<CamposInscripcion> = {}): CamposInscripcion {
  return {
    ...CAMPOS_INICIALES,
    alumno: {
      ...CAMPOS_INICIALES.alumno,
      nombres: 'Lucía',
      apellidos: 'Prado',
      dni: '45678912',
      fechaNacimiento: '2000-05-10',
      telefono: '987654321',
    },
    ...extra,
  };
}

const CONTEXTO = { hoy: '2026-11-20', plan: PLAN };

describe('pasos y edad', () => {
  it('primero a quién se inscribe; el apoderado solo está para menores y va antes de los datos (038c, criterio 45)', () => {
    expect(pasosDeInscripcion(false)).toEqual(['quien', 'datos', 'ficha', 'plan', 'foto', 'resumen']);
    expect(pasosDeInscripcion(true)).toEqual(['quien', 'apoderado', 'datos', 'ficha', 'plan', 'foto', 'resumen']);
  });

  it('la fecha de nacimiento se compara con lo respondido: cumplir 18 hoy es ser mayor (038c, criterio 46)', () => {
    expect(incoherenciaDeEdad('MENOR', '2008-11-20', '2026-11-20')).toBe('ES_MAYOR');
    expect(incoherenciaDeEdad('MENOR', '2008-11-21', '2026-11-20')).toBeNull();
    expect(incoherenciaDeEdad('MAYOR', '2008-11-21', '2026-11-20')).toBe('ES_MENOR');
    expect(incoherenciaDeEdad('MAYOR', '2008-11-20', '2026-11-20')).toBeNull();
    expect(incoherenciaDeEdad('', '2008-11-21', '2026-11-20')).toBeNull();
    expect(incoherenciaDeEdad('MAYOR', '', '2026-11-20')).toBeNull();
  });

  it('es menor según la fecha de hoy que se le da, sin usar el reloj del navegador', () => {
    expect(esMenor('2008-11-21', '2026-11-20')).toBe(true);
    expect(esMenor('2008-11-20', '2026-11-20')).toBe(false);
    // 29 de febrero: en un año que no es bisiesto cumple el 1 de marzo.
    expect(esMenor('2008-02-29', '2026-02-28')).toBe(true);
    expect(esMenor('2008-02-29', '2026-03-01')).toBe(false);
    // Una fecha incompleta o imposible no cuenta como menor.
    expect(esMenor('', '2026-11-20')).toBe(false);
    expect(esMenor('2010-02-30', '2026-11-20')).toBe(false);
  });

  it('cada campo pertenece a su paso', () => {
    expect(pasoDeCampo('quien')).toBe('quien');
    expect(pasoDeCampo('inscripcion.mes')).toBe('plan');
    expect(pasoDeCampo('apoderado.dni')).toBe('apoderado');
    expect(pasoDeCampo('alumno.dni')).toBe('datos');
    expect(pasoDeCampo('alumno.nivel')).toBe('plan');
    expect(pasoDeCampo('fichaMedica.contactoEmergencia.telefono')).toBe('ficha');
    expect(pasoDeCampo('apoderado')).toBe('apoderado');
    expect(pasoDeCampo('inscripcion.horario')).toBe('plan');
    expect(pasoDeCampo('consentimientos.deslinde')).toBe('resumen');
  });
});

describe('validación por paso con los esquemas compartidos', () => {
  it('datos: un campo obligatorio vacío es "obligatorio", no un mensaje técnico', () => {
    const errores = validarPaso('datos', CAMPOS_INICIALES, CONTEXTO);
    expect(Object.keys(errores).sort()).toEqual([
      'alumno.apellidos',
      'alumno.dni',
      'alumno.fechaNacimiento',
      'alumno.nombres',
      'alumno.telefono',
    ]);
    expect(new Set(Object.values(errores))).toEqual(new Set(['Este dato es obligatorio.']));
  });

  it('datos: celular, DNI, correo y fecha con los mensajes de los esquemas', () => {
    const errores = validarPaso(
      'datos',
      campos({
        alumno: {
          ...campos().alumno,
          dni: '123',
          telefono: '12345',
          correo: 'sin-arroba',
          fechaNacimiento: '2100-01-01',
        },
      }),
      CONTEXTO,
    );
    expect(errores['alumno.dni']).toBe('El DNI debe tener exactamente 8 dígitos.');
    expect(errores['alumno.telefono']).toBe('El celular debe tener 9 dígitos y empezar con 9.');
    expect(errores['alumno.correo']).toBe('El correo no tiene un formato válido.');
    expect(errores['alumno.fechaNacimiento']).toBe('La fecha de nacimiento no puede ser futura.');
  });

  it('datos: el celular se acepta con espacios y guiones, y los opcionales vacíos no estorban', () => {
    expect(validarPaso('datos', campos({ alumno: { ...campos().alumno, telefono: '987-654 321' } }), CONTEXTO)).toEqual(
      {},
    );
  });

  it('datos: una persona de más de 100 años se rechaza', () => {
    const errores = validarPaso(
      'datos',
      campos({ alumno: { ...campos().alumno, fechaNacimiento: '1920-01-01' } }),
      CONTEXTO,
    );
    expect(errores['alumno.fechaNacimiento']).toBe('La fecha de nacimiento no puede ser de hace más de 100 años.');
  });

  it('ficha: para un mayor todo es opcional, también el tipo de sangre (037, criterios 4.1 y 4.6)', () => {
    expect(validarPaso('ficha', CAMPOS_INICIALES, CONTEXTO)).toEqual({});
    expect(validarPaso('ficha', campos(), CONTEXTO)).toEqual({});
    const bien = campos({
      fichaMedica: {
        ...CAMPOS_INICIALES.fichaMedica,
        tipoSangre: 'NO_SABE',
        contactoEmergencia: { nombre: 'Marta Prado', telefono: '955443322' },
      },
    });
    expect(validarPaso('ficha', bien, CONTEXTO)).toEqual({});
  });

  const APODERADO = {
    nombres: ' Marta ',
    apellidos: 'Quispe Rojas',
    dni: '41234567',
    telefono: '955443322',
    parentesco: 'MADRE',
    correo: '',
  };

  function deUnMenor(ficha: Partial<CamposInscripcion['fichaMedica']> = {}) {
    return campos({
      alumno: { ...campos().alumno, fechaNacimiento: '2014-05-10' },
      apoderado: APODERADO,
      fichaMedica: { ...CAMPOS_INICIALES.fichaMedica, ...ficha },
    });
  }

  const ENVIO = { claveIdempotencia: 'clave-1234', mes: '2026-11', meses: 1, montoMostrado: '34.00', version: 'v' };
  const fichaDelEnvio = (valores: CamposInscripcion, menor: boolean) =>
    (construirEnvio(valores, { ...ENVIO, menor }) as { fichaMedica: Record<string, unknown> }).fichaMedica;

  it('ficha: un menor sin contacto ni «Es el apoderado» no avanza (037, criterio 4.6)', () => {
    expect(validarPaso('ficha', deUnMenor(), CONTEXTO)).toEqual({
      'fichaMedica.contactoEmergencia':
        'Para un menor de edad, el contacto de emergencia es obligatorio. Puedes usar los datos del apoderado.',
    });
    // Un contacto a medias sigue pidiendo el otro dato.
    expect(
      validarPaso('ficha', deUnMenor({ contactoEmergencia: { nombre: 'Rosa Prado', telefono: '' } }), CONTEXTO),
    ).toEqual({ 'fichaMedica.contactoEmergencia.telefono': 'Completa también el celular del contacto.' });
  });

  it('«Es el apoderado» vale sin escribir nada y envía el nombre y el celular vigentes del apoderado (criterio 4.6)', () => {
    const marcada = deUnMenor({
      contactoEsApoderado: true,
      contactoEmergencia: { nombre: 'Otra persona', telefono: '' },
    });
    expect(validarPaso('ficha', marcada, CONTEXTO)).toEqual({});
    expect(fichaDelEnvio(marcada, true)).toEqual({
      contactoEmergencia: { nombre: 'Marta Quispe Rojas', telefono: '955443322' },
    });
  });

  it('para un mayor la casilla se ignora y la ficha nunca envía la casilla (criterio 4.7)', () => {
    const mayor = campos({
      apoderado: APODERADO,
      fichaMedica: { ...CAMPOS_INICIALES.fichaMedica, contactoEsApoderado: true },
    });
    expect(validarPaso('ficha', mayor, CONTEXTO)).toEqual({});
    expect(fichaDelEnvio(mayor, false)).toEqual({});
  });

  it('el nombre completo de un apoderado de 60 y 60 letras cabe en el contacto (DT-3)', () => {
    const largo = deUnMenor({ contactoEsApoderado: true });
    largo.apoderado = { ...APODERADO, nombres: 'a'.repeat(60), apellidos: 'b'.repeat(60) };
    expect(validarPaso('ficha', largo, CONTEXTO)).toEqual({});
  });

  it('hay algo en la ficha solo si se escribió algo; la casilla no cuenta; saltarla la vacía (criterio 4.7)', () => {
    expect(hayAlgoEnLaFicha(CAMPOS_INICIALES.fichaMedica)).toBe(false);
    expect(hayAlgoEnLaFicha({ ...CAMPOS_INICIALES.fichaMedica, contactoEsApoderado: true })).toBe(false);
    expect(hayAlgoEnLaFicha({ ...CAMPOS_INICIALES.fichaMedica, alergias: '  ' })).toBe(false);
    expect(hayAlgoEnLaFicha({ ...CAMPOS_INICIALES.fichaMedica, tipoSangre: 'NO_SABE' })).toBe(true);
    expect(
      hayAlgoEnLaFicha({ ...CAMPOS_INICIALES.fichaMedica, contactoEmergencia: { nombre: '', telefono: '9' } }),
    ).toBe(true);
    expect(fichaSaltada(true)).toEqual({ ...CAMPOS_INICIALES.fichaMedica, contactoEsApoderado: true });
    expect(fichaSaltada(false)).toEqual(CAMPOS_INICIALES.fichaMedica);
  });

  it('ficha: con solo uno de los dos datos del contacto se pide el otro (criterio 4.5)', () => {
    const conContacto = (nombre: string, telefono: string) =>
      campos({
        fichaMedica: {
          ...CAMPOS_INICIALES.fichaMedica,
          tipoSangre: 'NO_SABE',
          contactoEmergencia: { nombre, telefono },
        },
      });
    expect(validarPaso('ficha', conContacto('Marta Prado', ''), CONTEXTO)).toEqual({
      'fichaMedica.contactoEmergencia.telefono': 'Completa también el celular del contacto.',
    });
    expect(validarPaso('ficha', conContacto('   ', '955443322'), CONTEXTO)).toEqual({
      'fichaMedica.contactoEmergencia.nombre': 'Completa también el nombre del contacto.',
    });
    expect(
      validarPaso('ficha', conContacto('Marta Prado', '12345'), CONTEXTO)['fichaMedica.contactoEmergencia.telefono'],
    ).not.toBe('Completa también el celular del contacto.');
  });

  it('a quién: pide responder', () => {
    expect(validarPaso('quien', CAMPOS_INICIALES, CONTEXTO)).toEqual({ quien: 'Elige a quién inscribes.' });
    expect(validarPaso('quien', campos({ quien: 'MAYOR' }), CONTEXTO)).toEqual({});
  });

  it('el DNI repetido se avisa en los datos del alumno, no en el apoderado (038c, criterio 47)', () => {
    const repetido = { ...APODERADO, dni: '45678912' };
    const deMenor = (quien: CamposInscripcion['quien']) => ({ ...deUnMenor(), quien, apoderado: repetido });
    expect(validarPaso('apoderado', deMenor('MENOR'), CONTEXTO)).toEqual({});
    expect(validarPaso('datos', deMenor('MENOR'), CONTEXTO)).toEqual({
      'alumno.dni': 'Este DNI es el del apoderado. Escribe el DNI de la persona que se inscribe.',
    });
    // Para una persona mayor el apoderado no se envía: lo escrito antes no estorba.
    expect(validarPaso('datos', campos({ quien: 'MAYOR', apoderado: repetido }), CONTEXTO)).toEqual({});
  });

  it('plan: pide nivel, plan, tantos días como veces por semana y la hora', () => {
    const errores = validarPaso('plan', CAMPOS_INICIALES, { hoy: CONTEXTO.hoy, plan: undefined });
    expect(errores['alumno.nivel']).toBe('Elige tu nivel.');
    expect(errores['inscripcion.planId']).toBe('Elige un plan.');

    const con = (seleccion: ReturnType<typeof elegir>) =>
      campos({
        alumno: { ...campos().alumno, nivel: 'BASICO' },
        inscripcion: { planId: PLAN.id, seleccion, mes: '', meses: 1 },
      });
    expect(validarPaso('plan', con(elegir([1])), CONTEXTO)['inscripcion.dias']).toBe('Elige 2 días.');
    expect(validarPaso('plan', con(elegir([1, 3])), CONTEXTO)['inscripcion.horario']).toBe('Elige la hora.');
    expect(validarPaso('plan', con(elegir([1, 3], '17:00')), CONTEXTO)).toEqual({});
    // Con dos meses y sin elegir, el mes va antes que los días (038c, criterio 48).
    expect(validarPaso('plan', con(elegir([])), { ...CONTEXTO, mes: null })).toEqual({
      'inscripcion.mes': 'Elige el mes.',
    });
  });

  it('plan: las horas distintas por día solo cuentan con sesión de recepción', () => {
    const distintas = campos({
      alumno: { ...campos().alumno, nivel: 'BASICO' },
      inscripcion: {
        planId: PLAN.id,
        seleccion: { dias: [1, 3], hora: '', distintas: true, porDia: { '1': '17:00', '3': '18:00' } },
        mes: '',
        meses: 1,
      },
    });
    expect(validarPaso('plan', distintas, { ...CONTEXTO, permiteDistintas: true })).toEqual({});
    expect(validarPaso('plan', distintas, CONTEXTO)['inscripcion.horario']).toBe('Elige la hora.');
  });

  it('foto: es opcional, así que el paso no pide nada', () => {
    expect(validarPaso('foto', CAMPOS_INICIALES, CONTEXTO)).toEqual({});
  });

  it('resumen: los dos consentimientos obligatorios, no el de imagen', () => {
    expect(Object.keys(validarPaso('resumen', CAMPOS_INICIALES, CONTEXTO)).sort()).toEqual([
      'consentimientos.datosPersonales',
      'consentimientos.deslinde',
    ]);
    const aceptados = campos({ consentimientos: { datosPersonales: true, deslinde: true, imagen: false } });
    expect(validarPaso('resumen', aceptados, CONTEXTO)).toEqual({});
  });
});

describe('cuerpo del envío', () => {
  it('no envía los opcionales vacíos ni el apoderado de un mayor', () => {
    const cuerpo = construirEnvio(campos(), {
      claveIdempotencia: 'a1111111-1111-4111-8111-111111111111',
      mes: '2026-11',
      meses: 1,
      montoMostrado: '34.00',
      version: 'v1',
      menor: false,
    }) as Record<string, Record<string, unknown>>;
    expect(cuerpo['inscripcion']).toMatchObject({ horario: [] });
    expect(cuerpo['alumno']).not.toHaveProperty('correo');
    expect(cuerpo['alumno']).not.toHaveProperty('direccion');
    expect(cuerpo['alumno']).not.toHaveProperty('gradoColegio');
    expect(cuerpo).not.toHaveProperty('apoderado');
    expect(cuerpo['fichaMedica']).not.toHaveProperty('alergias');
  });

  it('sin contacto de emergencia no envía el objeto; con contacto lo envía completo (criterio 4.5)', () => {
    const datos = {
      claveIdempotencia: 'a1111111-1111-4111-8111-111111111111',
      mes: '2026-11',
      meses: 1,
      montoMostrado: '34.00',
      version: 'v1',
      menor: false,
    };
    const sin = construirEnvio(campos(), datos) as Record<string, Record<string, unknown>>;
    expect(sin['fichaMedica']).not.toHaveProperty('contactoEmergencia');
    const con = construirEnvio(
      campos({
        fichaMedica: {
          ...CAMPOS_INICIALES.fichaMedica,
          contactoEmergencia: { nombre: 'Marta Prado', telefono: '955443322' },
        },
      }),
      datos,
    ) as Record<string, Record<string, unknown>>;
    expect(con['fichaMedica']?.['contactoEmergencia']).toEqual({ nombre: 'Marta Prado', telefono: '955443322' });
  });

  it('los grados superiores pasan el esquema del envío (criterio 1.3)', () => {
    for (const grado of ['SUPERIOR_TECNICO', 'UNIVERSIDAD']) {
      const errores = validarPaso('datos', campos({ alumno: { ...campos().alumno, gradoColegio: grado } }), CONTEXTO);
      expect(errores).not.toHaveProperty('alumno.gradoColegio');
    }
  });

  it('lleva el apoderado de un menor', () => {
    const cuerpo = construirEnvio(
      campos({
        apoderado: {
          nombres: 'Marta',
          apellidos: 'Quispe',
          dni: '41234567',
          telefono: '955443322',
          parentesco: 'MADRE',
          correo: '',
        },
      }),
      {
        claveIdempotencia: 'a1111111-1111-4111-8111-111111111111',
        mes: '2026-11',
        meses: 1,
        montoMostrado: '34.00',
        version: 'v1',
        menor: true,
      },
    ) as Record<string, unknown>;
    expect(cuerpo['apoderado']).toEqual({
      nombres: 'Marta',
      apellidos: 'Quispe',
      dni: '41234567',
      telefono: '955443322',
      parentesco: 'MADRE',
    });
  });
});

describe('planes y meses de la oferta (038c, criterios 44 y 48; 039, criterios 28 a 30 y 50)', () => {
  const EN_LINEA = { mes: '2026-12', enLinea: true, aviso: null } as const;
  const CERRADO = { mes: '2026-12', enLinea: false, aviso: 'UNA_SEMANA' } as const;
  const plan = (extra: Partial<PlanDeInscripcion>): PlanDeInscripcion => ({ ...PLAN, meses: [], ...extra });

  it('desde el día 15 el mes en curso solo se puede con sesión de recepción', () => {
    const delPlan = plan({ meses: ['2026-12', '2027-01'] });
    expect(mesesPosibles(delPlan, EN_LINEA, false)).toEqual(['2026-12', '2027-01']);
    expect(mesesPosibles(delPlan, CERRADO, false)).toEqual(['2027-01']);
    expect(mesesPosibles(delPlan, CERRADO, true)).toEqual(['2026-12', '2027-01']);
  });

  it('con varios meses no se elige por la persona y con uno solo se toma', () => {
    expect(mesDeLaInscripcion([], '')).toBeNull();
    expect(mesDeLaInscripcion(['2027-01'], '')).toBe('2027-01');
    expect(mesDeLaInscripcion(['2026-12', '2027-01'], '')).toBeNull();
    expect(mesDeLaInscripcion(['2026-12', '2027-01'], '2027-01')).toBe('2027-01');
    expect(mesDeLaInscripcion(['2026-12', '2027-01'], '2026-11')).toBeNull();
  });

  it('la cantidad no pasa de los meses seguidos que hay desde el elegido', () => {
    const posibles = ['2026-12', '2027-01', '2027-02', '2027-04'];
    expect(mesesDeLaRacha(posibles, '2026-12', 2)).toBe(2);
    expect(mesesDeLaRacha(posibles, '2026-12', 12)).toBe(3);
    expect(mesesDeLaRacha(posibles, '2027-04', 5)).toBe(1);
  });

  it('el mensaje del día 15 dice cuánto falta y a quién llamar', () => {
    expect(textoDelMesCerrado({ mes: '2026-12', enLinea: false, aviso: 'DOS_SEMANAS' }, '987 654 321')).toBe(
      'Diciembre ya no se puede elegir en línea: faltan dos semanas para que termine. Si quieres empezar en diciembre, comunícate con la secretaria al 987 654 321.',
    );
    expect(textoDelMesCerrado(CERRADO, null)).toBe(
      'Diciembre ya no se puede elegir en línea: falta una semana para que termine. Si quieres empezar en diciembre, comunícate con la academia.',
    );
  });

  it('un plan del nivel con meses se puede elegir', () => {
    expect(motivoNoElegible(plan({ meses: ['2026-12'] }), 'BASICO', '2026-12-22')).toBeNull();
  });

  it.each<[string, Partial<PlanDeInscripcion>, string]>([
    ['de otro nivel', { nivelesAplicables: ['AVANZADO'], meses: ['2026-12'] }, 'Para Avanzado'],
    ['de dos niveles más', { nivelesAplicables: ['INTERMEDIO', 'AVANZADO'] }, 'Para Intermedio y Avanzado'],
    ['desde después de M+12', { vigenciaInicio: '2028-03-01' }, 'Desde marzo de 2028'],
    ['sin meses y ya vigente', { vigenciaInicio: '2026-01-01' }, 'No se puede elegir por ahora'],
  ])('un plan %s dice por qué no', (_caso, extra, motivo) => {
    expect(motivoNoElegible(plan(extra), 'BASICO', '2026-12-22')).toBe(motivo);
  });
});

describe('clave de idempotencia', () => {
  it('es un UUID y es distinta en cada formulario', () => {
    const a = nuevaClaveDeEnvio();
    const b = nuevaClaveDeEnvio();
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a).not.toBe(b);
  });
});
