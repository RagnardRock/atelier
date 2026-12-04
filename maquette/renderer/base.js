// Petits outils communs à l'interface de Drög.
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else node[k] = v;
  }
  for (const c of children) if (c != null && c !== false) node.append(c);
  return node;
}
const ico = (nom) => el('i', { className: `codicon codicon-${nom}` });
const borne = (v, min, max) => Math.min(max, Math.max(min, v));
const arrondi = (v, n = 2) => Math.round(v * 10 ** n) / 10 ** n;

// Lire un fichier image choisi ou glissé : réduit à 2400 px de large au plus (une maquette n'a pas
// besoin de plus), en JPEG si l'image n'a pas de transparence, sinon en PNG.
async function lireImage(fichier) {
  const url = URL.createObjectURL(fichier);
  try {
    const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error(`${fichier.name} n'est pas une image lisible`)); i.src = url; });
    if (/svg/.test(fichier.type)) {
      const texte = await fichier.text();
      return { nom: fichier.name, data: `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(texte)))}`, l: img.naturalWidth || 400, h: img.naturalHeight || 300 };
    }
    const k = Math.min(1, 2400 / img.naturalWidth);
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, c.width, c.height);
    let transparent = false;
    if (/png|webp|gif/.test(fichier.type)) {
      const d = g.getImageData(0, 0, c.width, c.height).data;
      for (let i = 3; i < d.length; i += 16) if (d[i] < 250) { transparent = true; break; }
    }
    return { nom: fichier.name, data: transparent ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.88), l: c.width, h: c.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}
function choisirFichierImage() {
  return new Promise((ok) => {
    const input = el('input', { type: 'file', accept: 'image/*' });
    input.onchange = () => ok(input.files[0] || null);
    input.click();
  });
}
