'use strict';

/*
 * Editor de fotos do site. Marca os itens na foto com seta e número,
 * clicando nos quadrados da grade (como num captcha). O app do celular tem
 * o mesmo editor (lib/marcas_foto.dart), com a mesma conta.
 *
 * As marcas ficam no plano (no.marcasFotos[foto] = { w, h, grade, tam,
 * marcas }), separadas da foto, que continua a original e editável. Só ao
 * baixar (aqui) ou exportar (no app) a foto é achatada, com as setas
 * desenhadas, e reduzida para no máximo 300 KB.
 *
 * Fotos achatadas pela versão antiga deste editor têm as marcas num
 * comentário do JPEG ("LUBRISOUND {...}", com a original): ao editar uma
 * delas, a original volta para o plano e as marcas passam para o plano.
 *
 * Carregado antes do app.js: aqui em cima só há declarações.
 */

const FOTO_MAX = 300000; // bytes: 300 KB
const MARCA_JPEG = 'LUBRISOUND ';
const GRADES = [6, 10, 16]; // quadrados no lado maior da foto
const GRADE_PADRAO = 10;
const VERMELHO = '#e3201b';
const CORES_ITENS = ['#fce46f', '#7fd8a0', '#8fb4e0', '#ff9a8f', '#d4a6ff', '#ffbe76', '#6fdde0', '#f6a6cb', '#c4e07a', '#b9c4cf'];
const NOME_FOTO = /^[A-Za-z0-9_-]+\.jpg$/;

/* ================================================================ grade */

/** Colunas e linhas para [n] quadrados no lado maior: quadrados quase quadrados. */
function tamanhoGrade(n, W, H) {
  return W >= H
    ? { cols: n, rows: Math.max(1, Math.round((n * H) / W)) }
    : { cols: Math.max(1, Math.round((n * W) / H)), rows: n };
}

/** Quadrados marcados que se tocam (inclusive na diagonal) formam um grupo: uma seta por grupo. */
function grupos(celulas, cols, rows) {
  const ordem = [...celulas].sort((a, b) => a - b);
  const resto = new Set(ordem);
  const res = [];
  for (const ini of ordem) {
    if (!resto.has(ini)) continue;
    resto.delete(ini);
    const g = [ini];
    for (let k = 0; k < g.length; k++) {
      const c = g[k] % cols, r = Math.floor(g[k] / cols);
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const cc = c + dc, rr = r + dr;
          if (cc < 0 || rr < 0 || cc >= cols || rr >= rows) continue;
          const v = rr * cols + cc;
          if (resto.has(v)) {
            resto.delete(v);
            g.push(v);
          }
        }
      }
    }
    res.push(g.sort((a, b) => a - b));
  }
  return res;
}

/**
 * Passa as marcas para outra grade: fica marcado o quadrado novo que estava
 * pelo menos 40% coberto. Nenhum grupo some: se ficar sem quadrado, entra o
 * do meio dele.
 */
function mudarGrade(celulas, de, para) {
  const res = new Set();
  const wa = 1 / de.cols, ha = 1 / de.rows, wb = 1 / para.cols, hb = 1 / para.rows;
  for (let r = 0; r < para.rows; r++) {
    for (let c = 0; c < para.cols; c++) {
      const x0 = c * wb, y0 = r * hb, x1 = x0 + wb, y1 = y0 + hb;
      let area = 0;
      for (let rr = Math.floor(y0 / ha); rr <= Math.min(de.rows - 1, Math.floor((y1 - 1e-9) / ha)); rr++) {
        for (let cc = Math.floor(x0 / wa); cc <= Math.min(de.cols - 1, Math.floor((x1 - 1e-9) / wa)); cc++) {
          if (!celulas.has(rr * de.cols + cc)) continue;
          const ox = Math.min(x1, (cc + 1) * wa) - Math.max(x0, cc * wa);
          const oy = Math.min(y1, (rr + 1) * ha) - Math.max(y0, rr * ha);
          if (ox > 0 && oy > 0) area += ox * oy;
        }
      }
      if (area >= 0.4 * wb * hb) res.add(r * para.cols + c);
    }
  }
  for (const g of grupos(celulas, de.cols, de.rows)) {
    const dentro = g.some(i => {
      const x = ((i % de.cols) + 0.5) * wa, y = (Math.floor(i / de.cols) + 0.5) * ha;
      return res.has(Math.floor(y / hb) * para.cols + Math.floor(x / wb));
    });
    if (dentro) continue;
    const x = media(g.map(i => ((i % de.cols) + 0.5) * wa)), y = media(g.map(i => (Math.floor(i / de.cols) + 0.5) * ha));
    res.add(Math.min(para.rows - 1, Math.floor(y / hb)) * para.cols + Math.min(para.cols - 1, Math.floor(x / wb)));
  }
  return res;
}

/* ============================================================== desenho */

const media = v => v.reduce((s, x) => s + x, 0) / v.length;

/** Raio do círculo do número, proporcional à foto (o círculo tem ~1/5 do lado menor). */
const raioCirculo = (W, H, tam = 1) => Math.max(10, Math.round(Math.min(W, H) * 0.095 * tam));

/** Grossura da seta, proporcional à foto (não ao círculo). */
const larguraSeta = (W, H, tam = 1) => Math.max(2, Math.min(W, H) * 0.0064 * tam);

function distRet(x, y, [x0, y0, x1, y1]) {
  return Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1));
}

function distSeg(px, py, ax, ay, bx, by) {
  const vx = bx - ax, vy = by - ay, l = vx * vx + vy * vy;
  const t = l ? Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / l)) : 0;
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

function cruzam(a, b, c, d) {
  const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

/**
 * Onde fica o círculo de cada marca: perto dos seus quadrados, sem cobrir
 * quadrado marcado, sem encostar em outro círculo nem cruzar outra seta, de
 * preferência em cima. O que foi arrastado à mão (pos) fica onde está.
 */
function posicionarCirculos(marcas, W, H, r) {
  const res = marcas.map(m => (m.pos ? { x: m.pos[0] * W, y: m.pos[1] * H } : null));
  const margem = r * 1.25;
  const postos = res.filter(Boolean);
  const setas = [];
  marcas.forEach((m, i) => { if (res[i]) for (const p of m.pontas) setas.push([[res[i].x, res[i].y], p]); });
  // A área com quadrados marcados é onde está o equipamento, que costuma
  // passar dos quadrados: o círculo fica de fora e com folga.
  const q = marcas.flatMap(m => m.retangulos);
  const area = q.length
    ? [Math.min(...q.map(v => v[0])), Math.min(...q.map(v => v[1])),
      Math.max(...q.map(v => v[2])), Math.max(...q.map(v => v[3]))]
    : null;
  const folga = r * 3;
  marcas.forEach((m, i) => {
    if (res[i]) return;
    const ax = media(m.pontas.map(p => p[0])), ay = media(m.pontas.map(p => p[1]));
    let melhor = null;
    for (const d of [3, 3.8, 4.8, 6, 7.5, 9.5, 12]) {
      for (let k = 0; k < 24; k++) {
        const ang = (k * Math.PI) / 12;
        const x = ax + Math.cos(ang) * d * r, y = ay + Math.sin(ang) * d * r;
        if (x < margem || y < margem || x > W - margem || y > H - margem) continue;
        let custo = d * 0.6;
        if (area) {
          const fora = distRet(x, y, area);
          if (fora < folga) custo += ((folga - fora) / r) * 2.5;
        }
        marcas.forEach((o, j) => {
          for (const q of o.retangulos) if (distRet(x, y, q) < r * (j === i ? 1.4 : 1.1)) custo += j === i ? 5 : 3;
        });
        for (const p of postos) if (Math.hypot(p.x - x, p.y - y) < r * 2.8) custo += 40;
        for (const s of setas) if (distSeg(x, y, s[0][0], s[0][1], s[1][0], s[1][1]) < r * 1.1) custo += 6;
        for (const pt of m.pontas) {
          for (const p of postos) if (distSeg(p.x, p.y, x, y, pt[0], pt[1]) < r * 1.3) custo += 10;
          for (const s of setas) if (cruzam([x, y], pt, s[0], s[1])) custo += 6;
          marcas.forEach((o, j) => {
            if (j === i) return;
            for (let t = 0.2; t < 1; t += 0.2) {
              const sx = x + (pt[0] - x) * t, sy = y + (pt[1] - y) * t;
              if (o.retangulos.some(q => distRet(sx, sy, q) === 0)) custo += 0.8;
            }
          });
        }
        if (Math.sin(ang) > 0.35) custo += 0.7;
        if (!melhor || custo < melhor.custo - 1e-9) melhor = { x, y, custo };
      }
    }
    res[i] = melhor
      ? { x: melhor.x, y: melhor.y }
      : { x: Math.min(W - margem, Math.max(margem, ax)), y: Math.min(H - margem, Math.max(margem, ay - 3 * r)) };
    postos.push(res[i]);
    for (const p of m.pontas) setas.push([[res[i].x, res[i].y], p]);
  });
  return res;
}

/**
 * Tudo o que vai desenhado na foto. est: { W, H, cols, rows, tam,
 * marcas: [{ item, numero, celulas, pos }] }.
 */
function geometria(est) {
  const { W, H, cols, rows } = est;
  const cw = W / cols, ch = H / rows;
  const r = raioCirculo(W, H, est.tam);
  const lista = [];
  for (const m of [...est.marcas].sort((a, b) => a.numero - b.numero)) {
    const cel = [...m.celulas].filter(i => Number.isInteger(i) && i >= 0 && i < cols * rows).sort((a, b) => a - b);
    if (!cel.length) continue;
    lista.push({
      item: m.item,
      numero: m.numero,
      pos: m.pos || null,
      pontas: grupos(cel, cols, rows).map(g => [
        media(g.map(i => ((i % cols) + 0.5) * cw)),
        media(g.map(i => (Math.floor(i / cols) + 0.5) * ch)),
      ]),
      retangulos: cel.map(i => [(i % cols) * cw, Math.floor(i / cols) * ch, ((i % cols) + 1) * cw, (Math.floor(i / cols) + 1) * ch]),
    });
  }
  const centros = posicionarCirculos(lista, W, H, r);
  lista.forEach((m, i) => { m.centro = centros[i]; });
  return { r, lw: larguraSeta(W, H, est.tam), marcas: lista };
}

/** Setas vermelhas com contorno branco e círculos com o número, como nos planos impressos. */
function desenharMarcas(ctx, geo) {
  if (!geo?.marcas.length) return;
  const { r, lw } = geo;
  const halo = lw * 0.5, cab = lw * 3.2, meia = lw * 1.7;
  const setas = [];
  for (const m of geo.marcas) {
    for (const [tx, ty] of m.pontas) {
      const dx = tx - m.centro.x, dy = ty - m.centro.y, l = Math.hypot(dx, dy);
      if (l < r + cab * 1.2) continue;
      const ux = dx / l, uy = dy / l;
      setas.push({ sx: m.centro.x + ux * r, sy: m.centro.y + uy * r, tx, ty, ux, uy });
    }
  }
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [cor, extra] of [['#ffffff', halo * 2], [VERMELHO, 0]]) {
    ctx.strokeStyle = cor;
    ctx.fillStyle = cor;
    for (const s of setas) {
      const bx = s.tx - s.ux * cab, by = s.ty - s.uy * cab;
      ctx.lineWidth = lw + extra;
      ctx.beginPath();
      ctx.moveTo(s.sx, s.sy);
      ctx.lineTo(bx, by);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(s.tx, s.ty);
      ctx.lineTo(bx - s.uy * meia, by + s.ux * meia);
      ctx.lineTo(bx + s.uy * meia, by - s.ux * meia);
      ctx.closePath();
      if (extra) {
        ctx.lineWidth = extra;
        ctx.stroke();
      }
      ctx.fill();
    }
  }
  for (const m of geo.marcas) {
    const { x, y } = m.centro;
    ctx.beginPath();
    ctx.arc(x, y, r + halo, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, r - lw * 0.35, 0, Math.PI * 2);
    ctx.lineWidth = lw * 0.7;
    ctx.strokeStyle = VERMELHO;
    ctx.stroke();
    const txt = String(m.numero);
    ctx.font = `500 ${Math.round(r * (txt.length > 1 ? 1.05 : 1.3))}px system-ui, "Segoe UI", Roboto, Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const t = ctx.measureText(txt);
    ctx.fillStyle = VERMELHO;
    ctx.fillText(txt, x, y + ((t.actualBoundingBoxAscent || r * 0.8) - (t.actualBoundingBoxDescent || 0)) / 2);
  }
  ctx.restore();
}

/* ========================================================== JPEG e marcas */

/** Põe um comentário (segmento COM) no JPEG, logo depois dos APPn. */
function comComentarioJpeg(jpeg, comentario) {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error('Não é JPEG.');
  const n = comentario.length + 2;
  if (n > 0xffff) throw new Error('Marcas demais para guardar na foto.');
  let p = 2;
  while (p + 4 <= jpeg.length && jpeg[p] === 0xff && jpeg[p + 1] >= 0xe0 && jpeg[p + 1] <= 0xef) {
    p += 2 + ((jpeg[p + 2] << 8) | jpeg[p + 3]);
  }
  const out = new Uint8Array(jpeg.length + 2 + n);
  out.set(jpeg.subarray(0, p), 0);
  out.set([0xff, 0xfe, n >> 8, n & 0xff], p);
  out.set(comentario, p + 4);
  out.set(jpeg.subarray(p), p + 2 + n);
  return out;
}

/** As marcas guardadas no JPEG por este editor, ou null. */
function lerComentarioJpeg(bytes) {
  if (!bytes || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let p = 2;
  while (p + 4 <= bytes.length) {
    if (bytes[p] !== 0xff) return null;
    const m = bytes[p + 1];
    if (m === 0xff) { p++; continue; }
    if (m === 0xda || m === 0xd9) return null; // começou a imagem
    if ((m >= 0xd0 && m <= 0xd7) || m === 0x01) { p += 2; continue; }
    const len = (bytes[p + 2] << 8) | bytes[p + 3];
    if (m === 0xfe) {
      const texto = new TextDecoder().decode(bytes.subarray(p + 4, p + 2 + len));
      if (texto.startsWith(MARCA_JPEG)) {
        try { return JSON.parse(texto.slice(MARCA_JPEG.length)); } catch { return null; }
      }
    }
    p += 2 + len;
  }
  return null;
}

/** Marcas guardadas no plano, conferidas (o plano pode ter vindo de outra versão). */
function validarMarcas(m) {
  if (!m || !(m.w >= 1) || !(m.h >= 1)) return null;
  const grade = GRADES.includes(m.grade) ? m.grade : GRADE_PADRAO;
  const { cols, rows } = tamanhoGrade(grade, m.w, m.h);
  const marcas = [];
  for (const x of Array.isArray(m.marcas) ? m.marcas : []) {
    if (!x || typeof x.item !== 'string' || !Array.isArray(x.celulas)) continue;
    const celulas = x.celulas.filter(i => Number.isInteger(i) && i >= 0 && i < cols * rows);
    if (!celulas.length) continue;
    const pos = Array.isArray(x.pos) && x.pos.length === 2 && x.pos.every(v => typeof v === 'number' && v >= 0 && v <= 1) ? x.pos : null;
    marcas.push({ item: x.item, celulas, pos });
  }
  return {
    w: Math.round(m.w), h: Math.round(m.h), grade,
    tam: typeof m.tam === 'number' && m.tam >= 0.5 && m.tam <= 2 ? m.tam : 1,
    marcas,
  };
}

/** Número de cada item do equipamento (1, 2, 3… na ordem do plano). */
const numerosDosItens = dono => new Map((dono?.filhos || []).map((x, i) => [x.id, i + 1]));

/** Desenha as setas de [marcas] (do plano) por cima da foto já desenhada em ctx, com W×H. */
function desenharSetasDoPlano(ctx, W, H, marcas, numeros) {
  if (!marcas) return false;
  const { cols, rows } = tamanhoGrade(marcas.grade, W, H);
  const geo = geometria({
    W, H, cols, rows, tam: marcas.tam,
    marcas: marcas.marcas.filter(m => numeros.has(m.item))
      .map(m => ({ item: m.item, numero: numeros.get(m.item), celulas: m.celulas, pos: m.pos })),
  });
  desenharMarcas(ctx, geo);
  return geo.marcas.length > 0;
}

/** Foto com as setas desenhadas, numa tela do tamanho da foto. */
async function telaComSetas(bytes, marcas, numeros) {
  const img = await decodificar(bytes);
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const tem = desenharSetasDoPlano(ctx, img.width, img.height, marcas, numeros);
  return { canvas: c, tem };
}

/** A foto como sai ao baixar: achatada (com as setas) e com até 300 KB. */
async function fotoParaBaixar(bytes, marcas, numeros) {
  if (!marcas?.marcas.some(m => numeros.has(m.item)) && bytes.length <= FOTO_MAX) return bytes;
  const { canvas } = await telaComSetas(bytes, marcas, numeros);
  return jpegAte(canvas, FOTO_MAX);
}

/** Marcas lidas da foto, conferidas (a foto pode ter vindo de qualquer lugar). */
function validarMeta(m) {
  if (!m || m.v !== 1 || typeof m.original !== 'string' || !NOME_FOTO.test(m.original)) return null;
  const marcas = [];
  for (const x of Array.isArray(m.marcas) ? m.marcas : []) {
    if (!x || typeof x.item !== 'string' || !Array.isArray(x.celulas)) continue;
    const pos = Array.isArray(x.pos) && x.pos.length === 2 && x.pos.every(v => typeof v === 'number' && v >= 0 && v <= 1) ? x.pos : null;
    marcas.push({ item: x.item, celulas: x.celulas.filter(Number.isInteger), pos });
  }
  return {
    v: 1,
    original: m.original,
    grade: GRADES.includes(m.grade) ? m.grade : GRADE_PADRAO,
    tam: typeof m.tam === 'number' && m.tam >= 0.5 && m.tam <= 2 ? m.tam : 1,
    marcas,
  };
}

const kb = n => `${Math.round(n / 1000)} KB`;

function paraBlob(canvas, q) {
  return new Promise((ok, erro) => canvas.toBlob(b => (b ? ok(b) : erro(new Error('Não consegui gerar o JPEG.'))), 'image/jpeg', q));
}

function reduzirTela(c, f) {
  const n = document.createElement('canvas');
  n.width = Math.max(1, Math.round(c.width * f));
  n.height = Math.max(1, Math.round(c.height * f));
  const ctx = n.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(c, 0, 0, n.width, n.height);
  return n;
}

/** JPEG da tela com a melhor qualidade que cabe em [limite] bytes; se nem assim, diminui a foto. */
async function jpegAte(canvas, limite) {
  let c = canvas;
  for (let vez = 0; vez < 8; vez++) {
    const cheio = await paraBlob(c, 0.92);
    if (cheio.size <= limite) return new Uint8Array(await cheio.arrayBuffer());
    let lo = 0.5, hi = 0.92, melhor = null;
    for (let k = 0; k < 6; k++) {
      const q = (lo + hi) / 2;
      const b = await paraBlob(c, q);
      if (b.size <= limite) { melhor = b; lo = q; } else hi = q;
    }
    if (!melhor) {
      const b = await paraBlob(c, 0.5);
      if (b.size <= limite) melhor = b;
      else {
        c = reduzirTela(c, Math.max(0.5, Math.min(0.92, Math.sqrt(limite / b.size))));
        continue;
      }
    }
    return new Uint8Array(await melhor.arrayBuffer());
  }
  throw new Error('Não consegui deixar a foto com até 300 KB.');
}

const decodificar = bytes => createImageBitmap(new Blob([bytes]));

/* =============================================================== editor */

let ed = null; // edição aberta
let aberturas = 0; // a foto que chegou por último é a da janela aberta

const corItem = numero => CORES_ITENS[(numero - 1) % CORES_ITENS.length];

function marcaDe(e, id) {
  let m = e.marcas.get(id);
  if (!m) e.marcas.set(id, (m = { celulas: new Set(), pos: null }));
  return m;
}

function estadoGeometria(e) {
  return {
    W: e.W, H: e.H, cols: e.cols, rows: e.rows, tam: e.tam,
    marcas: e.itens.filter(it => e.marcas.get(it.id)?.celulas.size)
      .map(it => ({ item: it.id, numero: it.numero, celulas: e.marcas.get(it.id).celulas, pos: e.marcas.get(it.id).pos })),
  };
}

function guardarPasso(e) {
  e.historico.push({
    grade: e.grade, cols: e.cols, rows: e.rows, tam: e.tam,
    marcas: [...e.marcas].map(([k, m]) => [k, [...m.celulas], m.pos && [...m.pos]]),
  });
  if (e.historico.length > 200) e.historico.shift();
  e.mudou = true;
}

function desfazer() {
  const e = ed;
  const s = e?.historico.pop();
  if (!s) return;
  Object.assign(e, { grade: s.grade, cols: s.cols, rows: s.rows, tam: s.tam });
  e.marcas = new Map(s.marcas.map(([k, c, p]) => [k, { celulas: new Set(c), pos: p }]));
  atualizarEditor();
}

async function abrirEditor(idNo, idEq, nome) {
  const a = app.atual;
  if (!a || ed) return;
  const n = acharNo(a.doc, idNo)?.no;
  if (!n) return;
  const eq = idEq ? acharNo(a.doc, idEq)?.no : null;
  const dono = eq || n;
  const janela = $('#janela-editor');
  const canvas = $('#tela-editor');
  $('#titulo-editor').textContent = `${eq ? 'Foto do item' : 'Foto do equipamento'} · ${n.nome}`;
  $('#info-editor').textContent = 'Abrindo a foto…';
  $('#erro-editor').textContent = '';
  $('#itens-editor').replaceChildren();
  $('#salvar-editor').disabled = true;
  canvas.width = canvas.height = 1;
  canvas.style.width = canvas.style.height = '0';
  janela.showModal();
  const vez = ++aberturas;
  try {
    const atual = await abrirFoto(nome);
    // Foto achatada pela versão antiga do editor: volta para a original.
    let meta = validarMeta(lerComentarioJpeg(atual.bytes));
    let base = atual;
    if (meta && meta.original !== nome) {
      try {
        base = await abrirFoto(meta.original);
      } catch (err) {
        if (err.tipo !== 'naoachou') throw err;
        meta = null; // a original sumiu: edita por cima desta
      }
    } else meta = null;
    if (!meta) meta = validarMarcas(n.marcasFotos?.[nome]);
    const img = await decodificar(base.bytes);
    if (!janela.open || ed || vez !== aberturas) return;
    const itens = (dono.filhos || []).map((x, i) => ({ id: x.id, nome: x.nome || 'Item', numero: i + 1 }));
    const grade = meta?.grade ?? GRADE_PADRAO;
    const { cols, rows } = tamanhoGrade(grade, img.width, img.height);
    ed = {
      idNo, idEq, nome, original: meta?.original || nome,
      img, W: img.width, H: img.height, grade, cols, rows, tam: meta?.tam ?? 1,
      itens, marcas: new Map(), ativo: null, historico: [], mudou: false, verGrade: true,
      canvas, ctx: canvas.getContext('2d'), geo: null, gesto: null, salvando: false,
    };
    for (const m of meta?.marcas || []) {
      if (!itens.some(it => it.id === m.item)) continue; // item apagado
      const cel = new Set(m.celulas.filter(i => i >= 0 && i < cols * rows));
      if (cel.size) ed.marcas.set(m.item, { celulas: cel, pos: m.pos });
    }
    ed.ativo = eq && itens.some(it => it.id === n.id) ? n.id : itens[0]?.id ?? null;
    canvas.width = ed.W;
    canvas.height = ed.H;
    $('#ver-grade').checked = true;
    $('#info-editor').textContent = '';
    $('#salvar-editor').disabled = false;
    ajustarTela();
    atualizarEditor();
  } catch (err) {
    if (vez !== aberturas) return;
    $('#info-editor').textContent = '';
    $('#erro-editor').textContent = err.tipo === 'naoachou' ? 'Foto ainda não chegou à nuvem.' : err.message || String(err);
    if (!(err instanceof ErroSite)) console.error(err);
  }
}

/** Foto do tamanho que cabe no espaço, sem esticar. */
function ajustarTela() {
  const e = ed;
  if (!e) return;
  const p = $('#palco-editor');
  const k = Math.min((p.clientWidth - 24) / e.W, (p.clientHeight - 24) / e.H);
  if (!(k > 0)) return;
  e.canvas.style.width = `${Math.floor(e.W * k)}px`;
  e.canvas.style.height = `${Math.floor(e.H * k)}px`;
  desenharEditor();
}

function atualizarEditor() {
  const e = ed;
  if (!e) return;
  e.geo = geometria(estadoGeometria(e));
  desenharEditor();
  desenharItensEditor();
  for (const b of document.querySelectorAll('#grade-editor button')) {
    b.setAttribute('aria-pressed', String(Number(b.dataset.grade) === e.grade));
  }
  $('#desfazer-editor').disabled = !e.historico.length;
}

function desenharEditor() {
  const e = ed;
  if (!e) return;
  const ctx = e.ctx;
  ctx.clearRect(0, 0, e.W, e.H);
  ctx.drawImage(e.img, 0, 0, e.W, e.H);
  const esc = e.W / (e.canvas.getBoundingClientRect().width || e.W); // pixels da foto por pixel da tela
  if (e.verGrade) {
    const cw = e.W / e.cols, ch = e.H / e.rows;
    for (const it of e.itens) {
      const m = e.marcas.get(it.id);
      if (!m?.celulas.size) continue;
      const ativo = it.id === e.ativo;
      ctx.fillStyle = corItem(it.numero) + (ativo ? '73' : '40');
      for (const i of m.celulas) ctx.fillRect((i % e.cols) * cw, Math.floor(i / e.cols) * ch, cw, ch);
      if (ativo) {
        ctx.strokeStyle = corItem(it.numero);
        ctx.lineWidth = 2.5 * esc;
        for (const i of m.celulas) {
          ctx.strokeRect((i % e.cols) * cw + 1.5 * esc, Math.floor(i / e.cols) * ch + 1.5 * esc, cw - 3 * esc, ch - 3 * esc);
        }
      }
    }
    ctx.beginPath();
    for (let c = 1; c < e.cols; c++) { ctx.moveTo(c * cw, 0); ctx.lineTo(c * cw, e.H); }
    for (let r = 1; r < e.rows; r++) { ctx.moveTo(0, r * ch); ctx.lineTo(e.W, r * ch); }
    ctx.strokeStyle = 'rgba(0,0,0,.45)';
    ctx.lineWidth = 3 * esc;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.75)';
    ctx.lineWidth = 1.2 * esc;
    ctx.stroke();
  }
  desenharMarcas(ctx, e.geo);
}

function desenharItensEditor() {
  const e = ed;
  const lista = $('#itens-editor');
  if (!e.itens.length) {
    lista.replaceChildren(el('li', { class: 'vazio', text: 'Nenhum item neste equipamento' }));
    return;
  }
  lista.replaceChildren(...e.itens.map(it => {
    const m = e.marcas.get(it.id);
    const setas = m?.celulas.size ? grupos(m.celulas, e.cols, e.rows).length : 0;
    const ativo = it.id === e.ativo;
    const num = el('span', { class: 'num', text: String(it.numero) });
    num.style.setProperty('--cor', corItem(it.numero));
    return el('li', { class: `item-editor${ativo ? ' ativo' : ''}` },
      el('button', {
        class: 'escolher', type: 'button', 'aria-pressed': String(ativo),
        title: it.numero <= 9 ? `Marcar ${it.nome} (tecla ${it.numero})` : `Marcar ${it.nome}`,
        onclick: () => { e.ativo = it.id; atualizarEditor(); },
      }, num, el('span', { class: 'nome', text: it.nome }), setas > 0 && el('span', { class: 'info', text: plural(setas, 'seta', 'setas') })),
      setas > 0 && el('button', {
        class: 'icone perigo', type: 'button', title: `Tirar as setas de ${it.nome}`, 'aria-label': `Tirar as setas de ${it.nome}`,
        onclick: () => { guardarPasso(e); e.marcas.delete(it.id); atualizarEditor(); },
      }, icone('lixo')));
  }));
}

function pontoNaFoto(e, ev) {
  const q = e.canvas.getBoundingClientRect();
  return { x: ((ev.clientX - q.left) / q.width) * e.W, y: ((ev.clientY - q.top) / q.height) * e.H };
}

function celulaEm(e, x, y) {
  const c = Math.floor(x / (e.W / e.cols)), r = Math.floor(y / (e.H / e.rows));
  return c < 0 || r < 0 || c >= e.cols || r >= e.rows ? -1 : r * e.cols + c;
}

function circuloEm(e, x, y) {
  const g = e.geo;
  if (!g) return null;
  for (let i = g.marcas.length - 1; i >= 0; i--) {
    const m = g.marcas[i];
    if (Math.hypot(m.centro.x - x, m.centro.y - y) <= g.r * 1.2) return m;
  }
  return null;
}

function pintar(e, g, i) {
  if (i < 0 || i === g.ultima) return false;
  g.ultima = i;
  const m = marcaDe(e, e.ativo);
  if (g.por) m.celulas.add(i);
  else m.celulas.delete(i);
  if (!m.celulas.size) m.pos = null;
  return true;
}

function aoApertar(ev) {
  const e = ed;
  if (!e || ev.button > 0) return;
  const { x, y } = pontoNaFoto(e, ev);
  const m = circuloEm(e, x, y);
  if (m) {
    e.ativo = m.item;
    e.gesto = { tipo: 'mover', item: m.item, dx: m.centro.x - x, dy: m.centro.y - y, guardado: false };
  } else {
    const i = celulaEm(e, x, y);
    if (i < 0 || !e.ativo) return;
    guardarPasso(e);
    e.gesto = { tipo: 'pintar', por: !marcaDe(e, e.ativo).celulas.has(i), ultima: -1, x, y };
    pintar(e, e.gesto, i);
  }
  e.canvas.setPointerCapture(ev.pointerId);
  ev.preventDefault();
  atualizarEditor();
}

function aoMover(ev) {
  const e = ed;
  if (!e) return;
  const { x, y } = pontoNaFoto(e, ev);
  const g = e.gesto;
  if (!g) {
    e.canvas.style.cursor = circuloEm(e, x, y) ? 'grab' : e.ativo ? 'crosshair' : 'default';
    return;
  }
  if (g.tipo === 'mover') {
    if (!g.guardado) { guardarPasso(e); g.guardado = true; }
    const r = e.geo?.r || 0;
    const cx = Math.min(e.W - r, Math.max(r, x + g.dx)), cy = Math.min(e.H - r, Math.max(r, y + g.dy));
    marcaDe(e, g.item).pos = [cx / e.W, cy / e.H];
    atualizarEditor();
    return;
  }
  // Arrastando rápido: passa por todos os quadrados do caminho.
  const passo = Math.min(e.W / e.cols, e.H / e.rows) / 3;
  const n = Math.max(1, Math.ceil(Math.hypot(x - g.x, y - g.y) / passo));
  let mudou = false;
  for (let k = 1; k <= n; k++) mudou = pintar(e, g, celulaEm(e, g.x + ((x - g.x) * k) / n, g.y + ((y - g.y) * k) / n)) || mudou;
  g.x = x;
  g.y = y;
  if (mudou) atualizarEditor();
}

function aoSoltar() {
  if (!ed?.gesto) return;
  ed.gesto = null;
  atualizarEditor();
}

/** Dois cliques no círculo: ele volta para o lugar automático. */
function aoDoisCliques(ev) {
  const e = ed;
  if (!e) return;
  const { x, y } = pontoNaFoto(e, ev);
  const m = circuloEm(e, x, y);
  if (!m || !marcaDe(e, m.item).pos) return;
  guardarPasso(e);
  marcaDe(e, m.item).pos = null;
  atualizarEditor();
}

function mudarGradeEditor(n) {
  const e = ed;
  if (!e || n === e.grade) return;
  guardarPasso(e);
  const nova = tamanhoGrade(n, e.W, e.H);
  for (const m of e.marcas.values()) m.celulas = mudarGrade(m.celulas, { cols: e.cols, rows: e.rows }, nova);
  Object.assign(e, { grade: n, cols: nova.cols, rows: nova.rows });
  atualizarEditor();
}

function mudarTamanhoMarcas(passo) {
  const e = ed;
  if (!e) return;
  const t = Math.round(Math.min(1.9, Math.max(0.55, e.tam + passo)) * 100) / 100;
  if (t === e.tam) return;
  guardarPasso(e);
  e.tam = t;
  atualizarEditor();
}

function fecharEditor(semPerguntar = false) {
  const e = ed;
  if (e?.salvando) return;
  if (!semPerguntar && e?.mudou && !confirm('Sair sem salvar as setas?')) return;
  ed = null;
  const j = $('#janela-editor');
  if (j.open) j.close();
}

async function salvarEdicao() {
  const e = ed;
  if (!e || e.salvando) return;
  e.salvando = true;
  const botao = $('#salvar-editor');
  botao.disabled = true;
  botao.textContent = 'Salvando…';
  $('#erro-editor').textContent = '';
  try {
    // Só as marcas vão para o plano; a foto fica como está.
    const marcas = e.itens.filter(it => e.marcas.get(it.id)?.celulas.size).map(it => {
      const m = e.marcas.get(it.id);
      return { item: it.id, celulas: [...m.celulas].sort((a, b) => a - b), ...(m.pos ? { pos: m.pos } : {}) };
    });
    const op = {
      t: 'marcarFoto', id: e.idNo, foto: e.nome,
      marcas: marcas.length ? { w: e.W, h: e.H, grade: e.grade, tam: e.tam, marcas } : null,
    };
    if (e.original !== e.nome) op.original = e.original;
    if (!mudar(op, true)) throw new ErroSite('Essa foto saiu do plano enquanto você editava.');
    e.salvando = false;
    fecharEditor(true);
    const n = acharNo(app.atual.doc, e.idNo)?.no;
    if (n) mostrarFotos(n, e.idEq ? acharNo(app.atual.doc, e.idEq)?.no : undefined);
  } catch (err) {
    $('#erro-editor').textContent = err.message || String(err);
    if (!(err instanceof ErroSite)) console.error(err);
  } finally {
    e.salvando = false;
    botao.disabled = false;
    botao.textContent = 'Salvar';
  }
}

function ligarEditor() {
  const janela = $('#janela-editor');
  const canvas = $('#tela-editor');
  canvas.addEventListener('pointerdown', aoApertar);
  canvas.addEventListener('pointermove', aoMover);
  canvas.addEventListener('pointerup', aoSoltar);
  canvas.addEventListener('pointercancel', aoSoltar);
  canvas.addEventListener('dblclick', aoDoisCliques);
  janela.addEventListener('cancel', ev => { ev.preventDefault(); fecharEditor(); });
  janela.addEventListener('close', () => { ed = null; });
  $('#cancelar-editor').addEventListener('click', () => fecharEditor());
  $('#salvar-editor').addEventListener('click', salvarEdicao);
  $('#desfazer-editor').addEventListener('click', desfazer);
  $('#menor-editor').addEventListener('click', () => mudarTamanhoMarcas(-0.15));
  $('#maior-editor').addEventListener('click', () => mudarTamanhoMarcas(0.15));
  $('#ver-grade').addEventListener('change', ev => { if (ed) { ed.verGrade = ev.target.checked; desenharEditor(); } });
  for (const b of document.querySelectorAll('#grade-editor button')) {
    b.addEventListener('click', () => mudarGradeEditor(Number(b.dataset.grade)));
  }
  janela.addEventListener('keydown', ev => {
    const e = ed;
    if (!e) return;
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') {
      ev.preventDefault();
      desfazer();
    } else if (!ev.ctrlKey && !ev.metaKey && !ev.altKey && /^[1-9]$/.test(ev.key) && e.itens[Number(ev.key) - 1]) {
      e.ativo = e.itens[Number(ev.key) - 1].id;
      atualizarEditor();
    } else if (ev.key === 'g' || ev.key === 'G') {
      const v = $('#ver-grade');
      v.checked = !v.checked;
      e.verGrade = v.checked;
      desenharEditor();
    }
  });
  new ResizeObserver(() => ajustarTela()).observe($('#palco-editor'));
}

// Só para os testes no Node (no navegador não existe "module").
if (typeof module === 'object' && module.exports) {
  module.exports = {
    FOTO_MAX, tamanhoGrade, grupos, mudarGrade, raioCirculo, posicionarCirculos, geometria,
    comComentarioJpeg, lerComentarioJpeg, validarMeta, validarMarcas, numerosDosItens,
  };
}
