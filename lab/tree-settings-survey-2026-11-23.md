# 나무 생성 설정 조사 (2026-11-23, Sonnet explorer, 코드 읽기만·미실행)

계기: 넥서스 Posts marcerx1x2 (11-22, 11-23) "설정이 뭘 하는지 모르겠다, 바깥으로만 자라게, 가지 안 겹치게, 문서 있나".
사용자 방향: 간편 말고 "정식(정밀)" 조정이 필요. 지금 설정은 원본 HoM 것이라 지금 스캔 규칙과 안 맞음.

경로: 패널 M = PrismaUI/views/SpellLearning/SpellLearningPanel/modules, C++ C = plugins/spelllearning/src/treebuilder

## 큰 구조
- C++ 빌더로 가는 값: Type Grouping, Tiers by Magicka cost, 고른 루트 주문 1개(인덱스 0만), grid_hint 뿐.
- 나머지 배치 값은 전부 JS 레이아웃(M/classic/classicLayout.js).
- 저장되는 선(prerequisites)은 C++ 결과가 아니라 JS 레이아웃이 정한 부모(classicTreeOutput.js:61-69, 141-143)
  → Spell Matching, Tier Zones, Spread, Dynamic Grid Expansion 은 위치뿐 아니라 연결도 바꿀 수 있음.
  docs TREE_BUILDING_SYSTEM.md:863 "구조는 안 바꾼다"는 코드와 다름.
- 선 겹침(교차)을 막는 로직 없음. 저장 직전 LayoutLineClear 가 감점만(얕은 교차 15도 미만, 가파른 교차는 비용 0).
- 간편/정밀 구분은 Scan 페이지 Easy/Complex 토글뿐(easyMode.js). Easy 에서 Build 하면 프리셋을 다시 적용해 Complex 값 덮어씀.

## 설정별 실제 효과
| 설정 | 실제 | 근거 | 문제 |
|---|---|---|---|
| Grid Type | 주문이 앉을 점 배치 | treePreviewSun.js:464-668 | 코드 기본 naive, DEFAULT 프리셋 fibonacci |
| Section Split | 학파 호를 균등/주문 수 비례 | :217-238 | 비례 계산이 필터 적용 전 개수 |
| Growth Direction | 루트 방향 반대로 | :349, classicLayout.js:159-173 | Inward 는 기본값에서 제대로 될지 의심(방사 가산점이 늘 바깥) |
| Ring Tier | 루트 고리 반경 | :209 | |
| Node Size (Sun/Flat) | 미리보기 점 크기만 | :355-371 | 그리기 전용 |
| Roots / School | 루트 점 N개, 첫 자식들을 N그룹으로 | classicLayout.js:1255-1298 | C++ 루트는 1개, 자식 상한 3 → N 크면 빈 그룹. 진짜 루트는 Phase 4 강제 배치 |
| Spoke Density | 격자별로 뜻 다름(naive 고리당 점=값x3) | :489-618 | Square 격자에서 무효 |
| Tier Density | tierSpacing=min(40,250/값) | :208 | 5~6 동일. "단계 수" 아님 |
| Clumping | 루트 N개를 호 가운데로 | :334-343 | 100%면 겹침(_snapToNearest 점유 안 봄) |
| Randomness | 고정 의사난수로 루트 흔듦 | :339-342 | |
| Line Length (Flat) | 5학파 전체 폭 | treePreviewFlat.js:174-175 | 학파당이 아님 |
| Spell Matching | simple=테마 점수 끔, layered, smart(테마 재계산) | classicLayout.js:69-71, 310-332 | simple 도 sanitize 가 테마 씀 |
| Ghost Opacity / Node Size(Classic) | 미리보기만 | classicMain.js:171-184 | 그리기 전용 |
| Spread | 주변 점유 이웃 상한 = max(1, round(8-0.07x값)) | classicLayout.js:61, 1139-1144 | 이름이 "간격"으로 읽힘. 저장 때 고정 1.35배 확대는 별개 |
| Radial Bias | 부모보다 멀면 +값x0.03, 가까우면 - | :66, 1152-1156 | 설명 없음 |
| Globe Mask | 중심에서 값xtierSpacing 안엔 자식 못 놓음 | :91, 1117-1125 | Phase 4 강제 배치는 검사 없음 |
| Type Grouping | 같은 원소/종류 가산, 다른 원소 감점 | C/TreeBuilderTypeGrouping.cpp:111-137 | 힌트 "0 = 1.2.0" 은 플레이어에게 무의미 |
| Tiers by Magicka cost | 비용 순위 5등분 | C/TreeBuilderClassic.cpp:43-70 | OK |
| Dynamic Grid Expansion | Phase 4 에서 자리 모자랄 때만 | classicLayout.js:876 | 조기 확장은 늘 실행(:284-289), 툴팁 영어 고정 |
| Tier Placement Zones | 티어별 반경 % 구간 점수 | :185-233, 1163-1191 | % 뜻 안 보임, 끄는 스위치 없음 |

## 죽은 값·숨은 값
- density 0.6, symmetry 0.3: C++ 가 읽고 출력에만 적음. shape 'organic': C++ 가 읽지도 않음.
- Select Root #2 이상: C++ 로 안 감.
- max_children_per_node 3(C++), JS 는 5 로 다시 정리. seed 는 시간 기반 → 빌드마다 결과 다름.
- grid_hint: Flat 은 늘 자식 4, Sun 은 3 (계산상).

## 저장 위험
- Sun/Flat/Classic/Core/PRM 값은 scanner preset 파일에만 저장. config.json 엔 treeTypeGrouping, treeTiersByCost,
  selectedRoots, activeScannerPreset 만. 프리셋에 두 키가 없으면(DEFAULT.json) 시작 때 Type Grouping 1.0, cost off 로 돌아감.
- 빌드 뒤 Sun/Flat 격자를 바꾸면 레이아웃 무효화 안 됨.
- Core H/V Offset ≠ 0 이면 반경 기준 두 개가 섞임(classicLayout.js:1090 vs 1118-1120).

## 미확인
실행·게임 검증 없음. 사용자 PC 프리셋 실제 내용, Roots/School 실제 상한, Inward/Flat 결과, classicRadialOrder·prereqMaster 내부.

## 2차 조사 (2026-11-24, Sonnet explorer, 코드 읽기) - 남았던 부분
- 저장까지 순서: C++ 빌드 → classicLayout(배치, 부모 변경 :459/:743/:932, _sanitizeTree 가 C++ 나무 객체의 children 을
  직접 고침) → ClassicRadialOrder 자리 맞바꿈(:218) → PRM 잠금 → ClassicTreeOutput.build(놓인 주문만 저장, :139)
  → SchoolBridges → LayoutDeclutter(원점 기준 x1.35, 선 위 주문 이동 최대 약 192, 밀어내기 60라운드) → 저장.
  최종 좌표 = declutter 결과. 부모·선은 declutter 가 안 바꿈. declutter 는 JS 와 C++ 쌍둥이(tools/declutter-test 로 대조).
- ClassicRadialOrder: 같은 학파 두 주문의 x,y,gridIdx 만 맞바꿈, 부모-자식끼리도 바꿈, 반경은 (0,0) 기준.
  가드는 후보 거름 안(:204 뒤 continue)에. 교차 판정은 layoutLineGrid.js:41-47 _cross 재사용 가능.
- PRM Math.random: :62(셔플), :833, :993, :1243 (57 은 주석). 모듈 위에 _random 하나 두고 진입점(:1107, :1140~, UI)에서 시드.
  PRM 은 레이아웃 부모가 아니라 C++ 원본 나무를 읽음(막힘 검사가 저장되는 그래프와 다를 수 있음).
- C++ seed: config "seed"(TreeBuilderCore.cpp:90), 0 = 시간 기반. JS 는 seed 를 안 보냄 → treeBuilderSetting.js applyTo 한 곳에서 주입.
  RNG: 루트 고르기, 부모 점수 ±2 흔들기, 티어별 shuffle. unordered_map 순회가 섞여 있어 재현은 "같은 바이너리·같은 입력 순서·같은 시드"로 한정.
  JS 레이아웃은 이미 결정적(학파 이름 해시, :192 :214).
- shape/density/symmetry: 요청에서 빼도 안전(C++ 가 기본값을 그대로 적음). docs/MODULE_CONTRACTS.md:659 정정 필요.
- Roots/School: 화면 상한 9999, 실제로 뜻이 있는 건 루트의 자식 수(2~4, 최대 5). N>1 이면 진짜 루트가 Phase 4 로 가서
  아무 주문의 "자식"으로 그려짐, 그룹 첫 주문들은 isRoot 없이 선행 없는 시작점. Phase 4 는 방향·반경 검사 없음,
  없는 부모 참조가 남을 수 있음(:871-873). :876 격자 확장은 닿지 않음.
- Tier Zones 0-100 ≠ 끄기: 2패스, MAX_HOPS 12/8, 자식 정렬, 반경 50% 선호 가산이 남음. 끄려면 tierZones=null.
- 오프라인 도구: node run-tests.js(ClassicLayout 을 부르는 시험은 없음), build\tools\Release\treebuilder-test.exe
  -i spells.json -o tree.json -t classic -s 42, declutter-test.exe -i tree.json -o out.json. 입력 후보:
  lab\librarian-judge\dumps\takealook-2026-09-30.json(3155 주문, 추적 안 됨), test-data\*_spells.json(필드 적음).
- 미확인: LayoutLineClear.cpp 본문, layoutLineGrid.js 본문, TreeGraft 가 위치를 쓰는지.

## 기준 숫자 (2026-11-24, tools/tree-metrics/tree-metrics.js, 사용자 PC 의 지금 spell_tree.json, seed 237122, type_grouping 2)
| 학파 | 주문 | 가지 | 겹침 | 안쪽 가지 |
|---|---|---|---|---|
| Alteration | 137 | 136 | 183 | 24 |
| Conjuration | 617 | 616 | 683 | 104 |
| Destruction | 351 | 350 | 441 | 48 |
| Illusion | 117 | 116 | 90 | 15 |
| Restoration | 225 | 224 | 222 | 42 |
| 합계 | 1447 | 1442 | 1619 | 233 |
없는 참조 0, 중복 0, 주문당 최대 자식 5.

## 게임 밖 빌드 도구와 첫 측정 (2026-11-24, tools/tree-metrics/build-offline.js)
입력: 지금 스캔(3923 주문) 중 지금 나무에 있는 주문 1427개(persistentId 로 맞춤, 20개는 스캔에서 빠짐), DEFAULT 프리셋,
type_grouping 2, 캔버스 400, JS declutter, PRM 없음. 같은 시드 두 번 = 출력 동일(generatedAt 제외).
| 조건 | 겹침 | 안쪽 가지 |
|---|---|---|
| 기준(seed 42) | 1285 | 233 |
| seed 7 / 1234 | 1340 / 1249 | 206 / 201 |
| radialBias 100 / 0 | 1202 / 1305 | 221 / 205 |
| spread 0 / 100 | 431 / 1165 | 219 / 219 |
| spellMatching simple | 1318 | 228 |
| type_grouping 0 | 1189 | 195 |
| 캔버스 900 | 10123 | 268 |
읽을 점: (1) Radial Bias 는 안쪽 가지를 거의 못 줄임 → "바깥으로만"은 새 규칙 없이는 안 됨.
(2) spread 0 이 겹침을 1/3 로 줄임(주변 몰림 허용 = 가지가 짧아짐). (3) 캔버스 크기에 따라 겹침이 8배 → 원인 조사 필요
(패널 창 크기에 따라 나무 품질이 달라질 수 있음, 미확인: 도구 문제일 수도).

## 단계별 측정과 캔버스 크기 (2026-11-24, build-offline.js --stages)
안쪽 가지가 생기는 단계 (기준, seed 42):
| 단계 | 겹침 | 안쪽 가지 |
|---|---|---|
| 배치 직후(자리 맞바꿈 없음) | 1960 | 59 |
| 자리 맞바꿈(ClassicRadialOrder) 뒤 | 1198 | 187 |
| 저장 전 정리(declutter) 뒤 = 최종 | 1285 | 233 |
→ 안쪽 가지 233 중 128 은 자리 맞바꿈이, 46 은 정리가 만든다. 배치 자체는 59. 맞바꿈은 겹침을 762 줄인다.
  "바깥으로만" 가드는 맞바꿈과 정리에 먼저 넣어야 효과가 크다. Radial Bias 100 도 같은 모양(51 → 170 → 221).

캔버스 크기(미리보기 격자를 계산하는 크기)에 따른 결과 - 실제 문제로 확인:
| 크기 | 강제 배치 | 겹침 | 안쪽 |
|---|---|---|---|
| 300 | 59 | 1478 | 214 |
| 400 | 52 | 1285 | 233 |
| 450 | 96 | 1217 | 247 |
| 500 | 44 | 915 | 200 |
| 550 | 74 | 571 | 211 |
| 600 | 204 | 284 | 207 |
| 700 | 325 | 334 | 246 |
| 900 | 거의 전부(학파마다 1개만 정상 배치) | 10123 | 268 |
원인: fibonacci 격자는 점 5000개(maxDots)를 캔버스 대각선x3 반경(treePreviewSun.js:210, :283)에 뿌린다. 캔버스가 크면
점 사이가 벌어져 이웃 탐색이 끊기고, 900 에서는 Phase 2 가 학파당 1개만 놓고 나머지를 전부 Phase 4 강제 배치로 넘긴다.
게임에서는 미리보기 캔버스 실제 크기(treePreview.js:282, 패널 닫힌 자동 빌드는 400)를 쓴다 → 패널 창 크기·해상도에 따라
나무 품질이 달라진다. 계획에 추가: 격자를 캔버스와 무관한 고정 기준 크기로 계산.

## 새 규칙 측정 (2026-11-24, 1427 주문, seed 42, 스위치 모두 끄면 출력이 이전과 글자 단위로 같음)
| 조건 | 겹침 | 안쪽 가지 | 닿는 주문 쌍 |
|---|---|---|---|
| 끔 | 1285 | 233 | 0 |
| forwardOnly | 1396 | 0 | 1 |
| avoidCrossing (자리 찾기 + 풀기, 단계 순서 유지) | 1284 | 225 | 0 |
| avoidCrossing, 단계 순서 자유 | 862 | 367 | 0 |
| spread 0 | 431 | 219 | 0 |
| 격자 기준 600 | 284 | 207 | 0 (강제 배치 ~102) |
| 격자 기준 550 + spread 0 + forwardOnly | 265 | 0 | 0 (seed 7: 297/0/2, seed 1234: 328/0/7) |
|   + avoidCrossing (순서 유지 / 자유) | 230 / 183 | 0 | 0 |
읽을 점: 겹침은 새 탐색 규칙보다 "주변 몰림 허용(spread)"과 "점 간격(격자 기준)"이 훨씬 크게 좌우한다(-75~80%).
자리 찾기 때 겹침 피하기는 약 1/3 이 실패해 물러남(가까운 점이 이미 막힘) → 효과 작음. 풀기(untangle)는 그 위에 -13~30%,
레이아웃 0.4 s → 1.3~2.3 s (node; 게임 안 JS 는 JIT 없어 더 느림, 미측정).
그림: Desktop/Claude outputs/HoM-tree-2026-11-24 (1_지금, 2_새규칙 = 550 + spread 0 + forwardOnly). 흰 선 = 안쪽 가지.
남은 흠: pushOutward 가 민 주문들이 한 줄로 늘어서는 곳이 있음(소환 학파 오른쪽 위).

## Goal buttons and slider ranges (2026-11-24, offline, 1427 spells, seeds 42/7/1234 unless noted)

Size measured on the saved tree: r95 = 95th percentile distance from the centre, nnMed = median
distance to the nearest spell. Defaults otherwise (forward only on, spread 0, ring spacing 5).

| Point spacing | r95 | nnMed | crossings | on a line |
|---|---|---|---|---|
| 400 | 1992 | 48.2 | 489 | 138 |
| 450 | 2174 | 56.4 | 407 | 65 |
| 500 | 2365 | 65.3 | 325 | 38 |
| 550 (default) | 2674 | 72.1 | 344 | 22 |
| 650 | 3192 | 86.0 | 353 | 16 |
| 750 | 4205 | 98.0 | 647 | 62 |

- Crowding limit (spread): 0 and 30 give the same tree; 60 -> 994 crossings, 100 -> 1291 (seed 42).
- Ring spacing (tierDensity): 3 = 5 (same tree), 6 and 8 fine, 10 -> 11205 crossings, 12 -> 12776.
  Not caused by forward only: 10 with forward only off gives 10086; the placing stage itself has 39299.
- Avoid crossing, `node --jitless`: layout 474 ms -> 3868 ms (C++ and declutter unchanged).
- Like 1.10 (forward off, spread 50, point spacing 400, type grouping 2) gives a.json's tree again;
  the only difference is the per-school `forwardOnly: false` field added later. 1285 / 233 / 164.
- Goal buttons (modules/treeShapeGoals.js): standard 550, compact 500, spread out 650, like 1.10.
  No goal turns Avoid crossing on.
