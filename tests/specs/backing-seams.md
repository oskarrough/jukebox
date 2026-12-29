# Backing seams

When Flip joins a passage already playing just before the end, it must cross into the next iteration and produce audible, finite Jukebox audio. A valid score or a list of scheduled events alone cannot tell whether the passage actually sounds.

- Scope is **every playable individual passage** offered by Flip from every top-level `music/*.song` in the current library. Include each eligible named passage of a song even if the whole arrangement is unavailable. Exclude the whole-arrangement choice and unavailable passages. Additions must be covered automatically; no sampling or fixed allowlist. Catalog eligibility and arrangement equivalence are covered separately.
- For each passage loaded as its own loop of duration D seconds, join at D − 0.5. At playback time zero the passage is already half a second from wrapping. Let F be the first event’s passage-relative time (0 when there are no events). Playback extends to 0.5 + F + 0.5 seconds, not merely a fixed time past the seam. The live player’s cue must advance by exactly one loop: final offset D, absolute error below 0.005 seconds.
- The sound is the actual isolated passage through the normal Jukebox player, synth, session and mix, not dry notes, an approximation, a prerecorded waveform or another passage’s residual sound. Mono, 22,050 Hz. Every sample from the join through the end must be finite, including the pre-wrap half second; duration rounds up to a full sample.
- For any nonempty event list, the largest absolute amplitude **strictly exceeds 0.001** during the half-second starting at playback time 0.5 + F (first sample index rounded down). Earlier sound is not enough. For an empty list only the wrap and finiteness requirements apply.

A failure must identify the song and passage. The full catalog case has a 60-second budget, offline, with no audible output.
