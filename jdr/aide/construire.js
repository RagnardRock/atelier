// Construit renderer/aide-pages.js à partir des pages de l'aide (aide/pages/*.md).
// À relancer après chaque changement d'une page : node aide/construire.js
// (Le fichier produit est versionné : Völva le charge comme un script, sans lire le disque.)
const fs = require('fs');
const path = require('path');

const dossier = path.join(__dirname, 'pages');
const pages = fs.readdirSync(dossier).filter((f) => f.endsWith('.md')).sort().map((f) => {
  const md = fs.readFileSync(path.join(dossier, f), 'utf8').replace(/\r\n/g, '\n').trim() + '\n';
  const titre = (md.match(/^# (.+)$/m)?.[1] || f).trim();
  const id = f.replace(/^\d+-/, '').replace(/\.md$/, '');
  return { id, titre, md };
});
const sortie = path.join(__dirname, '..', 'renderer', 'aide-pages.js');
fs.writeFileSync(sortie, '// Fichier produit par aide/construire.js à partir de aide/pages/*.md : ne pas le modifier à la main.\n'
  + `const AIDE_PAGES = ${JSON.stringify(pages, null, 1)};\n`);
console.log(`${pages.length} pages → ${path.relative(process.cwd(), sortie)}`);
