# React Native Motion Examples

**English** · [한국어](#한국어)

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
    <td align="center"><img src="docs/media/soap-drop.gif" width="180" alt="Soap Drop"><br><a href="src/examples/soap-drop"><b>Soap Drop</b></a></td>
    <td align="center"><img src="docs/media/honey-pull.gif" width="180" alt="Honey Pull"><br><a href="src/examples/honey-pull"><b>Honey Pull</b></a></td>
    <td align="center"><img src="docs/media/jelly-pad.gif" width="180" alt="Jelly Pad"><br><a href="src/examples/jelly-pad"><b>Jelly Pad</b></a></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/media/jelly-keys.gif" width="180" alt="Jelly Keys"><br><a href="src/examples/jelly-keys"><b>Jelly Keys</b></a></td>
    <td align="center"><img src="docs/media/wall-climber.gif" width="180" alt="Wall Climber"><br><a href="src/examples/wall-climber"><b>Wall Climber</b></a></td>
    <td></td>
    <td></td>
  </tr>
</table>

<sub>Recorded on the iOS simulator (iPhone 16 Pro).</sub>

## Examples

| Example | What it does |
| --- | --- |
| [Bubble Machine](src/examples/bubble-machine) | Press the button: the machine blows soap bubbles that drift up; touch one to burst it |
| [Particle Morph](src/examples/particle-morph) | A painting breaks into 230,400 particles that gather into the Eiffel Tower, Pisa or Big Ben |
| [Flake Tree](src/examples/flake-tree) | From above, falling snow draws a snowflake; the view swings down and it is a Christmas tree of toy bricks (drag to turn, pinch to look closer, tap to shake the snow off) |
| [Ink Brush](src/examples/ink-brush) | A brush paints in ink on wet paper (ensō, bamboo, orchid, landscape); paint with your finger too |
| [Fog Glass](src/examples/fog-glass) | A fogged-up bus window on a rainy night: squeegee it clear, the blade's water spills and runs down in drops |
| [Crumple](src/examples/crumple) | Hold a row and it crumples into a paper ball; flick it into the bin to delete |
| [Brass Player](src/examples/brass-player) | A music player built as a music box: press Play, turn the cylinder by hand, tilt the phone |
| [Soap Film](src/examples/soap-film) | Swipe a mail away: the undo toast is a soap film that drains as time runs out and bursts |
| [Jelly Press](src/examples/jelly-press) | A Send button made of jelly: quick taps bounce off, a slow press sinks through and sends |
| [Soap Drop](src/examples/soap-drop) | Clear all: hold to gather a drop of soap, let go and it sweeps the notifications away |
| [Honey Pull](src/examples/honey-pull) | Pull to refresh with a honey bridge that stretches, snaps and drips |
| [Jelly Pad](src/examples/jelly-pad) | A number pad whose digits fly out as jelly and stick together into one amount |
| [Jelly Keys](src/examples/jelly-keys) | A keyboard whose letters fly out as jelly and set into ink when you hit space |
| [Wall Climber](src/examples/wall-climber) | Throw a sticky jelly man at the wall, then peel him off like a sticker |

## Run

```sh
npm install
npx expo run:ios
```

iOS only for now (tested on the iOS simulator). Expo SDK 58, React Native 0.88 (New Architecture, Hermes),
TypeGPU 0.12, Skia (Graphite), Reanimated 4, Gesture Handler 3.

A Release build for the simulator, without Metro: `scripts/build-sim.sh`.

## How an example is put together

Each `index.tsx` owns one full-screen WebGPU canvas: it asks for a device, hands it to TypeGPU
(`tgpu.initFromDevice`), steps a small simulation on the JS thread every frame and draws it in a shader. Leaving the
screen stops the loop and destroys the device. Baked data (`assets/*.bin`) is raw texture bytes, loaded with
`src/shared/assets.ts`.

Per-frame uniforms are packed into one preallocated `Float32Array` (laid out by WGSL rules and checked against
`d.sizeOf` of the schema) and uploaded with `queue.writeBuffer`, so the frame loop allocates next to nothing and the
garbage collector stays quiet.

## License

Code: MIT. Text baked into the textures is set in Inter and Fredoka, both under the SIL Open Font License
([`licenses/`](licenses)). Sounds and textures are generated by the author. The paintings in Particle Morph are in the
public domain (Johannes Vermeer, *Girl with a Pearl Earring*; Vincent van Gogh, *The Starry Night*; via Wikimedia
Commons). The street photo in Fog Glass is by Steven Pisano, CC BY 2.0
([`SOURCES.md`](src/examples/fog-glass/assets/photo/SOURCES.md)).

---

## 한국어

[English](#react-native-motion-examples) · **한국어**

React Native용 인터랙션 실험 모음입니다. [react-native-webgpu](https://github.com/wcandillon/react-native-webgpu) 위에서
[TypeGPU](https://docs.swmansion.com/TypeGPU/)로 GPU에 직접 그리고, 필요한 곳에 Skia, Gesture Handler, Reanimated를
함께 씁니다. 하나의 Expo 앱이며, 각 예제는 [`src/examples/`](src/examples) 아래 독립된 폴더라 따로 읽을 수 있습니다.

데모 영상은 [위의 갤러리](#react-native-motion-examples)를 참고하세요.

### 예제

| 예제 | 설명 |
| --- | --- |
| [Bubble Machine](src/examples/bubble-machine) | 버튼을 누르면 비눗방울 기계가 방울을 불어 올립니다. 방울을 터치하면 터집니다 |
| [Particle Morph](src/examples/particle-morph) | 명화가 230,400개의 입자로 흩어졌다가 에펠탑, 피사의 사탑, 빅벤으로 모입니다 |
| [Flake Tree](src/examples/flake-tree) | 위에서 보면 내리는 눈이 눈송이를 그리고, 시점이 내려오면 장난감 블록으로 된 크리스마스트리가 됩니다 (드래그로 회전, 핀치로 확대, 탭하면 눈이 털립니다) |
| [Ink Brush](src/examples/ink-brush) | 젖은 화선지 위에 붓이 먹으로 그림을 그립니다 (엔소, 대나무, 난, 산수). 손가락으로도 그릴 수 있습니다 |
| [Fog Glass](src/examples/fog-glass) | 비 오는 밤 김 서린 버스 창문. 스퀴지로 닦아내면 모인 물이 넘쳐 방울로 흘러내립니다 |
| [Crumple](src/examples/crumple) | 행을 길게 누르면 종이 뭉치로 구겨지고, 휴지통으로 튕기면 삭제됩니다 |
| [Brass Player](src/examples/brass-player) | 오르골로 만든 음악 플레이어. 재생을 누르거나 실린더를 손으로 돌리고, 폰을 기울여 보세요 |
| [Soap Film](src/examples/soap-film) | 메일을 밀어 삭제하면 나타나는 실행 취소 토스트가 비누막입니다. 시간이 지나며 얇아지다 터집니다 |
| [Jelly Press](src/examples/jelly-press) | 젤리로 만든 송금 버튼. 빠른 탭은 튕겨내고, 천천히 누르면 가라앉으며 송금됩니다 |
| [Soap Drop](src/examples/soap-drop) | 모두 지우기: 길게 눌러 비누 방울을 모았다가 떼면 알림이 물결에 쓸려 나갑니다 |
| [Honey Pull](src/examples/honey-pull) | 당겨서 새로고침. 꿀 다리가 늘어나다 끊어지고 뚝뚝 떨어집니다 |
| [Jelly Pad](src/examples/jelly-pad) | 숫자 키패드의 숫자가 젤리로 날아가 하나의 금액으로 뭉칩니다 |
| [Jelly Keys](src/examples/jelly-keys) | 키보드 글자가 젤리로 날아가 단어가 되고, 스페이스를 누르면 잉크로 굳습니다 |
| [Wall Climber](src/examples/wall-climber) | 끈적한 젤리 인형을 벽에 던지고, 스티커처럼 떼어냅니다 |

### 실행

```sh
npm install
npx expo run:ios
```

현재는 iOS 전용입니다 (iOS 시뮬레이터에서 테스트). Expo SDK 58, React Native 0.88 (New Architecture, Hermes),
TypeGPU 0.12, Skia (Graphite), Reanimated 4, Gesture Handler 3.

Metro 없이 시뮬레이터용 Release 빌드: `scripts/build-sim.sh`.

### 예제 구조

각 `index.tsx`는 전체 화면 WebGPU 캔버스 하나를 가집니다. 디바이스를 요청해 TypeGPU에 넘기고
(`tgpu.initFromDevice`), 매 프레임 JS 스레드에서 작은 시뮬레이션을 진행한 뒤 셰이더로 그립니다. 화면을 나가면 루프를
멈추고 디바이스를 해제합니다. 미리 구운 데이터(`assets/*.bin`)는 원시 텍스처 바이트이며 `src/shared/assets.ts`로
불러옵니다.

프레임마다 바뀌는 uniform은 미리 할당한 `Float32Array` 하나에 WGSL 메모리 레이아웃대로 채워
(`d.sizeOf`로 스키마 크기 검증) `queue.writeBuffer`로 올립니다. 그래서 프레임 루프에서 메모리 할당이 거의 없고 GC가
끼어들지 않습니다.

### 라이선스

코드: MIT. 텍스처에 들어간 글자는 Inter와 Fredoka 폰트를 사용했으며 둘 다 SIL Open Font License입니다
([`licenses/`](licenses)). 사운드와 텍스처는 저자가 직접 생성했습니다. Particle Morph의 명화는 퍼블릭 도메인입니다
(요하네스 페르메이르 〈진주 귀걸이를 한 소녀〉, 빈센트 반 고흐 〈별이 빛나는 밤〉, Wikimedia Commons). Fog Glass의 거리 사진은
Steven Pisano의 작품이며 CC BY 2.0입니다 ([`SOURCES.md`](src/examples/fog-glass/assets/photo/SOURCES.md)).
