// node build.mjs   puts the drawing together: harness-space.js (one file, nothing to load beside it) and index.html, a page
// that runs it by itself with the made-up chat in sample.json.
import fs from 'node:fs'
import path from 'node:path'
const here = import.meta.dirname, from = (f) => fs.readFileSync(path.join(here, f), 'utf8'), src = fs.existsSync(path.join(here, '../harness-panel/hooks/space.js')) ? '../harness-panel/hooks/' : './src/'
// Each file keeps its own names; only what it gives away is handed on.
const part = (name, code) => { const out = [...code.matchAll(/^export (?:default )?(?:async )?(?:function|const) (\w+)/gm)].map((m) => m[1]), more = [...code.matchAll(/^export \{([^}]*)\}/gm)].flatMap((m) => m[1].split(',').map((x) => x.trim())).filter(Boolean); return `const ${name} = (() => {\n${code.replace(/^import \{([^}]*)\} from '\.\/(?:src\/)?(\w+)\.js'\n?/gm, (_, n, f) => `const {${n}} = ${f}_;\n`).replace(/^export \{[^}]*\}\n?/gm, '').replace(/^export default /gm, '').replace(/^export /gm, '')}\nreturn { ${[...new Set([...out, ...more])].join(', ')} }\n})();\n` }
const one = `/* The harness space, one drawing for every place. Made by build.mjs, not by hand; see README.md. */\nconst HarnessSpace = (() => {\n${part('turn_', from(src + 'turn.js'))}${part('words_', from(src + 'words.js'))}${part('space_', from(src + 'space.js'))}${part('live_', from('live.js'))}return { ...space_, eye: turn_.eye, INK: turn_.INK, BACK: turn_.BACK, clock: words_.clock, mount: live_.mount }\n})();\n`
fs.writeFileSync(path.join(here, 'harness-space.js'), one + 'if (typeof module !== "undefined") module.exports = HarnessSpace;\n')
fs.writeFileSync(path.join(here, 'index.html'), from('page.html').replace('/*SPACE*/', () => one.replace(/<\/script/g, '<\\/script')).replace('/*SAMPLE*/', () => from('sample.json').replace(/<\//g, '<\\/')))
if (src !== './src/') { fs.mkdirSync(path.join(here, 'src'), { recursive: true }); for (const f of ['turn.js', 'words.js', 'space.js']) fs.copyFileSync(path.join(here, src + f), path.join(here, 'src', f)) }
console.log('harness-space.js', one.length, 'index.html', fs.statSync(path.join(here, 'index.html')).size)
