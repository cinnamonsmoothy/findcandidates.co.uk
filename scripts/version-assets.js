import { readFile, writeFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const assets = ['styles.css', 'script.js', 'decision-maker-phone-numbers/phone-numbers.css', 'decision-maker-phone-numbers/order.js', 'decision-maker-phone-numbers/success.js'];
const versions = new Map(await Promise.all(assets.map(async name => [resolve(root, name), createHash('sha256').update(await readFile(resolve(root, name))).digest('hex').slice(0, 12)])));
const pages = ['index.html', 'nhs-leads/index.html', 'websites/index.html', ...(await readdir(resolve(root, 'decision-maker-phone-numbers'))).filter(name => name.endsWith('.html')).map(name => `decision-maker-phone-numbers/${name}`)];
for (const name of pages) {
  const filename = resolve(root, name);
  const original = await readFile(filename, 'utf8');
  const updated = original.replace(/((?:src|href)=")([^"?]+\.(?:css|js))(?:\?[^"\s]*)?"/g, (match, attribute, asset) => {
    const version = versions.get(resolve(dirname(filename), asset));
    return version ? `${attribute}${asset}?v=${version}"` : match;
  });
  if (updated !== original) await writeFile(filename, updated);
}
console.log('CSS and JavaScript references match their content versions.');
