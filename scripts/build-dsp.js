// Compiles dsp/ (Blood physical instruments) to freestanding wasm32 and embeds it as src/dsp-wasm.js.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const dspDir = join(root, 'dsp')
const outJs = join(root, 'src', 'dsp-wasm.js')
const tmpWasm = join(tmpdir(), `jukebox-dsp-${process.pid}.wasm`)

const homeBlood = join(homedir(), '.blood', 'bin', 'blood')
const blood = process.env.BLOOD || (existsSync(homeBlood) ? homeBlood : 'blood')

try {
	execFileSync(blood, ['build', 'jukebox.dsp.root', '--emit', 'cdylib', '--target', 'wasm32-unknown-unknown', '-o', tmpWasm], {
		cwd: dspDir,
		stdio: ['ignore', 'inherit', 'inherit'],
		timeout: 120000,
	})
	const bytes = readFileSync(tmpWasm)
	const b64 = bytes.toString('base64')
	const src = `// Generated from dsp/ by scripts/build-dsp.js (${bytes.length} bytes).\nexport const DSP_WASM_B64 =\n\t'${b64}'\n`
	writeFileSync(outJs, src)
	console.log(`wrote src/dsp-wasm.js (${bytes.length} bytes wasm)`)
} finally {
	rmSync(tmpWasm, { force: true })
}
