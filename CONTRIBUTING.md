# Contributing to DSE

Run `npm start` and open the local URL in a browser with AudioWorklet and WebAssembly SIMD. Make changes in the static files. There is no bundler.

* Run `npm test` for pin, EQ and control checks. Run `npm run test:browser` for exact worklet comparisons and `npm run test:session` for stereo playback, corrections and layout. The latter needs FFmpeg. Both browser checks use matching Chromium and ChromeDriver binaries.
* Test the Controls sheet by keyboard, light and dark appearances, and a narrow screen. Do not commit personal music, metadata, cover art or captured listening history.
* Keep the graph in `app/player.mjs` and the render callback in `app/worklet.js`. The worklet receives an initialized arena and immutable packets. File inspection, settings and control preparation happen outside the callback.

For a coordinated engine update, place a tested checkout of [libdse](https://github.com/DiamondBond/libdse) at `../libdse`. Run `make check-wasm` there. Run `python3 tools/pin.py` here and review the exact hash changes. Update test inputs with `python3 tools/vectors.py` only for a reviewed suite change. Copy the documentation with `python3 tools/reference.py` and build the player source archive with `python3 tools/package.py`. Retain earlier pin history in Git.

For a GitHub Release, run `python3 tools/package.py --release`. It stages the current player archive, `release.json` and `SHA256SUMS` in `build/release/dse-<version>/`. Run `sha256sum -c SHA256SUMS` in that directory and again on the downloaded assets. Use the player version for the tag. The manifest records the player and engine versions separately.

Report playback problems through [Issues](https://github.com/DiamondBond/dse/issues) and security problems through [private reporting](SECURITY.md).
