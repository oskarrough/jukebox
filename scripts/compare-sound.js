// bun run compare-sound eguitar [base]: only the parts that play this sound, before and after.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { dice } from '../src/roof.js'

async function parts(dir, sound) {
	const { parse } = await import(pathToFileURL(join(dir, 'src/score.js')))
	const result = new Map()
	for (const file of readdirSync(join(dir, 'music'))) {
		if (!file.endsWith('.song')) continue
		const { song } = parse(readFileSync(join(dir, 'music', file), 'utf8'))
		for (const { name, inst } of song.voices) if (inst === sound) result.set(`${file} / ${name}`, [file, name])
	}
	return result
}

async function solo(dir, file, name) {
	const { compile } = await import(pathToFileURL(join(dir, 'src/score.js')))
	const { render, measure } = await import(pathToFileURL(join(dir, 'scripts/render.js')))
	// Use the same noise and room reflections on both sides. Otherwise even identical guitars differ.
	Math.random = dice(1)
	const song = compile(readFileSync(join(dir, 'music', file), 'utf8'))
	if (song.errors.length) throw new Error(`${file}: ${song.errors[0].msg}`)
	const voice = song.voices.findIndex((v) => v.name === name)
	const audio = await render(song, song.intro.dur + song.loop.dur, voice)
	const { rms, peak } = measure(audio)
	const db = (x) => (x ? (20 * Math.log10(x)).toFixed(1) : 'silent')
	return { audio, levels: `${db(rms)}/${db(peak)}` }
}

const usage = `Usage: bun run compare-sound <sound> [base]
       bun run compare-sound <sound> --recording <note> <file> [--from seconds] [--velocity 0.8]
       bun run compare-sound <sound> --keys <lowest> <highest> [--velocity 0.8]`

async function compare(sound, base = 'HEAD', ...args) {
	if (!sound || sound.startsWith('-')) throw new Error(usage)
	if (base === '--recording' || base === '--keys') {
		const { compareNote } = await import('./compare-note.js')
		Math.random = dice(1)
		return compareNote(sound, base, args, usage)
	}
	if (args.length || base.startsWith('-')) throw new Error(usage)
	const old = mkdtempSync(join(tmpdir(), 'jukebox-sound-'))
	try {
		execFileSync('git', [
			'archive',
			'--format=tar',
			'--output',
			join(old, 'base.tar'),
			'--',
			base,
			'package.json',
			'src',
			'scripts/render.js',
			'music/*.song',
		])
		execFileSync('tar', ['-xf', 'base.tar'], { cwd: old })
		symlinkSync(resolve('node_modules'), join(old, 'node_modules'), 'dir')
		const before = await parts(old, sound)
		const after = await parts(process.cwd(), sound)
		const names = new Set([...before.keys(), ...after.keys()])
		if (!names.size) throw new Error(`No voices use ${sound} in ${base} or this checkout`)
		console.log(`${sound}: ${names.size} parts, ${base} → checkout (solo RMS/peak dBFS)`)
		for (const part of names) {
			if (!before.has(part) || !after.has(part)) {
				console.log(`${part}: ${after.has(part) ? 'added' : 'removed'}`)
				continue
			}
			process.stdout.write(`${part}: `)
			// Fresh DSP seeds and a time limit per pair. A change to one score mustn't affect the next.
			execFileSync(process.execPath, [process.argv[1], '--pair', old, ...before.get(part)], { stdio: 'inherit', timeout: 120000 })
		}
	} finally {
		rmSync(old, { recursive: true, force: true })
	}
}

if (process.argv[2] === '--pair') {
	const [, , , old, file, name] = process.argv
	const a = await solo(old, file, name)
	const b = await solo(process.cwd(), file, name)
	const identical = a.audio.every((channel, i) => Buffer.from(channel.buffer).equals(Buffer.from(b.audio[i].buffer)))
	console.log(identical ? `identical (${a.levels})` : `changed (${a.levels} → ${b.levels})`)
} else
	await compare(...process.argv.slice(2)).catch((error) => {
		console.error(error.message)
		process.exitCode = 1
	})
