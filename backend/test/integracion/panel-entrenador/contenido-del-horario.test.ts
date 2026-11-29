// spec: 012-panel-entrenador (pruebas protegidas)
import { edadEnFecha } from '@aquagestion/contratos';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  CLAVES_DE_LA_CLASE_DEL_HORARIO,
  CLAVES_DEL_ALUMNO_DE_LA_CLASE,
  CLAVES_DEL_HORARIO,
  crearAlumnoDe012,
  crearAlumnoSinFicha,
  type EscenarioDelEntrenador,
  HOY_012,
  horarioDe,
  MES_012,
  ordenar,
  prepararEscenarioDelEntrenador,
  prohibidosEnLaLista,
  RUTA_MI_HORARIO,
  sesionesDe012,
  sinNinguno,
} from '../../utilidades/escenario-entrenador';
import { clavesDe, pedirCrudo, sembrarDatosSensibles } from '../../utilidades/escenario-panel';

// Criterio 11 (crítico, RN-21, RNF-05, DR-1): cada elemento de `alumnos` de `GET /api/mi-horario` lleva exactamente `id`, `nombres`, `apellidos`, `edad` (`edadEnFecha` con hoy en Lima), `nivel` y `avisoMedico` (`true` si la ficha médica tiene `alergias`, `enfermedades` o `medicamentos` con al menos un carácter visible). Prueba con textos únicos sembrados en el DNI, la fecha de nacimiento, el teléfono, el correo, la dirección y el
// grado del alumno; en todos los campos del apoderado y de la ficha médica; en los consentimientos, el QR, la foto, un pago por Yape con número de operación, un ajuste de monto con motivo y un registro posterior con motivo: ninguno aparece en el cuerpo, ni el aforo, el plan, el estado de la mensualidad o los datos de otros entrenadores.
// Lecturas estrictas elegidas: las claves se comprueban a toda profundidad (`clavesDe`): las del horario, las de la clase y las del alumno de la clase y nada más (sin `dni`, `fechaNacimiento`, `telefono`, `correo`, `direccion`, `gradoColegio`, `aforo`, `plan`, `estado`, `apoderado`, `fichaMedica`, `foto`…); los textos de la ficha médica y del apoderado tampoco salen en la lista (DT-11: la lista solo lleva el booleano); la fecha de nacimiento es la de una
// fecha única (`2013-08-17`) y el grado es `SECUNDARIA_4`; el alumno de E2 tiene sus propios textos únicos, que no pueden salir en la lista de E1; «hoy» es el 15/11/2026 en Lima, con el proceso en UTC; `avisoMedico` se prueba con cada uno de los tres campos, con ninguno, con solo espacios, con solo seguro (el tipo de sangre y el contacto de emergencia están siempre) y sin ficha.

describe('lo que lleva cada alumno de la lista de la clase (criterio 11)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let conDatos: AlumnoDeAsistencia;
  let adulto: AlumnoDeAsistencia;
  let deE2: AlumnoDeAsistencia;
  let textosDeE2: string[];
  let textosDeE1: { textos: string[]; identificadores: string[] };
  const avisos: Record<string, { id: string; esperado: boolean }> = {};

  const fichaMedica = (alumnoId: string, cambios: Record<string, string | null>) =>
    ejecutarComo(
      'propietario',
      `UPDATE fichas_medicas SET alergias = $3, enfermedades = $4, medicamentos = $5, seguro = $6
        WHERE academia_id = $1::uuid AND alumno_id = $2::uuid`,
      [
        esc.e.A.id,
        alumnoId,
        cambios['alergias'] ?? null,
        cambios['enfermedades'] ?? null,
        cambios['medicamentos'] ?? null,
        cambios['seguro'] ?? null,
      ],
      { academiaId: esc.e.A.id },
    );

  beforeAll(async () => {
    ctx = await crearAppCarnet();
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    conDatos = await crearAlumnoDe012(esc, {
      claseIds: [esc.c1.id],
      conApoderado: true,
      fechaNacimiento: '2013-08-17',
      nombres: 'Ana',
      apellidos: 'ConDatosZq',
    });
    await ejecutarComo(
      'propietario',
      `UPDATE alumnos SET grado_colegio = 'SECUNDARIA_4'::grado_colegio WHERE academia_id = $1::uuid AND id = $2::uuid`,
      [esc.e.A.id, conDatos.alumnoId],
      { academiaId: esc.e.A.id },
    );
    textosDeE1 = await sembrarDatosSensibles(esc, conDatos, { n: 1, conApoderado: true });
    textosDeE1.textos.push('2013-08-17', 'SECUNDARIA_4');
    adulto = await crearAlumnoDe012(esc, {
      claseIds: [esc.c1.id],
      fechaNacimiento: '1990-06-15',
      nombres: 'Bruno',
      apellidos: 'SinDatosZq',
    });
    deE2 = await crearAlumnoDe012(esc, {
      claseIds: [esc.c2.id],
      conApoderado: true,
      fechaNacimiento: '2012-02-20',
      nombres: 'Dora',
      apellidos: 'DeOtroEntrenadorZq',
    });
    const sensiblesDeE2 = await sembrarDatosSensibles(esc, deE2, { n: 2, conApoderado: true });
    textosDeE2 = [...sensiblesDeE2.textos, deE2.dni, 'DeOtroEntrenadorZq', esc.E2.apellidos, esc.E2.dni];

    const casos: [string, Record<string, string | null>, boolean][] = [
      ['solo alergias', { alergias: 'polen' }, true],
      ['solo enfermedades', { enfermedades: 'asma' }, true],
      ['solo medicamentos', { medicamentos: 'inhalador' }, true],
      ['los tres vacíos (null)', {}, false],
      ['solo seguro', { seguro: 'Seguro de prueba' }, false],
      ['solo espacios', { alergias: '   ', enfermedades: ' ', medicamentos: '  ' }, false],
    ];
    for (const [indice, [nombre, cambios, esperado]] of casos.entries()) {
      const alumno = await crearAlumnoDe012(esc, {
        claseIds: [esc.c1b.id],
        nombres: `Aviso${indice}`,
        apellidos: `AvisoZq${indice}`,
      });
      await fichaMedica(alumno.alumnoId, cambios);
      avisos[nombre] = { id: alumno.alumnoId, esperado };
    }
    const sinFicha = await crearAlumnoSinFicha(esc, {
      claseIds: [esc.c1b.id],
      nombres: 'SinFicha',
      apellidos: 'AvisoZqSinFicha',
    });
    avisos['sin ficha médica'] = { id: sinFicha.alumnoId, esperado: false };
  }, 120_000);
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const horario = () => pedirCrudo(ctx.app, 'GET', RUTA_MI_HORARIO, { cookie: sesiones.e1 });

  it('el cuerpo trae `hoy`, `diaSemanaHoy`, `mes` y `clases`, cada clase con sus siete claves y cada alumno con exactamente seis, y nada más a ninguna profundidad', async () => {
    const respuesta = await horario();

    const cuerpo = horarioDe(respuesta);
    expect(Object.keys(cuerpo).sort()).toEqual(CLAVES_DEL_HORARIO);
    expect([cuerpo.hoy, cuerpo.diaSemanaHoy, cuerpo.mes]).toEqual([HOY_012, 7, MES_012]);
    for (const clase of cuerpo.clases) {
      expect(Object.keys(clase).sort()).toEqual(CLAVES_DE_LA_CLASE_DEL_HORARIO);
      expect(clase.inscritos).toBe(clase.alumnos.length);
      for (const alumno of clase.alumnos) expect(Object.keys(alumno).sort()).toEqual(CLAVES_DEL_ALUMNO_DE_LA_CLASE);
    }
    expect(clavesDe(cuerpo)).toEqual(
      ordenar([...CLAVES_DEL_HORARIO, ...CLAVES_DE_LA_CLASE_DEL_HORARIO, ...CLAVES_DEL_ALUMNO_DE_LA_CLASE]),
    );
  });

  it('cada alumno lleva su nombre, su edad con la fecha de hoy en Lima, su nivel y el aviso médico', async () => {
    const cuerpo = horarioDe(await horario());

    const delaClase = cuerpo.clases.find((clase) => clase.id === esc.c1.id)?.alumnos ?? [];
    const menor = delaClase.find((alumno) => alumno.id === conDatos.alumnoId);
    const mayor = delaClase.find((alumno) => alumno.id === adulto.alumnoId);
    expect(menor).toEqual({
      id: conDatos.alumnoId,
      nombres: 'Ana',
      apellidos: 'ConDatosZq',
      edad: edadEnFecha('2013-08-17', HOY_012),
      nivel: 'AVANZADO',
      avisoMedico: true,
    });
    expect(mayor).toEqual({
      id: adulto.alumnoId,
      nombres: 'Bruno',
      apellidos: 'SinDatosZq',
      edad: edadEnFecha('1990-06-15', HOY_012),
      nivel: 'AVANZADO',
      avisoMedico: false,
    });
  });

  it('ni el DNI, la fecha de nacimiento, el teléfono, el correo, la dirección ni el grado del alumno; ni nada del apoderado, de la ficha médica, de los consentimientos, del QR, de la foto, de los pagos, de los ajustes ni de los registros posteriores', async () => {
    const respuesta = await horario();

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    const { textos, identificadores } = prohibidosEnLaLista(textosDeE1, conDatos);
    expect(textos.length, 'se sembraron los textos únicos').toBeGreaterThan(15);
    sinNinguno(respuesta.texto, textos, 'GET /api/mi-horario');
    sinNinguno(respuesta.texto, identificadores, 'GET /api/mi-horario');
  });

  it('nada de otros entrenadores: ni el nombre de E2, ni su DNI, ni sus clases, ni sus alumnos, ni los textos sembrados de su alumno', async () => {
    const respuesta = await horario();

    sinNinguno(
      respuesta.texto,
      [...textosDeE2, esc.c2.id, esc.c2b.id, deE2.alumnoId, esc.E2.id, 'Zulema'],
      'GET /api/mi-horario',
    );
  });

  it.each([
    'solo alergias',
    'solo enfermedades',
    'solo medicamentos',
    'los tres vacíos (null)',
    'solo seguro',
    'solo espacios',
    'sin ficha médica',
  ])('avisoMedico con %s', async (nombre) => {
    const cuerpo = horarioDe(await horario());

    const alumno = cuerpo.clases.flatMap((clase) => clase.alumnos).find((uno) => uno.id === avisos[nombre]?.id);
    expect(alumno, 'el alumno sale en la lista de c1b').toBeTruthy();
    expect(alumno?.avisoMedico).toBe(avisos[nombre]?.esperado);
  });

  it('los textos de la ficha médica de los alumnos de aviso no salen en la lista, solo el booleano', async () => {
    const respuesta = await horario();

    sinNinguno(respuesta.texto, ['polen', 'asma', 'inhalador', 'Seguro de prueba'], 'GET /api/mi-horario');
  });
});
