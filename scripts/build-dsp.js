// Compiles dsp/ (Blood physical instruments) to freestanding wasm32 at src/dsp.wasm.
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, rmSync, statSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const dspDir = join(root, 'dsp')
const outWasm = join(root, 'src', 'dsp.wasm')
const tmpWasm = join(tmpdir(), `jukebox-dsp-${process.pid}.wasm`)

const homeBlood = join(homedir(), '.blood', 'bin', 'blood')
const blood = process.env.BLOOD || (existsSync(homeBlood) ? homeBlood : 'blood')

try {
	execFileSync(blood, ['build', 'jukebox.dsp.root', '--emit', 'cdylib', '--target', 'wasm32-unknown-unknown', '-o', tmpWasm], {
		cwd: dspDir,
		stdio: ['ignore', 'inherit', 'inherit'],
		timeout: 120000,
	})
	const size = statSync(tmpWasm).size
	copyFileSync(tmpWasm, outWasm)
	console.log(`wrote src/dsp.wasm (${size} bytes)`)
} finally {
	rmSync(tmpWasm, { force: true })
}
