// Decode once per clip. The sound takes the same pitched gesture as Steps;
// the host supplies the channel and can override the time for a preview.
export async function loadSample(audio, file, root = 60) {
	if (!file?.size || file.size > 2_000_000) throw new Error('Choose a clip up to 2 MB.')
	let buffer
	try {
		buffer = await audio.decodeAudioData(await file.arrayBuffer())
	} catch {
		throw new Error('Couldn’t read this clip. Try a WAV file.')
	}
	if (buffer.duration > 5 || buffer.numberOfChannels > 2) throw new Error('Use a mono or stereo clip up to 5 seconds long.')

	// A quiet lead-in can swallow an entire short step. Keep a little air for the attack.
	let first = buffer.length
	for (let c = 0; c < buffer.numberOfChannels; c++) {
		const samples = buffer.getChannelData(c)
		for (let i = 0; i < samples.length; i++) {
			const v = samples[i]
			if (!Number.isFinite(v)) throw new Error('Invalid audio samples.')
			samples[i] = Math.max(-1, Math.min(1, v))
			if (Math.abs(v) > 0.001 && i < first) first = i
		}
	}
	if (first === buffer.length) throw new Error('This clip is silent. Try a louder one.')
	const offset = Math.max(0, first / buffer.sampleRate - 0.005)
	const voices = new Map()
	function release(source) {
		source.onended = null
		source.disconnect()
		voices.get(source).gain.disconnect()
		voices.delete(source)
	}
	function stop() {
		for (const source of voices.keys()) {
			source.stop()
			release(source)
		}
	}
	return {
		play(channel, { midi, velocity = 0.6, duration = 0.125, time }, at = time ?? audio.currentTime) {
			if (!buffer || !(velocity > 0 && duration > 0) || !Number.isFinite(midi)) return
			// Half to double speed across Steps; cap wider surfaces at two octaves either way.
			const rate = 2 ** Math.max(-2, Math.min(2, (midi - root) / 12))
			const length = Math.min(duration, (buffer.duration - offset) / rate, 5)
			const start = Math.max(audio.currentTime, at)
			const end = start + length
			const level = 0.12 * Math.min(1, velocity)
			// Bound the sum of overlapping hits, not the number of steps scheduled ahead.
			if ([...voices.values()].filter((v) => v.end > start && v.start < end).length >= 4) return
			const source = audio.createBufferSource()
			source.buffer = buffer
			source.playbackRate.value = rate
			const gain = audio.createGain()
			const attack = Math.min(0.002, (first / buffer.sampleRate - offset) / rate, length / 3)
			gain.gain.setValueAtTime(attack ? 0 : level, start)
			if (attack) gain.gain.linearRampToValueAtTime(level, start + attack)
			gain.gain.setValueAtTime(level, end - Math.min(0.012, length / 3))
			gain.gain.linearRampToValueAtTime(0, end)
			source.connect(gain).connect(channel)
			voices.set(source, { gain, start, end })
			source.onended = () => release(source)
			source.start(start, offset)
			source.stop(end)
		},
		stop,
		dispose() {
			stop()
			buffer = null
		},
	}
}
