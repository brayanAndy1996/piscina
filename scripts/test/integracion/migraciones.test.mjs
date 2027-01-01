// Actualizada por la 038b (spec 038-cupo-por-hora, criterio 16; D-43 punto 9, aprobada por Bryan el 22/12/2026): se suma la tabla `cupos_por_hora`. No se quitó ni se cambió nada más.
// Actualizada por la 039b (spec 039-cobro, criterio 15, aprobada por Bryan): suma `cobros`. No se quitó ni se cambió nada más.
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  borrarBases,
  ejecutarScript,
  nombresTemporales,
  servidorDePruebas,
  tablasDePublic,
  urlAppDePruebas,
  urlDe,
} from './ayuda.mjs';
import { urlAppAlineada } from './ayuda-ronda9.mjs';

const servidor = servidorDePruebas();

// Tablas de `public` después de aplicar todas las migraciones (la 000 no creaba ninguna; la 001 crea cinco, la 002, `usuarios`, la 004,
// `planes` y `clases` y la 005, siete: `alumnos`, `apoderados`, `fichas_medicas`, `consentimientos`, `solicitudes_inscripcion`,
// `matriculas` y `matricula_clases`, que la 038a reemplaza por `matricula_horarios`) y la 006, tres: `cajas`, `movimientos_caja` y `cierres_caja`. Cada historia con tablas nuevas agrega
// las suyas aquí. Actualizada por la 007 (spec 007-pagos, criterio 1): suma `pagos`.
// Actualizada por la 009 (spec 009-asistencia, criterio 1): suma `asistencias`. No se quitó ni se cambió nada más.
// Actualizada por la 009b (spec 009-asistencia, criterio 22): suma `inasistencias`. No se quitó ni se cambió nada más.
// Actualizada por la 013 (spec 013-evaluaciones-nivel, criterios 1 y 2 y A2, aprobado por Bryan el 29/11/2026): suma `evaluaciones` y `solicitudes_cambio_nivel`. No se quitó ni se cambió nada más.
// Actualizada por la 014 (spec 014-multimedia, criterios 1 y 2 y A2, aprobado por Bryan el 30/11/2026): suma `multimedia`. No se quitó ni se cambió nada más.
// Actualizada por la 015 (spec 015-codigos-descuento, criterios 1 y 2 y A1, aprobado por Bryan el 30/11/2026): suma `descuentos`. No se quitó ni se cambió nada más.
// Actualizada por la 039a (spec 039-cobro, criterios 6 y 7; D-43 puntos 10, 11 y 13, aprobada por Bryan el 23/12/2026): sale la tabla `descuentos`.
// Actualizada por la 016 (spec 016-clases-particulares, criterio 1 y A1, aprobado por Bryan el 30/11/2026): suma `clases_particulares`. No se quitó ni se cambió nada más.
// Actualizada por la 017a (spec 017-dias-cierre-recuperacion, criterio 1 y A1, aprobado por Bryan el 04/12/2026): suma `cierres`. `recuperaciones_cierre` entra con la 017b, que crea esa tabla. No se quitó ni se cambió nada más.
// Actualizada por la 017b (spec 017-dias-cierre-recuperacion, criterio 23 y A1, aprobado por Bryan el 04/12/2026): suma `recuperaciones_cierre`. No se quitó ni se cambió nada más.
// Actualizada por la 018a (spec 018-clases-recuperables, criterio 1 y A1, aprobado por Bryan el 05/12/2026): suma `clases_recuperables`. `recuperaciones_agendadas` entra con la 018b. No se quitó ni se cambió nada más.
// Actualizada por la 018b (spec 018-clases-recuperables, criterio 19 y A1 segunda parte, aprobado por Bryan el 05/12/2026): suma `recuperaciones_agendadas`. No se quitó ni se cambió nada más.
// Actualizada por la 019 (spec 019-pagos-entrenadores, criterio 2; A1 (019), aprobado por Bryan el 07/12/2026): suma `pagos_entrenadores`. No se quitó ni se cambió nada más.
// Actualizada por la 022a (spec 022-logo-academia, criterios 1 y 2; A1 (022a), aprobado por Bryan el 17/12/2026): suma `logos_academia`. No se quitó ni se cambió nada más.
// Actualizada por la 031b (spec 031-inscripcion-anticipada, criterio 14; A1 (031b), aprobado por Bryan el 20/12/2026): suma `aperturas_inscripcion`. No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 039c (spec 039-cobro, criterio 41; D-43 punto 6, aprobada por Bryan el 23/12/2026): la migración borra `aperturas_inscripcion`. No cambia nada más.
// Actualizada por el lote 037b (specs/037-ajustes-inscripcion-y-panel, cambio 6, criterio 6.1; D-43 punto 12 y «Pruebas protegidas que cambian», aprobado por Bryan el 22/12/2026): suma `qrs_yape_academia`. No se quitó ni se cambió nada más.
// Actualizada por la 038a (spec 038-cupo-por-hora, criterios 1 y 2; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): `matricula_horarios` reemplaza a `matricula_clases` y se suma la vista `horarios_con_clase` (`information_schema.tables` también la lista). No se quitó ni se cambió nada más.
// Actualizada por la 042 (edición de los datos del alumno, spec 042-edicion-datos-alumno, criterio 2; D-43 punto 14): suma `cambios_datos_alumno`. No se quitó ni se cambió nada más.
// Actualizada por la 041a (spec 041-entrenador-aprobaciones, criterios 10 y 11; D-43, P6 y P7, aprobada por Bryan el 22/12/2026): suma `propuestas_evaluacion` y `comentarios_alumno`. No se quitó ni se cambió nada más.
// Actualizada por la 043a (spec 043-pagos-pendientes, criterio 13 y «Pruebas protegidas existentes que cambian», aprobada por Bryan el 26/12/2026): suma `bloqueos_cuenta`. No se quitó ni se cambió nada más.
// Actualizada por la 043b (spec 043-pagos-pendientes, criterio 22 y «Pruebas protegidas existentes que cambian», aprobada por Bryan el 26/12/2026): suma `permisos_sin_pago` y `asistencias_sin_pago`. No se quitó ni se cambió nada más.
// Actualizada por la 048a (spec 048-apariencia-academia, criterios 7, 9 y 20; D-48): suma `apariencias_academia`. No se quitó ni se cambió nada más.
// Actualizada por la 048b (spec 048-apariencia-academia, criterios 21 y 28; D-48): suma `fondos_academia`. No se quitó ni se cambió nada más.
// Actualizada por la 049 (spec 049-limite-alumnos, criterio 5 d; D-47): suma `limites_alumnos`. No se quitó ni se cambió nada más.
const TABLAS_DESPUES_DE_MIGRAR = [
  '_prisma_migrations',
  'academias',
  'alumnos',
  'apoderados',
  'asistencias',
  'auditoria',
  'auditoria_plataforma',
  'cajas',
  'cambios_datos_alumno',
  'cierres',
  'cierres_caja',
  'clases',
  'clases_particulares',
  'clases_recuperables',
  // Historia 039b, criterio 15.
  'cobros',
  'configuraciones',
  'consentimientos',
  'cupos_por_hora',
  'evaluaciones',
  'fichas_medicas',
  'inasistencias',
  'logos_academia',
  'horarios_con_clase',
  'matricula_horarios',
  'matriculas',
  'movimientos_caja',
  'multimedia',
  'pagos',
  'pagos_entrenadores',
  'planes',
  'qrs_yape_academia',
  'recuperaciones_agendadas',
  'recuperaciones_cierre',
  'solicitudes_cambio_nivel',
  'solicitudes_inscripcion',
  'superadmins',
  'usuarios',
  // Historia 041a, criterios 10 y 11.
  'comentarios_alumno',
  'propuestas_evaluacion',
  // Historia 043a, criterio 13.
  'bloqueos_cuenta',
  // Historia 043b, criterio 22.
  'permisos_sin_pago',
  'asistencias_sin_pago',
  // Historia 035a, criterio 1.
  'qr_entrenadores',
  'asistencias_entrenador',
  'faltas_entrenador',
  // Historia 047a, criterio 1.
  'fotos_entrenadores',
  // Historia 048a, criterio 9.
  'apariencias_academia',
  // Historia 048b, criterio 21.
  'fondos_academia',
  // Historia 049, criterio 5 d.
  'limites_alumnos',
].sort();
const creadas = [];
const almacenes = [];

/** Un almacén propio para la semilla: las pruebas no escriben en el de desarrollo (spec 005, criterio 63). */
function almacenTemporal() {
  const carpeta = mkdtempSync(path.join(os.tmpdir(), 'aqua-almacen-'));
  almacenes.push(carpeta);
  return carpeta;
}

function prepararEntorno() {
  const nombres = nombresTemporales();
  creadas.push(nombres.desarrollo, nombres.pruebas);
  const desarrollo = urlDe(servidor, nombres.desarrollo);
  return {
    nombres,
    variables: {
      DATABASE_URL: desarrollo,
      DATABASE_URL_PRUEBAS: urlDe(servidor, nombres.pruebas),
      // Criterio 148 (ataque ronda 9): la URL de la app lleva el mismo servidor, puerto y base que DATABASE_URL del caso.
      DATABASE_URL_APP: urlAppAlineada(urlAppDePruebas(), desarrollo),
    },
  };
}

afterEach(async () => {
  for (const carpeta of almacenes.splice(0)) rmSync(carpeta, { recursive: true, force: true });
  await borrarBases(servidor, creadas.splice(0));
});

describe('db:migrar y db:migrar:pruebas (scripts/prisma.mjs)', () => {
  it('aplica las migraciones, informa que no hay pendientes al repetir y crea solo las tablas de las historias 001, 002, 004, 005 y 006', async () => {
    const { nombres, variables } = prepararEntorno();
    expect(ejecutarScript(['crear-bases.mjs'], variables).estado).toBe(0);

    const primera = ejecutarScript(['prisma.mjs', 'migrate', 'deploy'], variables);
    expect(primera.estado).toBe(0);
    expect(primera.salida).toMatch(/inicial/);
    expect(primera.salida).toMatch(/successfully applied/);

    const segunda = ejecutarScript(['prisma.mjs', 'migrate', 'deploy'], variables);
    expect(segunda.estado).toBe(0);
    expect(segunda.salida).toMatch(/No pending migrations to apply/);

    expect(await tablasDePublic(servidor, nombres.desarrollo)).toEqual(TABLAS_DESPUES_DE_MIGRAR);
  });

  it('con --pruebas migra la base de pruebas y deja la de desarrollo intacta', async () => {
    const { nombres, variables } = prepararEntorno();
    expect(ejecutarScript(['crear-bases.mjs'], variables).estado).toBe(0);

    const resultado = ejecutarScript(['prisma.mjs', '--pruebas', 'migrate', 'deploy'], variables);

    expect(resultado.estado).toBe(0);
    expect(await tablasDePublic(servidor, nombres.pruebas)).toEqual(TABLAS_DESPUES_DE_MIGRAR);
    expect(await tablasDePublic(servidor, nombres.desarrollo)).toEqual([]);
  });

  it.each([
    ['es igual a DATABASE_URL', (v) => ({ DATABASE_URL_PRUEBAS: v.DATABASE_URL })],
    ['no termina en _pruebas', (v) => ({ DATABASE_URL_PRUEBAS: `${v.DATABASE_URL_PRUEBAS}_x` })],
    ['falta', () => ({ DATABASE_URL_PRUEBAS: '' })],
  ])('con --pruebas se niega a actuar si DATABASE_URL_PRUEBAS %s', (_motivo, cambiar) => {
    const { variables } = prepararEntorno();
    const resultado = ejecutarScript(['prisma.mjs', '--pruebas', 'migrate', 'deploy'], {
      ...variables,
      ...cambiar(variables),
    });
    expect(resultado.estado).toBe(1);
    expect(resultado.salida).toMatch(/DATABASE_URL_PRUEBAS/);
  });

  it('sin comando de Prisma, explica cómo usarlo', () => {
    const { variables } = prepararEntorno();
    const resultado = ejecutarScript(['prisma.mjs'], variables);
    expect(resultado.estado).toBe(1);
    expect(resultado.salida).toMatch(/Indica el comando de Prisma/);
  });
});

describe('db:preparar (scripts/preparar-bases.mjs)', () => {
  it('crea las bases, migra desarrollo y pruebas, y ejecuta la semilla, en ese orden', async () => {
    const { nombres, variables: basicas } = prepararEntorno();
    const variables = { ...basicas, ALMACEN_DIRECTORIO: almacenTemporal() };

    const resultado = ejecutarScript(['preparar-bases.mjs'], variables);

    expect(resultado.estado).toBe(0);
    const posicion = (texto) => resultado.salida.indexOf(texto);
    const marcas = [
      '== Creando las bases de datos ==',
      '== Migrando la base de desarrollo ==',
      '== Migrando la base de pruebas ==',
      '== Ejecutando la semilla ==',
      'Academia de ejemplo creada: delfines',
      'Academia de ejemplo creada: tiburones',
      'Bases de datos listas.',
    ];
    for (const marca of marcas) expect(posicion(marca), marca).toBeGreaterThanOrEqual(0);
    const posiciones = marcas.map(posicion);
    expect([...posiciones].sort((a, b) => a - b)).toEqual(posiciones);

    expect(await tablasDePublic(servidor, nombres.desarrollo)).toEqual(TABLAS_DESPUES_DE_MIGRAR);
    expect(await tablasDePublic(servidor, nombres.pruebas)).toEqual(TABLAS_DESPUES_DE_MIGRAR);

    // Repetirlo es seguro.
    const repetido = ejecutarScript(['preparar-bases.mjs'], variables);
    expect(repetido.estado).toBe(0);
    expect(repetido.salida).toMatch(/No pending migrations to apply/);
    // La semilla de la historia 001 solo agrega lo que falta: repetirla no duplica las academias de ejemplo.
    expect(repetido.salida).toContain('La academia de ejemplo ya existía: delfines');
    expect(repetido.salida).not.toContain('Academia de ejemplo creada');
  });

  it('se detiene en el primer paso que falla e indica cómo reintentar', () => {
    const desarrollo = 'postgresql://u:p@127.0.0.1:1/aqua_tmp_x';
    const resultado = ejecutarScript(['preparar-bases.mjs'], {
      DATABASE_URL: desarrollo,
      DATABASE_URL_PRUEBAS: 'postgresql://u:p@127.0.0.1:1/aqua_tmp_x_pruebas',
      // Criterio 148 (ataque ronda 9): sin esta variable, la del .env (otro puerto y otra base) haria fallar el paso por la diferencia y
      // no por la conexion que prueba el caso.
      DATABASE_URL_APP: urlAppAlineada(urlAppDePruebas(), desarrollo),
    });
    expect(resultado.estado).not.toBe(0);
    expect(resultado.salida).toContain('Falló el paso: Creando las bases de datos');
    expect(resultado.salida).toContain('npm run db:preparar');
    expect(resultado.salida).not.toContain('== Migrando');
  });
});
