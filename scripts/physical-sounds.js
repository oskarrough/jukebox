import { isHat, isPhysical } from '../src/dsp.js'
import { DISABLED_SOUNDS, INSTRUMENTS } from '../src/instruments.js'

const sounds = INSTRUMENTS.filter(({ name }) => isPhysical(name) && !DISABLED_SOUNDS.has(name))
const players = new Set(sounds.map(({ name }) => (isHat(name) ? 'hi-hat pair' : name)))
console.log(`${players.size} playable physical instruments, ${sounds.length} score sound names`)
for (const { name, drum, sound } of sounds) console.log(drum ? 'drums' : 'notes', name, sound)
