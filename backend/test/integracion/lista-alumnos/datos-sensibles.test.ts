// spec: 025-lista-alumnos (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import {
  type AlumnoDeAsistencia,
  type EscenarioDeAsistencia,
  prepararEscenarioDeAsistencia,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { clavesDe, type DatosSembrados, sembrarDatosSensibles } from '../../utilidades/escenario-panel';
import { crearAlumnoDeNoviembre } from '../../utilidades/escenario-renovacion';
import {
  CLAVES_DE_LA_FILA,
  CLAVES_DE_LA_LISTA,
  exigirRutaDeLaLista,
  listaDe,
  pedirLista,
  POR_PAGINA,
  textoCompleto,
} from '../../utilidades/lista-alumnos';

// Criterio 4 (crítico, RN-20, RN-21, RNF-05, D-35, P10, Ley 29733): cada elemento de `alumnos` tiene exactamente `id`, `nombres`, `apellidos`, `nivel`, `estado`, `mensualidad`, `tieneFoto` y `pagoPendiente` (en la 025a `pagoPendiente` es siempre `false`);
// la respuesta tiene exactamente `mes`, `pagina`, `porPagina`, `total`, `clase` (en la 025a, siempre `null`) y `alumnos`. Con textos únicos sembrados en el DNI, la fecha de nacimiento, el teléfono, el correo, la dirección y el grado del colegio del alumno; en
// todos los campos del apoderado y de la ficha médica; en los consentimientos, el `qr_token`, la `foto_clave`, un pago por Yape con número de operación, un ajuste de monto con motivo, un código de descuento y una asistencia posterior con motivo: ninguno aparece
// en el cuerpo, tampoco cuando se busca por ese DNI (el DNI buscado no vuelve en la respuesta). Ni la edad ni si es menor. Los nombres y apellidos sí, también de menores (D-35).
// Lecturas estrictas elegidas: se siembran un adulto y un menor con apoderado, los dos con los datos sensibles de la 011 (`sembrarDatosSensibles`, textos únicos) y con una foto; las claves se comparan a cualquier profundidad (el JSON completo no puede traer ninguna
// clave fuera del contrato); lo que no puede aparecer se busca en el cuerpo y en las cabeceras, con y sin filtros, y con la búsqueda por el DNI y por el nombre de cada alumno (no se excluye de la comprobación ningún valor salvo los ids de las filas, que sí viajan);
// buscar por un dato del apoderado, de la ficha, del contacto, del correo o del teléfono no encuentra al alumno (la búsqueda es solo por el DNI y el nombre del alumno, criterio 11); el reloj está en el 11/11/2026 a las 10:00 de Lima (noviembre pagado: `AL_DIA`).

const NACIMIENTO_DEL_ADULTO = '1987-06-23';
const NACIMIENTO_DEL_MENOR = '2014-03-10';

describe('criterio 4: lo que lleva y lo que no lleva la lista de alumnos', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let adulto: AlumnoDeAsistencia;
  let menor: AlumnoDeAsistencia;
  let datosDelAdulto: DatosSembrados;
  let datosDelMenor: DatosSembrados;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    exigirRutaDeLaLista(ctx.app);
    esc = await prepararEscenarioDeAsistencia(ctx);
    adulto = await crearAlumnoDeNoviembre(undefined, esc, {
      dni: '36100001',
      nombres: 'Adela',
      apellidos: 'AdultaListaZq',
      fechaNacimiento: NACIMIENTO_DEL_ADULTO,
    });
    menor = await crearAlumnoDeNoviembre(undefined, esc, {
      dni: '36100002',
      nombres: 'Marco',
      apellidos: 'MenorListaZq',
      fechaNacimiento: NACIMIENTO_DEL_MENOR,
      conApoderado: true,
    });
    datosDelAdulto = await sembrarDatosSensibles(esc, adulto, { n: 11, diciembre: 'PAGADA' });
    datosDelMenor = await sembrarDatosSensibles(esc, menor, {
      n: 12,
      conApoderado: true,
      diciembre: 'EN_VERIFICACION',
    });
    // El grado del colegio del menor (una columna más del alumno que la lista no puede mostrar).
    await ejecutarComo(
      'propietario',
      `UPDATE alumnos SET grado_colegio = 'PRIMARIA_5'::grado_colegio WHERE academia_id = $1::uuid AND id = $2::uuid`,
      [esc.e.A.id, menor.alumnoId],
      { academiaId: esc.e.A.id },
    );
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const pedir = (cuerpo?: unknown) => pedirLista(ctx.app, esc.cookies.secretaria, cuerpo);
  const IDS_DE_LAS_FILAS = () => [adulto.alumnoId, menor.alumnoId];

  /** Todo lo que la lista no puede mostrar de los dos alumnos (menos los ids de las filas, que sí viajan). */
  const PROHIBIDOS = (): string[] => {
    const propios = [
      adulto.dni,
      menor.dni,
      NACIMIENTO_DEL_ADULTO,
      NACIMIENTO_DEL_MENOR,
      '10/03/2014',
      'PRIMARIA_5',
      adulto.token,
      menor.token,
      adulto.contenido,
      menor.contenido,
      adulto.usuarioId,
      menor.usuarioId,
      adulto.tokenSeguimiento,
      menor.tokenSeguimiento,
      adulto.codigoSolicitud,
      menor.codigoSolicitud,
      esc.e.A.id,
      'v1-prueba',
      '203.0.113.7',
      '198.51.100.9',
    ];
    return [
      ...propios,
      ...datosDelAdulto.textos,
      ...datosDelMenor.textos,
      ...datosDelAdulto.identificadores,
      ...datosDelMenor.identificadores,
    ].filter((valor) => valor !== '' && !IDS_DE_LAS_FILAS().includes(valor));
  };

  const sinProhibidos = (respuesta: Parameters<typeof textoCompleto>[0], contexto: string): void => {
    const texto = textoCompleto(respuesta);
    for (const valor of PROHIBIDOS()) {
      expect(texto, `${contexto}: no puede aparecer «${valor}»`).not.toContain(valor);
    }
  };

  const FILTROS: [string, unknown][] = [
    ['sin cuerpo', undefined],
    ['{}', {}],
    ['página 1', { pagina: 1 }],
    ['página 2', { pagina: 2 }],
    ['por estado', { estado: 'ALUMNO_ACTIVO' }],
    ['por nivel', { nivel: 'BASICO' }],
    ['por mensualidad', { mensualidad: 'AL_DIA' }],
    ['con foto', { conFoto: true }],
    ['sin foto', { conFoto: false }],
    ['por nombre', { texto: 'Adela' }],
    ['por apellido del menor', { texto: 'MenorListaZq' }],
    ['por nombre y apellido', { texto: 'marco menor' }],
    ['por el DNI del adulto', { texto: '36100001' }],
    ['por el DNI del menor', { texto: '36100002' }],
    [
      'por el DNI del menor y todos los filtros',
      { texto: '36100002', estado: 'ALUMNO_ACTIVO', nivel: 'BASICO', mensualidad: 'AL_DIA', conFoto: true, pagina: 1 },
    ],
  ];

  it('criterio 4 (control): los dos alumnos tienen datos sensibles sembrados y la lista los trae a los dos', async () => {
    expect(datosDelAdulto.textos.length, 'control: la prueba sembró datos sensibles del adulto').toBeGreaterThan(10);
    expect(datosDelMenor.textos.length, 'control: la prueba sembró datos sensibles del menor').toBeGreaterThan(10);

    const lista = listaDe(await pedir());

    expect(lista.total).toBe(2);
    expect(lista.alumnos.map((fila) => fila.id).sort()).toEqual([adulto.alumnoId, menor.alumnoId].sort());
  });

  it('criterio 4: las claves de la respuesta son exactamente las seis del contrato y las de cada fila, exactamente las ocho del contrato', async () => {
    const respuesta = await pedir();

    const lista = listaDe(respuesta);
    expect(Object.keys(lista).sort()).toEqual(CLAVES_DE_LA_LISTA);
    for (const fila of lista.alumnos) expect(Object.keys(fila).sort(), fila.apellidos).toEqual(CLAVES_DE_LA_FILA);
    expect(lista.alumnos).toHaveLength(2);
  });

  it('criterio 4: ninguna clave del JSON, a cualquier profundidad, sale del contrato (ni edad, ni esMenor, ni dni, ni apoderado, ni fichaMedica), también con filtros y con la búsqueda por DNI', async () => {
    const permitidas = [...new Set([...CLAVES_DE_LA_LISTA, ...CLAVES_DE_LA_FILA])].sort();

    for (const [nombre, cuerpo] of FILTROS) {
      const respuesta = await pedir(cuerpo);

      expect(respuesta.status, `${nombre}: ${respuesta.texto.slice(0, 200)}`).toBe(200);
      const claves = clavesDe(respuesta.body);
      expect(
        claves.filter((clave) => !permitidas.includes(clave)),
        `${nombre}: claves fuera del contrato`,
      ).toEqual([]);
      // Con filas, salen todas las claves del contrato; con una página vacía, solo las de la respuesta.
      expect(claves, nombre).toEqual(listaDe(respuesta).alumnos.length > 0 ? permitidas : CLAVES_DE_LA_LISTA);
    }
  });

  it('criterio 4: en la 025a `clase` es null, `pagoPendiente` es siempre false, porPagina es 50, la página es la pedida y `mes` es el mes en curso', async () => {
    const lista = listaDe(await pedir());

    expect(lista.clase).toBeNull();
    expect(lista.porPagina).toBe(POR_PAGINA);
    expect(lista.pagina).toBe(1);
    expect(lista.mes).toBe('2026-11');
    for (const fila of lista.alumnos) expect(fila.pagoPendiente, fila.apellidos).toBe(false);
  });

  it('criterio 4 (D-35): los nombres y apellidos sí salen, también los del menor; la fila trae el nivel, el estado, la mensualidad y si tiene foto', async () => {
    const lista = listaDe(await pedir());

    const delAdulto = lista.alumnos.find((fila) => fila.id === adulto.alumnoId);
    const delMenor = lista.alumnos.find((fila) => fila.id === menor.alumnoId);
    expect(delAdulto).toEqual({
      id: adulto.alumnoId,
      nombres: 'Adela',
      apellidos: 'AdultaListaZq',
      nivel: 'BASICO',
      estado: 'ALUMNO_ACTIVO',
      mensualidad: 'AL_DIA',
      tieneFoto: true,
      pagoPendiente: false,
    });
    expect(delMenor).toEqual({
      id: menor.alumnoId,
      nombres: 'Marco',
      apellidos: 'MenorListaZq',
      nivel: 'BASICO',
      estado: 'ALUMNO_ACTIVO',
      mensualidad: 'AL_DIA',
      tieneFoto: true,
      pagoPendiente: false,
    });
  });

  it('criterio 4: ni un texto sembrado (DNI, fecha de nacimiento, teléfono, correo, dirección, grado, apoderado, ficha médica, contacto, consentimientos, QR, foto, Yape, ajuste, motivos) ni un identificador aparece en el cuerpo ni en las cabeceras, con y sin filtros', async () => {
    for (const [nombre, cuerpo] of FILTROS) {
      const respuesta = await pedir(cuerpo);

      expect(respuesta.status, `${nombre}: ${respuesta.texto.slice(0, 200)}`).toBe(200);
      sinProhibidos(respuesta, nombre);
    }
  });

  it('criterio 4: buscando por el DNI de un alumno vuelve ese alumno (nombre y apellido) y el DNI buscado no aparece en la respuesta', async () => {
    for (const [alumno, nombres, apellidos] of [
      [adulto, 'Adela', 'AdultaListaZq'],
      [menor, 'Marco', 'MenorListaZq'],
    ] as const) {
      const respuesta = await pedir({ texto: alumno.dni });

      const lista = listaDe(respuesta);
      expect(lista.total, alumno.dni).toBe(1);
      expect(lista.alumnos.map((fila) => [fila.id, fila.nombres, fila.apellidos])).toEqual([
        [alumno.alumnoId, nombres, apellidos],
      ]);
      expect(textoCompleto(respuesta), `el DNI ${alumno.dni} buscado no vuelve`).not.toContain(alumno.dni);
      expect(respuesta.texto).not.toContain('"dni"');
    }
  });

  it('criterio 4: buscando por un DNI que no es de ningún alumno de la academia: total 0, y el DNI buscado no vuelve en la respuesta', async () => {
    const respuesta = await pedir({ texto: '99999999' });

    const lista = listaDe(respuesta);
    expect([lista.total, lista.alumnos]).toEqual([0, []]);
    expect(textoCompleto(respuesta)).not.toContain('99999999');
  });

  it('criterio 4 y 11: buscar por el DNI del apoderado, el teléfono, el correo, la ficha médica, el contacto o el número de operación no encuentra al alumno (solo cuentan su DNI y su nombre)', async () => {
    const textos = [...datosDelAdulto.textos, ...datosDelMenor.textos, '30121201'].filter(
      (texto) => texto.length >= 2 && texto.length <= 60 && !adulto.dni.includes(texto) && !menor.dni.includes(texto),
    );
    expect(textos.length, 'control: hay textos que buscar').toBeGreaterThan(15);

    for (const texto of textos) {
      const respuesta = await pedir({ texto });

      const lista = listaDe(respuesta);
      expect([lista.total, lista.alumnos], `buscar «${texto}»`).toEqual([0, []]);
      expect(textoCompleto(respuesta), `buscar «${texto}»: el texto buscado no vuelve`).not.toContain(texto);
    }
  });

  it('criterio 4: la fila no dice si el alumno es menor ni su edad: el adulto y el menor tienen exactamente las mismas claves', async () => {
    const lista = listaDe(await pedir());

    const claves = lista.alumnos.map((fila) => Object.keys(fila).sort());
    expect(claves[0]).toEqual(claves[1]);
    expect(claves[0]).toEqual(CLAVES_DE_LA_FILA);
  });
});
