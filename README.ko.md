# React Native Motion Examples

[English](README.md) · **한국어**

React Native용 인터랙션 실험 모음입니다. [react-native-webgpu](https://github.com/wcandillon/react-native-webgpu) 위에서
[TypeGPU](https://docs.swmansion.com/TypeGPU/)로 GPU에 직접 그리고, 필요한 곳에 Skia, Gesture Handler, Reanimated를
함께 씁니다. 하나의 Expo 앱이며, 각 예제는 [`src/examples/`](src/examples) 아래 독립된 폴더라 따로 읽을 수 있습니다.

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

<sub>iOS 시뮬레이터(iPhone 16 Pro, Groove는 iPhone Duo, Lights On과 Tree Refresh는 iOS 18.5, Dandelion, Parcel Replay, Key Points와 Calendar 화면들은 iPhone 18 Pro와 iOS 27.2, Dive Log와 Sleigh Card는 iPhone 18 Pro와 iOS 27.3)에서 녹화했습니다.</sub>

처음 16개 예제는 React Native가 아닌 React 렌더러 NitroUI에서도 실행합니다: [NitroUI](#nitroui).

이 중 13개 예제는 React Native 애니메이션 블록 모음인 [Native Bloom](https://nativebloom.dev/catalog/authors/lee-young-min)에도 올라 있습니다.

## 예제

| 예제 | 설명 |
| --- | --- |
| [Bubble Machine](src/examples/bubble-machine) | 버튼을 누르면 비눗방울 기계가 방울을 불어 올립니다. 방울을 터치하면 터집니다 |
| [Particle Morph](src/examples/particle-morph) | 명화가 230,400개의 입자로 흩어졌다가 에펠탑, 피사의 사탑, 빅벤으로 모입니다 |
| [Flake Tree](src/examples/flake-tree) | 위에서 보면 내리는 눈이 눈송이를 그리고, 시점이 내려오면 장난감 블록으로 된 크리스마스트리가 됩니다 (드래그로 회전, 핀치로 확대, 탭하면 눈이 털립니다) |
| [Ink Brush](src/examples/ink-brush) | 젖은 화선지 위에 붓이 먹으로 그림을 그립니다 (엔소, 대나무, 난, 산수). 손가락으로도 그릴 수 있습니다 |
| [Fog Glass](src/examples/fog-glass) | 비 오는 밤 김 서린 버스 창문. 스퀴지로 닦아내면 모인 물이 넘쳐 방울로 흘러내립니다 |
| [Crumple](src/examples/crumple) | 행을 길게 누르면 종이 뭉치로 구겨지고, 휴지통으로 튕기면 삭제됩니다 |
| [Groove](src/examples/groove) | 트랙 목록이 LP가 됩니다. 목록의 줄이 휘어 감겨 레코드의 홈 띠가 되고, 손으로 돌리거나 띠를 눌러 곡을 고르고 다음 재생목록을 감아 들입니다 |
| [Brass Player](src/examples/brass-player) | 오르골로 만든 음악 플레이어. 재생을 누르거나 실린더를 손으로 돌리고, 폰을 기울여 보세요 |
| [Soap Film](src/examples/soap-film) | 메일을 밀어 삭제하면 나타나는 실행 취소 토스트가 비누막입니다. 시간이 지나며 얇아지다 터집니다 |
| [Jelly Press](src/examples/jelly-press) | 젤리로 만든 송금 버튼. 빠른 탭은 튕겨내고, 천천히 누르면 가라앉으며 송금됩니다 |
| [Honey Pull](src/examples/honey-pull) | 당겨서 새로고침. 꿀 다리가 늘어나다 끊어지고 뚝뚝 떨어집니다 |
| [Jelly Pad](src/examples/jelly-pad) | 숫자 키패드의 숫자가 젤리로 날아가 하나의 금액으로 뭉칩니다 |
| [Jelly Keys](src/examples/jelly-keys) | 키보드 글자가 젤리로 날아가 단어가 되고, 스페이스를 누르면 잉크로 굳습니다 |
| [Wall Climber](src/examples/wall-climber) | 끈적한 젤리 인형을 벽에 던지고, 스티커처럼 떼어냅니다 |
| [Lights On](src/examples/lights-on) | 놋쇠 손잡이를 당기면 트리와 가랜드, 별, 방이 차례로 밝혀집니다. 다시 당기면 꺼집니다 |
| [Tree Refresh](src/examples/tree-refresh) | 받은편지함을 당기면 전나무가 드러나 아래부터 켜지고, 새 메일을 기다리는 동안 천천히 회전합니다 |
| [Dandelion](src/examples/dandelion) | 낮은 해를 등진 민들레 홀씨를 1/25 속도로 봅니다. 끌어서 불면 바람 아래쪽부터 하나씩 떨어집니다. 안개가 끼면 갓털이 접혀 덜 날고 더 빨리 떨어집니다 |
| [Parcel Replay](src/examples/parcel-replay) | 가게의 배송 조회 화면입니다. Replay trip을 누르면 소포가 리노에서 샌프란시스코까지 간 길을 지도 위에서 한 속도의 시계로 다시 달립니다. 기다린 곳에서는 점이 멈추고 허브 옆에 기다린 시간이 올라갑니다 |
| [Key Points](src/examples/key-points) | 핵심 요약이 기사 본문의 말 그대로인 뉴스 기사입니다. 형광펜이 세 구절을 칠하고 그 구절이 떠올라 요약이 됩니다. 줄을 누르면 본문의 제자리로 날아갑니다 |
| [Calendar Lasso](src/examples/calendar-ink) | 주간 캘린더입니다. 며칠 위에 고리를 대충 그리면 잉크가 그 안의 빈 시간(15분 단위, 일정 제외)으로 줄어들고, 바로 공유할 수 있습니다 |
| [Calendar Holds](src/examples/calendar-ink) | 상대에게 제안한 시간이 젖은 잉크로 놓여 있습니다. 상대가 고른 시간이 오고 Book을 누르면 그 홀드는 회의로 굳고, 나머지는 가장자리부터 말라 사라집니다 |
| [Calendar Brush](src/examples/calendar-ink) | 루틴(Run, Read, Deep work)을 골라 한 주에 붓으로 칠합니다. 붓질은 가는 길의 일정을 피해 미끄러지고, 비어 있는 날마다 매주 반복되는 일정으로 자리 잡습니다 |
| [Calendar Lens](src/examples/calendar-ink) | 일정을 끌다가 멈추면 손가락 아래 시간이 3배로 늘어나 5분 눈금이 보이고, 5분 단위로 맞춰집니다. 빨리 움직이면 렌즈가 닫힙니다 |
| [Dive Log](src/examples/dive-log) | 다이브 로그 페이지의 바다가 그 다이빙을 다시 보여 줍니다. 픽셀 다이버가 보트에서 뛰어들어 물보라를 일으키고, 기록된 수심 그래프를 따라 헤엄칩니다. 기포는 올라갈수록 커지고, 시간과 수심, 공기 차트의 탱크 압력이 함께 따라갑니다. 바다를 누르면 다시 잠수합니다 |
| [Sleigh Card](src/examples/sleigh-card) | 연말 카드입니다. 이름을 입력하고 완료를 누르면 펜이 검은 금속 카드에 금색 잉크로 이름을 쓰고, 그동안 카드에 눌려 새겨진 순록과 썰매에 금박이 채워집니다. 그다음 순록이 하나씩 깨어나 선두가 나머지를 끌고 카드 밖으로 달려 나가고, 달을 지나 날아갔다가 돌아와 다시 카드에 자리 잡습니다. 선두 순록의 코는 빨개져 있습니다 |

## 실행

```sh
npm install
npx expo run:ios        # 또는: npx expo run:android
```

iOS와 Android에서 실행됩니다. Expo SDK 58, React Native 0.88 (New Architecture, Hermes), TypeGPU 0.12,
Skia (Graphite), Reanimated 4, Gesture Handler 3. WebGPU 구현은 Dawn이며 iOS에서는 Metal, Android에서는
Vulkan을 씁니다.

Metro 없이 iOS 시뮬레이터용 Release 빌드: `scripts/build-sim.sh`. Android는
`npx expo run:android --variant release`.

### Android

처음 19개 예제는 Android에서 실행됩니다. Android 에뮬레이터(Android 16, arm64, 1080 × 2400)의 Release 빌드에서
시험했고, 모든 예제가 중앙값 60fps를 유지했습니다. GPU 예제는 프레임당 JS 작업이 2~5ms이고, Parcel Replay와
Key Points는 UI 스레드에서 움직여 JS 작업이 거의 없습니다. 이 둘은 움직이는 동안 다른 예제보다 프레임을 조금 더
놓칩니다(가장 느린 프레임 40~90ms). 다만 에뮬레이터는 Mac의 GPU로
그리기 때문에 중급 Android 폰의 성능을 보여 주지는 않습니다. 실제 Android 폰에서는 아직 측정하지 않았습니다. Calendar 화면 네 개와 Dive Log, Sleigh Card는 아직 Android에서 실행해 보지 않았습니다.

Android에서 달라지는 점:

- **해상도:** 캔버스는 1080 × 2400 화면의 픽셀 수까지만 그리고, 더 선명한 화면에서는 확대해 보여 줍니다
  ([`src/shared/screen.ts`](src/shared/screen.ts)). 그러지 않으면 1440 × 3200 폰은 프레임마다 460만 픽셀을 그려야 합니다.
- **기울기:** Android의 가속도계는 iOS와 방향이 반대라 같은 방향으로 맞춥니다
  ([`src/shared/tilt.ts`](src/shared/tilt.ts)).
- **뒤로 가기:** 뒤로 가기 버튼을 누르면 목록으로 돌아갑니다.
- **맨 위 너머로 당기기:** Tree Refresh는 받은편지함을 맨 위 너머로 당기는데, Android 목록은 그렇게 당겨지지 않습니다.
  그래서 Android에서는 트리가 들어갈 빈 띠를 목록 위에 두고 그만큼 내려간 상태로 시작해, 당기면 그 띠가 드러납니다.
- **글꼴:** Parcel Replay와 Key Points는 iPhone 글꼴(Charter, Optima, 시스템 글꼴)을 씁니다. Android에서는 기본 serif와
  sans-serif로 그리므로 기사 줄바꿈 위치가 달라집니다.

**Frames:** 목록 위쪽의 스위치를 켜면 모든 예제 위에 측정값이 표시됩니다. 초당 프레임(JS, UI 스레드), 늦은 프레임,
가장 느린 프레임, 프레임당 JS 시간, 제출부터 완료까지의 GPU 시간입니다. 같은 값이 0.5초마다 `FRAME` 로그로도
남아(`adb logcat | grep FRAME`) 실기기를 터미널에서 측정할 수 있습니다.

## NitroUI

처음 16개 예제(Dandelion, Parcel Replay, Key Points, Calendar 화면, Dive Log, Sleigh Card 제외)를 [NitroUI](https://github.com/margelo/nitro-ui) 0.3.0에서도 실행합니다([`nitro-ui/`](nitro-ui)).
NitroUI는 React Native 대신 자체 렌더러로 React를 그리고, JavaScript를 UI 스레드에서 실행합니다. GPU·시뮬레이션 코드는
`src/examples`에서 그대로 복사했고, 그 둘레의 화면(뷰, 제스처, 프레임 루프)은 NitroUI에 맞게 새로 썼습니다.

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

<sub>iOS 시뮬레이터(iPhone 17 Pro, iOS 27.2)의 Release 빌드에서 녹화했습니다.</sub>

- **시험 결과:** Android 에뮬레이터(Android 16, arm64)와 iOS 27.2 시뮬레이터의 Release 빌드에서 16개 모두 실행됩니다.
  에뮬레이터에서는 모두 중앙값 약 60fps, 프레임당 JS 3~6ms입니다(Lights On은 58fps). iOS 프레임 수치는 재지 않았고,
  실기기에서는 아직 실행하지 않았습니다.
- **WebGPU와 Skia:** react-native-webgpu와 react-native-skia의 C++ 코어를 NitroUI 앱 모듈로 올려
  ([`nitro-ui/Modules`](nitro-ui/Modules)) TypeGPU 코드가 그대로 돌아갑니다. NitroUI에 아직 없는 터치 위치, 햅틱,
  가속도계, 오디오도 같은 모듈에서 채웁니다.
- **React Native 앱과 다른 점:** Flake Tree는 핀치 대신 더블탭으로 확대하고, Tree Refresh는 스크롤 위치를 읽을 수 없어
  스크롤을 직접 구현했습니다. Groove는 자간과 고정폭 숫자가 없고, Soap Film은 글자 그림자가 없습니다.
- **실행:** 여기서 `npm install` 후 `nitro-ui/`에서 `bun install`을 실행하면 에셋, Dawn, Skia를 이 앱에서 복사해 옵니다.
  Xcode 27과 빌드용 약 16GB가 필요합니다. 자세한 내용은 [`nitro-ui/README.ko.md`](nitro-ui/README.ko.md)를 보세요.

## 예제 구조

각 `index.tsx`는 전체 화면 WebGPU 캔버스를 설정하고, 디바이스를 요청해 TypeGPU(`tgpu.initFromDevice`)에
넘깁니다. JavaScript는 프레임 루프를 실행하고 GPU에 작업을 제출합니다. 화면을 나가면 루프를 멈추고
디바이스를 해제합니다.

[Parcel Replay](src/examples/parcel-replay)와 [Key Points](src/examples/key-points)에는 GPU 코드가 따로 없습니다.
Skia로 그리고, 움직임의 모든 프레임을 Reanimated 공유 값 몇 개로 UI 스레드에서 계산하므로 움직이는 동안 React 렌더가
일어나지 않습니다. [Calendar](src/examples/calendar-ink) 화면 네 개도 같은 방식입니다. 잉크는 Skia 런타임 셰이더 세 개이고
각각 거리장이라서, 고리가 그 안의 빈 시간으로 바뀌고, 홀드가 가장자리부터 마르고, 붓질이 날마다의 블록으로 자리 잡을 수 있습니다.
[Dive Log](src/examples/dive-log)는 Reanimated 프레임 콜백이 보트, 다이버, 수면(감쇠 스프링 한 줄), 물보라, 기포를 UI 스레드에서
움직이고, 프레임마다 Skia 픽처로 기록합니다.
[Sleigh Card](src/examples/sleigh-card)는 Skia와 WebGPU가 디바이스 하나를 함께 씁니다. Skia가 펜의 펜촉 자국과 금색 순록을
WebGPU 텍스처에 바로 그리고, 브러시드 메탈 카드와 젖은 잉크를 그리는 TypeGPU 셰이더가 그 텍스처를 복사 없이 읽습니다.
440 × 956pt iPhone 18 Pro Max 기준으로 배치했고, 다른 폰에서는 화면 전체를 맞춰 줄입니다.

- 일부 예제는 JS 스레드에서 시뮬레이션 상태를 갱신하고 GPU 셰이더로 그립니다.
- [Particle Morph](src/examples/particle-morph)는 입자별 시뮬레이션을 GPU에서 실행합니다.
  [컴퓨트 패스](src/examples/particle-morph/gpu.ts)가 230,400개 입자의 위치와 속도를 갱신하고,
  별도의 렌더 패스가 그 위치를 읽어 입자를 그립니다.
  [JS 프레임 루프](src/examples/particle-morph/index.tsx)는 연산 반복 횟수와 입력값을 정하고 두 패스를 제출합니다.

Particle Morph에서 픽셀 렌더링이 병목인지 확인하려면 캔버스의 픽셀 해상도만 낮춰 비교합니다.
장면, 입자 수, 시뮬레이션 시간 간격, 프레임당 연산 반복 횟수는 고정하고
GPU 컴퓨트 패스와 렌더 패스의 실행 시간을 각각 측정합니다.

[데스크톱 WebGPU 벤치마크 결과](docs/particle-morph-resolution-ab.md)를 참고하세요. iPhone 실기기 측정은 아닙니다.

유니폼을 직접 패킹하는 예제는 미리 할당한 `Float32Array`를 재사용하며, WGSL 레이아웃을 `d.sizeOf`로
검증하고 `queue.writeBuffer`로 업로드합니다. 미리 생성한 에셋(`assets/*.bin`)은
`src/shared/assets.ts`로 불러옵니다.

## 라이선스

코드: MIT. 텍스처에 들어간 글자는 Inter와 Fredoka 폰트를 사용했으며 둘 다 SIL Open Font License입니다
([`licenses/`](licenses)). 사운드와 텍스처는 저자가 직접 생성했습니다. Particle Morph의 명화는 퍼블릭 도메인입니다
(요하네스 페르메이르 〈진주 귀걸이를 한 소녀〉, 빈센트 반 고흐 〈별이 빛나는 밤〉, Wikimedia Commons). Fog Glass의 거리 사진은
Steven Pisano의 작품이며 CC BY 2.0입니다 ([`SOURCES.md`](src/examples/fog-glass/assets/photo/SOURCES.md)). Parcel Replay의
지도는 Natural Earth(퍼블릭 도메인, [`scripts/parcel-map`](scripts/parcel-map) 참고)로 만들었습니다. Key Points의 신문
이름은 Manufacturing Consent 폰트(SIL Open Font License)로 썼습니다. 가게, 신문, 기자, 기사와 Calendar 화면의 사람과 일정, Dive Log의 다이빙도 모두 지어낸 것입니다.
Dive Log의 다이버는 Quaternius의 Universal Animation Library, 보트는 Kenney의 Watercraft Kit으로 만들었고 둘 다 CC0입니다
([`assets`](src/examples/dive-log/assets)). Sleigh Card의 순록은 에드워드 마이브리지의 달리는 엘크(《Animal Locomotion》,
1887, 퍼블릭 도메인), 썰매는 Chrisdesign의 OpenClipart 그림(CC0)이고, 이름은 한 획 필기체 EMS Allure(SIL Open Font License)로
씁니다([`assets/licenses`](src/examples/sleigh-card/assets/licenses)).
