// "Hoy": lo que le toca al medico, armado con datos que YA estaban en la base.
//
// Nada de esto es informacion nueva. Los seis planes en borrador llevaban hasta
// 67 dias ahi, el laboratorio de Raul posterior a su plan firmado llevaba dos
// semanas, y los pacientes sin estudios llevaban meses. Lo unico que faltaba
// era una pantalla que los juntara. Por eso esta vista no captura nada: solo
// lee y lleva al expediente.
//
// Todo sale de una sola RPC, pendientes_del_medico(), acotada al medico que la
// llama. Con medicos independientes eso no es cosmetico: el Dr. Joel no debe
// ver ni un renglon de los pacientes de la Dra. Bastidas.

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

export async function viewPendientes(root, ctx) {
  const { h, modal, toast, api, setNav } = ctx;
  setNav?.('hoy');

  root.innerHTML = '';
  root.append(h('div', { class: 'spinner' }));

  let d;
  try {
    d = await api.pendientes();
  } catch (e) {
    root.innerHTML = '';
    root.append(h('div', { class: 'notice danger', text: `No se pudo cargar: ${e.message || e}` }));
    return;
  }

  const borradores = d?.borradores || [];
  const labNuevo = d?.lab_nuevo || [];
  const sinEstudios = d?.sin_estudios || [];
  const sinCuenta = d?.sin_cuenta || [];
  const revision = d?.revision || [];
  const total = borradores.length + labNuevo.length + sinEstudios.length + revision.length;

  root.innerHTML = '';
  root.append(h('h1', { text: 'Hoy' }));
  root.append(h('p', { class: 'muted',
    text: total
      ? 'Todo esto ya estaba en el expediente. Lo que faltaba era verlo junto.'
      : 'Nada pendiente de tu lado. Esto se arma solo con lo que hay en el expediente.' }));

  // --- resumen ---
  const stats = h('div', { class: 'stat-row' });
  const stat = (n, etiqueta, clase) => h('div', { class: 'stat' },
    h('b', { class: clase || '', text: String(n) }), h('span', { text: etiqueta }));
  stats.append(stat(d?.activos || 0, 'pacientes activos'));
  if (borradores.length) stats.append(stat(borradores.length, 'planes sin firmar', 'rojo'));
  if (labNuevo.length) stats.append(stat(labNuevo.length, 'laboratorio posterior al plan', 'ama'));
  if (sinEstudios.length) stats.append(stat(sinEstudios.length, 'sin estudios recientes', 'ama'));
  if (revision.length) stats.append(stat(revision.length, 'revisiones vencidas', 'ama'));
  if (sinCuenta.length) stats.append(stat(sinCuenta.length, 'sin cuenta', 'rojo'));
  root.append(stats);

  const irA = (id) => { location.hash = `#/paciente/${id}`; };

  // Un bloque por tipo de pendiente. 'clase' pinta la urgencia.
  const bloque = (titulo, explicacion, lista, clase, pinta, textoBoton) => {
    if (!lista.length) return;
    root.append(h('h2', { class: 'pend-sec', text: titulo }));
    if (explicacion) root.append(h('p', { class: 'muted small', text: explicacion }));
    lista.forEach((x) => {
      const card = h('div', { class: `row-card ${clase}` });
      card.append(h('div', { class: 'row-top' },
        h('span', { class: 'grow' }, h('b', { text: x.paciente || '—' })),
        h('button', { class: 'btn btn-sm', type: 'button', text: textoBoton || 'Abrir expediente',
          onclick: () => irA(x.id) })));
      const detalle = pinta(x);
      if (detalle) card.append(h('div', { class: 'muted small', text: detalle }));
      root.append(card);
    });
  };

  bloque('Planes escritos que nunca se firmaron',
    'Sin firma no hay entrega: el paciente no lo ve en la app. Si se llevó un impreso, lo está siguiendo sin que quede registro.',
    borradores, 'lvl-critical',
    (x) => `${plural(x.dias, 'día', 'días')} en borrador · ${plural(x.renglones, 'renglón escrito', 'renglones escritos')}`,
    'Revisar y firmar');

  bloque('Laboratorio más nuevo que el plan firmado',
    'El plan se decidió sobre números anteriores a estos resultados.',
    labNuevo, 'lvl-high',
    (x) => `Plan firmado el ${x.firmado} · laboratorio del ${x.laboratorio}`
           + (x.dias_despues > 0 ? ` (${plural(x.dias_despues, 'día', 'días')} después)` : ''),
    'Ver resultados');

  bloque('Revisión del plan vencida', null, revision, 'lvl-high',
    (x) => `Tocaba revisar el ${x.vencio} · ${plural(x.dias, 'día', 'días')} de retraso`,
    'Abrir expediente');

  bloque('Sin estudios recientes',
    'Cuatro meses o más sin laboratorio, o sin ninguno cargado.',
    sinEstudios, 'lvl-medium',
    (x) => (x.ultimo ? `Último laboratorio: ${x.ultimo} · hace ${plural(x.dias, 'día', 'días')}`
                     : 'No tiene ningún estudio cargado'),
    'Pedir estudios');

  // Los que no tienen cuenta no son una urgencia clinica, pero son el techo de
  // todo lo demas: sin cuenta no entran, no registran y no reciben recordatorio.
  if (sinCuenta.length) {
    const sinTel = sinCuenta.filter((x) => x.sin_telefono).length;
    root.append(h('h2', { class: 'pend-sec', text: 'Todavía no pueden entrar a la app' }));
    const card = h('div', { class: 'row-card' });
    card.append(h('div', { class: 'row-top' },
      h('span', { class: 'grow',
        text: `${plural(sinCuenta.length, 'paciente', 'pacientes')} sin cuenta`
              + (sinTel ? `, ${sinTel} sin teléfono capturado` : '') })));
    card.append(h('div', { class: 'muted small',
      text: 'Sin cuenta no ven su plan, no registran nada y no les llega ningún recordatorio.' }));
    const lista = h('div', { class: 'muted small', style: 'margin-top:6px' });
    sinCuenta.forEach((x, i) => {
      lista.append(h('a', { href: `#/paciente/${x.id}`, text: x.paciente }));
      if (i < sinCuenta.length - 1) lista.append(document.createTextNode(' · '));
    });
    card.append(lista);
    root.append(card);
  }

  if (!total && !sinCuenta.length) {
    root.append(h('div', { class: 'notice', text: 'No hay nada pendiente.' }));
  }

  root.append(h('p', { class: 'muted small', style: 'margin-top:18px',
    text: 'Esta pantalla sólo lee. Para cambiar algo, entra al expediente del paciente.' }));
}
