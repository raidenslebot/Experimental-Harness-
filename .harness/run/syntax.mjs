// Does this file still parse? Checked in this process, for the kinds of file where that takes a moment and runs nothing.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { stripTypeScriptTypes } from 'node:module';

export async function problem(file) {
  const ext = path.extname(file).toLowerCase();
  if (!['.json', '.js', '.mjs', '.cjs', '.xml', '.csproj', '.xaml', '.svg'].includes(ext) || !fs.existsSync(file) || fs.statSync(file).size > 2 ** 21) return '';
  const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  if (ext === '.json') { if (/(?:^|[/\\])(?:tsconfig|jsconfig|settings|launch|tasks)[^/\\]*\.json$/i.test(file) || /^\s*(?:\/\/|\/\*)/m.test(text)) return ''; try { JSON.parse(text); return ''; } catch (e) { return e.message; } }
  if (ext === '.cjs' || (ext === '.js' && !/^\s*(?:import|export)\b/m.test(text))) { try { new vm.Script(`(function(){${text}\n})`, { filename: path.basename(file) }); return ''; } catch (e) { return e instanceof SyntaxError ? e.message : ''; } }
  if (ext === '.mjs' || ext === '.js') { try { stripTypeScriptTypes(text, { mode: 'strip' }); return ''; } catch (e) { return String(e.message).split('\n').slice(0, 3).join(' '); } }
  return xml(text);
}
// Tags that open and never close, or close and never opened. Enough to catch the usual slip in a hand-written file.
export function xml(text) {
  const open = [], clean = text.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>/g, (m) => m.replace(/[^\n]/g, ' '));
  const line = (i) => clean.slice(0, i).split('\n').length;
  for (const m of clean.matchAll(/<(\/?)([^\s/>]+)((?:"[^"]*"|'[^']*'|[^"'>])*?)(\/?)>/g)) {
    if (m[1]) { const o = open.pop(); if (!o) return `line ${line(m.index)}: </${m[2]}> closes nothing`; if (o.n !== m[2]) return `line ${line(m.index)}: </${m[2]}> closes <${o.n}> from line ${o.l}`; } else if (!m[4]) open.push({ n: m[2], l: line(m.index) });
  }
  return open.length ? `<${open.at(-1).n}> from line ${open.at(-1).l} is never closed` : '';
}
