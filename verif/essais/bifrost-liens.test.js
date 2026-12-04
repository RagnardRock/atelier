// Appli Bifrost : où s'ouvre chaque adresse (bifrost/liens.js).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { decider, normaliserAdresse } = require('../../bifrost/liens');

const B = 'https://bifrost.ragnardrock.fr';

test('une page de Bifrost reste dans la fenêtre', () => {
  assert.equal(decider(`${B}/admin/sites/ehpad`, B), 'ici');
  assert.equal(decider(`${B}/espace`, B), 'ici');
});

test('nouvel onglet : Bifrost dans une nouvelle fenêtre, site client dans le navigateur', () => {
  assert.equal(decider(`${B}/edition/ehpad`, B, { nouvelleFenetre: true }), 'fenetre');
  assert.equal(decider(`${B}/sites/ehpad/`, B, { nouvelleFenetre: true }), 'navigateur');
});

test('connexion Instagram / Facebook dans la fenêtre, le reste dans le navigateur', () => {
  assert.equal(decider('https://www.instagram.com/oauth/authorize?x=1', B), 'ici');
  assert.equal(decider('https://www.facebook.com/dialog/oauth', B), 'ici');
  assert.equal(decider('https://notinstagram.com/', B), 'navigateur');
  assert.equal(decider('https://instagram.com.pirate.fr/', B), 'navigateur');
  assert.equal(decider('https://www.instagram.com/', B, { nouvelleFenetre: true }), 'navigateur');
  assert.equal(decider('https://ehpad-saintpaulien.fr/', B), 'navigateur');
  assert.equal(decider('http://bifrost.ragnardrock.fr/x', B), 'navigateur'); // pas la même origine
});

test('e-mail et téléphone vers Windows, le reste refusé', () => {
  assert.equal(decider('mailto:contact@exemple.fr', B), 'navigateur');
  assert.equal(decider('tel:+33600000000', B), 'navigateur');
  assert.equal(decider('file:///C:/Windows/system32/calc.exe', B), 'bloquer');
  assert.equal(decider('javascript:alert(1)', B), 'bloquer');
  assert.equal(decider('pas une adresse', B), 'bloquer');
});

test('adresse des réglages', () => {
  assert.equal(normaliserAdresse('bifrost.ragnardrock.fr'), B);
  assert.equal(normaliserAdresse(' https://bifrost.ragnardrock.fr/admin '), B);
  assert.equal(normaliserAdresse('http://localhost:3000'), 'http://localhost:3000');
  assert.equal(normaliserAdresse('http://bifrost.ragnardrock.fr'), null); // http seulement en local
  assert.equal(normaliserAdresse('ftp://x'), null);
  assert.equal(normaliserAdresse(''), null);
});
