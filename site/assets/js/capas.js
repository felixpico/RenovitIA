// Capa base + capa propia.
//
// Con medicos independientes, las tablas de conocimiento (rangos, reglas,
// patrones, catalogos) traen DOS renglones por concepto: el de la clinica
// (physician_id null, de solo lectura) y la copia privada de cada medico.
// La base de datos resuelve eso del lado del servidor; el frontend tiene que
// hacer lo mismo, porque lee las tablas directo.
//
// Si se pintan las dos capas, el mismo concepto sale dos veces y nadie sabe
// cual aplica. Y una copia de OTRO medico no se pinta ni se edita nunca.

export function colapsarCapas(lista, clave, miId) {
  const efectivos = new Map();
  (lista || []).forEach((x) => {
    if (x.physician_id && miId && x.physician_id !== miId) return;
    const k = clave(x);
    const previo = efectivos.get(k);
    if (!previo || (x.physician_id && !previo.physician_id)) efectivos.set(k, x);
  });
  return [...efectivos.values()];
}

// Los catalogos que tienen capa propia. catalog_foods queda fuera a proposito:
// kcal y proteina son hechos, no criterio clinico, y la tabla la consume el
// registro de comidas del paciente.
export const CATALOGOS_EN_CAPAS = new Set([
  'catalog_supplements', 'catalog_peptides', 'catalog_exercises', 'catalog_tips',
]);

export const marcaCapa = (h, x) => (x.physician_id
  ? h('span', { class: 'pill', title: 'Tu propia versión; la base de la clínica no cambió', text: 'Mía' })
  : h('span', { class: 'muted small', title: 'Base de la clínica, igual para todos', text: 'Base' }));
