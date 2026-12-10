'use strict';

/*
 * Site do Lubrisound: mostra e edita os planos guardados no repositório
 * privado do GitHub (o mesmo que os celulares usam).
 *
 * Cada plano é um arquivo planos/<id>.json. O site guarda a lista de
 * mudanças ainda não gravadas; se o arquivo mudou no GitHub enquanto isso
 * (um celular enviou), ele lê a versão nova e refaz as mudanças por cima,
 * em vez de passar por cima do que veio do celular.
 */

/* ============================================================ utilidades */

const $ = (s, r = document) => r.querySelector(s);

function el(tag, props = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k === 'dataset') Object.assign(e.dataset, v);
    else if (k === 'value') e.value = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  e.append(...nos(filhos));
  return e;
}

/** Filhos válidos para append/replaceChildren (sem null/false). */
function nos(lista) {
  return lista.flat(Infinity).filter(f => f != null && f !== false)
    .map(f => (f instanceof Node ? f : document.createTextNode(String(f))));
}

const ICONES = {
  mais: 'M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z',
  lixo: 'M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z',
  foto: 'M9 3 7.17 5H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3.17L15 3H9zm3 5a5 5 0 1 1 0 10 5 5 0 0 1 0-10zm0 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  seta: 'M10 6 8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z',
  copiar: 'M16 1H4a2 2 0 0 0-2 2v14h2V3h12V1zm3 4H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2zm0 16H8V7h11v14z',
};

function icone(nome) {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', ICONES[nome]);
  p.setAttribute('fill-rule', 'evenodd');
  s.append(p);
  return s;
}

const normalizar = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const dois = n => String(n).padStart(2, '0');
const hora = () => { const d = new Date(); return `${dois(d.getHours())}:${dois(d.getMinutes())}`; };

/** Mesmo formato do app (hora local, sem fuso). */
function agoraLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}T` +
    `${dois(d.getHours())}:${dois(d.getMinutes())}:${dois(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, '0')}`;
}

function lerData(s) {
  if (typeof s !== 'string') return null;
  if (/(Z|[+-]\d\d:?\d\d)$/.test(s)) {
    const d = new Date(s.replace(/(\.\d{3})\d+/, '$1'));
    return isNaN(d) ? null : d;
  }
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d))?/.exec(s);
  return m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) : null;
}

function dataCurta(s) {
  const d = lerData(s);
  return d ? `${dois(d.getDate())}/${dois(d.getMonth() + 1)}/${d.getFullYear()} às ${dois(d.getHours())}:${dois(d.getMinutes())}` : '';
}

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

/** JSON com as chaves em ordem: compara conteúdo, não formatação. */
function canonico(o) {
  if (Array.isArray(o)) return `[${o.map(canonico).join(',')}]`;
  if (o && typeof o === 'object') {
    return `{${Object.keys(o).sort().map(k => `${JSON.stringify(k)}:${canonico(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(o);
}

function novoId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

async function emParalelo(itens, n, f) {
  const res = new Array(itens.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, itens.length) }, async () => {
    while (i < itens.length) {
      const k = i++;
      res[k] = await f(itens[k]);
    }
  }));
  return res;
}

/* ======================================================= configuração */

const GUARDADO = 'lubrisound.site';
const cfg = { repo: null, token: null, base: 'https://api.github.com' };

// Só para testar neste computador: ?api=http://127.0.0.1:porta/...
(function apiDeTeste() {
  const local = h => h === 'localhost' || h === '127.0.0.1';
  const p = new URLSearchParams(location.search).get('api');
  if (!p || !local(location.hostname)) return;
  try {
    const u = new URL(p);
    if (local(u.hostname)) cfg.base = u.href.replace(/\/$/, '');
  } catch { /* endereço inválido: fica o do GitHub */ }
})();

function lerGuardado() {
  for (const s of [sessionStorage, localStorage]) {
    try {
      const j = JSON.parse(s.getItem(GUARDADO) || 'null');
      if (j && typeof j.repo === 'string' && typeof j.token === 'string') return j;
    } catch { /* armazenamento bloqueado */ }
  }
  return null;
}

function guardar(j, lembrar) {
  try {
    (lembrar ? localStorage : sessionStorage).setItem(GUARDADO, JSON.stringify(j));
  } catch { /* sem armazenamento: vale só enquanto a página estiver aberta */ }
}

function esquecer() {
  for (const s of [sessionStorage, localStorage]) {
    try { s.removeItem(GUARDADO); } catch { /* nada */ }
  }
}

/* ================================================================ GitHub */

class ErroSite extends Error {
  constructor(mensagem, tipo = 'outro') {
    super(mensagem);
    this.tipo = tipo;
  }
}

function falha(st) {
  switch (st) {
    case 401: return new ErroSite('A chave de acesso não vale mais (errada ou vencida). Entre de novo.', 'chave');
    case 403: return new ErroSite('A chave não tem permissão (precisa de "Contents: Read and write"), ou o limite do GitHub foi atingido.', 'permissao');
    case 404: return new ErroSite('Não achei o repositório ou o arquivo, ou a chave não dá acesso a ele.', 'naoachou');
    case 409: case 422: return new ErroSite('O arquivo mudou no GitHub.', 'conflito');
    default: return new ErroSite(`O GitHub respondeu com erro ${st}.`);
  }
}

async function pedir(metodo, caminho, { corpo, cru, etag } = {}) {
  const h = {
    Authorization: `Bearer ${cfg.token}`,
    Accept: cru ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (etag) h['If-None-Match'] = etag;
  if (corpo) h['Content-Type'] = 'application/json';
  try {
    return await fetch(cfg.base + caminho, {
      method: metodo,
      headers: h,
      body: corpo ? JSON.stringify(corpo) : undefined,
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
    });
  } catch {
    throw new ErroSite('Sem conexão com o GitHub. Tentando de novo…', 'rede');
  }
}

const enderecoArquivo = c => c.split('/').map(encodeURIComponent).join('/');

function textoDeBase64(b64) {
  const bin = atob(b64.replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
}

function base64DeBytes(b) {
  let bin = '';
  for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(bin);
}

const base64DeTexto = texto => base64DeBytes(new TextEncoder().encode(texto));

function validarPlano(texto) {
  let j;
  try { j = JSON.parse(texto); } catch { j = null; }
  if (!j || j.app !== 'Lubrisound' || !Array.isArray(j.areas)) {
    throw new ErroSite('Arquivo que não é um plano do Lubrisound.', 'estragado');
  }
  return j;
}

async function verificar() {
  const r = await pedir('GET', `/repos/${cfg.repo}`);
  if (!r.ok) throw falha(r.status);
  const j = await r.json();
  if (j.private !== true) {
    throw new ErroSite('Esse repositório é público: qualquer um veria os seus planos. Use um privado.', 'publico');
  }
  if (!j.permissions || j.permissions.push !== true) throw falha(403);
}

let arvoreEtag = null;
let arvoreCache = null;

/** Arquivos do repositório (caminho → código). Perguntar de novo com o
 *  mesmo ETag não gasta o limite do GitHub. */
async function lerArvore() {
  const r = await pedir('GET', `/repos/${cfg.repo}/git/trees/HEAD?recursive=1`, { etag: arvoreCache ? arvoreEtag : null });
  if (r.status === 304 && arvoreCache) return { arvore: arvoreCache, mudou: false };
  if (r.status === 409) return { arvore: (arvoreCache = {}), mudou: true }; // repositório vazio
  if (!r.ok) throw falha(r.status);
  const j = await r.json();
  const m = {};
  for (const e of j.tree || []) if (e.type === 'blob') m[e.path] = e.sha;
  arvoreCache = m;
  arvoreEtag = r.headers.get('ETag');
  return { arvore: m, mudou: true };
}

const versoes = new Map(); // código → plano (cada versão é imutável)

async function lerVersao(sha) {
  if (versoes.has(sha)) return versoes.get(sha);
  const r = await pedir('GET', `/repos/${cfg.repo}/git/blobs/${sha}`, { cru: true });
  if (!r.ok) throw falha(r.status);
  const doc = validarPlano(await r.text());
  versoes.set(sha, doc);
  return doc;
}

/** Versão atual de um plano. Com [etag], devolve null se não mudou. */
async function lerArquivoPlano(caminho, etag) {
  const r = await pedir('GET', `/repos/${cfg.repo}/contents/${enderecoArquivo(caminho)}`, { etag });
  if (r.status === 304) return null;
  if (!r.ok) throw falha(r.status);
  const j = await r.json();
  let texto;
  if (j.encoding === 'base64' && j.content) {
    texto = textoDeBase64(j.content);
  } else {
    // Arquivo grande (mais de 1 MB): o conteúdo vem à parte.
    const r2 = await pedir('GET', `/repos/${cfg.repo}/git/blobs/${j.sha}`, { cru: true });
    if (!r2.ok) throw falha(r2.status);
    texto = await r2.text();
  }
  return { sha: j.sha, etag: r.headers.get('ETag'), doc: validarPlano(texto) };
}

async function gravarPlano(caminho, doc, sha) {
  const r = await pedir('PUT', `/repos/${cfg.repo}/contents/${enderecoArquivo(caminho)}`, {
    corpo: { message: `${doc.nome} (site)`, content: base64DeTexto(JSON.stringify(doc, null, 1)), sha },
  });
  if (r.status !== 200 && r.status !== 201) throw falha(r.status);
  return (await r.json()).content.sha;
}

const fotosAbertas = new Map(); // nome → { url (endereço local da imagem), bytes }

function guardarFotoAberta(nome, bytes) {
  const f = { url: URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' })), bytes };
  fotosAbertas.set(nome, f);
  return f;
}

async function abrirFoto(nome) {
  if (fotosAbertas.has(nome)) return fotosAbertas.get(nome);
  const r = await pedir('GET', `/repos/${cfg.repo}/contents/fotos/${encodeURIComponent(nome)}`, { cru: true });
  if (!r.ok) throw falha(r.status);
  return guardarFotoAberta(nome, new Uint8Array(await r.arrayBuffer()));
}

/** Foto nova (nome que ainda não existe na nuvem). */
async function gravarFoto(nome, bytes) {
  const r = await pedir('PUT', `/repos/${cfg.repo}/contents/fotos/${encodeURIComponent(nome)}`, {
    corpo: { message: 'Foto editada (site)', content: base64DeBytes(bytes) },
  });
  if (r.status !== 200 && r.status !== 201) throw falha(r.status);
}

/* ================================================================ plano */

const ROTULO = { area: 'Área', setor: 'Setor', conjunto: 'Conjunto', equipamento: 'Equipamento', item: 'Item' };
const NOVO = { area: 'Nova área', setor: 'Novo setor', conjunto: 'Novo conjunto', equipamento: 'Novo equipamento', item: 'Novo item' };
const CAMPOS = [
  ['servico', 'Serviço'], ['frequencia', 'Frequência'], ['execucao', 'Execução'], ['dispositivo', 'Dispositivo'],
  ['norma', 'Norma'], ['lubrificante', 'Lubrificante'], ['quantidade', 'Quantidade'], ['volume', 'Volume'],
  ['observacoes', 'Observações'],
];

const LIGACOES = new Set(['de', 'do', 'da', 'dos', 'das', 'com', 'para', 'em', 'no', 'na', 'e', 'a', 'o']);

/** Singular, igual ao app ("Mancais LA" → "Mancal LA"). */
function singular(nome) {
  let ligou = false;
  return String(nome).split(' ').map(p => {
    if (ligou || (ligou = LIGACOES.has(p.toLowerCase()))) return p;
    if (p.length <= 3 || /\d/.test(p) || p === p.toUpperCase()) return p;
    const l = p.toLowerCase();
    const corta = (n, fim) => p.slice(0, p.length - n) + fim;
    if (l.endsWith('ões') || l.endsWith('ães')) return corta(3, 'ão');
    if (l.endsWith('ais')) return corta(3, 'al');
    if (l.endsWith('éis') || l.endsWith('eis')) return corta(3, 'el');
    if (l.endsWith('óis') || l.endsWith('ois')) return corta(3, 'ol');
    if (l.endsWith('uis')) return corta(3, 'ul');
    if (l.endsWith('ns')) return corta(2, 'm');
    if (l.endsWith('res') || l.endsWith('zes')) return corta(2, '');
    if (l.endsWith('s') && !l.endsWith('ss')) return corta(1, '');
    return p;
  }).join(' ');
}

const chaveNome = s => normalizar(singular(String(s).trim()));
const nomeUsado = (nome, lista, excetoId) => lista.some(x => x.id !== excetoId && chaveNome(x.nome) === chaveNome(nome));

/** "Dobradeira 1" → "Dobradeira 2"; "Cilindro" → "Cilindro 2". */
function proximoNome(nome, lista) {
  const m = /^(.*?)(\d+)$/.exec(String(nome).trim());
  const base = m ? m[1] : `${String(nome).trim()} `;
  let n = m ? Number(m[2]) + 1 : 2;
  while (nomeUsado(`${base}${n}`, lista)) n++;
  return `${base}${n}`;
}

/** Cópia com códigos novos e sem as fotos (são do equipamento de verdade). */
function copiarNo(no) {
  const c = structuredClone(no);
  const renovar = n => {
    n.id = novoId();
    delete n.fotos;
    delete n.fotosCodigo;
    delete n.codigo; // o celular dá um código novo
  delete n.tag;
  delete n.tagAuto;
    for (const s of n.servicos || []) { s.id = novoId(); delete s.codigo; }
    for (const f of n.filhos || []) renovar(f);
  };
  renovar(c);
  return c;
}

const caminhoPlano = id => `planos/${String(id).replace(/[^A-Za-z0-9_-]/g, '_')}.json`;

function todos(doc) {
  const r = [];
  const visitar = (lista, pai) => {
    for (const n of lista || []) {
      r.push({ no: n, pai, lista });
      visitar(n.filhos, n);
    }
  };
  visitar(doc.areas, null);
  return r;
}

const acharNo = (doc, id) => todos(doc).find(x => x.no.id === id) || null;

function acharServico(doc, id) {
  for (const { no } of todos(doc)) {
    const lista = no.servicos || [];
    const s = lista.find(x => x.id === id);
    if (s) return { serv: s, lista, no };
  }
  return null;
}

function contar(lista, nivel) {
  let c = 0;
  const v = l => { for (const n of l || []) { if (n.nivel === nivel) c++; v(n.filhos); } };
  v(lista);
  return c;
}

function contarServicos(lista) {
  let c = 0;
  const v = l => { for (const n of l || []) { c += (n.servicos || []).length; v(n.filhos); } };
  v(lista);
  return c;
}

/** "20 gr" × 2 → "40 gr" (igual ao app). Null se não der para calcular. */
function multiplicarQuantidade(q, vezes) {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*([^\d]*?)\s*$/.exec(q || '');
  if (!m) return null;
  const t = Math.round(Number(m[1].replace(',', '.')) * vezes * 1000) / 1000;
  const numero = String(t).replace('.', ',');
  return m[2] ? `${numero} ${m[2]}` : numero;
}

/** "1000 horas" → "41 dias" (para baixo; menos de um dia vira 1 dia), igual ao app. */
function frequenciaEmDias(texto) {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(?:horas?|hrs?|h)\s*$/i.exec(texto || '');
  if (!m) return texto;
  const dias = Math.max(1, Math.floor(Number(m[1].replace(',', '.')) / 24));
  return dias === 1 ? '1 dia' : `${dias} dias`;
}

const GRAMAS_POR_BOMBADA = 1.5;
const numeroBr = v => String(Math.round(v * 1000) / 1000).replace('.', ',');

/** Quantidade nas unidades do Lubrisoft (gr e lt), igual ao app. */
function quantidadePadrao(texto) {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(litros?|lts?|l|mililitros?|ml|gramas?|grs?|g|quilos?|kgs?|bombadas?)\s*$/i.exec(texto || '');
  if (!m) return texto;
  const v = Number(m[1].replace(',', '.'));
  const u = m[2].toLowerCase();
  if (u.startsWith('k') || u.startsWith('q')) return `${numeroBr(v * 1000)} gr`;
  if (u.startsWith('m')) return `${numeroBr(v / 1000)} lt`;
  if (u.startsWith('b')) return `${numeroBr(v * GRAMAS_POR_BOMBADA)} gr`;
  if (u.startsWith('l')) return `${numeroBr(v)} lt`;
  return `${numeroBr(v)} gr`;
}

/** Execução em 00:00 (segundos arredondam para cima), igual ao app. */
function execucaoPadrao(texto) {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(segundos?|seg|s|minutos?|min|horas?|h)\s*$/i.exec(texto || '');
  if (!m) return texto;
  const v = Number(m[1].replace(',', '.'));
  const u = m[2].toLowerCase();
  const min = u.startsWith('s') ? Math.max(1, Math.ceil(v / 60)) : u.startsWith('h') ? Math.round(v * 60) : Math.round(v);
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
}

const PADRONIZAR = { frequencia: t => frequenciaEmDias(t), execucao: t => execucaoPadrao(t), quantidade: t => quantidadePadrao(t), volume: t => quantidadePadrao(t) };

/** Volume = quantidade por ponto × número de itens. Só mexe em volume vazio
 *  ou já calculado; o digitado fica. */
function calcularVolumes(no) {
  const itens = no.quantidade;
  for (const s of no.servicos || []) {
    if (s.volume && !s.volumeAuto) continue;
    const v = itens >= 1 ? multiplicarQuantidade(s.quantidade, itens) : null;
    if (v != null) { s.volume = v; s.volumeAuto = true; }
    else if (s.volumeAuto) { s.volume = ''; delete s.volumeAuto; }
  }
}

/**
 * Aplica uma mudança no plano. Ao [reaplicar] por cima de uma versão nova
 * vinda do celular, apagar só vale se o celular não mexeu no que ia ser
 * apagado (op.antes). Devolve false se a mudança não coube.
 */
function aplicar(doc, op, reaplicar = false) {
  switch (op.t) {
    case 'nomePlano':
      doc.nome = op.valor;
      return true;
    case 'campoNo': {
      const a = acharNo(doc, op.id);
      if (!a) return false;
      if (op.campo === 'quantidade' && op.valor == null) delete a.no.quantidade;
      else a.no[op.campo] = op.valor;
      if (op.campo === 'quantidade') calcularVolumes(a.no);
      if (op.campo === 'nome') delete a.no.tagAuto; // o celular gera de novo pelo nome novo
      return true;
    }
    case 'campoServ': {
      const a = acharServico(doc, op.id);
      if (!a) return false;
      a.serv[op.campo] = PADRONIZAR[op.campo] ? PADRONIZAR[op.campo](op.valor) : op.valor;
      if (op.campo === 'volume') delete a.serv.volumeAuto; // digitado: vale o que foi escrito
      calcularVolumes(a.no);
      return true;
    }
    case 'novoNo': {
      let lista = doc.areas;
      if (op.pai != null) {
        const a = acharNo(doc, op.pai);
        if (!a) return false;
        lista = a.no.filhos || (a.no.filhos = []);
      }
      if (!lista.some(x => x.id === op.no.id)) {
        const i = op.depois ? lista.findIndex(x => x.id === op.depois) : -1;
        if (i >= 0) lista.splice(i + 1, 0, structuredClone(op.no));
        else lista.push(structuredClone(op.no));
      }
      return true;
    }
    case 'apagarNo': {
      const a = acharNo(doc, op.id);
      if (!a) return true;
      if (reaplicar && op.antes != null && canonico(a.no) !== op.antes) return false;
      a.lista.splice(a.lista.indexOf(a.no), 1);
      if (a.pai && !a.pai.filhos.length) delete a.pai.filhos;
      return true;
    }
    case 'novoServ': {
      const a = acharNo(doc, op.item);
      if (!a) return false;
      const l = a.no.servicos || (a.no.servicos = []);
      if (!l.some(s => s.id === op.serv.id)) l.push(structuredClone(op.serv));
      return true;
    }
    case 'apagarServ': {
      const a = acharServico(doc, op.id);
      if (!a) return true;
      if (reaplicar && op.antes != null && canonico(a.serv) !== op.antes) return false;
      a.lista.splice(a.lista.indexOf(a.serv), 1);
      if (!a.lista.length) delete a.no.servicos;
      return true;
    }
    case 'trocarFoto': { // foto editada no lugar da original, com o mesmo código F
      const a = acharNo(doc, op.id);
      const i = a ? (a.no.fotos || []).indexOf(op.antes) : -1;
      if (i < 0) return false; // a foto saiu do plano no celular
      a.no.fotos[i] = op.depois;
      const cods = a.no.fotosCodigo;
      if (cods && cods[op.antes] != null) {
        cods[op.depois] = cods[op.antes];
        delete cods[op.antes];
      }
      return true;
    }
    case 'marcarFoto': { // setas da foto, guardadas no plano (a foto não muda)
      const a = acharNo(doc, op.id);
      const fotos = a?.no.fotos || [];
      const i = fotos.indexOf(op.foto);
      if (i < 0) return false; // a foto saiu do plano no celular
      let nome = op.foto;
      if (op.original && op.original !== op.foto) {
        // Cópia achatada pelo editor antigo: a original volta, com o mesmo código F.
        nome = fotos[i] = op.original;
        const cods = a.no.fotosCodigo;
        if (cods && cods[op.foto] != null) {
          cods[nome] = cods[op.foto];
          delete cods[op.foto];
        }
        if (a.no.marcasFotos) delete a.no.marcasFotos[op.foto];
      }
      if (op.marcas) (a.no.marcasFotos ||= {})[nome] = structuredClone(op.marcas);
      else if (a.no.marcasFotos) delete a.no.marcasFotos[nome];
      if (a.no.marcasFotos && !Object.keys(a.no.marcasFotos).length) delete a.no.marcasFotos;
      return true;
    }
    default:
      return false;
  }
}

/* ============================================================== estado */

const app = {
  tela: null,
  planos: [], // { caminho, doc }
  listaCarregada: false,
  atual: null, // plano aberto
  fechados: new Set(), // conjuntos fechados
  filtro: '',
  filtroLista: '',
};

function status(tipo, texto) {
  const s = $('#status');
  s.className = `status ${tipo || ''}`;
  s.textContent = texto || '';
}

let timerAviso = null;

function avisar(msg) {
  let t = $('#aviso');
  if (!t) {
    t = el('div', { id: 'aviso', class: 'aviso', role: 'alert' });
    document.body.append(t);
  }
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(timerAviso);
  timerAviso = setTimeout(() => { t.hidden = true; }, 9000);
}

function tratarErro(e) {
  if (['chave', 'publico'].includes(e.tipo)) {
    sair(e.message);
    return;
  }
  status('erro', e.message || String(e));
  if (!(e instanceof ErroSite)) console.error(e);
}

function mostrarTela(nome) {
  for (const t of ['conectar', 'planos', 'plano']) $(`#tela-${t}`).hidden = t !== nome;
  app.tela = nome;
  $('#sair').hidden = nome === 'conectar';
}

/* ============================================================ conectar */

async function entrar(ev) {
  ev.preventDefault();
  const repo = $('#repo').value.trim();
  const token = $('#token').value.trim();
  const erro = $('#erro-conectar');
  erro.textContent = '';
  if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(repo)) { erro.textContent = 'Escreva o repositório assim: dono/nome.'; return; }
  if (!token) { erro.textContent = 'Cole a chave de acesso.'; return; }
  const botao = $('#form-conectar button');
  botao.disabled = true;
  cfg.repo = repo;
  cfg.token = token;
  try {
    await verificar();
    guardar({ repo, token }, $('#lembrar').checked);
    $('#token').value = '';
    if (location.hash !== '#/') location.hash = '#/';
    else await rotear();
  } catch (e) {
    cfg.token = null;
    erro.textContent = e.message;
  } finally {
    botao.disabled = false;
  }
}

function sair(mensagem) {
  const a = app.atual;
  if (!mensagem && a && (a.ops.length || a.salvando) &&
      !confirm('Ainda há mudanças sendo salvas. Sair mesmo assim? Elas se perdem.')) return;
  esquecer();
  cfg.token = null;
  app.atual = null;
  app.planos = [];
  app.listaCarregada = false;
  arvoreCache = null;
  versoes.clear();
  fecharEditor(true);
  for (const f of fotosAbertas.values()) URL.revokeObjectURL(f.url);
  fotosAbertas.clear();
  status();
  $('#repo').value = cfg.repo || '';
  $('#erro-conectar').textContent = mensagem || '';
  mostrarTela('conectar');
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
}

/* ============================================================== planos */

async function abrirLista() {
  mostrarTela('planos');
  app.atual = null;
  document.title = 'Lubrisound · Planos';
  if (!app.listaCarregada) $('#lista-planos').replaceChildren(el('p', { class: 'apagado', text: 'Carregando os planos…' }));
  else desenharLista();
  await atualizarLista();
}

async function atualizarLista() {
  try {
    const { arvore, mudou } = await lerArvore();
    if (!mudou && app.listaCarregada) return;
    const caminhos = Object.keys(arvore).filter(c => /^planos\/[^/]+\.json$/.test(c));
    const lidos = await emParalelo(caminhos, 4, async c => {
      try {
        return { caminho: c, doc: await lerVersao(arvore[c]) };
      } catch (e) {
        if (e.tipo === 'estragado') return null;
        throw e;
      }
    });
    app.planos = lidos.filter(Boolean)
      .sort((a, b) => (lerData(b.doc.atualizadoEm) || 0) - (lerData(a.doc.atualizadoEm) || 0));
    app.listaCarregada = true;
    if (app.tela === 'planos') {
      desenharLista();
      status('ok', 'Atualizado');
    }
  } catch (e) {
    tratarErro(e);
  }
}

function desenharLista() {
  const termo = normalizar(app.filtroLista.trim());
  const lista = app.planos.filter(p => !termo || normalizar(p.doc.nome).includes(termo));
  const grade = $('#lista-planos');
  if (!app.planos.length) {
    grade.replaceChildren(el('p', { class: 'apagado', text: 'Nenhum plano na nuvem ainda. Os planos aparecem aqui quando um celular conectado enviar.' }));
    return;
  }
  grade.replaceChildren(...nos([lista.map(({ caminho, doc }) => {
    const areas = doc.areas || [];
    return el('a', { class: 'cartao-plano', href: `#/plano/${encodeURIComponent(doc.id || caminho)}` },
      el('strong', { text: doc.nome || 'Plano' }),
      el('span', {
        text: `${plural(contar(areas, 'conjunto'), 'conjunto', 'conjuntos')} · ` +
          `${plural(contar(areas, 'equipamento'), 'equipamento', 'equipamentos')} · ` +
          `${plural(contarServicos(areas), 'serviço', 'serviços')}`,
      }),
      el('span', { text: `Atualizado em ${dataCurta(doc.atualizadoEm)}` }));
  }), !lista.length && el('p', { class: 'apagado', text: 'Nenhum plano com esse nome.' })]));
}

/* =============================================================== plano */

async function abrirPlano(id) {
  mostrarTela('plano');
  const caminho = caminhoPlano(id);
  if (app.atual?.caminho !== caminho) {
    app.atual = null;
    app.filtro = '';
    $('#busca-plano').value = '';
    $('#nome-plano').value = '';
    $('#resumo-plano').textContent = '';
    $('#arvore').replaceChildren(el('p', { class: 'apagado', text: 'Abrindo o plano…' }));
    try {
      const r = await lerArquivoPlano(caminho, null);
      app.atual = {
        caminho, sha: r.sha, etag: r.etag, doc: r.doc, base: structuredClone(r.doc),
        ops: [], salvando: false, lendo: false, antigos: new Set(),
      };
      // Plano grande: começa com os conjuntos fechados.
      app.fechados = new Set();
      if (contar(r.doc.areas, 'item') > 40) {
        for (const { no } of todos(r.doc)) if (no.nivel === 'conjunto') app.fechados.add(no.id);
      }
    } catch (e) {
      if (e.tipo === 'naoachou') {
        $('#arvore').replaceChildren(el('p', { class: 'erro', text: 'Esse plano não está na nuvem.' }));
        return;
      }
      tratarErro(e);
      return;
    }
  }
  desenharPlano();
  status('ok', 'Tudo salvo');
}

function resumo(doc) {
  const a = doc.areas || [];
  return `${plural(contar(a, 'conjunto'), 'conjunto', 'conjuntos')} · ` +
    `${plural(contar(a, 'equipamento'), 'equipamento', 'equipamentos')} · ` +
    `${plural(contar(a, 'item'), 'item', 'itens')} · ` +
    `${plural(contarServicos(a), 'serviço', 'serviços')} · atualizado em ${dataCurta(doc.atualizadoEm)}`;
}

/** Valores já usados em cada campo de serviço, para sugerir ao digitar. */
function preencherSugestoes(doc) {
  const sug = $('#sugestoes');
  const listas = CAMPOS.map(([k]) => {
    const vistos = new Set();
    for (const { no } of todos(doc)) for (const s of no.servicos || []) if (s[k]) vistos.add(s[k]);
    return el('datalist', { id: `sug-${k}` }, [...vistos].sort().slice(0, 300).map(v => el('option', { value: v })));
  });
  sug.replaceChildren(...listas);
}

function capturarFoco() {
  const e = document.activeElement;
  if (!e?.dataset?.chave) return null;
  return { chave: e.dataset.chave, valor: e.value, original: e.dataset.original, ini: e.selectionStart, fim: e.selectionEnd };
}

function restaurarFoco(f) {
  if (!f) return;
  const e = document.querySelector(`[data-chave="${CSS.escape(f.chave)}"]`);
  if (!e) return;
  if (f.valor !== f.original) e.value = f.valor; // o que estava sendo digitado continua
  e.focus({ preventScroll: true });
  try { e.setSelectionRange(f.ini, f.fim); } catch { /* campo sem seleção */ }
}

// Ao redesenhar, o campo em edição sai da página e o navegador avisa que
// ele "perdeu o foco": isso não é o usuário confirmando o que digitou.
let redesenhando = false;

function desenharPlano() {
  const a = app.atual;
  if (!a) return;
  redesenhando = true;
  try {
    desenharPlanoAgora(a);
  } finally {
    redesenhando = false;
  }
}

function desenharPlanoAgora(a) {
  const foco = capturarFoco();
  const d = a.doc;
  document.title = `${d.nome || 'Plano'} · Lubrisound`;
  const nome = $('#nome-plano');
  if (document.activeElement !== nome) nome.value = d.nome || '';
  nome.dataset.original = d.nome || '';
  $('#resumo-plano').textContent = resumo(d);
  preencherSugestoes(d);
  const filtrando = !!app.filtro.trim();
  const areas = d.areas || [];
  $('#arvore').replaceChildren(...nos([
    areas.map(n => vArea(n, filtrando)),
    !areas.length && el('p', { class: 'vazio', text: 'Plano vazio. Use "+ Área", ou grave pelo celular.' }),
  ]));
  if (filtrando) aplicarFiltro();
  restaurarFoco(foco);
}

function campo(valor, { chave, rotulo, classe = '', lista, aoSalvar, obrigatorio = false }) {
  const i = el('input', {
    class: `campo ${classe}`, value: valor ?? '', 'aria-label': rotulo, title: rotulo, autocomplete: 'off',
    spellcheck: 'false', list: lista, dataset: { chave, original: valor ?? '' },
  });
  i.addEventListener('keydown', ev => {
    if (ev.key === 'Enter') { ev.preventDefault(); i.blur(); }
    if (ev.key === 'Escape') { i.value = i.dataset.original; i.blur(); }
  });
  i.addEventListener('blur', () => {
    if (redesenhando) return;
    const v = i.value.trim();
    if (v === i.dataset.original) return;
    if (obrigatorio && !v) { i.value = i.dataset.original; return; }
    const antes = i.dataset.original;
    i.dataset.original = v;
    i.value = v;
    if (aoSalvar(v) === false) i.value = i.dataset.original = antes;
  });
  return i;
}

const vazio = texto => el('p', { class: 'vazio', text: texto });

function campoNome(n) {
  const rotulo = ROTULO[n.nivel] || 'Item';
  return campo(n.nome, {
    chave: `${n.id}:nome`, rotulo: `Nome: ${rotulo.toLowerCase()}`, classe: 'nome', obrigatorio: true,
    aoSalvar: v => {
      const a = acharNo(app.atual.doc, n.id);
      if (a && nomeUsado(v, a.lista, n.id)) {
        avisar(`Já existe "${v}" aqui. Complete o nome para diferenciar (ex.: LA, LOA, lado esquerdo).`);
        return false;
      }
      mudar({ t: 'campoNo', id: n.id, campo: 'nome', valor: v });
      return true;
    },
  });
}

function campoQuantidade(n) {
  const i = campo(n.quantidade == null ? '' : String(n.quantidade), {
    chave: `${n.id}:quantidade`, rotulo: `Quantidade de ${n.nome}`, classe: 'qtd',
    aoSalvar: v => {
      const q = v === '' ? null : Number.parseInt(v, 10);
      if (q !== null && (!Number.isFinite(q) || q < 1)) {
        i.value = i.dataset.original = n.quantidade == null ? '' : String(n.quantidade);
        return;
      }
      mudar({ t: 'campoNo', id: n.id, campo: 'quantidade', valor: q });
    },
  });
  i.inputMode = 'numeric';
  i.placeholder = 'qtd';
  return i;
}

function botaoAdicionar(pai, nivel) {
  return el('button', {
    class: 'icone', type: 'button', title: `Acrescentar ${ROTULO[nivel].toLowerCase()} em ${pai ? pai.nome : 'este plano'}`,
    onclick: () => adicionarNo(pai, nivel),
  }, icone('mais'), ROTULO[nivel]);
}

function botaoDuplicar(n) {
  return el('button', {
    class: 'icone', type: 'button', title: `Duplicar ${n.nome}`, 'aria-label': `Duplicar ${n.nome}`,
    onclick: () => duplicarNo(n),
  }, icone('copiar'));
}

function duplicarNo(n) {
  const a = acharNo(app.atual.doc, n.id);
  if (!a) return;
  const nome = prompt(`Nome da cópia de "${n.nome}" (fica logo abaixo, com tudo o que tem dentro, menos as fotos):`, proximoNome(n.nome, a.lista));
  if (nome == null || !nome.trim()) return;
  if (nomeUsado(nome, a.lista)) { avisar(`Já existe "${nome.trim()}" aqui. Escolha outro nome.`); return; }
  const copia = copiarNo(n);
  copia.nome = nome.trim();
  for (const x of [copia, ...todos({ areas: [copia] }).map(y => y.no)]) if (x.nivel === 'conjunto') app.fechados.delete(x.id);
  mudar({ t: 'novoNo', pai: a.pai ? a.pai.id : null, no: copia, depois: n.id }, true);
  focarNome(copia.id);
}

function botaoApagar(n) {
  return el('button', {
    class: 'icone perigo', type: 'button', title: `Apagar ${n.nome}`, 'aria-label': `Apagar ${n.nome}`,
    onclick: () => apagarNo(n),
  }, icone('lixo'));
}

function botaoFotos(n, eq) {
  const f = n.fotos || [];
  if (!f.length) return null;
  return el('button', {
    class: 'icone', type: 'button', title: `Ver ${plural(f.length, 'foto', 'fotos')} ${eq ? 'do item' : 'do equipamento'} ${n.nome}`, onclick: () => mostrarFotos(n, eq),
  }, icone('foto'), String(f.length));
}

const textoBusca = (...partes) => normalizar(partes.join(' '));

/** Código fixo (A01, S01, C001, E0001, I0001), dado pelo celular. */
/** Tag escrita, ou a gerada pelo nome no app (VENT.ESQ), ou o código. */
const tagOuCodigo = n => (n.tag || '').trim() || n.tagAuto || n.codigo || '';
const vCodigo = n => tagOuCodigo(n) ? el('span', { class: 'codigo', text: tagOuCodigo(n), title: (n.tag || n.tagAuto) ? `Tag (código ${n.codigo || '-'})` : 'Código' }) : null;

function vArea(n, filtrando) {
  const setores = n.filhos || [];
  return el('section', { class: 'area no', dataset: { id: n.id, busca: textoBusca(n.nome, n.codigo, n.tag) } },
    el('div', { class: 'linha' },
      el('span', { class: 'rotulo', text: 'Área -' }), vCodigo(n), campoNome(n),
      el('div', { class: 'acoes' }, botaoAdicionar(n, 'setor'), botaoDuplicar(n), botaoApagar(n))),
    setores.map(s => vSetor(s, filtrando)),
    !setores.length && vazio('Nenhum setor ainda'));
}

function vSetor(n, filtrando) {
  const conjuntos = n.filhos || [];
  return el('section', { class: 'setor no', dataset: { id: n.id, busca: textoBusca(n.nome, n.codigo, n.tag) } },
    el('div', { class: 'linha' },
      el('span', { class: 'rotulo', text: 'Setor -' }), vCodigo(n), campoNome(n),
      el('div', { class: 'acoes' }, botaoAdicionar(n, 'conjunto'), botaoDuplicar(n), botaoApagar(n))),
    conjuntos.map(c => vConjunto(c, filtrando)),
    !conjuntos.length && vazio('Nenhum conjunto ainda'));
}

function vConjunto(n, filtrando) {
  const aberto = filtrando || !app.fechados.has(n.id);
  const eqs = n.filhos || [];
  return el('section', { class: `conjunto no${aberto ? '' : ' fechado'}`, dataset: { id: n.id, busca: textoBusca(n.nome, n.codigo, n.tag) } },
    el('div', { class: 'cab-conjunto' },
      el('button', {
        class: 'abrir', type: 'button', 'aria-expanded': String(aberto),
        'aria-label': `${aberto ? 'Fechar' : 'Abrir'} o conjunto ${n.nome}`, onclick: () => alternar(n.id),
      }, icone('seta')),
      el('div', { class: 'titulo' },
        el('span', { class: 'rotulo', text: 'Conjunto' }),
        vCodigo(n),
        campoNome(n),
        el('span', {
          class: 'contagem',
          text: `${contar(eqs, 'equipamento')} equip. · ${contar(eqs, 'item')} itens · ${contarServicos(eqs)} serviços`,
        })),
      el('div', { class: 'acoes' }, botaoAdicionar(n, 'equipamento'), botaoDuplicar(n), botaoApagar(n))),
    aberto && el('div', { class: 'corpo' },
      eqs.map((e, i) => vEquipamento(e, i + 1)),
      !eqs.length && vazio('Nenhum equipamento ainda')));
}

function vEquipamento(n, numero) {
  const itens = n.filhos || [];
  return el('section', { class: 'equip no', dataset: { id: n.id, busca: textoBusca(n.nome, n.codigo, n.tag) } },
    el('div', { class: 'linha' },
      el('span', { class: 'rotulo', text: 'Equipamento:' }), el('span', { class: 'numero', text: `${numero} -` }), vCodigo(n), campoNome(n),
      el('div', { class: 'acoes' }, botaoFotos(n), botaoAdicionar(n, 'item'), botaoDuplicar(n), botaoApagar(n))),
    itens.map((it, i) => vItem(it, i + 1, n)),
    !itens.length && vazio('Nenhum item ainda'));
}

function vItem(n, numero, eq) {
  const servicos = n.servicos || [];
  return el('section', {
    class: 'item no',
    dataset: { id: n.id, busca: textoBusca(n.nome, n.codigo, n.tag, ...servicos.flatMap(s => [s.codigo, ...CAMPOS.map(([k]) => s[k] || '')])) },
  },
  el('div', { class: 'linha' },
    el('span', { class: 'rotulo', text: 'Item -' }), el('span', { class: 'numero', text: `${numero}-` }), vCodigo(n), campoNome(n),
    el('span', { class: 'parenteses', text: '(' }), campoQuantidade(n), el('span', { class: 'parenteses', text: ')' }),
    el('div', { class: 'acoes' },
      botaoFotos(n, eq),
      el('button', { class: 'icone', type: 'button', title: `Acrescentar serviço em ${n.nome}`, onclick: () => adicionarServico(n) },
        icone('mais'), 'Serviço'),
      botaoDuplicar(n), botaoApagar(n))),
  servicos.length ? vServicos(n, servicos) : vazio('Nenhum serviço ainda'));
}

function vServicos(item, servicos) {
  return el('table', { class: 'servicos' },
    el('thead', {}, el('tr', {},
      el('th', { scope: 'col', class: 'cod', text: 'Cód.' }),
      CAMPOS.map(([, r]) => el('th', { scope: 'col', text: r })),
      el('th', { class: 'acao' }, el('span', { class: 'sr', text: 'Apagar' })))),
    el('tbody', {}, servicos.map(s => el('tr', { dataset: { id: s.id } },
      el('td', { class: 'cod', 'data-rotulo': 'Cód.', text: s.codigo || '' }),
      CAMPOS.map(([k, r]) => el('td', { class: k, 'data-rotulo': r }, campo(s[k] || '', {
        chave: `${s.id}:${k}`, rotulo: `${r} (${s.servico || 'serviço'} de ${item.nome})`, classe: 'cel', lista: `sug-${k}`,
        aoSalvar: v => mudar({ t: 'campoServ', id: s.id, campo: k, valor: v }),
      }))),
      el('td', { class: 'acao' }, el('button', {
        class: 'icone perigo', type: 'button', title: `Apagar o serviço ${s.servico}`, 'aria-label': `Apagar o serviço ${s.servico}`,
        onclick: () => apagarServico(s, item),
      }, icone('lixo')))))));
}

function alternar(id) {
  if (app.fechados.has(id)) app.fechados.delete(id);
  else app.fechados.add(id);
  desenharPlano();
}

function aplicarFiltro() {
  const termo = normalizar(app.filtro.trim());
  const raiz = $('#arvore');
  for (const e of raiz.querySelectorAll('.oculto-busca')) e.classList.remove('oculto-busca');
  if (!termo) return;
  const mostrar = (sec, herdado) => {
    const proprio = herdado || sec.dataset.busca.includes(termo);
    let algum = proprio;
    for (const f of sec.querySelectorAll(':scope > .no, :scope > .corpo > .no')) {
      if (mostrar(f, proprio)) algum = true;
    }
    sec.classList.toggle('oculto-busca', !algum);
    return algum;
  };
  let achou = false;
  for (const a of raiz.querySelectorAll(':scope > .no')) if (mostrar(a, false)) achou = true;
  $('#resumo-plano').textContent = achou ? `Procurando "${app.filtro.trim()}"` : `Nada encontrado para "${app.filtro.trim()}"`;
}

/* ============================================================== editar */

let timerSalvar = null;

/** Aplica e agenda a gravação. Devolve false se a mudança não coube. */
function mudar(op, redesenhar = false) {
  const a = app.atual;
  if (!a || !aplicar(a.doc, op)) return false;
  a.ops.push(op);
  if (redesenhar) desenharPlano();
  else {
    $('#resumo-plano').textContent = resumo(a.doc);
    mostrarVolumes(op);
  }
  agendarSalvar();
  return true;
}

/** Depois de mudar quantidade, mostra o volume recalculado sem redesenhar. */
function mostrarVolumes(op) {
  const no = op.t === 'campoNo' ? acharNo(app.atual.doc, op.id)?.no
    : op.t === 'campoServ' ? acharServico(app.atual.doc, op.id)?.no : null;
  for (const s of no?.servicos || []) {
    for (const k of Object.keys(PADRONIZAR)) {
      const e = document.querySelector(`[data-chave="${CSS.escape(`${s.id}:${k}`)}"]`);
      if (e && document.activeElement !== e) e.value = e.dataset.original = s[k] || '';
    }
  }
}

function agendarSalvar(ms = 700) {
  clearTimeout(timerSalvar);
  status('salvando', 'Salvando…');
  timerSalvar = setTimeout(salvar, ms);
}

function focarNome(id) {
  const e = document.querySelector(`[data-chave="${CSS.escape(`${id}:nome`)}"]`);
  if (!e) return;
  e.scrollIntoView({ block: 'center', behavior: 'smooth' });
  e.focus({ preventScroll: true });
  e.select();
}

function adicionarNo(pai, nivel) {
  const no = { id: novoId(), nivel, nome: NOVO[nivel] };
  if (pai?.nivel === 'conjunto') app.fechados.delete(pai.id);
  if (nivel === 'conjunto') app.fechados.delete(no.id);
  mudar({ t: 'novoNo', pai: pai ? pai.id : null, no }, true);
  focarNome(no.id);
}

function adicionarServico(item) {
  const serv = { id: novoId() };
  for (const [k] of CAMPOS) serv[k] = '';
  mudar({ t: 'novoServ', item: item.id, serv }, true);
  const e = document.querySelector(`[data-chave="${CSS.escape(`${serv.id}:servico`)}"]`);
  e?.focus();
}

function apagarNo(n) {
  const filhos = n.filhos || [];
  const dentro = filhos.length
    ? ` e o que está dentro (${plural(filhos.length, 'item', 'itens')}, ${plural(contarServicos([n]), 'serviço', 'serviços')})`
    : (n.servicos || []).length ? ` e ${plural(n.servicos.length, 'serviço', 'serviços')}` : '';
  if (!confirm(`Apagar "${n.nome}"${dentro}?\n\nTambém sai dos celulares.`)) return;
  const b = acharNo(app.atual.base, n.id);
  mudar({ t: 'apagarNo', id: n.id, antes: b ? canonico(b.no) : null }, true);
}

function apagarServico(s, item) {
  if (!confirm(`Apagar o serviço "${s.servico || 'sem nome'}" de ${item.nome}?\n\nTambém sai dos celulares.`)) return;
  const b = acharServico(app.atual.base, s.id);
  mudar({ t: 'apagarServ', id: s.id, antes: b ? canonico(b.serv) : null }, true);
}

/**
 * Chegou uma versão nova do plano (de um celular): ela passa a ser a base e
 * as mudanças daqui ainda não gravadas são refeitas por cima.
 */
function incorporar(r) {
  const a = app.atual;
  const doc = structuredClone(r.doc);
  const naoCouberam = [];
  for (const op of a.ops) if (!aplicar(doc, op, true)) naoCouberam.push(op);
  a.ops = a.ops.filter(op => !naoCouberam.includes(op));
  a.antigos.add(a.sha);
  a.sha = r.sha;
  a.etag = r.etag;
  a.base = r.doc;
  a.doc = doc;
  desenharPlano();
  if (naoCouberam.length) {
    avisar(naoCouberam.some(op => op.t.startsWith('apagar'))
      ? 'Algo que você apagou foi mudado no celular ao mesmo tempo: ficou, com a mudança do celular.'
      : 'Uma mudança sua não coube: o lugar dela foi apagado no celular ao mesmo tempo.');
  }
}

async function salvar() {
  clearTimeout(timerSalvar);
  const a = app.atual;
  if (!a || a.salvando || !a.ops.length) return;
  a.salvando = true;
  status('salvando', 'Salvando…');
  try {
    for (let tentativa = 0; a.ops.length && a === app.atual; tentativa++) {
      const n = a.ops.length;
      const doc = structuredClone(a.doc);
      doc.atualizadoEm = agoraLocal();
      try {
        const sha = await gravarPlano(a.caminho, doc, a.sha);
        a.antigos.add(a.sha);
        a.sha = sha;
        a.etag = null;
        a.base = doc;
        a.doc.atualizadoEm = doc.atualizadoEm;
        a.ops.splice(0, n);
      } catch (e) {
        if (e.tipo !== 'conflito' || tentativa >= 4) throw e;
        // Um celular gravou enquanto isso: junta e tenta de novo.
        incorporar(await lerArquivoPlano(a.caminho, null));
      }
    }
    if (a === app.atual) {
      status('ok', 'Tudo salvo');
      $('#resumo-plano').textContent = resumo(a.doc);
    }
  } catch (e) {
    tratarErro(e);
    if (e.tipo !== 'chave' && e.tipo !== 'publico') timerSalvar = setTimeout(salvar, 10000);
  } finally {
    a.salvando = false;
  }
}

/** Confere se o plano aberto mudou no GitHub (não gasta o limite). */
async function olharPlano() {
  const a = app.atual;
  if (!a || a.salvando || a.lendo) return;
  a.lendo = true;
  try {
    const r = await lerArquivoPlano(a.caminho, a.etag);
    if (!r || a !== app.atual || a.salvando) return;
    if (r.sha === a.sha) { a.etag = r.etag; return; }
    if (a.antigos.has(r.sha)) return; // o GitHub ainda mostrando a versão anterior
    incorporar(r);
    if (a.ops.length) {
      agendarSalvar(300);
    } else {
      status('chegou', `Chegaram mudanças às ${hora()}`);
      setTimeout(() => { if ($('#status').classList.contains('chegou')) status('ok', 'Tudo salvo'); }, 8000);
    }
  } catch (e) {
    tratarErro(e);
  } finally {
    a.lendo = false;
  }
}

/* =============================================================== fotos */

/**
 * Mesmo nome que o app usa ao exportar: foto do equipamento inteiro
 * "E0001_GERAL_F0003.jpg"; foto de um item "E0001_I0045_F0101.jpg".
 */
function nomeFotoExportada(n, nome, eq) {
  const cod = (n.fotosCodigo || {})[nome] || nome.replace(/\.jpg$/, '');
  const dono = tagOuCodigo(n) || 'SEM-CODIGO';
  return eq ? `${tagOuCodigo(eq) || 'SEM-CODIGO'}_${dono}_${cod}.jpg` : `${dono}_GERAL_${cod}.jpg`;
}

let fotosMostradas = 0; // a janela de fotos aberta por último

async function mostrarFotos(n, eq) {
  const janela = $('#janela-fotos');
  const vez = ++fotosMostradas;
  $('#titulo-fotos').textContent = `Fotos ${eq ? 'do item' : 'do equipamento'} · ${n.nome}`;
  const grade = $('#grade-fotos');
  grade.replaceChildren();
  if (!janela.open) janela.showModal();
  for (const nome of n.fotos || []) {
    if (!/^[A-Za-z0-9_-]+\.jpg$/.test(nome)) continue;
    if (vez !== fotosMostradas) return;
    const fig = el('figure', { class: 'carregando' });
    grade.append(fig);
    try {
      const f = await abrirFoto(nome);
      const nomeArquivo = nomeFotoExportada(n, nome, eq);
      // As setas ficam no plano: aqui são desenhadas por cima, sem mexer na foto.
      const marcas = validarMarcas(n.marcasFotos?.[nome]);
      const numeros = numerosDosItens(eq || n);
      const comSetas = marcas ? await telaComSetas(f.bytes, marcas, numeros) : null;
      const editada = comSetas?.tem || lerComentarioJpeg(f.bytes)?.marcas?.length > 0;
      let ver = f.url;
      if (comSetas?.tem) {
        const b = await paraBlob(comSetas.canvas, 0.9);
        ver = URL.createObjectURL(b);
        setTimeout(() => URL.revokeObjectURL(ver), 10 * 60 * 1000);
      }
      if (vez !== fotosMostradas) return;
      const baixar = async ev => {
        ev.preventDefault();
        try {
          // Achatada e com até 300 KB só aqui, ao baixar.
          const bytes = await fotoParaBaixar(f.bytes, marcas, numeros);
          const url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
          el('a', { href: url, download: nomeArquivo }).click();
          setTimeout(() => URL.revokeObjectURL(url), 60000);
        } catch (err) {
          tratarErro(err);
        }
      };
      fig.append(el('a', { href: ver, target: '_blank', rel: 'noopener', title: 'Abrir a foto inteira' },
        el('img', { src: ver, alt: `Foto de ${n.nome}` })),
      el('figcaption', {},
        el('a', { href: f.url, download: nomeArquivo, text: nomeArquivo, title: 'Baixar com este nome', onclick: baixar }),
        el('div', { class: 'info-foto' },
          el('span', { text: kb(f.bytes.length) }),
          editada && el('span', { class: 'editada', text: 'com setas' }),
          el('button', { class: 'botao', type: 'button', onclick: () => abrirEditor(n.id, eq?.id, nome) }, 'Editar'))));
    } catch (e) {
      fig.append(el('p', { class: 'vazio', text: e.tipo === 'naoachou' ? 'Foto ainda não chegou à nuvem.' : 'Não consegui abrir.' }));
    }
    fig.classList.remove('carregando');
  }
}

/* ================================================================ rotas */

async function rotear() {
  if (!cfg.token) {
    mostrarTela('conectar');
    return;
  }
  // "#/plano/<id>?e=E0012": o QR code da etiqueta abre já no equipamento.
  const m = /^#\/plano\/([^?]+)(?:\?e=(.+))?$/.exec(location.hash);
  if (m) {
    await abrirPlano(decodeURIComponent(m[1]));
    if (m[2]) irParaCodigo(decodeURIComponent(m[2]));
  } else await abrirLista();
}

/** Abre o conjunto do nó com esse código, rola até ele e destaca. */
function irParaCodigo(codigo) {
  const a = app.atual;
  if (!a) return;
  const x = todos(a.doc).find(({ no }) => no.codigo === codigo || no.tag === codigo || no.id === codigo);
  if (!x) return avisar(`Não achei ${codigo} neste plano.`);
  let mudou = false;
  for (const { no } of todos(a.doc)) {
    if (no.nivel === 'conjunto' && app.fechados.has(no.id) && JSON.stringify(no).includes(`"${x.no.id}"`)) {
      app.fechados.delete(no.id);
      mudou = true;
    }
  }
  if (mudou) desenharPlano();
  requestAnimationFrame(() => {
    const e = document.querySelector(`[data-id="${CSS.escape(x.no.id)}"]`);
    if (!e) return;
    e.scrollIntoView({ block: 'start', behavior: 'smooth' });
    e.classList.add('destaque');
    setTimeout(() => e.classList.remove('destaque'), 4000);
  });
}

async function aoMudarEndereco() {
  const a = app.atual;
  if (a && a.ops.length) await salvar();
  await rotear();
}

function olhar() {
  if (document.hidden || !cfg.token) return;
  if (app.tela === 'plano') olharPlano();
  else if (app.tela === 'planos') atualizarLista();
}

function ligarEventos() {
  $('#form-conectar').addEventListener('submit', entrar);
  $('#sair').addEventListener('click', () => sair());
  window.addEventListener('hashchange', aoMudarEndereco);

  const nome = $('#nome-plano');
  nome.addEventListener('keydown', ev => {
    if (ev.key === 'Enter') { ev.preventDefault(); nome.blur(); }
    if (ev.key === 'Escape') { nome.value = nome.dataset.original || ''; nome.blur(); }
  });
  nome.addEventListener('blur', () => {
    const v = nome.value.trim();
    if (!app.atual || v === (nome.dataset.original || '')) return;
    if (!v) { nome.value = nome.dataset.original || ''; return; }
    nome.dataset.original = v;
    mudar({ t: 'nomePlano', valor: v });
    document.title = `${v} · Lubrisound`;
  });

  $('#busca-plano').addEventListener('input', ev => {
    const antes = !!app.filtro.trim();
    app.filtro = ev.target.value;
    if (antes !== !!app.filtro.trim()) desenharPlano();
    else aplicarFiltro();
  });
  $('#busca-planos').addEventListener('input', ev => { app.filtroLista = ev.target.value; desenharLista(); });
  $('#abrir-todos').addEventListener('click', () => { app.fechados.clear(); desenharPlano(); });
  $('#fechar-todos').addEventListener('click', () => {
    if (!app.atual) return;
    for (const { no } of todos(app.atual.doc)) if (no.nivel === 'conjunto') app.fechados.add(no.id);
    desenharPlano();
  });
  $('#nova-area').addEventListener('click', () => adicionarNo(null, 'area'));

  const janela = $('#janela-fotos');
  janela.addEventListener('click', ev => {
    if (ev.target === janela || ev.target.closest('[data-fechar]')) janela.close();
  });
  janela.addEventListener('close', () => { fotosMostradas++; });
  ligarEditor();

  setInterval(olhar, 8000);
  document.addEventListener('visibilitychange', olhar);
  window.addEventListener('beforeunload', ev => {
    const a = app.atual;
    if (a && (a.ops.length || a.salvando)) {
      salvar();
      ev.preventDefault();
      ev.returnValue = '';
    }
  });
}

async function iniciar() {
  ligarEventos();
  const g = lerGuardado();
  if (g) {
    cfg.repo = g.repo;
    cfg.token = g.token;
    $('#repo').value = g.repo;
    try {
      await verificar();
    } catch (e) {
      if (e.tipo !== 'rede') {
        sair(e.message);
        return;
      }
      status('erro', e.message);
    }
  }
  await rotear();
}

iniciar();
