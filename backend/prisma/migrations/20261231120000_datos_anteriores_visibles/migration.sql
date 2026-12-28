-- Historia 036b · Datos anteriores de un alumno (Ley 29733, RNF-05, D-43 punto 14; criterio 22):
--   - dos columnas que calcula la base con los valores anteriores y nuevos SIN los datos de salud, y el `SELECT` de solo esas dos para el rol de la API
--     (`valores_antes` y `valores_despues` siguen cerradas: 42501);
--   - un CHECK: los valores solo pueden tener los 21 campos conocidos. Quien agregue un campo tiene que cambiar esta lista y decidir si es de salud.
-- No cambia ni borra ninguna fila (la tabla se reescribe para calcular las columnas, sin disparar el disparador que la hace inalterable): las ediciones ya
-- guardadas quedan con sus columnas. Prisma no conoce las expresiones: van a mano aquí.
--
-- La lista de abajo quita los de salud por su nombre, así que un campo que no se conoce podría llevar salud: del lado (antes o después) que lo tenga no
-- se entrega nada (`{}`). El código nunca guardó otro campo que estos 21.

ALTER TABLE "cambios_datos_alumno"
  ADD COLUMN "valores_antes_visibles" jsonb GENERATED ALWAYS AS (
    CASE WHEN jsonb_typeof("valores_antes") = 'object' THEN
      CASE WHEN "valores_antes" - ARRAY[
          'alumno.dni', 'alumno.nombres', 'alumno.apellidos', 'alumno.fechaNacimiento', 'alumno.telefono', 'alumno.correo', 'alumno.direccion',
          'alumno.gradoColegio', 'fichaMedica.tipoSangre', 'fichaMedica.enfermedades', 'fichaMedica.alergias', 'fichaMedica.medicamentos',
          'fichaMedica.seguro', 'fichaMedica.contactoEmergencia.nombre', 'fichaMedica.contactoEmergencia.telefono', 'apoderado.nombres',
          'apoderado.apellidos', 'apoderado.dni', 'apoderado.telefono', 'apoderado.parentesco', 'apoderado.correo'
        ]::text[] = '{}'::jsonb
      THEN "valores_antes" - ARRAY[
          'fichaMedica.tipoSangre', 'fichaMedica.enfermedades', 'fichaMedica.alergias', 'fichaMedica.medicamentos', 'fichaMedica.seguro'
        ]::text[]
      ELSE '{}'::jsonb END
    END
  ) STORED,
  ADD COLUMN "valores_despues_visibles" jsonb GENERATED ALWAYS AS (
    CASE WHEN jsonb_typeof("valores_despues") = 'object' THEN
      CASE WHEN "valores_despues" - ARRAY[
          'alumno.dni', 'alumno.nombres', 'alumno.apellidos', 'alumno.fechaNacimiento', 'alumno.telefono', 'alumno.correo', 'alumno.direccion',
          'alumno.gradoColegio', 'fichaMedica.tipoSangre', 'fichaMedica.enfermedades', 'fichaMedica.alergias', 'fichaMedica.medicamentos',
          'fichaMedica.seguro', 'fichaMedica.contactoEmergencia.nombre', 'fichaMedica.contactoEmergencia.telefono', 'apoderado.nombres',
          'apoderado.apellidos', 'apoderado.dni', 'apoderado.telefono', 'apoderado.parentesco', 'apoderado.correo'
        ]::text[] = '{}'::jsonb
      THEN "valores_despues" - ARRAY[
          'fichaMedica.tipoSangre', 'fichaMedica.enfermedades', 'fichaMedica.alergias', 'fichaMedica.medicamentos', 'fichaMedica.seguro'
        ]::text[]
      ELSE '{}'::jsonb END
    END
  ) STORED;

-- Los valores que no son un objeto los rechazan los CHECK de la 042 (aquí pasan, para no quitarles su 23514).
ALTER TABLE "cambios_datos_alumno" ADD CONSTRAINT "cambios_datos_alumno_campos_conocidos" CHECK (
  CASE WHEN jsonb_typeof("valores_antes") = 'object' THEN
    "valores_antes" - ARRAY[
      'alumno.dni', 'alumno.nombres', 'alumno.apellidos', 'alumno.fechaNacimiento', 'alumno.telefono', 'alumno.correo', 'alumno.direccion',
      'alumno.gradoColegio', 'fichaMedica.tipoSangre', 'fichaMedica.enfermedades', 'fichaMedica.alergias', 'fichaMedica.medicamentos',
      'fichaMedica.seguro', 'fichaMedica.contactoEmergencia.nombre', 'fichaMedica.contactoEmergencia.telefono', 'apoderado.nombres',
      'apoderado.apellidos', 'apoderado.dni', 'apoderado.telefono', 'apoderado.parentesco', 'apoderado.correo'
    ]::text[] = '{}'::jsonb
  ELSE true END
  AND CASE WHEN jsonb_typeof("valores_despues") = 'object' THEN
    "valores_despues" - ARRAY[
      'alumno.dni', 'alumno.nombres', 'alumno.apellidos', 'alumno.fechaNacimiento', 'alumno.telefono', 'alumno.correo', 'alumno.direccion',
      'alumno.gradoColegio', 'fichaMedica.tipoSangre', 'fichaMedica.enfermedades', 'fichaMedica.alergias', 'fichaMedica.medicamentos',
      'fichaMedica.seguro', 'fichaMedica.contactoEmergencia.nombre', 'fichaMedica.contactoEmergencia.telefono', 'apoderado.nombres',
      'apoderado.apellidos', 'apoderado.dni', 'apoderado.telefono', 'apoderado.parentesco', 'apoderado.correo'
    ]::text[] = '{}'::jsonb
  ELSE true END
) NOT VALID;

-- Se valida también lo ya guardado. Si alguna base tuviera una edición con un campo desconocido (el código nunca escribió uno; solo a mano), la migración no
-- falla: el CHECK queda sin validar, rige para lo nuevo y del lado que lo tiene no se entrega nada.
DO $$
BEGIN
  ALTER TABLE "cambios_datos_alumno" VALIDATE CONSTRAINT "cambios_datos_alumno_campos_conocidos";
EXCEPTION WHEN check_violation THEN
  RAISE WARNING 'Hay ediciones de datos con campos desconocidos: el CHECK queda sin validar y el lado que los tiene no se entrega';
END
$$;

GRANT SELECT ("valores_antes_visibles", "valores_despues_visibles") ON "cambios_datos_alumno" TO "aquagestion_app";
