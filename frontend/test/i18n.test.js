import assert from 'node:assert/strict';
import test from 'node:test';
import { formatMessage, getMessages } from '../src/i18n/index.js';

function messagePlaceholders(section, prefix = '') {
  assert.ok(section && typeof section === 'object' && !Array.isArray(section));
  return Object.entries(section).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object') return messagePlaceholders(value, path);

    assert.equal(typeof value, 'string', path);
    assert.ok(value.trim(), path);
    const placeholders = [...value.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort();
    return [[path, placeholders]];
  });
}

test('Italian and English catalogs have matching keys and placeholders', () => {
  const it = Object.fromEntries(messagePlaceholders(getMessages('it')));
  const en = Object.fromEntries(messagePlaceholders(getMessages('en')));
  assert.deepEqual(en, it);
});

test('unsupported locales use the Italian catalog', () => {
  assert.equal(getMessages('fr'), getMessages('it'));
});

test('formats the card number and countdown in both catalogs', () => {
  const it = getMessages('it');
  const en = getMessages('en');
  assert.equal(formatMessage(it.outcome.errors.cardInExitQueue, { card: '0012' }),
    'Tessera 0012 nella coda di uscita');
  assert.equal(formatMessage(en.outcome.errors.cardInExitQueue, { card: '0012' }),
    'Card 0012 already in the exit queue');
  assert.equal(formatMessage(it.network.trial, { seconds: 0 }),
    'Conferma entro 0 s per salvare la configurazione.');
  assert.equal(formatMessage(en.network.trial, { seconds: 0 }),
    'Confirm within 0 s to save the configuration.');
});
