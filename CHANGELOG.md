# Changes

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
