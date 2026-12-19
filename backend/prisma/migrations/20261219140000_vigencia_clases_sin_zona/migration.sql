-- Historia 031a · Ataque ronda 1, F4 (criterio 1). `clases_vigencia_por_mes` calculaba el último día del mes con `date_trunc('month', vigencia_fin)` sobre un `date`, que PostgreSQL convierte en
-- `timestamptz` y depende de la zona de la sesión (una fecha histórica podía cambiar de día). Se vuelve a crear con `vigencia_fin::timestamp`, que no usa zona. La migración
-- `20261219130000_vigencia_clases` ya está aplicada y no se edita. Reversible a mano: volver a crear el CHECK con `date_trunc('month', "vigencia_fin")`.

ALTER TABLE "clases" DROP CONSTRAINT "clases_vigencia_por_mes";

ALTER TABLE "clases" ADD CONSTRAINT "clases_vigencia_por_mes" CHECK (
  ("vigencia_inicio" IS NULL OR extract(day FROM "vigencia_inicio") = 1)
  AND ("vigencia_fin" IS NULL OR "vigencia_fin" = ((date_trunc('month', "vigencia_fin"::timestamp) + interval '1 month - 1 day')::date))
  AND ("vigencia_inicio" IS NULL OR "vigencia_fin" IS NULL OR "vigencia_inicio" <= "vigencia_fin")
);
