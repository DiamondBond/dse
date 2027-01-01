# Changes

## 1.0.3 · 1 January 2027

* Updated the player to [libdse 1.0.2](https://github.com/DiamondBond/libdse/releases/tag/v1.0.2), matching the DSE renderer in Q2 Pod 2.1.8. Studio has retuned early reflections. Smart Width and Dynamics follow overlapping notes more steadily, with less boost on sharp upper-midrange and treble attacks.
* Show the engine version beside DSE. Help lists the engine and player versions separately.
* Added browser comparisons for sustained notes and upper-midrange attacks at 44.1 and 48 kHz. Updated the study, specification and offline data.

## 1.0.2 · 1 January 2027

* Kept the bypass level steady while Match level measures a new preset or EQ setting. The dB reading shows the trim for the path you hear.
* Renamed the room-free preset to No room. Switching DSE off now shows only DSE Off and keeps the selected preset ready for the next comparison.
* Kept keyboard focus on the DSE switch when the phone’s Controls sheet finishes closing.
* Kept the libdse 1.0.1 renderer and room files unchanged.

## 1.0.1 · 31 December 2026

* Updated the player to libdse 1.0.1. Smart Width stays steadier on sharp clicks and moving doubles. Spatial with Dynamics Auto adds less lift to already strong treble hits.
* Added both sample rates for each of those cases to the browser checks and included Sound Specification 1.0.1 and the host-2 comparisons.

## 1.0.0 · 31 December 2026

* Pinned the verified libdse 1.0.0 WebAssembly build, room responses and documentation.
* Added local stereo playback with Spatial, Studio, Presets Off and a time-aligned comparison.
* Set Auto preamp by default with a manual option, per-channel parametric EQ and a local preset preview.
* Put Specification and Publications in the header and grouped finer adjustments under Controls.
* Request a compatible context on devices with other default rates and keep Auto selected across negligible rounding differences.
* Smooth pause, resume and seek over 5 ms while keeping the first transient of a new track intact.
* Preserve silent frames found in the opening WAV data when its sample rate matches the audio context.
