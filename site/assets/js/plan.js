// Hoja del plan para el paciente. Lenguaje directo arriba; el detalle clínico
// vive dentro de un "¿Por qué?" desplegable, que al imprimir se abre solo.
// Mientras no esté firmado lleva marca de agua y la leyenda de no entregar.
import { supabase } from './supabase.js';
import { esquemaEjercicio } from './ejercicios-svg.js';
import { FRANJAS, franjaDe } from './franjas.js';

const root = document.getElementById('root');
document.getElementById('print').addEventListener('click', () => window.print());
document.getElementById('back').addEventListener('click', (e) => { if (history.length > 1) { e.preventDefault(); history.back(); } });
// El navegador no abre un <details> cerrado al imprimir: se abren a mano.
// El navegador no abre un <details> cerrado al imprimir, asi que se abren a
// mano... salvo los marcados 'no-abrir'. Esos son los bloques compactos nuevos
// (tarjetas de marcador, dias de entrenamiento, mosaico de habitos): si se
// abrieran todos, el PDF saldria MAS largo que antes, que es lo contrario de
// lo que se pidio. Lo clinico largo -interpretaciones, estudios que faltan-
// sigue abriendose, porque ahi perder texto en el papel si importa.
const abrirAlImprimir = () => [...document.querySelectorAll('details')]
  .filter((d) => !d.classList.contains('no-abrir') && !d.closest('.mk, .tile, .dia-card'));
window.addEventListener('beforeprint', () => abrirAlImprimir().forEach((d) => { d.dataset.era = d.open ? '1' : '0'; d.open = true; }));
window.addEventListener('afterprint', () => abrirAlImprimir().forEach((d) => { d.open = d.dataset.era === '1'; }));

const id = new URLSearchParams(location.search).get('id');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fecha = (d) => (d ? new Date(d).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' }) : '—');
const edad = (d) => { if (!d) return null; const b = new Date(d); const n = new Date(); let a = n.getFullYear() - b.getFullYear(); if (n < new Date(n.getFullYear(), b.getMonth(), b.getDate())) a--; return a; };
const num = (n) => (n == null ? '—' : Number(n).toLocaleString('es-MX'));

const dosisOk = (d, r) => {
  const t = String(d || '').toLowerCase();
  const re = String(r || '').toLowerCase();
  if (!t || !/\d/.test(t)) return false;
  if (/(seg[uú]n|variable|indeterminad|a criterio|por definir|reconstitu|protocolo del stack)/.test(t)) return false;
  if (/(mcg|µg|ug|\bmg\b|\bg\b|\bkg\b|g\/kg|\bui\b|\biu\b)/.test(t)) return true;
  if (/(\bu\b|unidad|unidades|\bml\b|\bcc\b)/.test(t)) return /\d/.test(re) && /(mcg|µg|ug|\bmg\b|\bg\b)/.test(re);
  if (/(\bcap|\btab|porcion|porciones|gotas)/.test(t)) return true;
  return false;
};

/* ---------- carga ---------- */
async function cargar() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Inicia sesión para ver el plan.');
  const { data: plan, error } = await supabase.from('protocols').select('*').eq('id', id).single();
  if (error || !plan) throw new Error('No encontramos el plan o no tienes acceso.');
  const [it, pa, ph] = await Promise.all([
    supabase.from('protocol_items').select('*').eq('protocol_id', id).eq('is_active', true).order('category').order('sort_order'),
    supabase.from('patients').select('first_name,last_name,birth_date,sex_at_birth').eq('id', plan.patient_id).single(),
    plan.signed_by
      ? supabase.from('physicians').select('full_name,cedula_profesional,specialty,cedula_especialidad').eq('user_id', plan.signed_by).single()
      : Promise.resolve({ data: null }),
  ]);
  // Todo esto es extra: si algo falla, la hoja se imprime sin esa parte.
  const [est, mac, fd, prog, tips, pats, ejs] = await Promise.all([
    supabase.rpc('estudios_faltantes', { p_patient: plan.patient_id }).then((r) => r.data || []).catch(() => []),
    supabase.rpc('macros_objetivo', { p_patient: plan.patient_id }).then((r) => r.data || null).catch(() => null),
    supabase.from('catalog_foods').select('*').eq('is_active', true).then((r) => r.data || []).catch(() => []),
    supabase.rpc('programa_entrenamiento', { p_patient: plan.patient_id }).then((r) => r.data || null).catch(() => null),
    supabase.from('catalog_tips').select('*').eq('is_active', true).order('category').order('sort_order').then((r) => r.data || []).catch(() => []),
    supabase.from('interpretation_patterns').select('code,patient_summary,patient_text').then((r) => r.data || []).catch(() => []),
    // El catalogo de ejercicios: de aqui salen el esquema y el "como se hace"
    // de los ejercicios que la medica puso en el plan. Sin esto, dibujar el
    // plan en vez de la plantilla le QUITARIA al paciente la tecnica, y eso
    // seria cambiar un error por otro.
    supabase.from('catalog_exercises')
      .select('code,how_to,common_errors,svg_key,primary_muscles,cautions')
      .eq('is_active', true).then((r) => r.data || []).catch(() => []),
  ]);
  return { plan, items: it.data || [], patient: pa.data, physician: ph.data,
           estudios: est, macros: mac, foods: fd, programa: prog, tips, patrones: pats,
           ejercicios: Object.fromEntries((ejs || []).map((e) => [e.code, e])) };
}

/* ---------- piezas ---------- */
const SISTEMA = {
  cardiovascular: 'Colesterol y corazón', metabolico: 'Azúcar e insulina',
  hepatico: 'Hígado', renal: 'Riñón e hidratación', inflamacion: 'Inflamación',
  hormonal: 'Hormonas', tiroides: 'Tiroides', nutrientes: 'Vitaminas y minerales',
  hematologia: 'Sangre', general: 'General',
};
const SEV = { actuar: 'rojo', vigilar: 'amarillo', informativo: '' };
const DIRECCION = { alto: 'está arriba de lo deseable', bajo: 'está abajo de lo deseable' };

function detalle(resumen, cuerpo) {
  if (!cuerpo) return '';
  return `<details><summary>${esc(resumen)}</summary><div class="det-cuerpo">${cuerpo}</div></details>`;
}

// 01: una frase por hallazgo. Lo clínico vive dentro del desplegable, y
// cuando el patrón tiene versión en lenguaje simple se usa esa.
function loQueEncontramos(plan, patrones) {
  const lista = plan.ai_draft?.interpretacion || [];
  const hall = plan.ai_draft?.hallazgos || [];
  const metas = plan.ai_draft?.metas || [];
  const simple = new Map((patrones || []).map((p) => [p.code, p]));
  const metaDe = (m) => (metas.find((x) => x.marcador === m) || {}).meta;
  const rojos = hall.filter((x) => x.color === 'rojo');
  const amarillos = hall.filter((x) => x.color === 'amarillo');

  if (!lista.length && !rojos.length && !amarillos.length) {
    return `<h2><b>01</b>Lo que encontramos</h2>
      <p>Ningún resultado salió fuera de lo deseable en este panel. El plan de abajo es para mantenerte así.</p>`;
  }

  const bloques = lista.map((x) => {
    const sp = simple.get(x.code) || {};
    const vals = Object.entries(x.valores || {}).map(([k, v]) => `${esc(k)} ${esc(v)}`).join(' · ');
    const sev = SEV[x.severidad] || '';
    // Lo visible: una frase. Si el patrón no tiene versión simple todavía,
    // se usa el título, nunca el párrafo clínico completo.
    const resumen = sp.patient_summary || x.titulo;
    const largo = sp.patient_text
      ? `<p>${esc(sp.patient_text)}</p>`
      : `<p>${esc(x.interpretacion)}</p>`;
    return `<div class="interp">
      <p class="interp-tit"><b class="${sev}">${esc(resumen)}</b></p>
      ${vals ? `<p class="vacio small">${esc(vals)}</p>` : ''}
      ${detalle('Quiero entenderlo mejor', `<p class="vacio small">${esc(SISTEMA[x.sistema] || x.sistema)}</p>${largo}`)}
    </div>`;
  }).join('');

  return `<h2><b>01</b>Lo que encontramos</h2>
    ${bloques ? `<div class="interp-rej">${bloques}</div>` : ''}
    ${tarjetasMarcadores(plan, metaDe)}`;
}

/* ---------- tarjetas de marcador ----------
   El mismo lenguaje visual que la pantalla de la medica, a proposito: si el
   paciente y su medica miran dos representaciones distintas del mismo dato, la
   consulta se gasta en traducir en vez de en decidir.

   Los datos salen de ai_draft.semaforo, que YA viene dentro del protocolo con
   los 67 marcadores, su rango optimo, el color y la letra de evidencia. No hace
   falta pedir nada mas: antes esta hoja tiraba todo eso y dibujaba una tabla de
   cuatro columnas con los de fuera de rango. */
const num2 = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v ?? '—');
  // OJO: digitos SIGNIFICATIVOS, no decimales fijos. Con decimales fijos la
  // testosterona libre (0.1236 ng/mL) se imprimia 0.12 y su rango optimo
  // 0.015-0.025 salia como 0.02-0.03. En un marcador cuyo rango entero vive
  // en la tercera cifra decimal, redondear asi no es formato: es otro numero.
  return n.toLocaleString('es-MX', { maximumSignificantDigits: 4 });
};

// "Óptimo 160 – 200", "Óptimo < 80", "Óptimo > 55". Si no hay rango, no se
// inventa uno: se dice que no lo hay.
function textoOptimo(m) {
  const b = m.optimo_bajo; const a = m.optimo_alto;
  const u = m.unidad ? ` ${m.unidad}` : '';
  if (b != null && a != null) return `Óptimo ${num2(b)} – ${num2(a)}${u}`;
  if (a != null) return `Óptimo < ${num2(a)}${u}`;
  if (b != null) return `Óptimo > ${num2(b)}${u}`;
  return 'Sin rango óptimo definido';
}

function tarjetaMarcador(m, metaDe) {
  const color = m.color === 'rojo' ? 'rojo' : m.color === 'amarillo' ? 'amarillo' : 'verde';
  const flecha = m.direccion === 'alto' ? '▲' : m.direccion === 'bajo' ? '▼' : '';
  const meta = metaDe ? metaDe(m.nombre) : null;
  const limite = (m.limite_bajo != null || m.limite_alto != null)
    ? `Límite del laboratorio: ${m.limite_bajo != null ? num2(m.limite_bajo) : '—'} a ${m.limite_alto != null ? num2(m.limite_alto) : '—'}${m.unidad ? ` ${m.unidad}` : ''}.`
    : '';
  const cuerpo = [
    meta ? `<p><b>A dónde queremos llegar:</b> ${esc(meta)}</p>` : '',
    m.direccion ? `<p>Tu valor ${esc(DIRECCION[m.direccion] || 'está fuera de lo deseable')}.</p>` : '',
    limite ? `<p class="vacio small">${esc(limite)}</p>` : '',
    m.fecha ? `<p class="vacio small">Medido el ${esc(fecha(m.fecha))}.</p>` : '',
  ].filter(Boolean).join('');
  return `<div class="mk ${color}">
    ${flecha ? `<span class="mk-flecha" aria-hidden="true">${flecha}</span>` : ''}
    <span class="mk-nom">${esc(m.nombre)}</span>
    <span class="mk-val">${esc(num2(m.valor))}<span class="mk-un">${esc(m.unidad || '')}</span></span>
    <span class="mk-opt">${esc(textoOptimo(m))}</span>
    <span class="mk-tags">
      ${m.calculado ? '<span class="mk-tag">calculado</span>' : ''}
      ${m.critico ? '<span class="mk-tag" style="color:var(--danger);border-color:var(--danger)">urgente</span>' : ''}
      ${m.evidencia ? `<span class="mk-ev" title="Nivel de evidencia del rango">${esc(m.evidencia)}</span>` : ''}
    </span>
    ${detalle('Ver más', cuerpo)}
  </div>`;
}

function tarjetasMarcadores(plan, metaDe) {
  const sem = (plan.ai_draft?.semaforo || []).filter((m) => m.evaluable !== false && m.valor != null);
  if (!sem.length) return '';
  const fuera = sem.filter((m) => m.color === 'rojo' || m.color === 'amarillo');
  const bien = sem.filter((m) => m.color === 'verde');
  if (!fuera.length && !bien.length) return '';

  const grupos = Object.keys(SISTEMA).map((k) => {
    const propios = fuera.filter((m) => m.categoria === k)
      .sort((a, b) => (a.color === 'rojo' ? 0 : 1) - (b.color === 'rojo' ? 0 : 1));
    if (!propios.length) return '';
    return `<p class="mk-sis">${esc(SISTEMA[k])}</p>
      <div class="mk-grid">${propios.map((m) => tarjetaMarcador(m, metaDe)).join('')}</div>`;
  }).join('');

  // Los que no cayeron en ningun sistema conocido no se tiran al bote.
  const conocidos = new Set(Object.keys(SISTEMA));
  const huerfanos = fuera.filter((m) => !conocidos.has(m.categoria));
  const extra = huerfanos.length
    ? `<p class="mk-sis">Otros</p><div class="mk-grid">${huerfanos.map((m) => tarjetaMarcador(m, metaDe)).join('')}</div>`
    : '';

  const verdes = bien.length
    ? `<details class="mk-ok no-abrir"><summary>${bien.length} ${bien.length === 1 ? 'marcador salió' : 'marcadores salieron'} dentro de lo óptimo</summary>
        <div class="mk-ok-lista">${bien.map((m) =>
          `<span>${esc(m.nombre)}: <b>${esc(num2(m.valor))}</b> ${esc(m.unidad || '')}</span>`).join('')}</div></details>`
    : '';

  return `<div class="numeros"><h3>Tus números, en corto</h3>
    <p class="vacio small num-nota">Rojo: fuera de límite · amarillo: en el límite · la letra es el nivel de evidencia · toca «Ver más» para la meta.</p>
    ${grupos}${extra}${verdes}</div>`;
}

const URGENCIA = {
  inmediato: ['Hazlos ya', 'aviso'],
  antes_de_iniciar: ['Antes de empezar el tratamiento', 'rev'],
  conviene: ['Conviene tenerlos', 'rev'],
};

// 02: estudios que faltan, lo urgente primero
function estudiosFaltantes(lista, n) {
  if (!lista?.length) return '';
  const orden = ['inmediato', 'antes_de_iniciar', 'conviene'];
  const bloques = orden.map((u) => {
    const propios = lista.filter((x) => x.urgencia === u);
    if (!propios.length) return '';
    const [etiqueta, clase] = URGENCIA[u];
    return `<div class="${clase}"><h4>${esc(etiqueta)}</h4>
      ${propios.map((x) => `<div class="falta">
        <p><b>${esc(x.titulo)}</b></p>
        <p>${esc(x.para_el_paciente)}</p>
        <p class="lista-falta"><b>Qué pedir:</b> ${esc((x.faltan || []).join(' · '))}</p>
        ${detalle('¿Por qué hace falta?', `<p>${esc(x.por_que)}</p>`)}
      </div>`).join('')}
    </div>`;
  }).join('');
  return `<h2><b>${n}</b>Estudios que te faltan</h2>
    <p class="sub">Sin estos, parte del plan se estaría decidiendo sobre una sospecha y no sobre un dato.</p>
    ${bloques}`;
}

/* ---------- horarios ---------- */

const ICONO = {
  ayunas: '<svg viewBox="0 0 24 24" class="fr-ico"><circle cx="12" cy="12" r="5"/><path d="M12 1v3M12 20v3M3.5 3.5l2 2M18.5 18.5l2 2M1 12h3M20 12h3M3.5 20.5l2-2M18.5 5.5l2-2"/></svg>',
  desayuno: '<svg viewBox="0 0 24 24" class="fr-ico"><path d="M4 13h12a4 4 0 0 1 0 8H8a4 4 0 0 1-4-4z"/><path d="M16 14h2a3 3 0 0 1 0 6h-1"/><path d="M7 4v3M11 3v4"/></svg>',
  entreno: '<svg viewBox="0 0 24 24" class="fr-ico"><path d="M2 12h3M19 12h3M6 8v8M18 8v8M9 6v12M15 6v12M9 12h6"/></svg>',
  comida: '<svg viewBox="0 0 24 24" class="fr-ico"><path d="M5 3v8a2 2 0 0 0 4 0V3M7 11v10"/><path d="M17 3c-2 0-3 3-3 6s1 4 3 4v8"/></svg>',
  cena: '<svg viewBox="0 0 24 24" class="fr-ico"><path d="M3 18h18"/><path d="M4 18a8 8 0 0 1 16 0"/><path d="M12 6V3"/></svg>',
  dormir: '<svg viewBox="0 0 24 24" class="fr-ico"><path d="M20 14.5A8 8 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/></svg>',
  semanal: '<svg viewBox="0 0 24 24" class="fr-ico"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/><circle cx="12" cy="15" r="1.6" fill="currentColor"/></svg>',
  indefinido: '<svg viewBox="0 0 24 24" class="fr-ico"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.3 2.4c-.5.2-.8.7-.8 1.2v.4"/><circle cx="12" cy="17" r="1" fill="currentColor"/></svg>',
};

function tablaHorarios(items, n) {
  const tomables = items.filter((i) => ['supplement', 'peptide', 'medication'].includes(i.category));
  if (!tomables.length) return '';
  const tarjetas = FRANJAS.map(([clave, titulo]) => {
    const propios = tomables.filter((i) => franjaDe(i) === clave);
    if (!propios.length) return '';
    return `<div class="franja">
      <div class="franja-head">${ICONO[clave] || ''}<div><b>${esc(titulo)}</b>
        <span class="franja-n">${propios.length} ${propios.length === 1 ? 'cosa' : 'cosas'}</span></div></div>
      <div class="franja-items">
        ${propios.map((i) => {
          const mal = !dosisOk(i.dose, i.reconstitution);
          const extra = [
            i.rationale ? `<p><b>Para qué es:</b> ${esc(i.rationale)}</p>` : '',
            i.instructions ? `<p>${esc(i.instructions)}</p>` : '',
            i.reconstitution ? `<p><b>Cómo se prepara el frasco:</b> ${esc(i.reconstitution)}</p>` : '',
            i.frequency ? `<p><b>Cada cuándo:</b> ${esc(i.frequency)}</p>` : '',
          ].join('');
          return `<div class="tomar">
            <div class="tomar-check" aria-hidden="true"></div>
            <div class="tomar-cuerpo">
              <div class="tomar-tit"><b>${esc(i.title)}</b>
                ${i.category === 'peptide' ? '<span class="ev">inyectable</span>' : ''}
                ${i.category === 'medication' ? '<span class="ev">medicamento</span>' : ''}</div>
              <div class="tomar-dosis ${mal ? 'rojo' : ''}">${esc(i.dose || 'falta definir')}
                <span class="vacio">· ${esc(i.frequency || 'diario')}</span></div>
              ${extra ? detalle('Ver detalle', extra) : ''}
            </div>
          </div>`;
        }).join('')}
      </div>
    </div>`;
  }).join('');
  const sinDosis = tomables.filter((i) => !dosisOk(i.dose, i.reconstitution));
  return `<h2><b>${n}</b>Qué tomar y a qué hora</h2>
    <p class="sub">Si un día se te pasa una toma, no la dupliques: sigue con la siguiente.</p>
    <div class="franjas">${tarjetas}</div>
    ${sinDosis.length ? `<div class="rev"><h4>Pendiente de definir con tu médico</h4><ul>
      ${sinDosis.map((i) => `<li>${esc(i.title)}: la cantidad exacta la define tu médico antes de que empieces.</li>`).join('')}
    </ul></div>` : ''}`;
}

/* ---------- comida ---------- */
// Reparto del dia y topes de porcion. Sin topes salen porciones absurdas
// (medio kilo de huevo), que es lo contrario de practico.
import { COMIDAS, armarComida, r5 } from './comidas.js';
function diaEjemplo(m, foods) {
  if (!foods?.length) return '';
  const filas = []; const tot = { kcal: 0, p: 0, c: 0, g: 0 };
  for (const cm of COMIDAS) {
    const elegidos = armarComida(cm, {
      p: m.proteina_g * cm.p, c: m.carbohidrato_g * cm.c, g: m.grasa_g * cm.g,
    }, foods);
    if (!elegidos.length) continue;
    const sum = (campo) => elegidos.reduce((a, x) => a + x.g * x.f[campo] / 100, 0);
    const kcal = Math.round(sum('kcal')), pr = Math.round(sum('protein_g'));
    const ca = Math.round(sum('carb_g')), gra = Math.round(sum('fat_g'));
    tot.kcal += kcal; tot.p += pr; tot.c += ca; tot.g += gra;
    filas.push(`<tr>
      <td><b>${esc(cm.nombre)}</b></td>
      <td>${elegidos.map((x) => `${esc(x.g)} g de ${esc(x.f.name_es.toLowerCase())}`).join('<br>')}
        ${cm.verdura ? '<br>verdura libre, la que quieras' : ''}</td>
      <td>${esc(kcal)}</td><td>${esc(pr)} g</td><td>${esc(ca)} g</td><td>${esc(gra)} g</td>
    </tr>`);
  }
  if (!filas.length) return '';
  const usados = [...new Set(COMIDAS.flatMap((c) => [...c.prot, ...c.carb, ...c.gra].map(([k]) => k)))];
  const notas = usados.map((k) => foods.find((f) => f.code === k)).filter((f) => f && f.note)
    .map((f) => `${f.name_es}: ${f.note}`);
  return `<h3>Un día que llega a esos números</h3>
    <p>Es un ejemplo para que veas el tamaño de las porciones, no un menú obligatorio. Los gramos son del alimento
      ya cocido, salvo la avena y la proteína en polvo. Puedes cambiar cualquier alimento por otro del mismo grupo.</p>
    <table><thead><tr><th>Comida</th><th>Qué</th><th>kcal</th><th>Proteína</th><th>Carbos</th><th>Grasa</th></tr></thead>
      <tbody>${filas.join('')}
        <tr><td><b>Total del día</b></td><td>—</td><td><b>${esc(tot.kcal)}</b></td><td><b>${esc(tot.p)} g</b></td><td><b>${esc(tot.c)} g</b></td><td><b>${esc(tot.g)} g</b></td></tr>
        <tr><td>Tu meta</td><td>—</td><td>${num(m.kcal)}</td><td>${num(m.proteina_g)} g</td><td>${num(m.carbohidrato_g)} g</td><td>${num(m.grasa_g)} g</td></tr>
      </tbody></table>
    <p class="vacio small">El total del ejemplo no cae exacto en la meta: las porciones están redondeadas a 5 g para que sean prácticas.</p>
    ${detalle('Equivalencias y notas de porción', `<ul>${notas.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
      <p>Para cambiar un alimento por otro del mismo grupo, iguala los gramos de su macro principal, no el peso del plato.</p>`)}`;
}

function seccionComida(macros, foods, items, n) {
  const propias = items.filter((i) => i.category === 'nutrition');
  if (!macros && !propias.length) return '';
  if (macros && macros.ok === false) {
    return `<h2><b>${n}</b>Comida</h2>
      <div class="rev"><h4>Falta un dato</h4><p>${esc(macros.falta)}</p></div>
      ${propias.length ? tablaIndicaciones(propias) : ''}`;
  }
  const m = macros || {};
  const s = m.supuestos || {};
  const tabla = `<table><thead><tr><th>Al día</th><th>Cuánto</th><th>Cómo se ve</th></tr></thead><tbody>
    <tr><td><b>Calorías</b></td><td>${num(m.kcal)} kcal</td><td>—</td></tr>
    <tr><td><b>Proteína</b></td><td>${num(m.proteina_g)} g <span class="vacio">(${esc(m.proteina_g_kg)} g por kg)</span></td>
        <td>${esc(m.proteina_pct)} % de las calorías · reparte en 4 tomas</td></tr>
    <tr><td><b>Carbohidratos</b></td><td>${num(m.carbohidrato_g)} g</td>
        <td>${esc(m.carbohidrato_pct)} % · ${m.carbos_de_calidad ? 'de fuentes no refinadas, y los más cerca del entrenamiento' : 'preferir grano entero, fruta y leguminosa'}</td></tr>
    <tr><td><b>Grasa</b></td><td>${num(m.grasa_g)} g</td><td>${esc(m.grasa_pct)} % · aceite de oliva, aguacate, nueces, pescado</td></tr>
    <tr><td><b>Fibra</b></td><td>${num(m.fibra_g)} g</td><td>verdura en cada comida, leguminosa, avena</td></tr>
    <tr><td><b>Agua</b></td><td>${num(m.agua_ml)} mL</td><td>unos ${Math.round((m.agua_ml || 0) / 250)} vasos</td></tr>
  </tbody></table>`;
  const supuestos = `<ul>
    <li>Peso ${esc(s.peso_kg)} kg, estatura ${esc(s.estatura_cm)} cm, ${esc(s.edad)} años.</li>
    <li>Gasto en reposo ${num(s.tmb)} kcal por la fórmula ${esc(s.formula)}.</li>
    <li>Se multiplicó por ${esc(s.factor_actividad)} por tu actividad declarada: ${esc(s.actividad_declarada)}. Gasto estimado ${num(s.gasto_estimado)} kcal.</li>
    <li>Ajuste aplicado: ${esc(s.ajuste)}.</li>
    ${s.grasa_corporal_pct != null ? `<li>Grasa corporal medida: ${esc(s.grasa_corporal_pct)} %.</li>` : ''}
    <li>${esc(s.nota)}</li>
  </ul>`;
  return `<h2><b>${n}</b>Comida: a qué le tienes que llegar</h2>
    ${m.aviso_metabolico ? `<div class="rev"><h4>Por qué no subimos las calorías</h4><p>${esc(m.aviso_metabolico)}</p></div>` : ''}
    ${tabla}
    ${detalle('¿De dónde salen estos números?', supuestos)}
    ${diaEjemplo(m, foods)}
    ${propias.length ? `<h3>Indicaciones de tu médico sobre la comida</h3>${tablaIndicaciones(propias)}` : ''}`;
}

function tablaIndicaciones(propios) {
  return `<table><thead><tr><th>Indicación</th><th>Cuándo</th><th>Para qué</th></tr></thead><tbody>
    ${propios.map((i) => `<tr>
      <td><b>${esc(i.title)}</b>${i.instructions ? detalle('Ver detalle', `<p>${esc(i.instructions)}</p>`) : ''}</td>
      <td>${esc([i.timing, i.frequency].filter(Boolean).join(' · ') || '—')}</td>
      <td>${esc(i.rationale || '—')}</td>
    </tr>`).join('')}
  </tbody></table>`;
}

/* ---------- entrenamiento ---------- */
const SEMANA = ['Lunes', 'Martes', 'Miercoles', 'Miércoles', 'Jueves', 'Viernes', 'Sabado', 'Sábado', 'Domingo'];
const ETIQUETA_DIA = { Lunes: 'LUN', Martes: 'MAR', Miercoles: 'MIÉ', 'Miércoles': 'MIÉ', Jueves: 'JUE', Viernes: 'VIE', Sabado: 'SÁB', 'Sábado': 'SÁB', Domingo: 'DOM' };
const FOCO_CORTO = (foco) => {
  const f = String(foco || '').toLowerCase();
  if (f.startsWith('jalon') || f.startsWith('jalón')) return 'JALÓN';
  if (f.startsWith('empuje')) return 'EMPUJE';
  if (f.startsWith('pierna')) return 'PIERNA';
  return foco;
};

function calendario(prog) {
  const dias = prog?.dias || [];
  if (!dias.length) return '';
  const conEntreno = new Map(dias.map((d) => [d.dia, d]));
  const base = ['Lunes', 'Martes', 'Miercoles', 'Jueves', 'Viernes', 'Sabado', 'Domingo'];
  return `<div class="semana">${base.map((d) => {
    const e = conEntreno.get(d);
    return `<div class="dia ${e ? 'dia-on' : ''}">
      <span class="dia-ini">${esc(ETIQUETA_DIA[d] || d)}</span>
      <span class="dia-foco">${e ? esc(FOCO_CORTO(e.foco)) : 'Caminar'}</span>
    </div>`;
  }).join('')}</div>`;
}

// ---- la semana que SI firmo la medica ----
//
// Esta hoja dibujaba SIEMPRE la plantilla de tres dias de programa_entrenamiento()
// -Lunes jalon, Miercoles empuje, Viernes pierna, escrita a mano en la RPC- y los
// ejercicios que la medica agrega al plan caian hasta abajo, en la tabla de
// "indicaciones", que solo imprime titulo, cuando y para que: sin series, sin
// repeticiones, sin RPE, sin bloque y sin dia.
//
// El panel medico ya prometia lo contrario ("en cuanto agregues uno, manda el
// plan") y lee days_of_week y bloque bien. Esta hoja nunca cumplio la promesa,
// asi que un paciente con 23 ejercicios suyos leia la semana de otro.
//
// Ahora: si el plan trae ejercicios, manda el plan. La plantilla queda de
// respaldo para quien todavia no tiene ninguno.
const DIAS_PLAN = [[1, 'Lunes', 'LUN'], [2, 'Martes', 'MAR'], [3, 'Miércoles', 'MIÉ'],
  [4, 'Jueves', 'JUE'], [5, 'Viernes', 'VIE'], [6, 'Sábado', 'SÁB'], [7, 'Domingo', 'DOM']];

const esCardio = (i) => /^cardio/i.test(String(i.bloque || ''));

// Columna "Series y repeticiones". Los campos estructurados mandan sobre el
// texto libre de timing, porque timing y series se contradicen en los datos
// (hay renglones con timing "3 x 10-15" y series 4). Para el cardio, que no
// trae series, timing es justo lo util: "45-60 min".
const cargaDe = (i) => {
  if (i.series && i.reps) return `${i.series} × ${i.reps}`;
  if (i.series) return `${i.series} series`;
  return i.reps || i.timing || '—';
};

function planEjercicio(propios, cat, aviso, notas, n) {
  const conDia = propios.filter((i) => (i.days_of_week || []).length);
  const todoDia = propios.filter((i) => !(i.days_of_week || []).length);

  // sort() de JS es estable, asi que ordenar solo por sort_order conserva el
  // orden en que vienen de la consulta cuando empatan. Hoy TODOS los renglones
  // de ejercicio traen sort_order 50, asi que dentro de un dia el orden es el
  // de la consulta, no el que eligio la medica: eso se arregla en el panel,
  // dandoles un sort_order distinto, no aqui inventando un criterio.
  const porDia = DIAS_PLAN.map(([num, largo, corto]) => {
    const del = conDia.filter((i) => i.days_of_week.map(Number).includes(num))
      .slice().sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
    return { num, largo, corto, items: del,
      foco: [...new Set(del.map((i) => i.bloque).filter(Boolean))].join(' + ') };
  });

  const nFuerza = porDia.filter((d) => d.items.some((i) => !esCardio(i))).length;
  const nCardio = porDia.filter((d) => d.items.length && d.items.every(esCardio)).length;
  const nDescanso = porDia.filter((d) => !d.items.length).length;
  const resumen = [
    nFuerza ? `${nFuerza} ${nFuerza === 1 ? 'día' : 'días'} de fuerza` : null,
    nCardio ? `${nCardio} de cardio` : null,
    nDescanso ? `${nDescanso} de descanso` : null,
  ].filter(Boolean).join(', ');

  // La semana se dibuja como en el panel de la medica: una columna por dia, y
  // dentro de cada columna una tarjeta por ejercicio con su carga y su patron
  // de movimiento. Asi el paciente ve la semana completa de un vistazo, sin
  // tener que abrir nada, y es LA MISMA imagen que ve su medica.
  //
  // La tecnica no cabe en una tarjeta de 96 px, asi que va completa en un solo
  // desplegable debajo: no se pierde, pero no estorba la rejilla.
  const columnas = porDia.map((d) => {
    const tarjetas = d.items.map((i) => {
      const c = cat[i.catalog_code] || {};
      const carga = [i.series ? `${i.series} ×` : null, i.reps || (i.series ? null : i.timing),
        i.rpe ? (/^\s*\d/.test(String(i.rpe)) ? `RPE ${i.rpe}` : i.rpe) : null].filter(Boolean).join(' ');
      return `<div class="ejc">
        <span class="ejc-nom">${esc(i.title)}</span>
        ${carga ? `<span class="ejc-carga">${esc(carga)}</span>` : ''}
        ${c.pattern ? `<span class="ejc-pat">${esc(c.pattern)}</span>` : ''}
      </div>`;
    }).join('');
    return `<div class="sem-col${d.items.length ? '' : ' vacia'}">
      <div class="sem-cab">
        <span class="sem-dia">${esc(d.corto)}</span>
        <span class="sem-bloque">${esc(d.foco || (d.items.length ? 'Entrenamiento' : 'Descanso'))}</span>
        <span class="sem-n">${d.items.length ? `${d.items.length} ejercicio${d.items.length === 1 ? '' : 's'}` : 'descanso'}</span>
      </div>
      <div class="sem-cuerpo">${tarjetas}</div>
    </div>`;
  }).join('');

  const conTecnica = [...new Map(propios.filter((i) => cat[i.catalog_code]?.how_to)
    .map((i) => [i.catalog_code, i])).values()];
  const tecnica = conTecnica.length ? detalle('Cómo se hace cada ejercicio', conTecnica.map((i) => {
    const c = cat[i.catalog_code];
    return `<p><b>${esc(i.title)}.</b> ${esc(c.how_to)}${c.common_errors ? ` <i>Error común: ${esc(c.common_errors)}</i>` : ''}${c.cautions ? ` <span class="rojo">${esc(c.cautions)}</span>` : ''}</p>`;
  }).join('')) : '';

  return `<h2><b>${n}</b>Ejercicio</h2>
    ${aviso}
    <p class="sub">Tu semana: ${esc(resumen || 'sin días asignados todavía')}.</p>
    <div class="sem-rej">${columnas}</div>
    ${todoDia.length ? `<p class="mk-sis">Todos los días</p>
      <div class="todos-dia">${todoDia.map((i) => `<div class="ejc">
        <span class="ejc-nom">${esc(i.title)}</span>
        ${i.timing ? `<span class="ejc-carga">${esc(i.timing)}</span>` : ''}
      </div>`).join('')}</div>` : ''}
    ${tecnica}
    ${notas}`;
}

function seccionEjercicio(prog, items, n, cat) {
  const propios = items.filter((i) => i.category === 'exercise');
  if (!prog?.dias?.length && !propios.length) return '';

  const aviso = prog?.requiere_autorizacion ? `<div class="aviso"><h4>Antes de empezar</h4>
    Tu cuestionario de seguridad salió positivo: necesitas que tu médico te autorice antes de entrenar con pesas.</div>` : '';
  const notas = (prog?.notas || []).length ? `<div class="rev"><h4>Cómo seguirlo</h4><ul>
    ${prog.notas.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>` : '';

  // El plan manda. El aviso del PAR-Q y las notas se conservan: vienen del
  // cuestionario de seguridad, no de la plantilla, y son lo unico de la RPC
  // que sigue valiendo cuando hay plan.
  if (propios.length) return planEjercicio(propios, cat || {}, aviso, notas, n);

  if (!prog?.dias?.length) return '';
  const dias = prog.dias.map((d) => `<div class="dia-bloque">
    <h3>${esc(d.dia)} · ${esc(FOCO_CORTO(d.foco))}</h3>
    <p class="vacio small">${esc(d.foco)}</p>
    <table class="ejercicios"><thead><tr><th>Ejercicio</th><th>Series y repeticiones</th><th>Esfuerzo</th></tr></thead><tbody>
      ${(d.ejercicios || []).map((e) => `<tr>
        <td><b>${esc(e.nombre)}</b>
          ${(e.svg || e.como || e.errores) ? detalle('Ver cómo se hace', `
            ${e.svg ? esquemaEjercicio(e.svg) : ''}
            ${e.como ? `<p><b>Cómo se hace:</b> ${esc(e.como)}</p>` : ''}
            ${e.errores ? `<p><b>Errores que hay que evitar:</b> ${esc(e.errores)}</p>` : ''}
            ${e.cuidado ? `<p class="rojo">${esc(e.cuidado)}</p>` : ''}
            ${e.musculos ? `<p class="vacio small">Trabaja: ${esc(e.musculos)}</p>` : ''}`)
            : `<div class="vacio small">${esc(e.musculos || '')}</div>`}
        </td>
        <td>${esc(e.series || '—')}</td>
        <td>${esc(e.rpe || '—')}</td>
      </tr>`).join('')}
    </tbody></table>
  </div>`).join('');

  const cardio = (prog.cardio || []).map((c) => `<tr>
    <td><b>${esc(c.nombre)}</b>${c.como ? detalle('Ver cómo se hace',
      `${c.svg ? esquemaEjercicio(c.svg) : ''}<p>${esc(c.como)}</p>`) : ''}</td>
    <td>${esc(c.series || '—')}</td><td>${esc(c.rpe || '—')}</td>
  </tr>`).join('');

  // Respaldo: este paciente todavia no tiene ejercicios en su plan, asi que ve
  // el programa que genera el sistema. Se dice con todas sus letras, para que
  // nadie lo confunda con una indicacion de su medica.
  const nDias = prog.dias.length;
  return `<h2><b>${n}</b>Ejercicio</h2>
    ${aviso}
    <p class="sub">${nDias} ${nDias === 1 ? 'día' : 'días'} de fuerza con un día de descanso entre
      ellos, y caminata el resto. Programa de nivel ${esc(prog.nivel || '—')}.</p>
    <div class="dato"><span class="dic">ℹ️</span><div>Este programa lo genera el sistema a partir
      de tu cuestionario: todavía no es una rutina que haya escrito tu médica. En cuanto ella te
      arme una, ésta la sustituye.</div></div>
    ${calendario(prog)}
    ${dias}
    ${cardio ? `<h3>Cardio y movimiento del resto de la semana</h3>
      <table><thead><tr><th>Qué</th><th>Cuánto</th><th>Intensidad</th></tr></thead><tbody>${cardio}</tbody></table>` : ''}
    ${notas}`;
}

/* ---------- sueño y estrés ----------
   Antes era una lista vertical de 12 consejos, cada uno con su desplegable:
   casi dos paginas para doce frases. Ahora es un mosaico de tres columnas que
   cabe en media hoja, y el "por que" se abre al tocar.

   El icono NO es adorno: con doce recuadros iguales el ojo no encuentra el que
   busca, y estos consejos se consultan de uno en uno ("¿que decia el del cafe?"),
   no se leen de corrido. */
// El orden es el criterio: gana la primera que coincide, asi que lo especifico
// va antes que lo general. "Cuarto oscuro ... tapar los leds" tiene que caer en
// oscuridad, no en luz; y "las luces una hora antes" en luz, no en horario.
const ICONOS = [
  [/caf[eé]|cafe[ií]na/i, '☕'], [/alcohol|copa/i, '🍷'],
  [/pantalla|celular/i, '📵'], [/oscur|blackout/i, '🌑'],
  [/luz del sol|al sol\b/i, '☀️'], [/luz|luces|lámpara|lampara/i, '💡'],
  [/fr[ií]o|grados|temperatura/i, '🌡️'], [/agua|baño|bano/i, '💧'],
  [/cena|cenar|comer/i, '🍽️'], [/ronca|respirar|apnea/i, '😴'],
  [/misma hora|despertador|lev[aá]ntate|levantarte/i, '⏰'],
  [/respir|medita|calma/i, '🧘'], [/camina|muev|ejercicio/i, '🏃'],
  [/naturaleza|parque/i, '🌳'],
];
const iconoDe = (t) => (ICONOS.find(([re]) => re.test(t || '')) || [null, '•'])[1];

function mosaicoTips(lista) {
  return `<div class="tiles">${lista.map((t, k) => `<details class="tile t${k % 6} no-abrir">
    <summary><span class="tile-ic" aria-hidden="true">${iconoDe(t.tip)}</span><span>${esc(t.tip)}</span></summary>
    ${t.why ? `<div class="det-cuerpo">${esc(t.why)}</div>` : ''}
  </details>`).join('')}</div>`;
}

function seccionTips(categoria, titulo, tips, items, cat, n) {
  const propios = items.filter((i) => i.category === cat);
  const propias = (tips || []).filter((t) => t.category === categoria);
  if (!propios.length && !propias.length) return '';
  return `<h2><b>${n}</b>${esc(titulo)}</h2>
    ${propios.length ? tablaIndicaciones(propios) : ''}
    ${propias.length ? `<p class="sub">Lo que más mueve la aguja. Toca cualquiera para ver por qué.</p>
      ${mosaicoTips(propias)}` : ''}`;
}

const RESTO = [
  ['referral', 'Con quién más te vamos a mandar'],
  ['lab_followup', 'Cuándo repetir estudios'],
  ['other', 'Otros'],
];
function seccionesResto(items, desde) {
  let n = desde;
  const html = RESTO.map(([cat, nombre]) => {
    const propios = items.filter((i) => i.category === cat);
    if (!propios.length) return '';
    n += 1;
    return `<h2><b>${String(n).padStart(2, '0')}</b>${esc(nombre)}</h2>${tablaIndicaciones(propios)}`;
  }).join('');
  return { html, n };
}



/* ---------- hoja ---------- */
function pinta(d) {
  const { plan, items, patient, physician, estudios, macros, foods, programa, tips, patrones, ejercicios } = d;
  const firmado = ['approved', 'delivered'].includes(plan.status);
  const nombre = `${patient?.first_name || ''} ${patient?.last_name || ''}`.trim() || 'Paciente';
  const e = edad(patient?.birth_date);

  // Numeracion corrida: cada bloque que existe toma el siguiente numero.
  let n = 1;
  const nn = () => String(++n).padStart(2, '0');
  const sig = () => String(n + 1).padStart(2, '0');
  const blEstudios = estudiosFaltantes(estudios, sig()); if (blEstudios) nn();
  const blHorarios = tablaHorarios(items, sig()); if (blHorarios) nn();
  const blComida = seccionComida(macros, foods, items, sig()); if (blComida) nn();
  const blEjercicio = seccionEjercicio(programa, items, sig(), ejercicios); if (blEjercicio) nn();
  const blSueno = seccionTips('sueno', 'Sueño', tips, items, 'sleep', sig()); if (blSueno) nn();
  const blEstres = seccionTips('estres', 'Manejo del estrés', tips, items, 'stress', sig()); if (blEstres) nn();
  const resto = seccionesResto(items, n);
  n = resto.n;

  root.innerHTML = `<div class="sheet">
    ${firmado ? '' : '<div class="watermark">BORRADOR<br>REVISIÓN MÉDICA</div>'}
    <header>
      <img src="assets/brand/logo-horizontal.svg" alt="RenovitIA">
      <div class="meta">
        Tu plan · versión ${esc(plan.version)}<br>
        ${fecha(plan.created_at)}<br>
        ${plan.review_date ? `Próximo control: ${fecha(plan.review_date)}` : ''}
        <div class="estado ${firmado ? 'firmado' : 'borrador'}">${firmado ? 'FIRMADO POR TU MÉDICO' : 'BORRADOR · SIN FIRMA'}</div>
      </div>
    </header>

    <h1>Tu plan</h1>
    <p class="sub">${esc(plan.summary || 'Qué encontramos en tus estudios, qué vamos a hacer y cómo vamos a medir si funcionó.')}</p>

    <div class="ficha">
      <div><span>Paciente</span>${esc(nombre)}</div>
      <div><span>Edad / sexo</span>${e != null ? `${e} años` : '—'} · ${patient?.sex_at_birth === 'F' ? 'Femenino' : patient?.sex_at_birth === 'M' ? 'Masculino' : '—'}</div>
      <div><span>Arranca</span>${fecha(plan.start_date)}</div>
      <div><span>Estado</span>${firmado ? 'Firmado' : 'Pendiente de firma'}</div>
    </div>

    <div class="objetivo"><b>Lo que tú quieres lograr:</b> ${esc(plan.ai_draft?.objetivos || 'sin objetivos capturados')}</div>

    ${loQueEncontramos(plan, patrones)}

    ${blEstudios}
    ${blHorarios}
    ${blComida}
    ${blEjercicio}
    ${blSueno}
    ${blEstres}
    ${resto.html}

    ${items.length ? '' : '<p class="vacio">Tu médico todavía no captura las indicaciones. Esta hoja se completa antes de entregarse.</p>'}

    ${plan.physician_notes ? `<h2><b>${nn()}</b>Notas de tu médico</h2><p>${esc(plan.physician_notes)}</p>` : ''}

    <div class="aviso">
      <h4>Importante</h4>
      Esta hoja sale de tus estudios y de lo que contestaste. No sustituye la consulta. No cambies por tu cuenta
      ninguna dosis, suplemento, medicamento u hormona: háblalo con tu médico. Si algo te cae mal o sientes algo
      raro, repórtalo de inmediato.
    </div>

    <h2>Firma de tu médico</h2>
    <div class="firma">
      ${firmado
        ? `<p><b>${esc(physician?.full_name || 'Médico responsable')}</b><br>
           ${esc(physician?.specialty || '')}${physician?.cedula_profesional ? ` · Cédula ${esc(physician.cedula_profesional)}` : ''}<br>
           Firmado el ${fecha(plan.signed_at)}</p>
           ${plan.ai_draft?.firmado_con_dosis_no_auditable
             ? `<p class="rojo">Firmado reconociendo ${plan.ai_draft.firmado_con_dosis_no_auditable.renglones} renglón(es) sin dosis auditable: ${esc((plan.ai_draft.firmado_con_dosis_no_auditable.titulos || []).join(', '))}.</p>`
             : ''}`
        : `<p>Este plan sólo puede entregarse después de la firma del médico.
           Al firmarse desaparece la marca de agua.</p>
           <div class="lineas">
             <div>Nombre del médico</div><div>Cédula profesional / especialidad</div>
             <div>Firma</div><div>Fecha de aprobación</div>
           </div>`}
    </div>

    <footer>
      <span>${firmado ? 'Documento firmado · RenovitIA' : 'BORRADOR INTERNO · SIN FIRMA MÉDICA · NO ENTREGAR AL PACIENTE'}</span>
      <span>${esc(nombre)}</span>
    </footer>
  </div>`;
}

cargar().then(pinta).catch((e) => {
  root.innerHTML = `<div class="msg"><h2>No se pudo abrir el plan</h2><p>${esc(e.message)}</p></div>`;
});
