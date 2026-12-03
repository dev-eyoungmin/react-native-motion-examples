# The examples on NitroUI

**English** · [한국어](README.ko.md)

The 16 examples of this repository, running on [NitroUI](https://github.com/margelo/nitro-ui) 0.3.0 instead of React
Native: React with NitroUI's own renderer, where JavaScript runs on the UI thread. The GPU and simulation code of each
example is the React Native app's, copied unchanged from [`../src/examples`](../src/examples); the screens around it
(views, gestures, the frame loop) are written for NitroUI.

<table>
  <tr>
    <td align="center"><img src="../docs/media/nitro-ui/bubble-machine.gif" width="180" alt="Bubble Machine"><br><a href="src/examples/bubble-machine"><b>Bubble Machine</b></a></td>
    <td align="center"><img src="../docs/media/nitro-ui/particle-morph.gif" width="180" alt="Particle Morph"><br><a href="src/examples/particle-morph"><b>Particle Morph</b></a></td>
    <td align="center"><img src="../docs/media/nitro-ui/flake-tree.gif" width="180" alt="Flake Tree"><br><a href="src/examples/flake-tree"><b>Flake Tree</b></a></td>
    <td align="center"><img src="../docs/media/nitro-ui/ink-brush.gif" width="180" alt="Ink Brush"><br><a href="src/examples/ink-brush"><b>Ink Brush</b></a></td>
  </tr>
  <tr>
    <td align="center"><img src="../docs/media/nitro-ui/fog-glass.gif" width="180" alt="Fog Glass"><br><a href="src/examples/fog-glass"><b>Fog Glass</b></a></td>
    <td align="center"><img src="../docs/media/nitro-ui/crumple.gif" width="180" alt="Crumple"><br><a href="src/examples/crumple"><b>Crumple</b></a></td>
    <td align="center"><img src="../docs/media/nitro-ui/brass-player.gif" width="180" alt="Brass Player"><br><a href="src/examples/brass-player"><b>Brass Player</b></a></td>
    <td align="center"><img src="../docs/media/nitro-ui/soap-film.gif" width="180" alt="Soap Film"><br><a href="src/examples/soap-film"><b>Soap Film</b></a></td>
  </tr>
  <tr>
    <td align="center"><img src="../docs/media/nitro-ui/jelly-press.gif" width="180" alt="Jelly Press"><br><a href="src/examples/jelly-press"><b>Jelly Press</b></a></td>
    <td align="center"><img src="../docs/media/nitro-ui/honey-pull.gif" width="180" alt="Honey Pull"><br><a href="src/examples/honey-pull"><b>Honey Pull</b></a></td>
    <td align="center"><img src="../docs/media/nitro-ui/jelly-pad.gif" width="180" alt="Jelly Pad"><br><a href="src/examples/jelly-pad"><b>Jelly Pad</b></a></td>
    <td align="center"><img src="../docs/media/nitro-ui/jelly-keys.gif" width="180" alt="Jelly Keys"><br><a href="src/examples/jelly-keys"><b>Jelly Keys</b></a></td>
  </tr>
  <tr>
    <td align="center"><img src="../docs/media/nitro-ui/wall-climber.gif" width="180" alt="Wall Climber"><br><a href="src/examples/wall-climber"><b>Wall Climber</b></a></td>
    <td align="center"><img src="../docs/media/nitro-ui/groove.gif" width="180" alt="Groove"><br><a href="src/examples/groove"><b>Groove</b></a></td>
    <td align="center"><img src="../docs/media/nitro-ui/lights-on.gif" width="180" alt="Lights On"><br><a href="src/examples/lights-on"><b>Lights On</b></a></td>
    <td align="center"><img src="../docs/media/nitro-ui/tree-refresh.gif" width="180" alt="Tree Refresh"><br><a href="src/examples/tree-refresh"><b>Tree Refresh</b></a></td>
  </tr>
</table>

<sub>Recorded on the iOS simulator (iPhone 17 Pro, iOS 27.2), Release build.</sub>

## Tested

- **Android emulator** (Android 16, arm64, 1080 × 2400), Release build: all 16 run. Each holds a median of about 60 fps
  with 3 to 6 ms of JS work a frame; Lights On holds 58 fps. As with the React Native app, the emulator draws with the
  Mac's GPU, so this says nothing about a phone.
- **iOS simulator** (iOS 27.2), Release build: all 16 run. Frame rates were not measured.
- No physical device has been tried.

## What NitroUI lacks, and what is here instead

NitroUI has views, text, Tap / Pan / LongPress recognizers and stack navigation; the examples needed more. Two app
modules supply it:

- [`Modules/WebGPU`](Modules/WebGPU) (`app-webgpu`)
  - **WebGPU:** [react-native-webgpu](https://github.com/wcandillon/react-native-webgpu)'s C++ core on Dawn, installed
    into NitroUI's runtime. `navigator.gpu` and `RNWebGPU` work as in the React Native app, so TypeGPU runs unchanged.
  - **Canvas:** a native view the GPU draws into (Android `SurfaceView`, or a `TextureView`; iOS `CAMetalLayer`). It
    reports raw touches with their position, which NitroUI's recognizers do not
    ([#738](https://github.com/margelo/nitro-ui/issues/738)).
  - **Haptics, accelerometer, app active state, screen size, audio playback** (with the pitch following the speed).
- [`Modules/Skia`](Modules/Skia) (`app-skia`): [react-native-skia](https://github.com/Shopify/react-native-skia)'s C++
  core and its imperative API (`Skia.Surface`, `Skia.Paint`, paths, text). There are no Skia components; the examples
  that drew with them draw into an offscreen surface or straight into a WebGPU texture.

Where an example behaves differently from the React Native one:

- **Flake Tree:** there is no pinch recognizer, so double-tap zooms instead.
- **Tree Refresh:** a scroll view reports neither its offset nor scrolls on request
  ([#734](https://github.com/margelo/nitro-ui/issues/734), [#992](https://github.com/margelo/nitro-ui/issues/992)), so
  the inbox scrolls itself.
- **Groove:** no letter spacing or tabular digits; the play and skip marks are text.
- **Soap Film:** no text shadow.

## Run

Needs [Bun](https://bun.sh), Xcode 27 and, for Android, a JDK 17 (the build installs NDK 29 itself).

```sh
npm install                 # in the repository root: the React Native app's packages hold Dawn, Skia and their C++
cd nitro-ui
bun install                 # also runs scripts/sync-shared.sh, scripts/apply-upstream.sh and nitro-ui prepare
bun run nitro-ui ios --device <simulator UDID> --release
bun run nitro-ui android --device <adb serial> --release
```

- [`scripts/sync-shared.sh`](scripts/sync-shared.sh) copies in what this app shares with the React Native app: the
  examples' `assets/`, react-native-webgpu's and react-native-skia's C++ cores, the Dawn and Skia binaries. They are
  gitignored. Run it again when the React Native examples change.
- [`scripts/apply-upstream.sh`](scripts/apply-upstream.sh) applies
  [margelo/nitro-ui#927](https://github.com/margelo/nitro-ui/pull/927) (bundler plugins, merged after 0.3.0) to the
  installed NitroUI packages. The examples need it to import `.bin`, `.wav` and `.ttf` files and to run the TypeGPU
  plugin ([`bundler/`](bundler)).
- Android builds for arm64 only: the Dawn and Skia binaries are copied for `arm64-v8a`.
- The builds are large: about 16 GB (Hermes and NitroUI's runtime are built from source), all inside `nitro-ui/`
  and gitignored.
