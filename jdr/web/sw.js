// Völva 0.8 : la page du joueur s'ouvre aussi entre deux séances. Réseau d'abord ; si le MJ n'est pas là (le
// relais répond une erreur ou renvoie ailleurs) ou sans réseau, la dernière copie de la page, gardée ici.
// La fiche et les tableaux de l'entre-deux viennent du coffre de la campagne (joueur.js), pas d'ici.
const CACHE = 'volva-joueur-12';
const COQUE = ['./', 'web/joueur.js', 'web/joueur.css', 'r/base.js', 'r/formules.js', 'r/carte.js', 'r/plateau.js', 'r/fiche-html.js', 'r/tableau.js', 'r/tableau-vue.js', 'r/des-3d.js', 'r/des-piste.js', 'r/panneaux.js', 'r/stats.js', 'r/succes.js', 'r/macros.js', 'r/macros-editeur.js', 'r/volva.svg', 'r/socle.css', 'r/partage.css', 'codicons/codicon.css', 'codicons/codicon.ttf'];
const portee = new URL(self.registration.scope).pathname;
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(COQUE.map((u) => c.add(u).catch(() => {})))));
  self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('volva-joueur-') && k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  // Seulement la page et ses fichiers : jamais le flux, les médias (ils portent le jeton) ni le coffre.
  if (u.origin !== location.origin || !u.pathname.startsWith(portee) || /\/(flux|media|action|rejoindre|partir)$/.test(u.pathname) || u.search.includes('j=')) return;
  const page = r.mode === 'navigate';
  const deCache = () => caches.match(page ? './' : r, { ignoreSearch: true }).then((m) => m || (page ? caches.match(new URL('./', self.registration.scope).href) : null));
  e.respondWith(fetch(r).then((rep) => {
    if (rep.ok && rep.type === 'basic') {
      const copie = rep.clone();
      caches.open(CACHE).then((c) => c.put(page ? new URL('./', self.registration.scope).href : r, copie));
      return rep;
    }
    return deCache().then((m) => m || rep);
  }).catch(() => deCache().then((m) => m || Response.error())));
});
