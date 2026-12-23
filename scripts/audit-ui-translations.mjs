import fs from 'node:fs';
import path from 'node:path';

const locales = Object.fromEntries(['ar', 'en'].map(language => [
  language, JSON.parse(fs.readFileSync(`src/i18n/locales/${language}.json`, 'utf8')),
]));
const walk = directory => fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
  const file = path.join(directory, entry.name);
  return entry.isDirectory() ? entry.name === '__tests__' ? [] : walk(file) : [file];
});
const exists = (locale, key) => {
  const parts = key.split('.');
  const last = parts.pop();
  const parent = parts.reduce((value, part) => value?.[part], locale);
  return parent?.[last] !== undefined || (parent?.[`${last}_one`] !== undefined && parent?.[`${last}_other`] !== undefined);
};
const gaps = [];
for (const file of walk('src').filter(file => /\.tsx?$/.test(file) && !/\.(test|spec)\./.test(file))) {
  const source = fs.readFileSync(file, 'utf8');
  for (const match of source.matchAll(/\bt\(\s*['"]([\w.]+)['"]/g)) {
    const missing = Object.entries(locales).filter(([, locale]) => !exists(locale, match[1])).map(([language]) => language);
    if (missing.length) gaps.push({ file: file.replaceAll('\\', '/'), line: source.slice(0, match.index).split('\n').length, key: match[1], missing });
  }
}
const output = process.argv[2] ?? 'docs/ui-clarity-b09/translation-gaps.json';
fs.writeFileSync(output, JSON.stringify(gaps, null, 2) + '\n');
process.stdout.write(`Found ${gaps.length} literal translation references with missing keys. Review dynamic keys and default values separately.\n`);
