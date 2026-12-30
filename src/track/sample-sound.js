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
	return sampleSound(audio, buffer, root, file.name)
}

export function sampleSound(audio, buffer, root, name) {
	// A quiet lead-in can swallow an entire short step. Keep a little air for the attack.
	let first = buffer.length
	const peaks = new Float32Array(200)
	for (let c = 0; c < buffer.numberOfChannels; c++) {
		const samples = buffer.getChannelData(c)
		for (let i = 0; i < samples.length; i++) {
			const v = samples[i]
			if (!Number.isFinite(v)) throw new Error('Invalid audio samples.')
			samples[i] = Math.max(-1, Math.min(1, v))
			if (Math.abs(v) > 0.001 && i < first) first = i
			const bin = Math.floor((i * peaks.length) / samples.length)
			peaks[bin] = Math.max(peaks[bin], Math.abs(samples[i]))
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
		name,
		peaks,
		play(channel, { midi, velocity = 0.6, duration = 0.125, time, scan }, at = time ?? audio.currentTime) {
			if (!buffer || !(velocity > 0 && duration > 0) || !Number.isFinite(midi)) return
			// Half to double speed across Steps; cap wider surfaces at two octaves either way.
			const rate = 2 ** Math.max(-2, Math.min(2, (midi - root) / 12))
			const start = Math.max(audio.currentTime, at)
			let from = offset
			let length = Math.min(duration, (buffer.duration - offset) / rate, 5)
			let level = 0.12 * Math.min(1, velocity)
			let attack = Math.min(0.002, (first / buffer.sampleRate - offset) / rate, length / 3)
			if (scan != null) {
				// Scribble's grain swells to its peak 40% of the way through. Put that
				// peak under the finger and crop the window at either edge of the clip.
				const center = Math.max(0, Math.min(1, scan)) * buffer.duration
				from = Math.max(0, center - 0.4 * duration * rate)
				length = (Math.min(buffer.duration, center + 0.6 * duration * rate) - from) / rate
				const fade = Math.min(0.002, length / 3)
				attack = Math.max(fade, Math.min(length - fade, (center - from) / rate))
				level = Math.min(0.09, 0.016 / Math.sqrt(duration))
			}
			const end = start + length
			// Slow, overlapping grains need more voices than Steps. Bound their sum.
			let total = level
			for (const v of voices.values()) if (v.end > start && v.start < end) total += v.level
			if (total > 0.48 || voices.size >= 128) return
			const source = audio.createBufferSource()
			source.buffer = buffer
			source.playbackRate.value = rate
			const gain = audio.createGain()
			gain.gain.setValueAtTime(attack ? 0 : level, start)
			if (attack) gain.gain.linearRampToValueAtTime(level, start + attack)
			if (scan == null) gain.gain.setValueAtTime(level, end - Math.min(0.012, length / 3))
			gain.gain.linearRampToValueAtTime(0, end)
			source.connect(gain).connect(channel)
			voices.set(source, { gain, start, end, level })
			source.onended = () => release(source)
			source.start(start, from)
			source.stop(end)
		},
		stop,
		dispose() {
			stop()
			buffer = null
		},
	}
}
