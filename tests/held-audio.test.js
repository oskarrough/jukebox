import { describe, expect, test } from 'bun:test'
import { INST, mtof } from '../src/synth.js'
import { openSurface } from '../jam/src/track.js'
import bloomMod from '../jam/src/instruments/bloom.js'
import sweepMod from '../jam/src/instruments/sweep.js'
import {
	STEP_DUR,
	brightness,
	highpass2Pole,
	maxAbsDiff,
	maxAbsSumDiff,
	pitchRatio,
	renderMono,
	renderAll,
	rms,
	topRms,
	vowelBandsDb,
} from './fixtures/held-audio.js'

const makeClock = (ctx, steps) => ({
	steps,
	stepDur: STEP_DUR,
	startTime: 0,
	playing: true,
	now: () => ctx.currentTime,
	pos: () => (ctx.currentTime / STEP_DUR) % steps,
})

describe('Release, Stop and sustain', () => {
	test.concurrent('indefinite hold sustains steadily over 60s and non-HELD sounds decline with null', async () => {
		const { samples, extra } = await renderMono(60, ({ openSession }) => {
			const session = openSession('strings', 'piano', 'cello', 'flute', 'kick')
			const low = { time: 0.1, midi: 50, tone: 0.2 }
			session.hold(low)
			return [1, 2, 3, 4].map((voice) => session.hold(low, voice))
		})
		expect(extra).toEqual([null, null, null, null])
		const early = rms(samples, 2, 6)
		const late = rms(samples, 56, 60)
		expect(early).toBeGreaterThan(0.01)
		expect(Math.abs(late / early - 1)).toBeLessThan(0.05)
	})

	test.concurrent('earliest release wins over pending and subsequent changes', async () => {
		const [plain, earliest] = await renderAll(4, [
			({ openSession }) => {
				const s = openSession('strings')
				const h = s.hold({ time: 0.1, midi: 50, tone: 0.2 }, 0)
				h.end(1.5)
			},
			({ openSession }) => {
				const s = openSession('strings')
				const h = s.hold({ time: 0.1, midi: 50, tone: 0.2 }, 0)
				h.set({ midi: 70, tone: 1, level: 1 }, 1.6)
				h.set({ level: 1 }, 2.5)
				h.end(2)
				h.end(1.5)
				h.end(3)
				h.set({ level: 1, midi: 40 }, 1.7)
			},
		])

		const plainLevel = rms(plain.samples, 1, 1.5)
		expect(plainLevel).toBeGreaterThan(0.01)
		expect(maxAbsDiff(earliest.samples, plain.samples, 0, 2.2)).toBeLessThan(1e-6)
		expect(rms(earliest.samples, 2.3, 4)).toBeLessThan(plainLevel / 10000)
	})

	test.concurrent('session Stop during playback silences scheduled holds and blocks revival', async () => {
		const { samples, extra } = await renderMono(4, ({ openSession, at }) => {
			const session = openSession('strings')
			const h = session.hold({ time: 0.1, midi: 50, tone: 0.2 }, 0)
			h.set({ level: 1 }, 2.5)
			h.end(3)
			session.hold({ time: 2, midi: 60 }, 0)
			const state = { afterStopHold: 'unset' }
			at(1.5, () => {
				session.stop()
				h.set({ level: 1, midi: 60 }, 2)
				state.afterStopHold = session.hold({ time: 2, midi: 60 }, 0)
			})
			return state
		})

		expect(extra.afterStopHold).toBeNull()
		const activeLevel = rms(samples, 1, 1.5)
		expect(activeLevel).toBeGreaterThan(0.01)
		expect(rms(samples, 2.3, 4)).toBeLessThan(activeLevel / 10000)
	})

	test.concurrent('end before start is silent; neighbour in separate session survives Stop', async () => {
		const [beforeStart, separate] = await Promise.all([
			renderMono(4, ({ openSession }) => {
				const session = openSession('strings')
				const h = session.hold({ time: 1, midi: 60 }, 0)
				h.end(0.5)
			}),
			renderMono(4, ({ openSession, at }) => {
				const lowSession = openSession('strings')
				const neighbourSession = openSession('strings')
				lowSession.hold({ time: 0.1, midi: 50, tone: 0.2 }, 0)
				neighbourSession.hold({ time: 0.1, midi: 62, tone: 0.5 }, 0)
				at(1.5, () => lowSession.stop())
			}),
		])

		expect(rms(beforeStart.samples, 0, 4)).toBe(0)
		expect(rms(separate.samples, 3, 3.9)).toBeGreaterThan(0.01)
		expect(pitchRatio(separate.samples, 3, 3.9, 62, 50, 10)).toBeGreaterThan(50)
	})

	const TONES = [0, 0.25, 0.5, 0.75, 1]
	for (const inst of ['pad', 'organ', 'pipe', 'choir', 'voices']) {
		test.concurrent(`${inst} brightens >2% at every tone step and decays below 1/1000 after release`, async () => {
			const tracks = await renderAll(
				4,
				TONES.map((tone) => ({ openSession }) => {
					const s = openSession(inst)
					const h = s.hold({ time: 0.1, midi: 57, tone }, 0)
					h.end(2)
				}),
			)

			const brights = tracks.map(({ samples }) => {
				const level = rms(samples, 1, 2)
				expect(level).toBeGreaterThan(0.001)
				expect(rms(samples, 3.95, 4)).toBeLessThan(level / 1000)
				return brightness(samples, 1, 2)
			})

			for (let k = 0; k < TONES.length - 1; k++) {
				expect(brights[k + 1] / brights[k]).toBeGreaterThan(1.02)
			}
		})
	}
})

describe('Bloom: a changing chord keeps its vowel', () => {
	const BLOOM_BANDS = {
		choir: [730, 1090, 2440],
		voices: [380, 820, 2500],
	}
	const AM_TONES = [57, 60, 64, 67, 71]
	const F_TONES = [53, 57, 60, 64, 67]
	const BLOOM_YS = Array.from({ length: 64 }, (_, s) => (s <= 16 ? 0.92 : s <= 32 ? 0.92 + ((0.05 - 0.92) * (s - 16)) / 16 : 0.05))
	const OPEN_YS = Array(64).fill(0.05)
	const DROP_NINTH_YS = Array.from({ length: 64 }, (_, s) => (s < 40 ? 0.4 : 0.6))
	const EMPTY_FS = Array(64).fill(null)

	function runBloomTrack({ ctx, openSession }, inst, ys, chordFn, filterPart = null) {
		const session = openSession(inst)
		const clock = makeClock(ctx, 64)
		const parts = []
		const { surface } = openSurface(bloomMod, {
			audio: ctx,
			out: ctx.createGain(),
			clock,
			chord: chordFn,
			holdNote: (note) => {
				const idx = parts.length
				const rec = { startTime: note.time, startMidi: note.midi, pitchChanges: 0, ends: 0 }
				parts.push(rec)
				const h = !filterPart || filterPart(idx) ? session.hold(note, 0) : null
				return {
					set(changes, at) {
						if ('midi' in changes) rec.pitchChanges++
						h?.set(changes, at)
					},
					end(at) {
						rec.ends++
						h?.end(at)
					},
				}
			},
		})
		surface.setState({ ys, fs: EMPTY_FS })
		for (let i = 0; i < 64; i++) surface.step(i, i * STEP_DUR, STEP_DUR)
		return { parts }
	}

	for (const [inst, bands] of Object.entries(BLOOM_BANDS)) {
		test.concurrent(`${inst}: 7 parts, 21 oscs, continuous chord change and stable vowel bands`, async () => {
			const [changing, openF] = await renderAll(9, [
				(env) => runBloomTrack(env, inst, BLOOM_YS, (abs) => ({ tones: abs < 48 ? AM_TONES : F_TONES })),
				(env) => runBloomTrack(env, inst, OPEN_YS, () => ({ tones: F_TONES })),
			])

			const { parts } = changing.extra
			expect(parts).toHaveLength(7)
			expect(parts.filter((p) => p.startTime === 0)).toHaveLength(4)
			expect(changing.oscs).toBe(21)
			for (const p of parts) {
				expect(p.startMidi).toBeNumber()
				expect(p.pitchChanges).toBe(1)
				expect(p.ends).toBe(0)
			}

			let prev = rms(changing.samples, 0.8, 0.8 + STEP_DUR)
			expect(prev).toBeGreaterThan(0.001)
			for (let k = 1; k < 56; k++) {
				const cur = rms(changing.samples, 0.8 + k * STEP_DUR, 0.8 + (k + 1) * STEP_DUR)
				expect(cur).toBeGreaterThan(0.5 * prev)
				prev = cur
			}

			const early = vowelBandsDb(changing.samples, 1, 2, bands)
			const opened = vowelBandsDb(changing.samples, 4.8, 5.9, bands)
			const afterF = vowelBandsDb(changing.samples, 6.8, 7.9, bands)
			const refF = vowelBandsDb(openF.samples, 6.8, 7.9, bands)

			expect(opened[2] - opened[0] - (early[2] - early[0])).toBeGreaterThan(6)
			for (let b = 0; b < 3; b++) {
				expect(Math.abs(afterF[b] - refF[b])).toBeLessThan(2)
			}
		})

		test.concurrent(`${inst}: dropping the ninth releases only the sixth part over 0–9s`, async () => {
			const amOnly = () => ({ tones: AM_TONES })
			const [complete, five, ninth] = await renderAll(9, [
				(env) => runBloomTrack(env, inst, DROP_NINTH_YS, amOnly),
				(env) => runBloomTrack(env, inst, DROP_NINTH_YS, amOnly, (idx) => idx < 5),
				(env) => runBloomTrack(env, inst, DROP_NINTH_YS, amOnly, (idx) => idx === 5),
			])

			const { parts } = complete.extra
			expect(parts).toHaveLength(6)
			expect(parts.slice(0, 5).map((p) => p.ends)).toEqual([0, 0, 0, 0, 0])
			expect(parts[5].ends).toBe(1)

			expect(maxAbsSumDiff(complete.samples, five.samples, ninth.samples, 0, 9)).toBeLessThan(1e-5)
			const ninthActive = rms(ninth.samples, 3, 5)
			expect(ninthActive).toBeGreaterThan(0.001)
			expect(rms(ninth.samples, 6.2, 8)).toBeLessThan(ninthActive / 1000)
		})
	}
})

describe('Sweep: the filter, not a second instrument', () => {
	const SWEEP_CHORD = () => ({ tones: [62, 65, 69] })
	const LOW_AUTO = Array.from({ length: 64 }, () => [0.75, 0])
	const HIGH_AUTO = Array.from({ length: 64 }, () => [0.1, 0])
	const ALT_AUTO = Array.from({ length: 64 }, (_, s) => (s < 32 ? [0.75, 0] : [0.1, 0]))
	const EMPTY_AUTO = Array(64).fill(null)

	function swept(auto, { inst = 'strings', interp = 'held', pump = 0, clear = false, stop = false } = {}) {
		return ({ ctx, openSession, oscCount, at }) => {
			let session = openSession('strings', 'piano', 'snare')
			const { surface } = openSurface(
				sweepMod,
				{
					audio: ctx,
					clock: makeClock(ctx, 16),
					chord: SWEEP_CHORD,
					interpretation: () => interp,
					holdNote: (note) => session.hold(note),
					playNote: ({ midi, time, duration, velocity, through }) =>
						session.play({ v: inst === 'snare' ? 2 : 1, t: time, m: [midi], d: duration, vel: velocity }, time, through),
				},
				{ pump },
			)
			const oscsOnCreate = oscCount()
			surface.setState({ auto })
			const steps = clear ? 20 : stop ? 24 : 40
			for (let i = 0; i < steps; i++) surface.step(i % 16, i * STEP_DUR, STEP_DUR)
			if (clear) at(2.4, () => surface.clear())
			if (stop)
				at(2.2, () => {
					surface.pause()
					session.stop(0.005)
					session = openSession('strings', 'piano', 'snare')
				})
			return { oscsOnCreate }
		}
	}

	test.concurrent('held strings: brightness, continuity, empty sheet, ducking and clear', async () => {
		const [low, high, alt, empty, pumped, cleared] = await renderAll(5, [
			swept(LOW_AUTO),
			swept(HIGH_AUTO),
			swept(ALT_AUTO),
			swept(EMPTY_AUTO),
			swept(HIGH_AUTO, { pump: 1 }),
			swept(
				Array.from({ length: 64 }, () => [0.1, 0.5]),
				{ clear: true },
			),
		])
		expect(topRms(high.samples, 1, 4)).toBeGreaterThan(20 * topRms(low.samples, 1, 4))

		const altHp = highpass2Pole(alt.samples, 2000)
		const midTop = rms(altHp, 3.4, 3.9)
		expect(midTop).toBeGreaterThan(20 * rms(altHp, 2.4, 2.9))
		expect(midTop).toBeGreaterThan(20 * rms(altHp, 4.4, 4.9))

		for (let k = 0; k < 60; k++) {
			expect(rms(alt.samples, 1 + k * 0.05, 1 + (k + 1) * 0.05)).toBeGreaterThan(0.001)
		}

		expect(alt.extra.oscsOnCreate).toBe(0)
		expect(alt.oscs).toBe(12)
		expect(empty.extra.oscsOnCreate).toBe(0)
		expect(empty.oscs).toBe(0)
		expect(rms(empty.samples, 0, 5)).toBe(0)
		const ducked = rms(pumped.samples, 2.01, 2.04)
		const unpumped = rms(high.samples, 2.01, 2.04)
		const recovered = rms(pumped.samples, 2.4, 2.48)
		expect(ducked).toBeLessThan(unpumped / 3)
		expect(recovered).toBeGreaterThan(3 * ducked)

		const beforeClear = rms(cleared.samples, 1, 2.4)
		expect(beforeClear).toBeGreaterThan(0.01)
		expect(rms(cleared.samples, 3.6, 5)).toBeLessThan(beforeClear / 10000)
	})

	for (const [inst, interp] of [
		['piano', 'struck'],
		['snare', 'hits'],
	]) {
		test.concurrent(`${inst}: high doubles top over low and pause + replacement silences pending beats`, async () => {
			const [low, high, stopped] = await renderAll(5, [
				swept(LOW_AUTO, { inst, interp }),
				swept(HIGH_AUTO, { inst, interp }),
				swept(HIGH_AUTO, { inst, interp, stop: true }),
			])
			expect(topRms(high.samples, 1, 4)).toBeGreaterThan(2 * topRms(low.samples, 1, 4))

			const beforeStop = rms(stopped.samples, 1, 2.2)
			expect(beforeStop).toBeGreaterThan(0.005)
			expect(rms(stopped.samples, 2.6, 5)).toBeLessThan(beforeStop / 10000)
		})
	}
})

describe('Filter routing', () => {
	test.concurrent('shared 900 Hz low-pass does not multiply chord output', async () => {
		const [heldThrough, directRef] = await renderAll(4, [
			({ ctx, openSession }) => {
				const session = openSession('strings')
				const lp = ctx.createBiquadFilter()
				lp.type = 'lowpass'
				lp.frequency.value = 900
				const through = { input: lp, output: lp }
				for (const midi of [62, 65, 69]) {
					session.hold({ time: 0.1, midi, velocity: 0.3, through }, 0)
				}
			},
			({ ctx, synth, openSession }) => {
				const session = openSession('strings')
				const lp = ctx.createBiquadFilter()
				lp.type = 'lowpass'
				lp.frequency.value = 900
				lp.connect(session.ch[0].input)
				const p = { bright: 1, att: null, rel: null, glide: 0.07, from: null }
				for (const midi of [62, 65, 69]) {
					INST.strings.play(synth.S, lp, 0.1, 4, mtof(midi), 0.3, p)
				}
			},
		])

		const ratio = rms(heldThrough.samples, 1, 3) / rms(directRef.samples, 1, 3)
		expect(ratio).toBeGreaterThan(0.8)
		expect(ratio).toBeLessThan(1.1)
	})

	test.concurrent('filter follows session replacement and rejects old-session strikes', async () => {
		const [replaced, unfilteredRef] = await Promise.all([
			renderMono(5, ({ ctx, openSession, at }) => {
				const bq = ctx.createBiquadFilter()
				const through = { input: bq, output: bq }
				const s1 = openSession('strings')
				s1.hold({ time: 0.1, midi: 62, through }, 0)

				at(1, () => {
					s1.stop(0.005)
					const s2 = openSession('strings')
					s1.bus.gain.cancelScheduledValues(0)
					s1.bus.gain.setValueAtTime(1, ctx.currentTime)
					s1.play({ v: 0, m: [80], d: 1, vel: 1 }, 1.1, through)
					s2.hold({ time: 1.5, midi: 62, through }, 0)
				})
			}),
			renderMono(5, ({ openSession }) => {
				const s = openSession('strings')
				s.hold({ time: 1.5, midi: 62 }, 0)
			}),
		])

		const oldLevel = rms(replaced.samples, 0.5, 1)
		expect(oldLevel).toBeGreaterThan(0.01)
		expect(rms(replaced.samples, 1.3, 1.5)).toBeLessThan(0.01 * oldLevel)

		const newLevel = rms(replaced.samples, 3, 5)
		const refLevel = rms(unfilteredRef.samples, 3, 5)
		expect(newLevel).toBeGreaterThan(0.01)
		expect(newLevel).toBeLessThan(1.05 * refLevel)
	})

	test.concurrent('two strings tracks through separate filters in one session sum linearly', async () => {
		const play =
			(...tracks) =>
			({ ctx, openSession }) => {
				const session = openSession('strings')
				for (const [midi, hz] of tracks) {
					const lp = ctx.createBiquadFilter()
					lp.frequency.value = hz
					session.hold({ time: 0.1, midi, through: { input: lp, output: lp } })
				}
			}
		const a = [50, 300],
			b = [69, 6000]
		const [combined, track0, track1] = await renderAll(5, [play(a, b), play(a), play(b)])
		expect(maxAbsSumDiff(combined.samples, track0.samples, track1.samples, 0, 5)).toBeLessThan(1e-5)
	})
})

describe("One note moves, its neighbour doesn't", () => {
	const BRIGHTNESS_MIN = {
		choir: 1.1,
		voices: 1.1,
		strings: 4,
		pad: 4,
		organ: 2.5,
		pipe: 2.5,
		square: 4,
		saw: 4,
		triangle: 1.6,
		sine: 1.45,
	}

	for (const [inst, minBrightRatio] of Object.entries(BRIGHTNESS_MIN)) {
		test.concurrent(`${inst}: no reattack, pitch glide, brightness rise and no hole`, async () => {
			const play =
				({ low, high, move }) =>
				({ openSession }) => {
					const session = openSession(inst)
					const note = low && session.hold({ time: 0.1, midi: 50, tone: 0.2 })
					if (high) session.hold({ time: 0.1, midi: 62, tone: 0.5 })
					if (move) {
						note.set({ midi: 57, glide: 0.25 }, 1.5)
						note.set({ tone: 0.9 }, 1.8)
					}
				}
			const [moving, stationary, pair, unchanged] = await renderAll(4, [
				play({ low: true, move: true }),
				play({ high: true }),
				play({ low: true, high: true, move: true }),
				play({ low: true }),
			])
			expect(moving.oscs).toBeGreaterThan(0)
			expect(moving.oscs).toBe(stationary.oscs)
			expect(pair.oscs).toBe(2 * moving.oscs)
			expect(maxAbsSumDiff(pair.samples, moving.samples, stationary.samples, 0, 4)).toBeLessThan(1e-5)

			expect(pitchRatio(moving.samples, 0.7, 1.4, 50, 57, 10)).toBeGreaterThan(5)
			expect(pitchRatio(moving.samples, 3, 3.9, 57, 50, 10)).toBeGreaterThan(5)
			expect(brightness(moving.samples, 3, 3.9) / brightness(moving.samples, 0.7, 1.4)).toBeGreaterThan(minBrightRatio)

			let minMoving = Infinity
			let minUnchanged = Infinity
			for (let k = 0; k < 64; k++) {
				const a = 0.7 + k * 0.05
				const b = 0.7 + (k + 1) * 0.05
				minMoving = Math.min(minMoving, rms(moving.samples, a, b))
				minUnchanged = Math.min(minUnchanged, rms(unchanged.samples, a, b))
			}
			expect(minMoving).toBeGreaterThan(0.8 * minUnchanged)
		})
	}
})
