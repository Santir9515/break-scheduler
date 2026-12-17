#!/usr/bin/env node
// Emula una o varias jornadas reales (Excel de logueos) con el algoritmo de breaks de la app y compara:
// lo que pasó, lo que habría hecho la app antes de anticipar a los que no entraron, lo que hace ahora y
// el mejor reparto posible. No usa la base de datos: llama directo a pickBreak.
//
// Uso (desde backend/):
//   node scripts/emular-jornada.js [--requerido ../Requerido.xlsx] [--md informe.md] logueos1.xlsx [logueos2.xlsx ...]
//
// Formato de cada archivo de logueos (primera hoja, una fila por jornada, encabezado en la fila 1):
//   A ID · B Apellido · C Nombre · D jornada "HH:MM - HH:MM" (el encabezado es el día: "miércoles") ·
//   E break que se tomó (hora de Excel o "-") · F equipo · G Presente (TRUE/FALSE) · H ingreso · I salida
// El requerido es el mismo Excel que se carga en la app (se multiplica por 2 y se redondea hacia arriba).
// El informe no incluye nombres: solo cantidades por intervalo.
const fs = require('fs');
const path = require('path');
const XLSX = require(path.join(__dirname, '../../frontend/node_modules/xlsx')); // la dependencia está en el frontend
const { pickBreak } = require('../src/lib/breakAlgo');
const { lunchFor, t2m, m2t } = require('../src/lib/time');

// ── Argumentos ──
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); if (i < 0) return def; const v = args[i + 1]; args.splice(i, 2); return v; };
const reqFile = opt('--requerido', path.join(__dirname, '../../Requerido.xlsx'));
const mdFile = opt('--md', null);
if (!args.length) { console.error('Falta al menos un archivo de logueos'); process.exit(1); }

const T = Array.from({ length: 48 }, (_, i) => i * 30);
const norm = s => String(s).trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const reqRows = XLSX.utils.sheet_to_json(XLSX.readFile(reqFile).Sheets[XLSX.readFile(reqFile).SheetNames[0]], { header: 1 });
const requiredFor = day => {
  const r = reqRows.find(x => norm(x[4]) === norm(day));
  if (!r) throw new Error(`no hay requerido para "${day}" en ${reqFile}`);
  return T.map((t, i) => Math.ceil(Math.round(Number(r[5 + i] || 0) * 2 * 1000) / 1000));
};

const frac = v => typeof v === 'number' ? Math.round(v * 1440) : null; // hora de Excel → minutos
const span = (s, e) => { const sm = t2m(s); let em = t2m(e); if (em <= sm) em += 1440; return [sm, em]; };

// ── Una jornada ──
const emulate = file => {
  const ws = XLSX.readFile(file);
  const rows = XLSX.utils.sheet_to_json(ws.Sheets[ws.SheetNames[0]], { header: 1, defval: '' });
  const day = String(rows[0][3]).trim();
  const req = requiredFor(day);
  const reqMap = Object.fromEntries(T.map((t, i) => [m2t(t), req[i]]));

  const people = rows.slice(1).filter(r => /\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}/.test(String(r[3]))).map((r, i) => {
    const [start, end] = String(r[3]).split('-').map(s => s.trim());
    const [sm, em] = span(start, end);
    const present = String(r[6]).toUpperCase() === 'TRUE';
    // ingreso/salida reales; a 1 minuto o menos de la jornada se toma la jornada (p. ej. 23:59 por 00:00)
    let as = frac(r[7]), ae = frac(r[8]);
    as = as == null || Math.abs(as - sm) <= 1 ? sm : as;
    ae = ae == null ? em : (ae < as ? ae + 1440 : ae);
    if (Math.abs(ae - em) <= 1) ae = em;
    const rb = frac(r[4]);
    return { userId: `u${i}`, start, end, sm, em, present, as, ae, lunchMins: lunchFor(start, end),
      realBreak: rb == null ? null : m2t(rb) };
  });
  const present = people.filter(p => p.present);

  // Cumplimiento por intervalo: trabajando (en su horario real y fuera de break) contra el requerido
  const evaluate = list => {
    const iv = T.map((t, i) => {
      const pres = list.filter(p => p.from <= t && t < p.to);
      const onBreak = pres.filter(p => p.breakStart && t2m(p.breakStart) + (t2m(p.breakStart) < p.from ? 1440 : 0) <= t
        && t < t2m(p.breakStart) + (t2m(p.breakStart) < p.from ? 1440 : 0) + p.lunchMins).length;
      return { t: m2t(t), req: req[i], present: pres.length, working: pres.length - onBreak, onBreak };
    });
    const bad = iv.filter(r => r.req && r.working < r.req);
    return { iv, under: bad.map(r => r.t), deficit: bad.reduce((a, r) => a + r.req - r.working, 0),
      minPct: Math.min(...iv.filter(r => r.req).map(r => r.working / r.req * 100)) };
  };
  const real = (p, breakStart) => ({ ...p, from: p.as, to: p.ae, breakStart });
  // para pickBreak: sesión con su horario real
  const asSession = (p, breakStart) => ({ userId: p.userId, start: m2t(p.as), end: m2t(p.ae), lunchMins: lunchFor(m2t(p.as), m2t(p.ae)), breakStart });

  const out = { day, file: path.basename(file), nomina: people.length, presentes: present.length, scen: {} };
  out.scen.sinBreaks = evaluate(present.map(p => real(p, null)));
  out.scen.reales = evaluate(present.map(p => real(p, p.realBreak)));

  // Plan de la noche anterior, como planDay: toda la nómina con su jornada, en orden de entrada
  const plan = people.map(p => ({ userId: p.userId, start: p.start, end: p.end, lunchMins: p.lunchMins, breakStart: null }))
    .sort((a, b) => t2m(a.start) - t2m(b.start) || a.userId.localeCompare(b.userId, undefined, { numeric: true }));
  for (const p of plan) p.breakStart = pickBreak(p.userId, p.start, p.end, p.lunchMins, plan, reqMap);
  const planOf = Object.fromEntries(plan.map(p => [p.userId, p.breakStart]));
  out.scen.plan = evaluate(present.map(p => real(p, p.as === p.sm && p.ae === p.em ? planOf[p.userId] : null)));

  // La app en vivo. Cada uno entra a su hora real: si coincide con su jornada confirma el plan; si no,
  // se le asigna al entrar. Cada salida reasigna los breaks pendientes de los que siguen logueados.
  // anticipa=false: como era antes (solo cuenta logueados y mueve también en empates).
  // anticipa=true: como ahora (cuenta a los que todavía no entraron y solo mueve si mejora).
  const live = anticipa => {
    const ses = new Map(); // userId → sesión (mientras está logueado)
    const done = [];
    let moved = 0, missed = 0;
    const later = now => anticipa ? plan.filter(p => t2m(p.start) > now && !ses.has(p.userId) && !done.some(d => d.userId === p.userId)) : [];
    const others = now => [...ses.values(), ...later(now)];
    const events = [];
    for (const p of present) { events.push({ t: p.as, kind: 'in', p }); events.push({ t: p.ae, kind: 'out', p }); }
    events.sort((a, b) => a.t - b.t || (a.kind === 'out' ? -1 : 1));
    for (const ev of events) {
      const now = ev.t;
      if (ev.kind === 'in') {
        const confirms = ev.p.as === ev.p.sm && ev.p.ae === ev.p.em;
        const s = asSession(ev.p, confirms ? planOf[ev.p.userId] : null);
        ses.set(ev.p.userId, s);
        if (!s.breakStart && s.lunchMins) {
          s.breakStart = pickBreak(s.userId, s.start, s.end, s.lunchMins, others(now), reqMap, reqMap, now);
          if (!s.breakStart) missed++;
        }
        continue;
      }
      const s = ses.get(ev.p.userId); ses.delete(ev.p.userId); done.push(s);
      for (const o of ses.values()) {
        if (!o.breakStart || t2m(o.breakStart) <= now) continue; // ya empezó o pasó
        const nb = pickBreak(o.userId, o.start, o.end, o.lunchMins, others(now), reqMap, reqMap, now, anticipa ? o.breakStart : null);
        if (nb && nb !== o.breakStart) { o.breakStart = nb; moved++; }
      }
    }
    const byId = Object.fromEntries(done.map(s => [s.userId, s.breakStart]));
    return { ...evaluate(present.map(p => real(p, byId[p.userId] ?? null))), moved, missed };
  };
  out.scen.appAntes = live(false);
  out.scen.appAhora = live(true);

  // Mejor reparto posible (búsqueda local sobre los horarios permitidos de cada uno): minimiza el faltante
  // total y, a igualdad, maximiza el peor porcentaje. Sirve de referencia, no es lo que hace la app.
  const opt = present.map(p => ({ ...asSession(p, null), from: p.as, to: p.ae }));
  const slotsOf = p => {
    const lo = p.from + 90, hi = p.to - p.lunchMins - 90;
    if (lo > hi) return [Math.max(p.from + 90, Math.min(Math.round((p.from + p.to - p.lunchMins) / 2 / 30) * 30, hi))];
    const r = []; for (let x = Math.ceil(lo / 30) * 30; x <= Math.floor(hi / 30) * 30; x += 30) r.push(x); return r;
  };
  for (const p of opt) if (p.lunchMins) p.breakStart = m2t(slotsOf(p)[0]);
  const score = () => { const e = evaluate(opt); return [e.deficit, -e.minPct]; };
  let cur = score(), improved = true;
  while (improved) {
    improved = false;
    for (const p of opt) {
      if (!p.lunchMins) continue;
      for (const x of slotsOf(p)) {
        const prev = p.breakStart; p.breakStart = m2t(x);
        const sc = score();
        if (sc[0] < cur[0] || (sc[0] === cur[0] && sc[1] < cur[1] - 1e-9)) { cur = sc; improved = true; } else p.breakStart = prev;
      }
    }
  }
  out.scen.optimo = evaluate(opt);
  return out;
};

// ── Informe ──
const LABEL = {
  sinBreaks: 'Sin breaks (techo: la gente que vino)', reales: 'Breaks que se tomaron', plan: 'Plan de la noche anterior',
  appAntes: 'App en vivo, como era antes', appAhora: 'App en vivo, como es ahora', optimo: 'Mejor reparto posible',
};
const results = args.map(emulate);
const md = [];
md.push(`# Emulación de jornadas con el algoritmo de breaks`, '', `Requerido: ${path.basename(reqFile)} (×2, redondeado hacia arriba). Generado el ${new Date().toISOString().slice(0, 10)}.`, '');
if (results.length > 1) {
  md.push('## Resumen', '', '| Día | Archivo | Presentes | Imposibles (faltaba gente aun sin breaks) | Breaks reales | App antes | App ahora | Mejor posible |', '|---|---|---|---|---|---|---|---|');
  for (const r of results) {
    const c = k => `${r.scen[k].under.length} int. / ${r.scen[k].deficit} pers.`;
    md.push(`| ${r.day} | ${r.file} | ${r.presentes}/${r.nomina} | ${c('sinBreaks')} | ${c('reales')} | ${c('appAntes')} | ${c('appAhora')} | ${c('optimo')} |`);
  }
  md.push('');
}
for (const r of results) {
  md.push(`## ${r.day} (${r.file})`, '', `Nómina ${r.nomina}, presentes ${r.presentes}, ausentes ${r.nomina - r.presentes}.`, '');
  md.push('| Escenario | Intervalos debajo del 100% | Faltante total (personas×intervalo) | Peor % | Breaks movidos | Sin break |', '|---|---|---|---|---|---|');
  for (const [k, v] of Object.entries(r.scen)) {
    md.push(`| ${LABEL[k]} | ${v.under.length}${v.under.length ? ` (${v.under.join(', ')})` : ''} | ${v.deficit} | ${Math.round(v.minPct)}% | ${v.moved ?? ''} | ${v.missed ?? ''} |`);
  }
  md.push('', 'Trabajando por intervalo (entre paréntesis, en break):', '',
    '| Intervalo | Requerido | Presentes | Breaks reales | App antes | App ahora | Mejor posible |', '|---|---|---|---|---|---|---|');
  for (let i = 0; i < 48; i++) {
    const g = k => r.scen[k].iv[i];
    if (!g('sinBreaks').req && !g('sinBreaks').present) continue;
    const c = k => `${g(k).working} (${g(k).onBreak})${g(k).req && g(k).working < g(k).req ? ' ⚠' : ''}`;
    md.push(`| ${g('sinBreaks').t} | ${g('sinBreaks').req} | ${g('sinBreaks').present} | ${c('reales')} | ${c('appAntes')} | ${c('appAhora')} | ${c('optimo')} |`);
  }
  md.push('');
}
const text = md.join('\n');
if (mdFile) { fs.writeFileSync(mdFile, text); console.log(`Informe: ${mdFile}`); }
for (const r of results) {
  console.log(`\n${r.day} (${r.file}): ${r.presentes}/${r.nomina} presentes`);
  console.table(Object.fromEntries(Object.entries(r.scen).map(([k, v]) => [LABEL[k],
    { debajo: v.under.length, faltante: v.deficit, peorPct: Math.round(v.minPct), movidos: v.moved ?? '', sinBreak: v.missed ?? '' }])));
}
