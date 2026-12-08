// Ficha pública do equipamento: os dados vêm dentro do próprio endereço
// (#<deflate em base64url>), gerado pelo app na etiqueta QR. Nada é buscado
// na internet e não precisa de chave.
'use strict';

const CAMPOS = ['Serviço', 'Frequência', 'Lubrificante', 'Quantidade', 'Execução',
  'Dispositivo', 'Norma', 'Volume', 'Observações'];

function el(tag, classe, texto) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
}

async function ler(hash) {
  const b64 = hash.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - b64.length % 4) % 4));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const fluxo = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return JSON.parse(await new Response(fluxo).text());
}

function data(iso) {
  const [a, m, d] = (iso || '').split('-');
  return a && m && d ? `${d}/${m}/${a}` : '';
}

/** Fotos publicadas pelo app em fotos/<chave>/ (lista.json diz de quem é cada uma). */
async function lerFotos(chave) {
  if (!/^[0-9a-f]{12}$/.test(chave || '')) return [];
  try {
    const r = await fetch(`fotos/${chave}/lista.json`, { cache: 'no-cache' });
    if (!r.ok) return [];
    const j = await r.json();
    return (j.fotos || []).filter((f) => /^[A-Za-z0-9_-]+\.jpg$/.test(f.a || ''))
      .map((f) => ({ ...f, url: `fotos/${chave}/${f.a}` }));
  } catch (e) {
    return [];
  }
}

function galeria(fotos, titulo) {
  const g = el('div', 'galeria');
  for (const f of fotos) {
    const a = el('a');
    a.href = f.url;
    a.target = '_blank';
    a.rel = 'noopener';
    const img = el('img');
    img.src = f.url;
    img.loading = 'lazy';
    img.alt = titulo;
    a.append(img);
    g.append(a);
  }
  return g;
}

function mostrar(d, fotos = []) {
  const [, codigo, nome, caminho, plano, quando, itens] = d;
  const raiz = document.getElementById('ficha');
  raiz.replaceChildren();
  document.title = `${codigo ? codigo + ' · ' : ''}${nome} · Lubrisound`;

  const cab = el('section', 'cabeca');
  if (codigo) cab.append(el('p', 'codigo', codigo));
  cab.append(el('h1', '', nome));
  if (caminho) cab.append(el('p', 'caminho', caminho));
  const meta = [plano, quando && `dados de ${data(quando)}`].filter(Boolean).join(' · ');
  if (meta) cab.append(el('p', 'meta', meta));
  raiz.append(cab);

  const geral = fotos.filter((f) => !f.i);
  if (geral.length) {
    const sec = el('section', 'fotos');
    sec.append(el('h2', '', 'Fotos do equipamento'), galeria(geral, nome));
    raiz.append(sec);
  }
  const usados = new Set();

  if (!itens || !itens.length) {
    raiz.append(el('p', 'vazio', 'Nenhum item cadastrado.'));
    return;
  }
  itens.forEach(([inome, qtd, servicos], i) => {
    const sec = el('section', 'item');
    sec.append(el('h2', '', `${i + 1}. ${inome}${qtd ? ` (${qtd})` : ''}`));
    const doItem = fotos.filter((f) => f.i === inome && !usados.has(f.a));
    doItem.forEach((f) => usados.add(f.a));
    if (doItem.length) sec.append(galeria(doItem, inome));
    if (!servicos || !servicos.length) sec.append(el('p', 'vazio', 'Sem serviços.'));
    for (const s of servicos || []) {
      const card = el('div', 'servico');
      card.append(el('h3', '', s[0] || 'Serviço'));
      const dl = el('dl');
      for (let k = 1; k < CAMPOS.length; k++) {
        if (!s[k]) continue;
        dl.append(el('dt', '', CAMPOS[k]), el('dd', '', s[k]));
      }
      card.append(dl);
      sec.append(card);
    }
    raiz.append(sec);
  });
  // Item renomeado ou novo depois da etiqueta: as fotos aparecem mesmo assim.
  const resto = fotos.filter((f) => f.i && !usados.has(f.a));
  if (resto.length) {
    const sec = el('section', 'fotos');
    sec.append(el('h2', '', 'Outras fotos dos itens'), galeria(resto, nome));
    raiz.append(sec);
  }
}

async function iniciar() {
  const raiz = document.getElementById('ficha');
  const hash = location.hash.slice(1);
  if (!hash) {
    raiz.replaceChildren(el('p', 'vazio', 'Escaneie a etiqueta QR de um equipamento.'));
    return;
  }
  try {
    const d = await ler(hash);
    if (!Array.isArray(d) || d[0] !== 1) throw new Error('formato');
    mostrar(d);
    const fotos = await lerFotos(d[7]);
    if (fotos.length) mostrar(d, fotos);
  } catch (e) {
    raiz.replaceChildren(el('p', 'vazio', 'Não consegui ler esta etiqueta.'));
  }
}

window.addEventListener('hashchange', iniciar);
iniciar();
