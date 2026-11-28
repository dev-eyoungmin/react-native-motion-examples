# Particle Morph resolution A/B (desktop WebGPU)

**This is a desktop microbenchmark, not an iPhone, iOS Simulator, or React Native frame-time result.**

## Results

The half-resolution target reduced median GPU render-pass time by **12.3%** in the pooled samples. The render median was also lower in each run separately. Compute work was identical by design, but the measured compute time did not stay flat: its median was 8.0% higher, while its p95 was 14.5% lower. These runs do not establish a causal change in compute time or a bottleneck on an older iPhone.

| Condition | Offscreen target | Frames | Compute p50 | Compute p95 | Render p50 | Render p95 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| A | 1206 × 2622 | 1,440 | 1.64 ms | 3.60 ms | 3.74 ms | 5.18 ms |
| B | 603 × 1311 | 1,440 | 1.77 ms | 3.08 ms | 3.28 ms | 4.52 ms |

Render p50 by run: run 1: 3.54 → 3.21 ms; run 2: 3.93 → 3.41 ms.

## Method

- macOS 27.0.1 (arm64), Chrome 158.0.0.0, non-fallback Apple WebGPU adapter (`metal-3`); TypeGPU 0.12.9. The dimensions are test targets, not a claim about the hardware tested.
- Used the repository's [Particle Morph engine](../src/examples/particle-morph/gpu.ts), shaders, painting asset, and Eiffel Tower points from [source revision `a3a2f2d`](https://github.com/dev-eyoungmin/react-native-motion-examples/tree/a3a2f2de2dc7f6f1119bc1e2aed64855b55737fc). Added only pass timestamp descriptors to the temporary engine copy. Neither the native app nor a swapchain is involved.
- Both targets used the same aspect ratio, 230,400 particles, a scripted Vermeer-to-Eiffel transition, and two compute dispatches per frame at a fixed simulation step of 1/120 s. B halves each dimension (75% fewer pixels) without changing the instance count.
- Two runs of eight blocks, with orders `A B B A B A A B` and `B A A B A B B A`. Each block started with a fresh engine, warmed up for 60 frames, then sampled the same 180 transition frames.
- GPU pass durations are WebGPU `timestamp-query` end minus start, not JS submission time, frame pacing, or presentation/compositing time. Percentiles pool frames per condition, with linear interpolation. Offscreen timings and clock variation limit what can be inferred about the native app.

## Reproduce

From a local checkout with Node.js and Chrome installed:

```sh
node scripts/bench-particle-morph-web.mjs
```

Open the localhost URL it prints, wait for the JSON output, then load the same URL with `?reverse` for the second order. Chrome must expose WebGPU `timestamp-query`. The helper installs pinned benchmark tools in a temporary directory and does not change the application code. The [raw frame CSV](particle-morph-resolution-ab.csv) contains GPU durations in nanoseconds. To test the original iPhone hypothesis, repeat in an iOS Release build on the device and timestamp the native GPU passes separately.

<details>
<summary>Per-block medians (ms)</summary>

| Run | Block | Condition | Compute p50 | Render p50 |
| --- | ---: | --- | ---: | ---: |
| 1 | 1 | A | 1.77 | 3.93 |
| 1 | 2 | B | 1.97 | 3.60 |
| 1 | 3 | B | 1.77 | 3.41 |
| 1 | 4 | A | 1.51 | 3.47 |
| 1 | 5 | B | 1.57 | 3.15 |
| 1 | 6 | A | 1.38 | 3.41 |
| 1 | 7 | A | 1.38 | 3.38 |
| 1 | 8 | B | 1.44 | 2.88 |
| 2 | 1 | B | 1.90 | 3.47 |
| 2 | 2 | A | 1.77 | 4.06 |
| 2 | 3 | A | 1.77 | 4.03 |
| 2 | 4 | B | 1.84 | 3.57 |
| 2 | 5 | A | 1.77 | 3.74 |
| 2 | 6 | B | 1.77 | 3.21 |
| 2 | 7 | B | 1.97 | 3.54 |
| 2 | 8 | A | 1.77 | 3.96 |

</details>

## 한국어 요약

Mac의 Chrome WebGPU에서 동일한 Particle Morph GPU 코드를 실행해 렌더 타깃의 가로·세로 해상도를 절반으로 줄였습니다. 입자 수(230,400개), 장면, 시뮬레이션 시간 간격(1/120초), 프레임당 연산 반복 횟수(2회)를 고정했습니다. 두 순서로 반복한 결과, 렌더 패스 중앙값은 **3.74 → 3.28 ms**로 감소했습니다. 컴퓨트 패스 중앙값은 **1.64 → 1.77 ms**로, 실행 시간이 그대로라는 가설은 확인되지 않았습니다. 이 수치는 데스크톱의 오프스크린 GPU 패스 측정값이며 iPhone 실기기나 iOS 시뮬레이터의 프레임 성능을 뜻하지 않습니다.
