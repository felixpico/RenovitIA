// Agenda del medico: sus horarios, sus bloqueos y sus citas.
//
// Tres cosas que esta pantalla NO hace, a proposito:
//
// 1. No inventa horarios. Si el medico no los puso, el paciente no puede
//    agendar y aqui se dice con esas palabras, en lugar de mostrar una agenda
//    vacia que parece una falla.
// 2. No borra citas. Una cita cancelada queda, con motivo y con quien la
//    cancelo: es el unico registro de que alguien no vino.
// 3. No manda correos. Todavia no hay proveedor configurado, asi que la
//    pantalla marca las citas que el paciente agendo y nadie le confirmo.
//
// Todo sale de RPCs acotadas al medico de la sesion. Las horas se pintan en la
// zona del consultorio, no en la del navegador: el dia del servidor no es el
// dia del paciente, y tampoco el del medico cuando viaja.

const DIAS = [[1, 'Lunes'], [2, 'Martes'], [3, 'Miércoles'], [4, 'Jueves'],
              [5, 'Viernes'], [6, 'Sábado'], [0, 'Domingo']];
const DIA_CORTO = { 0: 'Dom', 1: 'Lun', 2: 'Mar', 3: 'Mié', 4: 'Jue', 5: 'Vie', 6: 'Sáb' };
const ESTADO = {
  confirmada: ['Confirmada', 'verde'],
  cancelada: ['Cancelada', ''],
  no_asistio: ['No asistió', 'rojo'],
  atendida: ['Atendida', ''],
};

const hhmm = (t) => String(t || '').slice(0, 5);
const fechaLarga = (iso) => {
  const [a, m, d] = String(iso).split('-').map(Number);
  return new Date(a, m - 1, d).toLocaleDateString('es-MX',
    { weekday: 'long', day: 'numeric', month: 'long' });
};

export async function viewAgenda(root, ctx) {
  const { h, modal, toast, api, setNav } = ctx;
  setNav?.('agenda');

  const cargar = async () => {
    root.innerHTML = '';
    root.append(h('div', { class: 'spinner' }));
    let d, horarios, bloqueos;
    try {
      [d, horarios, bloqueos] = await Promise.all([
        api.agenda(), api.horarios(), api.bloqueos(),
      ]);
    } catch (e) {
      root.innerHTML = '';
      root.append(h('div', { class: 'notice danger', text: `No se pudo cargar: ${e.message || e}` }));
      return;
    }
    pintar(d, horarios, bloqueos);
  };

  const pintar = (d, horarios, bloqueos) => {
    root.innerHTML = '';
    const citas = d?.citas || [];
    const tz = d?.tz || 'America/Monterrey';

    root.append(h('div', { class: 'page-head' },
      h('div', {}, h('h1', { text: 'Agenda' }),
        h('p', { class: 'muted small', style: 'max-width:62ch' },
          'Tus horarios, tus bloqueos y tus citas. Las horas están en la zona de tu consultorio (',
          h('b', { text: tz }), ').'))));

    // Sin horario no hay autoagendado. Se dice antes que nada.
    if (!d?.tiene_horario) {
      root.append(h('div', { class: 'notice danger' },
        h('b', { text: 'Todavía no pusiste tus horarios. ' }),
        'Mientras no haya al menos uno activo, tus pacientes no pueden agendar solos: ',
        'no les aparece ninguna hora libre.'));
    }

    const stats = h('div', { class: 'stat-row' });
    stats.append(h('div', { class: 'stat' }, h('b', { text: String(d?.proximas ?? 0) }),
      h('span', { text: 'citas por venir' })));
    if (d?.sin_aviso) {
      stats.append(h('div', { class: 'stat' }, h('b', { class: 'ama', text: String(d.sin_aviso) }),
        h('span', { text: 'agendadas por el paciente sin confirmar' })));
    }
    stats.append(h('div', { class: 'stat' },
      h('b', { text: String((horarios || []).filter((x) => x.is_active).length) }),
      h('span', { text: 'horarios activos' })));
    root.append(stats);

    if (d?.sin_aviso) {
      root.append(h('p', { class: 'muted small' },
        'El correo de confirmación todavía no está conectado: a esos pacientes nadie les avisó. ',
        'Por ahora hay que confirmarles por fuera.'));
    }

    // ---------------- citas ----------------
    root.append(h('h2', { class: 'pend-sec', text: 'Citas' }));
    if (!citas.length) {
      root.append(h('div', { class: 'empty-state',
        text: 'Sin citas en las próximas dos semanas.' }));
    } else {
      let diaActual = null;
      citas.forEach((c) => {
        if (c.dia !== diaActual) {
          diaActual = c.dia;
          root.append(h('h4', { class: 'sem-cat', text: fechaLarga(c.dia) }));
        }
        const [etq, color] = ESTADO[c.status] || [c.status, ''];
        const card = h('div', { class: 'row-card', style: c.status === 'cancelada' ? 'opacity:.6' : '' });
        card.append(h('div', { class: 'row-top' },
          h('b', { text: c.hora }),
          h('span', { class: 'grow', text: c.paciente }),
          h('span', { class: `pill ${color}`, text: etq }),
          c.creada_por === 'paciente' ? h('span', { class: 'pill', text: 'La agendó el paciente' }) : null));
        const detalle = [c.modalidad === 'video' ? 'Videoconsulta' : 'En consultorio', c.motivo]
          .filter(Boolean).join(' · ');
        if (detalle) card.append(h('div', { class: 'muted small', text: detalle }));
        const barra = h('div', { class: 'toolbar', style: 'margin-top:8px' },
          h('a', { class: 'btn-link btn-sm', href: `#/paciente/${c.patient_id}`, text: 'Abrir expediente' }));
        if (c.status === 'confirmada') {
          barra.append(
            h('button', { class: 'btn-link btn-sm', type: 'button', text: 'Atendida',
              onclick: () => marcar(c, 'atendida') }),
            h('button', { class: 'btn-link btn-sm', type: 'button', text: 'No asistió',
              onclick: () => marcar(c, 'no_asistio') }),
            h('button', { class: 'btn-link btn-sm', type: 'button', text: 'Cancelar',
              onclick: () => cancelar(c) }));
        }
        card.append(barra);
        if (c.status === 'cancelada' && c.motivo_cancelacion) {
          card.append(h('div', { class: 'muted small', text: `Motivo: ${c.motivo_cancelacion}` }));
        }
        root.append(card);
      });
    }

    root.append(h('div', { class: 'toolbar', style: 'margin-top:10px' },
      h('button', { class: 'btn btn-primary btn-sm', type: 'button', text: '+ Agendar a un paciente',
        onclick: agendar })));

    // ---------------- horarios ----------------
    root.append(h('h2', { class: 'pend-sec', text: 'Tus horarios' }));
    root.append(h('p', { class: 'muted small', style: 'max-width:62ch' },
      'De aquí salen las horas que el paciente ve libres. Una franja se ofrece sólo si cabe completa ',
      'dentro de la ventana: de 9:00 a 12:00 con citas de 25 minutos se ofrecen 7, no 7 y media.'));
    if (!(horarios || []).length) {
      root.append(h('div', { class: 'empty-state', text: 'Sin horarios. Agrega el primero.' }));
    } else {
      (horarios || []).forEach((s) => {
        const card = h('div', { class: 'row-card', style: s.is_active ? '' : 'opacity:.55' });
        card.append(h('div', { class: 'row-top' },
          h('b', { class: 'grow', text: `${DIA_CORTO[s.weekday]} · ${hhmm(s.starts)} a ${hhmm(s.ends)}` }),
          h('span', { class: 'pill', text: `${s.slot_minutes} min` }),
          h('span', { class: 'pill', text: s.modalidad === 'video' ? 'Video' : 'Consultorio' }),
          s.is_active ? null : h('span', { class: 'pill', text: 'Apagado' })));
        card.append(h('div', { class: 'toolbar', style: 'margin-top:8px' },
          h('button', { class: 'btn-link btn-sm', type: 'button',
            text: s.is_active ? 'Apagar' : 'Prender',
            onclick: async () => {
              try { await api.guardarHorario({ id: s.id, is_active: !s.is_active }); cargar(); }
              catch (e) { toast(`Error: ${e.message}`, true); }
            } })));
        root.append(card);
      });
    }
    root.append(h('div', { class: 'toolbar', style: 'margin-top:10px' },
      h('button', { class: 'btn btn-sm', type: 'button', text: '+ Agregar horario', onclick: nuevoHorario })));

    // ---------------- bloqueos ----------------
    root.append(h('h2', { class: 'pend-sec', text: 'Días y horas bloqueadas' }));
    if (!(bloqueos || []).length) {
      root.append(h('div', { class: 'empty-state', text: 'Sin bloqueos.' }));
    } else {
      (bloqueos || []).forEach((b) => {
        const card = h('div', { class: 'row-card' });
        card.append(h('div', { class: 'row-top' },
          h('span', { class: 'grow', text: `${fmtRango(b.desde, b.hasta, tz)}` }),
          b.motivo ? h('span', { class: 'muted small', text: b.motivo }) : null));
        root.append(card);
      });
    }
    root.append(h('div', { class: 'toolbar', style: 'margin-top:10px' },
      h('button', { class: 'btn btn-sm', type: 'button', text: '+ Bloquear fechas', onclick: nuevoBloqueo })));
  };

  const fmtRango = (desde, hasta, tz) => {
    const f = (iso) => new Date(iso).toLocaleString('es-MX',
      { timeZone: tz, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    return `${f(desde)} → ${f(hasta)}`;
  };

  async function marcar(c, status) {
    const texto = status === 'atendida'
      ? 'Queda como atendida. Esto no escribe la nota de evolución: eso se hace en el expediente.'
      : 'Queda como que no asistió. El registro se conserva.';
    if (!(await modal(status === 'atendida' ? 'Marcar atendida' : 'Marcar que no asistió',
      h('div', { class: 'stack' }, h('p', { text: `${c.paciente} · ${c.dia} ${c.hora}` }),
        h('p', { class: 'small', text: texto })), 'Guardar'))) return;
    try { await api.marcarCita(c.id, status); toast('Guardado'); cargar(); }
    catch (e) { toast(`Error: ${e.message}`, true); }
  }

  async function cancelar(c) {
    const motivo = h('textarea', { class: 'input', rows: 2 });
    if (!(await modal('Cancelar la cita',
      h('div', { class: 'stack' },
        h('p', { text: `${c.paciente} · ${c.dia} ${c.hora}` }),
        h('p', { class: 'small', text: 'La cita no se borra: queda cancelada con el motivo y la hora vuelve a estar libre.' }),
        h('label', { class: 'field' }, h('span', { class: 'field-label small', text: 'Motivo' }), motivo),
        h('p', { class: 'muted small', text: 'Al paciente no le llega correo: todavía no hay proveedor conectado.' })),
      'Cancelar la cita'))) return;
    try { await api.cancelarCita(c.id, motivo.value.trim()); toast('Cita cancelada'); cargar(); }
    catch (e) { toast(`Error: ${e.message}`, true); }
  }

  async function nuevoHorario() {
    const dia = h('select', { class: 'input' }, ...DIAS.map(([v, t]) => h('option', { value: v, text: t })));
    const de = h('input', { class: 'input', type: 'time', value: '09:00' });
    const a = h('input', { class: 'input', type: 'time', value: '14:00' });
    const dur = h('input', { class: 'input', type: 'number', min: '10', max: '180', step: '5', value: '30' });
    const mod = h('select', { class: 'input' },
      h('option', { value: 'presencial', text: 'En consultorio' }),
      h('option', { value: 'video', text: 'Videoconsulta' }));
    const campo = (t, el) => h('label', { class: 'field' },
      h('span', { class: 'field-label small', text: t }), el);
    for (;;) {
      if (!(await modal('Agregar horario',
        h('div', { class: 'stack' }, campo('Día', dia), campo('De', de), campo('A', a),
          campo('Duración de cada cita (minutos)', dur), campo('Modalidad', mod),
          h('p', { class: 'muted small', text: 'Para partir el día (mañana y tarde) agrega dos horarios del mismo día.' })),
        'Agregar'))) return;
      if (!de.value || !a.value) { toast('Pon la hora de inicio y de fin', true); continue; }
      if (a.value <= de.value) { toast('La hora de fin tiene que ser después de la de inicio', true); continue; }
      const n = Number(dur.value);
      if (!(n >= 10 && n <= 180)) { toast('La duración va de 10 a 180 minutos', true); continue; }
      break;
    }
    try {
      await api.guardarHorario({
        weekday: Number(dia.value), starts: de.value, ends: a.value,
        slot_minutes: Number(dur.value), modalidad: mod.value, is_active: true,
      });
      toast('Horario agregado'); cargar();
    } catch (e) { toast(`Error: ${e.message}`, true); }
  }

  async function nuevoBloqueo() {
    const d1 = h('input', { class: 'input', type: 'date' });
    const d2 = h('input', { class: 'input', type: 'date' });
    const motivo = h('input', { class: 'input', type: 'text', placeholder: 'Congreso, vacaciones…' });
    const campo = (t, el) => h('label', { class: 'field' },
      h('span', { class: 'field-label small', text: t }), el);
    for (;;) {
      if (!(await modal('Bloquear fechas',
        h('div', { class: 'stack' }, campo('Del', d1), campo('Al (inclusive)', d2), campo('Motivo', motivo),
          h('p', { class: 'muted small', text: 'Esas fechas dejan de ofrecerse. Las citas que ya estén agendadas no se cancelan solas.' })),
        'Bloquear'))) return;
      if (!d1.value || !d2.value) { toast('Pon las dos fechas', true); continue; }
      if (d2.value < d1.value) { toast('La fecha final no puede ser antes de la inicial', true); continue; }
      break;
    }
    try {
      await api.guardarBloqueo({ desdeDia: d1.value, hastaDia: d2.value, motivo: motivo.value.trim() || null });
      toast('Fechas bloqueadas'); cargar();
    } catch (e) { toast(`Error: ${e.message}`, true); }
  }

  async function agendar() {
    let pacientes = [];
    try { pacientes = await api.patients(); }
    catch (e) { toast(`No se pudo leer tus pacientes: ${e.message}`, true); return; }
    const activos = pacientes.filter((p) => p.status === 'active');
    if (!activos.length) { toast('No tienes pacientes activos', true); return; }

    const sel = h('select', { class: 'input' }, ...activos.map((p) =>
      h('option', { value: p.id, text: `${p.first_name || ''} ${p.last_name || ''}`.trim() || p.id })));
    const fecha = h('input', { class: 'input', type: 'date' });
    const hora = h('input', { class: 'input', type: 'time' });
    const dur = h('input', { class: 'input', type: 'number', min: '10', max: '240', step: '5', value: '30' });
    const mod = h('select', { class: 'input' },
      h('option', { value: 'presencial', text: 'En consultorio' }),
      h('option', { value: 'video', text: 'Videoconsulta' }));
    const motivo = h('input', { class: 'input', type: 'text' });
    const campo = (t, el) => h('label', { class: 'field' },
      h('span', { class: 'field-label small', text: t }), el);

    for (;;) {
      if (!(await modal('Agendar a un paciente',
        h('div', { class: 'stack' }, campo('Paciente', sel), campo('Fecha', fecha), campo('Hora', hora),
          campo('Duración (minutos)', dur), campo('Modalidad', mod), campo('Motivo', motivo),
          h('p', { class: 'muted small', text: 'Tú sí puedes agendar fuera de tus horarios. Lo que no se puede es empalmar dos citas: eso lo rechaza la base de datos.' })),
        'Agendar'))) return;
      if (!fecha.value || !hora.value) { toast('Pon fecha y hora', true); continue; }
      break;
    }
    try {
      // Se manda el dia y la hora tal como se teclearon. La conversion a UTC la
      // hace la base de datos con la zona del consultorio: si se hiciera aqui,
      // un medico que agende desde otra ciudad citaria a la hora equivocada.
      await api.agendarCita({
        patient_id: sel.value, dia: fecha.value, hora: hora.value,
        minutos: Number(dur.value), modalidad: mod.value, motivo: motivo.value.trim() || null,
      });
      toast('Cita agendada'); cargar();
    } catch (e) { toast(`Error: ${e.message}`, true); }
  }

  await cargar();
}
