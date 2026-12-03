# NitroUI로 옮긴 예제

[English](README.md) · **한국어**

이 저장소의 16개 예제를 React Native 대신 [NitroUI](https://github.com/margelo/nitro-ui) 0.3.0 위에서 실행합니다.
NitroUI는 자체 렌더러로 React를 그리고, JavaScript를 UI 스레드에서 실행합니다. 각 예제의 GPU·시뮬레이션 코드는
React Native 앱의 [`../src/examples`](../src/examples)에서 그대로 복사했고, 그 둘레의 화면(뷰, 제스처, 프레임 루프)은
NitroUI에 맞게 새로 썼습니다.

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

<sub>iOS 시뮬레이터(iPhone 17 Pro, iOS 27.2)의 Release 빌드에서 녹화했습니다.</sub>

## 시험 결과

- **Android 에뮬레이터**(Android 16, arm64, 1080 × 2400), Release 빌드: 16개 모두 실행됩니다. 모두 중앙값 약 60fps,
  프레임당 JS 작업 3~6ms이고, Lights On은 58fps입니다. React Native 앱과 마찬가지로 에뮬레이터는 Mac의 GPU로
  그리기 때문에 실제 폰의 성능을 보여 주지는 않습니다.
- **iOS 시뮬레이터**(iOS 27.2), Release 빌드: 16개 모두 실행됩니다. 프레임 수치는 재지 않았습니다.
- 실기기에서는 아직 실행하지 않았습니다.

## NitroUI에 없는 것과 대신 만든 것

NitroUI에는 뷰, 텍스트, Tap / Pan / LongPress 제스처, 스택 내비게이션이 있지만 예제에는 그 이상이 필요했습니다.
두 앱 모듈이 이를 채웁니다.

- [`Modules/WebGPU`](Modules/WebGPU) (`app-webgpu`)
  - **WebGPU:** [react-native-webgpu](https://github.com/wcandillon/react-native-webgpu)의 C++ 코어를 Dawn 위에 올려
    NitroUI 런타임에 설치합니다. `navigator.gpu`와 `RNWebGPU`가 React Native 앱과 똑같이 동작하므로 TypeGPU 코드는
    그대로 돌아갑니다.
  - **캔버스:** GPU가 그리는 네이티브 뷰입니다(Android `SurfaceView` 또는 `TextureView`, iOS `CAMetalLayer`).
    NitroUI 제스처가 주지 않는 손가락 위치를 직접 넘깁니다([#738](https://github.com/margelo/nitro-ui/issues/738)).
  - **햅틱, 가속도계, 앱 활성 상태, 화면 크기, 오디오 재생**(재생 속도에 따라 음높이도 바뀜)
- [`Modules/Skia`](Modules/Skia) (`app-skia`): [react-native-skia](https://github.com/Shopify/react-native-skia)의 C++
  코어와 명령형 API(`Skia.Surface`, `Skia.Paint`, 패스, 텍스트)입니다. Skia 컴포넌트는 없으므로, 컴포넌트로 그리던
  예제는 화면 밖 서피스나 WebGPU 텍스처에 직접 그립니다.

React Native 예제와 다르게 동작하는 곳:

- **Flake Tree:** 핀치 제스처가 없어 더블탭으로 확대합니다.
- **Tree Refresh:** 스크롤 뷰가 스크롤 위치를 알려 주지도, 원하는 위치로 스크롤하지도 못해
  ([#734](https://github.com/margelo/nitro-ui/issues/734), [#992](https://github.com/margelo/nitro-ui/issues/992))
  받은편지함 스크롤을 직접 구현했습니다.
- **Groove:** 자간과 고정폭 숫자를 쓸 수 없고, 재생·건너뛰기 표시는 글자입니다.
- **Soap Film:** 글자 그림자가 없습니다.

## 실행

[Bun](https://bun.sh), Xcode 27, Android용으로는 JDK 17이 필요합니다(NDK 29는 빌드가 직접 설치합니다).

```sh
npm install                 # 저장소 루트에서: Dawn, Skia와 그 C++ 코드가 React Native 앱의 패키지에 들어 있습니다
cd nitro-ui
bun install                 # scripts/sync-shared.sh, scripts/apply-upstream.sh, nitro-ui prepare도 실행됩니다
bun run nitro-ui ios --device <시뮬레이터 UDID> --release
bun run nitro-ui android --device <adb 시리얼> --release
```

- [`scripts/sync-shared.sh`](scripts/sync-shared.sh)는 React Native 앱과 함께 쓰는 것을 복사해 옵니다. 예제의
  `assets/`, react-native-webgpu와 react-native-skia의 C++ 코어, Dawn과 Skia 바이너리입니다. 모두 gitignore되어 있고,
  React Native 예제가 바뀌면 다시 실행합니다.
- [`scripts/apply-upstream.sh`](scripts/apply-upstream.sh)는 설치된 NitroUI 패키지에
  [margelo/nitro-ui#927](https://github.com/margelo/nitro-ui/pull/927)(0.3.0 이후 병합된 번들러 플러그인)을 적용합니다.
  예제가 `.bin`, `.wav`, `.ttf` 파일을 import하고 TypeGPU 플러그인을 돌리는 데 필요합니다([`bundler/`](bundler)).
- Android는 arm64만 빌드합니다. Dawn과 Skia 바이너리를 `arm64-v8a`용만 복사하기 때문입니다.
- 빌드 산출물이 큽니다. Hermes와 NitroUI 런타임을 소스에서 빌드하므로 약 16GB이며, 모두 `nitro-ui/` 안에 생기고
  gitignore되어 있습니다.
