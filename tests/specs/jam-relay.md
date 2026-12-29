# Jam relay: change just before a bar

The regression: over a slow connection, one player could already have queued the first notes of the new bar under the old harmony before the shared change arrived. Sending the right loop to both players eventually is not enough.

This is the end-to-end case, not the separate room-only tests of scheduling policy, RTT bounds and invalid inputs. It concerns two genuine Jam client transports in the same private room, their production clock synchronization and loop timelines, and the production Node relay over real local WebSockets. Nominal latency is 100 ms **each way**, with the relay’s normal ±20% variation. No public service, UI or sound is involved.

- Both clients achieve clock lock; the sender is connected, sees two peers and measures a round trip **over 150 ms**. The round trip is an observation of the connection, not a configured estimate.
- The first client changes tempo to 240 BPM. The second client’s current loop actually reaches that tempo, not merely a pending change. At four beats per bar, bar lines are now 1,000 ms apart.
- The first client changes the chords to `[0,5,3,4]` so the change reaches the relay about **195 ms before** an upcoming bar line B, allowing for the measured outbound trip. This is deliberately too late for B. It is not a request made 195 ms before B _at the sender_: the flight to the relay matters. Normal jitter is expected.
- At **each** client, including the originator, exactly one corresponding loop change reaches the clock. It contains exactly those chords and takes effect at **B + 1,000 ms**, neither the imminent bar nor a later one. At receipt by that client’s clock, the effective time is still at least the full scheduling horizon (200 ms) ahead of that client’s own synchronized now. This is not the time of a later notification or of the outgoing request. Duplicate responses during the delivery window (700 ms from the request) count as failures.

The scenario must complete within 15 seconds and leave no connections, listening server or timers affecting other tests.
