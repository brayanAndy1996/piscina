// spec: 002-autenticacion-roles (pruebas protegidas)
// Actualizada por la 047a (spec 047-carnets, criterio 2 y «Pruebas protegidas existentes que cambian»; D-44 punto 2 y D-45 punto 11, aprobada por Bryan el 30/12/2026): la matriz suma la fila `MI_CARNET_DE_ENTRENADOR` (solo `ENTRENADOR: 'PROPIO'`), de 30 a 31 filas; `VER_CARNET` no cambia y el entrenador sigue sin ella. No se quitó ni se cambió nada más.
// Actualizada por la 036a (spec 036-auditoria-avanzada, criterio 3 y «Pruebas protegidas existentes que cambian»; D-42 punto 6, aprobada por Bryan el 27/12/2026): la matriz suma `VER_AUDITORIA` (solo `ADMIN: 'TODO'`), de 29 a 30 filas. No se quitó ni se cambió nada más.
// Actualizada por la 039a (spec 039-cobro, criterio 8; D-43 punto 13, aprobada por Bryan el 23/12/2026): sale `CREAR_CODIGOS_DESCUENTO`, entra `EXCEPCIONES_ADMINISTRADOR` (solo ADMIN) y la secretaria suma `AJUSTAR_MONTO_COBRO`; la matriz sigue con 29 filas.
// Actualizada por la 030 (spec 030-caja-por-turnos, criterio 7 y «Pruebas protegidas existentes que cambian»; D-39): `REABRIR_CAJA` se reemplaza por `AJUSTAR_CAJA` con `ADMIN: 'TODO'` (la reapertura se eliminó); la matriz sigue con 28 filas. No se cambió nada más.
// Actualizada por la 041b (spec 041-entrenador-aprobaciones, criterio 37; D-43 y P-4): `VER_MULTIMEDIA` suma `SECRETARIA: 'TODO'` y el entrenador pasa a `APROBADAS_Y_SUYAS`; `SUBIR_MULTIMEDIA` del entrenador pasa a `CON_APROBACION`; `SUS_ALUMNOS` y `LOS_QUE_SUBE` salen de `ALCANCES`. La matriz sigue con 29 filas.
// Actualizada por la 045b (spec 045-clases-extra, criterio 25 y «Pruebas protegidas existentes que cambian»; D-43 punto 15, aprobada por Bryan el 26/12/2026): `HABILITAR_CLASES_RECUPERABLES` suma `SECRETARIA: 'TODO'` (pasar clases al mes siguiente); la matriz sigue con 29 filas.
import { describe, expect, it } from 'vitest';

// Criterio 26: `MATRIZ_PERMISOS` tiene exactamente las filas, roles y alcances de la tabla "Matriz de permisos" del contrato de la
// 002 (las 21 filas de la sección 2.1 de los requerimientos más `GESTIONAR_USUARIOS` y `RESTABLECER_CLAVE`), y `puede(rol, permiso)`
// dice si el rol tiene la celda (una celda vacía es "no"). La tabla esperada está escrita aquí a mano, fila por fila, de forma
// independiente de la implementación.
//
// Actualizada por la 003 (spec 003-configuracion-academia, DT-1 y criterio 5): suma la fila `CONFIGURAR_ACADEMIA` con `ADMIN: 'TODO'` y
// Actualizada por la 041a (spec 041-entrenador-aprobaciones, criterio 1; D-43, punto 16): el entrenador pasa a `DATOS_LIMITADOS` en `VER_FICHA_ALUMNO` y a `CON_APROBACION` en `EDITAR_RENDIMIENTO`, y suma la fila `APROBAR_PROPUESTAS` con `ADMIN` y `SECRETARIA` (de 28 a 29 filas)).
// nada más (de 23 a 24 filas). No se quitó ni se cambió nada de lo que la 002 comprobaba.
//
// Actualizada por la 006 (spec 006-caja, DT-1 y criterio 7): suma la fila `REABRIR_CAJA` con `ADMIN: 'TODO'` y nada más (de 24 a 25 filas):
// solo el administrador reabre un cierre de caja. No se quitó ni se cambió nada de lo anterior.
//
// Actualizada por la 007 (spec 007-pagos, DT-12 y criterio 8): suma la fila `AJUSTAR_MONTO_COBRO` con `ADMIN: 'TODO'` y nada más (de 25 a
// 26 filas): solo el administrador ajusta el monto de un cobro (RN-25); la secretaria no. No se quitó ni se cambió nada de lo anterior.
//
// Actualizada por la 018a (spec 018-clases-recuperables, criterio 2 y A2, aprobado por Bryan el 05/12/2026): suma las filas `HABILITAR_CLASES_RECUPERABLES` con `ADMIN: 'TODO'` y `AGENDAR_RECUPERACION` con `ADMIN: 'TODO'` y `SECRETARIA: 'TODO'` (de 26 a 28 filas):
// solo el administrador habilita clases recuperables (HU-35) y el administrador y la secretaria agendan la recuperación (HU-36); el entrenador y el alumno no. No se quitó ni se cambió nada de lo anterior.

type Rol = 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR' | 'ALUMNO';
type Alcance =
  'TODO' | 'SUS_CLASES' | 'PROPIO' | 'SU_CAJA' | 'ALUMNOS' | 'DATOS_LIMITADOS' | 'CON_APROBACION' | 'APROBADAS_Y_SUYAS';
type Fila = Partial<Record<Rol, Alcance>>;

interface ModuloPermisos {
  ROLES_USUARIO: readonly string[];
  ALCANCES: readonly string[];
  PERMISOS: readonly string[];
  MATRIZ_PERMISOS: Record<string, Fila | undefined>;
  puede: (rol: string, permiso: string) => boolean;
}

/** Carga `permisos.ts` con una importación dinámica: antes de implementarlo, la prueba falla con un mensaje claro. */
async function cargar(): Promise<ModuloPermisos> {
  const ruta = new URL('./permisos.ts', import.meta.url).href;
  let modulo: Partial<ModuloPermisos>;
  try {
    modulo = (await import(/* @vite-ignore */ ruta)) as Partial<ModuloPermisos>;
  } catch (error) {
    const motivo = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Falta la funcionalidad de la 002: no se pudo cargar packages/contratos/src/permisos.ts (${motivo}).`,
      {
        cause: error,
      },
    );
  }
  for (const nombre of ['ROLES_USUARIO', 'ALCANCES', 'PERMISOS', 'MATRIZ_PERMISOS', 'puede'] as const) {
    if (modulo[nombre] === undefined) {
      throw new Error(`Falta la funcionalidad de la 002: permisos.ts no exporta ${nombre}.`);
    }
  }
  return modulo as ModuloPermisos;
}

const ROLES: readonly Rol[] = ['ADMIN', 'SECRETARIA', 'ENTRENADOR', 'ALUMNO'];

const MATRIZ_ESPERADA: Readonly<Record<string, Fila>> = {
  CONFIGURAR_PLANES_HORARIOS_AFORO: { ADMIN: 'TODO' },
  AUTORIZAR_CLASES_PARTICULARES: { ADMIN: 'TODO' },
  COBRAR_CLASE_PARTICULAR: { ADMIN: 'TODO', SECRETARIA: 'TODO' },
  REGISTRAR_INSCRIPCION_Y_COBRO: { ADMIN: 'TODO', SECRETARIA: 'TODO' },
  VERIFICAR_PAGOS: { ADMIN: 'TODO', SECRETARIA: 'TODO' },
  ABRIR_CERRAR_CAJA: { ADMIN: 'TODO', SECRETARIA: 'TODO' },
  REGISTRAR_ASISTENCIA: { ADMIN: 'TODO', SECRETARIA: 'TODO' },
  MODIFICAR_HORARIO_ALUMNO: { ADMIN: 'TODO', SECRETARIA: 'TODO' },
  VER_FICHA_ALUMNO: { ADMIN: 'TODO', SECRETARIA: 'TODO', ENTRENADOR: 'DATOS_LIMITADOS' },
  EDITAR_RENDIMIENTO: { ENTRENADOR: 'CON_APROBACION' },
  SUBIR_MULTIMEDIA: { ADMIN: 'TODO', ENTRENADOR: 'CON_APROBACION' },
  VER_REPORTES_FINANCIEROS: { ADMIN: 'TODO', SECRETARIA: 'SU_CAJA' },
  VER_REPORTES_ASISTENCIA: { ADMIN: 'TODO', SECRETARIA: 'TODO', ENTRENADOR: 'SUS_CLASES', ALUMNO: 'PROPIO' },
  VER_CARNET: { ADMIN: 'TODO', SECRETARIA: 'TODO', ALUMNO: 'PROPIO' },
  AUTORIZAR_ASISTENCIA_OTRO_HORARIO: { ADMIN: 'TODO', SECRETARIA: 'TODO' },
  REGISTRAR_PAGOS_ENTRENADORES: { ADMIN: 'TODO' },
  VER_PAGOS_RECIBIDOS: { ENTRENADOR: 'PROPIO' },
  REGISTRAR_DIAS_CIERRE: { ADMIN: 'TODO' },
  EMITIR_CERTIFICADOS: { ADMIN: 'TODO' },
  VER_MULTIMEDIA: { ADMIN: 'TODO', SECRETARIA: 'TODO', ENTRENADOR: 'APROBADAS_Y_SUYAS', ALUMNO: 'PROPIO' },
  GESTIONAR_USUARIOS: { ADMIN: 'TODO' },
  RESTABLECER_CLAVE: { ADMIN: 'TODO', SECRETARIA: 'ALUMNOS' },
  CONFIGURAR_ACADEMIA: { ADMIN: 'TODO' },
  AJUSTAR_CAJA: { ADMIN: 'TODO' },
  AJUSTAR_MONTO_COBRO: { ADMIN: 'TODO', SECRETARIA: 'TODO' },
  EXCEPCIONES_ADMINISTRADOR: { ADMIN: 'TODO' },
  HABILITAR_CLASES_RECUPERABLES: { ADMIN: 'TODO', SECRETARIA: 'TODO' },
  AGENDAR_RECUPERACION: { ADMIN: 'TODO', SECRETARIA: 'TODO' },
  APROBAR_PROPUESTAS: { ADMIN: 'TODO', SECRETARIA: 'TODO' },
  VER_AUDITORIA: { ADMIN: 'TODO' },
  MI_CARNET_DE_ENTRENADOR: { ENTRENADOR: 'PROPIO' },
};

const PERMISOS_ESPERADOS = Object.keys(MATRIZ_ESPERADA).sort();

/** Una fila sin las celdas `undefined`, para compararla de forma estricta. */
function sinVacias(fila: Fila | undefined): Fila {
  return Object.fromEntries(Object.entries(fila ?? {}).filter(([, valor]) => valor !== undefined));
}

describe('criterio 26: matriz de permisos', () => {
  it('criterio 26: la tabla esperada tiene las 31 filas del contrato (21 de la sección 2.1, las 2 de la 002, CONFIGURAR_ACADEMIA de la 003, AJUSTAR_CAJA de la 030 (que reemplaza a REABRIR_CAJA de la 006), AJUSTAR_MONTO_COBRO de la 007, EXCEPCIONES_ADMINISTRADOR de la 039 en el lugar de CREAR_CODIGOS_DESCUENTO, y HABILITAR_CLASES_RECUPERABLES y AGENDAR_RECUPERACION de la 018 APROBAR_PROPUESTAS de la 041 VER_AUDITORIA de la 036 y MI_CARNET_DE_ENTRENADOR de la 047)', () => {
    expect(PERMISOS_ESPERADOS).toHaveLength(31);
  });

  it('criterio 26: ROLES_USUARIO son exactamente ADMIN, SECRETARIA, ENTRENADOR y ALUMNO', async () => {
    const { ROLES_USUARIO } = await cargar();

    expect([...ROLES_USUARIO].sort()).toEqual([...ROLES].sort());
  });

  it('criterio 26: ALCANCES son exactamente TODO, SUS_CLASES, PROPIO, SU_CAJA, ALUMNOS, DATOS_LIMITADOS, CON_APROBACION y APROBADAS_Y_SUYAS', async () => {
    const { ALCANCES } = await cargar();

    expect([...ALCANCES].sort()).toEqual(
      [
        'TODO',
        'SUS_CLASES',
        'PROPIO',
        'SU_CAJA',
        'ALUMNOS',
        'DATOS_LIMITADOS',
        'CON_APROBACION',
        'APROBADAS_Y_SUYAS',
      ].sort(),
    );
  });

  it('criterio 26: PERMISOS y las claves de MATRIZ_PERMISOS son exactamente los 31 permisos del contrato, sin repetir', async () => {
    const { PERMISOS, MATRIZ_PERMISOS } = await cargar();

    expect([...PERMISOS].sort()).toEqual(PERMISOS_ESPERADOS);
    expect(new Set(PERMISOS).size).toBe(PERMISOS.length);
    expect(Object.keys(MATRIZ_PERMISOS).sort()).toEqual(PERMISOS_ESPERADOS);
  });

  it.each(Object.entries(MATRIZ_ESPERADA))(
    'criterio 26: la fila %s tiene exactamente los roles y alcances del contrato',
    async (permiso, esperada) => {
      const { MATRIZ_PERMISOS } = await cargar();

      expect(sinVacias(MATRIZ_PERMISOS[permiso])).toStrictEqual(esperada);
    },
  );

  it('criterio 26: los alcances de la matriz son todos alcances declarados y los roles de la matriz son todos roles declarados', async () => {
    const { MATRIZ_PERMISOS, ALCANCES, ROLES_USUARIO } = await cargar();

    for (const [permiso, fila] of Object.entries(MATRIZ_PERMISOS)) {
      for (const [rol, alcance] of Object.entries(sinVacias(fila))) {
        expect(ROLES_USUARIO, `rol ${rol} de ${permiso}`).toContain(rol);
        expect(ALCANCES, `alcance ${alcance} de ${permiso}`).toContain(alcance);
      }
    }
  });

  describe.each(Object.entries(MATRIZ_ESPERADA))('puede(rol, %s)', (permiso, esperada) => {
    it.each(ROLES.map((rol) => [rol]))(
      'criterio 26: puede(%s) es verdadero solo si la celda no está vacía',
      async (rol) => {
        const { puede } = await cargar();

        expect(puede(rol, permiso)).toBe(esperada[rol] !== undefined);
      },
    );
  });

  it('criterio 26: solo el administrador gestiona usuarios; el administrador y la secretaria restablecen contraseñas; el entrenador y el alumno ninguna', async () => {
    const { puede } = await cargar();

    expect(ROLES.filter((rol) => puede(rol, 'GESTIONAR_USUARIOS'))).toEqual(['ADMIN']);
    expect(ROLES.filter((rol) => puede(rol, 'RESTABLECER_CLAVE'))).toEqual(['ADMIN', 'SECRETARIA']);
  });

  it('003, criterio 5: solo el administrador configura la academia; la secretaria, el entrenador y el alumno no', async () => {
    const { MATRIZ_PERMISOS, puede } = await cargar();

    expect(ROLES.filter((rol) => puede(rol, 'CONFIGURAR_ACADEMIA'))).toEqual(['ADMIN']);
    expect(sinVacias(MATRIZ_PERMISOS['CONFIGURAR_ACADEMIA'])).toStrictEqual({ ADMIN: 'TODO' });
  });

  it('030, criterio 7: solo el administrador registra un ajuste de caja (AJUSTAR_CAJA, que reemplaza a REABRIR_CAJA); la secretaria, el entrenador y el alumno no (D-39, DT-5)', async () => {
    const { MATRIZ_PERMISOS, puede } = await cargar();

    expect(ROLES.filter((rol) => puede(rol, 'AJUSTAR_CAJA'))).toEqual(['ADMIN']);
    expect(sinVacias(MATRIZ_PERMISOS['AJUSTAR_CAJA'])).toStrictEqual({ ADMIN: 'TODO' });
    expect(Object.keys(MATRIZ_PERMISOS)).not.toContain('REABRIR_CAJA');
    expect(ROLES.filter((rol) => puede(rol, 'ABRIR_CERRAR_CAJA'))).toEqual(['ADMIN', 'SECRETARIA']);
  });

  it('039, criterio 8: el administrador y la secretaria ajustan el monto de un cobro; el entrenador y el alumno no (D-43 punto 13)', async () => {
    const { MATRIZ_PERMISOS, puede } = await cargar();

    expect(ROLES.filter((rol) => puede(rol, 'AJUSTAR_MONTO_COBRO'))).toEqual(['ADMIN', 'SECRETARIA']);
    expect(sinVacias(MATRIZ_PERMISOS['AJUSTAR_MONTO_COBRO'])).toStrictEqual({ ADMIN: 'TODO', SECRETARIA: 'TODO' });
    expect(ROLES.filter((rol) => puede(rol, 'REGISTRAR_INSCRIPCION_Y_COBRO'))).toEqual(['ADMIN', 'SECRETARIA']);
    expect(ROLES.filter((rol) => puede(rol, 'VERIFICAR_PAGOS'))).toEqual(['ADMIN', 'SECRETARIA']);
    expect(ROLES.filter((rol) => puede(rol, 'AJUSTAR_CAJA'))).toEqual(['ADMIN']);
  });

  it('039, criterios 7 y 8: EXCEPCIONES_ADMINISTRADOR es solo del administrador (lo pide R13) y ya no existe CREAR_CODIGOS_DESCUENTO', async () => {
    const { PERMISOS, MATRIZ_PERMISOS, puede } = await cargar();

    expect(ROLES.filter((rol) => puede(rol, 'EXCEPCIONES_ADMINISTRADOR'))).toEqual(['ADMIN']);
    expect(sinVacias(MATRIZ_PERMISOS['EXCEPCIONES_ADMINISTRADOR'])).toStrictEqual({ ADMIN: 'TODO' });
    expect(PERMISOS).not.toContain('CREAR_CODIGOS_DESCUENTO');
    expect(Object.keys(MATRIZ_PERMISOS)).not.toContain('CREAR_CODIGOS_DESCUENTO');
    expect(puede('ADMIN', 'CREAR_CODIGOS_DESCUENTO')).toBe(false);
  });

  it('041b, criterio 37: el entrenador sube con aprobación y ve las aprobadas y las suyas; la secretaria ve las fotos pero no sube ni borra; SUS_ALUMNOS y LOS_QUE_SUBE ya no existen', async () => {
    const { ALCANCES, MATRIZ_PERMISOS, puede } = await cargar();

    expect(MATRIZ_PERMISOS['SUBIR_MULTIMEDIA']?.ENTRENADOR).toBe('CON_APROBACION');
    expect(MATRIZ_PERMISOS['VER_MULTIMEDIA']?.ENTRENADOR).toBe('APROBADAS_Y_SUYAS');
    expect(MATRIZ_PERMISOS['VER_MULTIMEDIA']?.SECRETARIA).toBe('TODO');
    expect(ROLES.filter((rol) => puede(rol, 'SUBIR_MULTIMEDIA'))).toEqual(['ADMIN', 'ENTRENADOR']);
    expect(ROLES.filter((rol) => puede(rol, 'VER_MULTIMEDIA'))).toEqual(ROLES);
    expect(puede('SECRETARIA', 'SUBIR_MULTIMEDIA')).toBe(false);
    expect(ALCANCES).not.toContain('SUS_ALUMNOS');
    expect(ALCANCES).not.toContain('LOS_QUE_SUBE');
  });

  it('criterio 26 y 041, criterio 1: el entrenador ve datos limitados, lo que edita espera aprobación y no aprueba, no verifica pagos ni abre la caja (D-43)', async () => {
    const { MATRIZ_PERMISOS, puede } = await cargar();

    expect(MATRIZ_PERMISOS['VER_FICHA_ALUMNO']?.ENTRENADOR).toBe('DATOS_LIMITADOS');
    expect(MATRIZ_PERMISOS['EDITAR_RENDIMIENTO']?.ENTRENADOR).toBe('CON_APROBACION');
    expect(ROLES.filter((rol) => puede(rol, 'APROBAR_PROPUESTAS'))).toEqual(['ADMIN', 'SECRETARIA']);
    expect(puede('ENTRENADOR', 'REGISTRAR_ASISTENCIA')).toBe(false);
    expect(puede('ENTRENADOR', 'VER_CARNET')).toBe(false);
    expect(puede('ENTRENADOR', 'VERIFICAR_PAGOS')).toBe(false);
    expect(puede('ENTRENADOR', 'ABRIR_CERRAR_CAJA')).toBe(false);
    expect(puede('ALUMNO', 'VERIFICAR_PAGOS')).toBe(false);
  });
});
