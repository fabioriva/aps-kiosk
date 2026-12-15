import it from './it.json' with { type: 'json' };
import en from './en.json' with { type: 'json' };

const catalogs = { it, en };

export function getMessages(locale) {
  return Object.hasOwn(catalogs, locale) ? catalogs[locale] : it;
}

export function formatMessage(template, params) {
  return template.replace(/\{(\w+)\}/g, (placeholder, name) =>
    Object.hasOwn(params, name) ? String(params[name]) : placeholder);
}
