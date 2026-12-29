# React Native Motion Examples

**English** · [한국어](README.ko.md)

Interaction experiments for React Native, drawn on the GPU with [TypeGPU](https://docs.swmansion.com/TypeGPU/) on
[react-native-webgpu](https://github.com/wcandillon/react-native-webgpu), with Skia, Gesture Handler and Reanimated
where they help. One Expo app; each example is a folder under [`src/examples/`](src/examples) that you can read on its own.

<table>
  <tr>
    <td align="center"><img src="docs/media/bubble-machine.gif" width="180" alt="Bubble Machine"><br><a href="src/examples/bubble-machine"><b>Bubble Machine</b></a></td>
    <td align="center"><img src="docs/media/particle-morph.gif" width="180" alt="Particle Morph"><br><a href="src/examples/particle-morph"><b>Particle Morph</b></a></td>
    <td align="center"><img src="docs/media/flake-tree.gif" width="180" alt="Flake Tree"><br><a href="src/examples/flake-tree"><b>Flake Tree</b></a></td>
    <td align="center"><img src="docs/media/ink-brush.gif" width="180" alt="Ink Brush"><br><a href="src/examples/ink-brush"><b>Ink Brush</b></a></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/media/fog-glass.gif" width="180" alt="Fog Glass"><br><a href="src/examples/fog-glass"><b>Fog Glass</b></a></td>
    <td align="center"><img src="docs/media/crumple.gif" width="180" alt="Crumple"><br><a href="src/examples/crumple"><b>Crumple</b></a></td>
    <td align="center"><img src="docs/media/brass-player.gif" width="180" alt="Brass Player"><br><a href="src/examples/brass-player"><b>Brass Player</b></a></td>
    <td align="center"><img src="docs/media/soap-film.gif" width="180" alt="Soap Film"><br><a href="src/examples/soap-film"><b>Soap Film</b></a></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/media/jelly-press.gif" width="180" alt="Jelly Press"><br><a href="src/examples/jelly-press"><b>Jelly Press</b></a></td>
    <td align="center"><img src="docs/media/honey-pull.gif" width="180" alt="Honey Pull"><br><a href="src/examples/honey-pull"><b>Honey Pull</b></a></td>
    <td align="center"><img src="docs/media/jelly-pad.gif" width="180" alt="Jelly Pad"><br><a href="src/examples/jelly-pad"><b>Jelly Pad</b></a></td>
    <td align="center"><img src="docs/media/jelly-keys.gif" width="180" alt="Jelly Keys"><br><a href="src/examples/jelly-keys"><b>Jelly Keys</b></a></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/media/wall-climber.gif" width="180" alt="Wall Climber"><br><a href="src/examples/wall-climber"><b>Wall Climber</b></a></td>
    <td align="center"><img src="docs/media/groove.gif" width="180" alt="Groove"><br><a href="src/examples/groove"><b>Groove</b></a></td>
    <td align="center"><img src="docs/media/lights-on.gif" width="180" alt="Lights On"><br><a href="src/examples/lights-on"><b>Lights On</b></a></td>
    <td align="center"><img src="docs/media/tree-refresh.gif" width="180" alt="Tree Refresh"><br><a href="src/examples/tree-refresh"><b>Tree Refresh</b></a></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/media/dandelion.gif" width="180" alt="Dandelion"><br><a href="src/examples/dandelion"><b>Dandelion</b></a></td>
    <td align="center"><img src="docs/media/parcel-replay.gif" width="180" alt="Parcel Replay"><br><a href="src/examples/parcel-replay"><b>Parcel Replay</b></a></td>
    <td align="center"><img src="docs/media/key-points.gif" width="180" alt="Key Points"><br><a href="src/examples/key-points"><b>Key Points</b></a></td>
    <td align="center"><img src="docs/media/calendar-lasso.gif" width="180" alt="Calendar Lasso"><br><a href="src/examples/calendar-ink"><b>Calendar Lasso</b></a></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/media/calendar-holds.gif" width="180" alt="Calendar Holds"><br><a href="src/examples/calendar-ink"><b>Calendar Holds</b></a></td>
    <td align="center"><img src="docs/media/calendar-brush.gif" width="180" alt="Calendar Brush"><br><a href="src/examples/calendar-ink"><b>Calendar Brush</b></a></td>
    <td align="center"><img src="docs/media/calendar-lens.gif" width="180" alt="Calendar Lens"><br><a href="src/examples/calendar-ink"><b>Calendar Lens</b></a></td>
    <td align="center"><img src="docs/media/dive-log.gif" width="180" alt="Dive Log"><br><a href="src/examples/dive-log"><b>Dive Log</b></a></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/media/sleigh-card.gif" width="180" alt="Sleigh Card"><br><a href="src/examples/sleigh-card"><b>Sleigh Card</b></a></td>
  </tr>
</table>

<sub>Recorded on the iOS simulator (iPhone 16 Pro; Groove on iPhone Duo; Lights On and Tree Refresh on iOS 18.5; Dandelion, Parcel Replay, Key Points and the Calendar screens on iPhone 18 Pro, iOS 27.2; Dive Log and Sleigh Card on iPhone 18 Pro, iOS 27.3).</sub>

The first 16 examples also run on NitroUI, a React renderer that is not React Native: [NitroUI](#nitroui).

13 of the examples are also in [Native Bloom](https://nativebloom.dev/catalog/authors/lee-young-min), a catalog of React Native animation blocks.

## Examples

| Example | What it does |
| --- | --- |
| [Bubble Machine](src/examples/bubble-machine) | Press the button: the machine blows soap bubbles that drift up; touch one to burst it |
| [Particle Morph](src/examples/particle-morph) | A painting breaks into 230,400 particles that gather into the Eiffel Tower, Pisa or Big Ben |
| [Flake Tree](src/examples/flake-tree) | From above, falling snow draws a snowflake; the view swings down and it is a Christmas tree of toy bricks (drag to turn, pinch to look closer, tap to shake the snow off) |
| [Ink Brush](src/examples/ink-brush) | A brush paints in ink on wet paper (ensō, bamboo, orchid, landscape); paint with your finger too |
| [Fog Glass](src/examples/fog-glass) | A fogged-up bus window on a rainy night: squeegee it clear, the blade's water spills and runs down in drops |
| [Crumple](src/examples/crumple) | Hold a row and it crumples into a paper ball; flick it into the bin to delete |
| [Groove](src/examples/groove) | A track list that becomes the record: its rows close into rings, the bands of the groove. Turn it by hand, tap a band, wind on the next playlist |
| [Brass Player](src/examples/brass-player) | A music player built as a music box: press Play, turn the cylinder by hand, tilt the phone |
| [Soap Film](src/examples/soap-film) | Swipe a mail away: the undo toast is a soap film that drains as time runs out and bursts |
| [Jelly Press](src/examples/jelly-press) | A Send button made of jelly: quick taps bounce off, a slow press sinks through and sends |
| [Honey Pull](src/examples/honey-pull) | Pull to refresh with a honey bridge that stretches, snaps and drips |
| [Jelly Pad](src/examples/jelly-pad) | A number pad whose digits fly out as jelly and stick together into one amount |
| [Jelly Keys](src/examples/jelly-keys) | A keyboard whose letters fly out as jelly and set into ink when you hit space |
| [Wall Climber](src/examples/wall-climber) | Throw a sticky jelly man at the wall, then peel him off like a sticker |
| [Lights On](src/examples/lights-on) | Pull a brass cord to light a Christmas tree, then watch the garland, star and room light up. Pull again to switch it off |
| [Tree Refresh](src/examples/tree-refresh) | Pull down the inbox to reveal a fir that lights up from the bottom and turns while new mail arrives |
| [Dandelion](src/examples/dandelion) | A dandelion clock against the low sun, at 1/25 speed: drag to blow and the seeds let go one by one, downwind first; fog folds their parachutes, so fewer fly and they fall faster |
| [Parcel Replay](src/examples/parcel-replay) | A store's tracking page: Replay trip runs the parcel's trip again on the map, Reno to San Francisco, at one steady clock; where it waited, the dot stands still and the hours count up beside the hub |
| [Key Points](src/examples/key-points) | A news story whose key points are its own words: a highlighter marks three phrases and they lift out into the summary; tap a line and it flies back to where it was said |
| [Calendar Lasso](src/examples/calendar-ink) | A week calendar: draw a rough loop over the days you mean and the ink shrinks into the free times inside it (whole quarter hours, minus the events there), ready to share |
| [Calendar Holds](src/examples/calendar-ink) | The times offered to someone sit on the week as wet ink; when their pick comes in and you tap Book, it sets into a meeting and the other holds dry from their edges |
| [Calendar Brush](src/examples/calendar-ink) | Pick a routine (Run, Read, Deep work) and brush it across the week: the stroke slides off the events in its way and settles into a block on every free day, repeating weekly |
| [Calendar Lens](src/examples/calendar-ink) | Drag an event and hold still: the time under your finger stretches threefold, with 5-minute marks, and the drag snaps to 5 minutes; move fast and the lens closes |
| [Dive Log](src/examples/dive-log) | A dive's log page whose sea replays the dive: a pixel diver jumps off the boat, splashes in and swims the logged depth profile, bubbles growing as they rise; the time, depth and the gas chart's tank pressure follow along. Tap the sea to dive again |
| [Sleigh Card](src/examples/sleigh-card) | A holiday card: type your name and tap done, and a pen letters it in gold ink on a black metal card while gold fills in the reindeer and sleigh pressed into it. Then the team wakes up piece by piece, the lead pulls the others off the card at a gallop, they fly off past the moon, come back and settle into the card again, the lead with a red nose |

## Run

```sh
npm install
npx expo run:ios        # or: npx expo run:android
```

iOS and Android. Expo SDK 58, React Native 0.88 (New Architecture, Hermes), TypeGPU 0.12, Skia (Graphite),
Reanimated 4, Gesture Handler 3. WebGPU is Dawn: Metal on iOS, Vulkan on Android.

A Release build for the iOS simulator, without Metro: `scripts/build-sim.sh`. On Android:
`npx expo run:android --variant release`.

### Android

The first 19 examples run on Android. They were tested on the Android emulator (Android 16, arm64, 1080 × 2400) in a
Release build, where every one holds a median of 60 fps: the GPU examples with 2 to 5 ms of JS work a frame, Parcel
Replay and Key Points with almost none, since they move on the UI thread. Those two drop a few frames as they move
(the slowest 40 to 90 ms), more than the others. The emulator draws with
the Mac's own GPU, so this says nothing yet about a mid-range phone; no physical Android phone has been measured. The four Calendar screens, Dive Log and Sleigh Card have not been run on Android yet.

What is different on Android:

- **Pixels:** a canvas is drawn at no more pixels than a 1080 × 2400 screen has, and scaled up on sharper screens
  ([`src/shared/screen.ts`](src/shared/screen.ts)). A 1440 × 3200 phone would otherwise fill 4.6 million pixels a frame.
- **Tilt:** Android reports the accelerometer the other way round from iOS; it is turned to match
  ([`src/shared/tilt.ts`](src/shared/tilt.ts)).
- **Back:** the back button returns to the list.
- **Pulling past the top:** Tree Refresh pulls the inbox down past its top, which an Android list will not do. There
  the list starts scrolled down past an empty band the tree stands in, and pulling scrolls the band into view.
- **Type:** Parcel Replay and Key Points are set in iPhone faces (Charter, Optima, the system font). Android draws
  them in its own serif and sans-serif, so the story's lines break in other places.

**Frames:** the switch at the top of the list lays a meter over every example: frames a second (JS and UI thread),
late frames, the slowest frame, JS time a frame, and GPU time from submit to done. The same numbers are logged once
every half second as `FRAME` lines (`adb logcat | grep FRAME`), so a phone can be measured from a terminal.

## NitroUI

The first 16 examples (not Dandelion, Parcel Replay, Key Points, the Calendar screens, Dive Log or Sleigh Card) also run on [NitroUI](https://github.com/margelo/nitro-ui) 0.3.0, in [`nitro-ui/`](nitro-ui): React
with NitroUI's own renderer instead of React Native, with JavaScript on the UI thread. The GPU and simulation code is
copied unchanged from `src/examples`; the screens around it (views, gestures, the frame loop) are written for NitroUI.

<table>
  <tr>
    <td align="center"><img src="docs/media/nitro-ui/bubble-machine.gif" width="180" alt="Bubble Machine"><br><a href="nitro-ui/src/examples/bubble-machine"><b>Bubble Machine</b></a></td>
    <td align="center"><img src="docs/media/nitro-ui/particle-morph.gif" width="180" alt="Particle Morph"><br><a href="nitro-ui/src/examples/particle-morph"><b>Particle Morph</b></a></td>
    <td align="center"><img src="docs/media/nitro-ui/flake-tree.gif" width="180" alt="Flake Tree"><br><a href="nitro-ui/src/examples/flake-tree"><b>Flake Tree</b></a></td>
    <td align="center"><img src="docs/media/nitro-ui/ink-brush.gif" width="180" alt="Ink Brush"><br><a href="nitro-ui/src/examples/ink-brush"><b>Ink Brush</b></a></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/media/nitro-ui/fog-glass.gif" width="180" alt="Fog Glass"><br><a href="nitro-ui/src/examples/fog-glass"><b>Fog Glass</b></a></td>
    <td align="center"><img src="docs/media/nitro-ui/crumple.gif" width="180" alt="Crumple"><br><a href="nitro-ui/src/examples/crumple"><b>Crumple</b></a></td>
    <td align="center"><img src="docs/media/nitro-ui/brass-player.gif" width="180" alt="Brass Player"><br><a href="nitro-ui/src/examples/brass-player"><b>Brass Player</b></a></td>
    <td align="center"><img src="docs/media/nitro-ui/soap-film.gif" width="180" alt="Soap Film"><br><a href="nitro-ui/src/examples/soap-film"><b>Soap Film</b></a></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/media/nitro-ui/jelly-press.gif" width="180" alt="Jelly Press"><br><a href="nitro-ui/src/examples/jelly-press"><b>Jelly Press</b></a></td>
    <td align="center"><img src="docs/media/nitro-ui/honey-pull.gif" width="180" alt="Honey Pull"><br><a href="nitro-ui/src/examples/honey-pull"><b>Honey Pull</b></a></td>
    <td align="center"><img src="docs/media/nitro-ui/jelly-pad.gif" width="180" alt="Jelly Pad"><br><a href="nitro-ui/src/examples/jelly-pad"><b>Jelly Pad</b></a></td>
    <td align="center"><img src="docs/media/nitro-ui/jelly-keys.gif" width="180" alt="Jelly Keys"><br><a href="nitro-ui/src/examples/jelly-keys"><b>Jelly Keys</b></a></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/media/nitro-ui/wall-climber.gif" width="180" alt="Wall Climber"><br><a href="nitro-ui/src/examples/wall-climber"><b>Wall Climber</b></a></td>
    <td align="center"><img src="docs/media/nitro-ui/groove.gif" width="180" alt="Groove"><br><a href="nitro-ui/src/examples/groove"><b>Groove</b></a></td>
    <td align="center"><img src="docs/media/nitro-ui/lights-on.gif" width="180" alt="Lights On"><br><a href="nitro-ui/src/examples/lights-on"><b>Lights On</b></a></td>
    <td align="center"><img src="docs/media/nitro-ui/tree-refresh.gif" width="180" alt="Tree Refresh"><br><a href="nitro-ui/src/examples/tree-refresh"><b>Tree Refresh</b></a></td>
  </tr>
</table>

<sub>Recorded on the iOS simulator (iPhone 17 Pro, iOS 27.2), Release build.</sub>

- **Tested:** all 16 run on the Android emulator (Android 16, arm64) and the iOS 27.2 simulator, both Release builds.
  On the emulator each holds a median of about 60 fps with 3 to 6 ms of JS work a frame (Lights On: 58 fps); iOS
  frame rates were not measured. No physical device has been tried.
- **WebGPU and Skia:** react-native-webgpu's and react-native-skia's C++ cores, installed into NitroUI as app modules
  ([`nitro-ui/Modules`](nitro-ui/Modules)), so TypeGPU runs unchanged. The same module adds what NitroUI does not have
  yet: touch positions, haptics, the accelerometer, audio.
- **Different from the React Native app:** Flake Tree zooms with a double tap (no pinch); Tree Refresh scrolls its
  inbox itself (no scroll offset); Groove has no letter spacing or tabular digits; Soap Film has no text shadow.
- **Run:** `npm install` here, then `bun install` in `nitro-ui/`, which copies the assets, Dawn and Skia in from this
  app. Needs Xcode 27 and about 16 GB for the builds. See [`nitro-ui/README.md`](nitro-ui/README.md).

## How an example is put together

Each `index.tsx` sets up a full-screen WebGPU canvas, gets a device, and passes it to TypeGPU
(`tgpu.initFromDevice`). JavaScript runs the frame loop and submits work to the GPU. Leaving the
screen stops the loop and destroys the device.

[Parcel Replay](src/examples/parcel-replay) and [Key Points](src/examples/key-points) have no GPU code of their own.
They are drawn with Skia, and every frame of their motion is worked out on the UI thread from a few Reanimated shared
values, so no React render happens while they move. The four [Calendar](src/examples/calendar-ink) screens work the
same way; their ink is three Skia runtime shaders, each a distance field, so a loop can turn into the free times inside
it, a hold can dry from its edges and a brush stroke can settle into the days' blocks. In
[Dive Log](src/examples/dive-log) a Reanimated frame callback steps the boat, the diver, the water surface (a row of
damped springs), the splash and the bubbles on the UI thread and records each frame as a Skia picture.
[Sleigh Card](src/examples/sleigh-card) gives Skia and WebGPU one device: Skia draws the pen's nib stamps and the
gold team into WebGPU textures, and the TypeGPU shaders that render the brushed-metal card and the wet ink read them
without a copy. It is laid out for the 440 × 956 pt iPhone 18 Pro Max and scaled to fit other phones.

- Some examples update simulation state on the JS thread and use shaders to draw it on the GPU.
- [Particle Morph](src/examples/particle-morph) runs the per-particle simulation on the GPU. Its
  [compute pass](src/examples/particle-morph/gpu.ts) updates the positions and velocities of all
  230,400 particles. A separate render pass reads the positions and draws the particles. The
  [JS frame loop](src/examples/particle-morph/index.tsx) sets the step count, supplies inputs, and
  submits both passes.

To test whether Particle Morph is limited by pixel rendering on a device, lower only the canvas's
pixel resolution. Keep the scene, particle count, simulation time step, and steps per frame the same,
and measure the GPU compute and render passes separately.

See the [desktop WebGPU benchmark results](docs/particle-morph-resolution-ab.md). These are not iPhone measurements.

Examples that pack uniforms manually reuse a preallocated `Float32Array` with WGSL layout checked
against `d.sizeOf` and upload it with `queue.writeBuffer`. Baked assets (`assets/*.bin`) are loaded
with `src/shared/assets.ts`.

## License

Code: MIT. Text baked into the textures is set in Inter and Fredoka, both under the SIL Open Font License
([`licenses/`](licenses)). Sounds and textures are generated by the author. The paintings in Particle Morph are in the
public domain (Johannes Vermeer, *Girl with a Pearl Earring*; Vincent van Gogh, *The Starry Night*; via Wikimedia
Commons). The street photo in Fog Glass is by Steven Pisano, CC BY 2.0
([`SOURCES.md`](src/examples/fog-glass/assets/photo/SOURCES.md)). The map in Parcel Replay is made from Natural Earth
(public domain; see [`scripts/parcel-map`](scripts/parcel-map)). The paper's name in Key Points is set in
Manufacturing Consent, under the SIL Open Font License. The store, the paper, its reporter and the story are made up, and so are the people and events in the Calendar screens and the dive in Dive Log. Dive Log's diver
is drawn from Quaternius' Universal Animation Library and its boat from Kenney's Watercraft Kit, both CC0
([`assets`](src/examples/dive-log/assets)). In Sleigh Card the reindeer are Eadweard Muybridge's galloping elk
(*Animal Locomotion*, 1887, public domain), the sleigh is from Chrisdesign's OpenClipart drawing (CC0) and the name is
written in EMS Allure, a single-stroke script under the SIL Open Font License
([`assets/licenses`](src/examples/sleigh-card/assets/licenses)).
