# 사서 (Librarian)

> 설치된 모든 마법 모드의 주문을 호환 패치 없이 자동으로 분류해 `spell_catalog.json` 으로 남기는 층.
> 무엇을 왜 만드는지는 `Concept.md`, 진행 순서는 `ToDo.md`, 실측 숫자는 `MEASURED.md`,
> 태그 정의는 `TAGS.md`.

---

## 1. 한눈에

```
스캔 (SpellScanner)                사서 (Librarian)                    손님
spell_scan_output.json  ──▶  룰 매칭 + 축 도출  ──▶  spell_catalog.json  ──▶  트리 / 카드 / 퍽 모드
                              librarian/*.json
```

스캔이 끝나면 **자동으로** 돈다. 버튼이 따로 없다. 스캔 진입점 두 곳
(`RunScanToFile`, UI 의 `OnScanSpells`)이 같은 `Librarian::ClassifyScan` 을 부르므로
Papyrus 로 돌리든 패널의 Scan 버튼을 누르든 같은 카탈로그가 남는다.

카탈로그에는 스캔한 주문이 전부 들어간다. 톰이 가르치지 않는 주문(NPC·함정·스크립트용 사본, 무료
주문, 퀘스트·퍽·스크립트 주문)과 음성 슬롯 주문도 카탈로그와 퍽 어댑터에는 들어가고 트리에서만
빠진다. 로드오더의 무엇도 나눠 주지 않는 톰만 가르치는 주문(`tomeUnreachable`)도 마찬가지다(`taughtByTome`,
`voiceSlot`, `tomeUnreachable`, 2026-09-30, `docs/ARCHITECTURE.md` "The scan keeps every spell", "Tomes
nothing hands out"). 다른 플러그인이 같은 에디터 ID·같은 계열로 다시 담은 주문(`duplicateOf`, 1.2.1,
"One spell from two plugins")도 카탈로그와 퍽 어댑터에는 남고 트리에서만 빠진다.

**카탈로그는 트리가 읽는다(2026-09-27).** `ClassifyScan` 은 카탈로그를 만든 뒤(효과 없는 스펠북
스캔이면 마지막 전체 스캔이 남긴 카탈로그를 읽어) 각 주문의 `traits`·`chips` 의 `element.*` 를 카탈로그
원소로 **바꿔 끼운다**(`LibrarianTraits.cpp`). 트리 빌더·학파 다리·스펠 카드가 모두 이걸 본다. 그래서
룰이 붙인 혈·물·바람 같은 원소가 트리 묶음에 쓰이고, 룰이 뗀 원소는 트리에서도 빠진다. 넘어가는 것은
"무엇으로 된 마법인가"뿐이다(`TREE_ELEMENTS`: acid, air, arcane, blood, disease, earth, eldritch, fire,
force, frost, light, metal, nature, necrotic, poison, shadow, shock, soul, sun, time, water). `holy` 는
카탈로그에는 남지만 넘기지 않는다: 신성 주문은 거의 다 회복 학파(이 로드오더에서 63개 중 57개)라 학파 안에서
따로 묶어 줄 것이 없다(2026-09-27 결정).
creature·human·armor·health 같은 대상 쪽 원소는 스캐너의 `kind.*` 가 이미 말하고, 거의 모든 주문에
붙어 다리가 재는 드문 태그를 묻어 버리므로 넘기지 않는다. 소환·무기 소환·시체 되살리기의 `soul` 도
넘기지 않는다(Spell Research 가 소환물에 붙이는 표시일 뿐 테마가 아니다). 카드 아이콘 규칙은 여전히
스캐너 자신의 traits 를 본다. 카드 칩은 카드를 열 때 만들어지므로(`GetSpellInfo`) 카탈로그를 메모리에
두고 같은 규칙으로 바꿔 끼운다(`MergeCatalogChips`; 스캔 전 첫 카드는 파일을 읽는다). 하네스로 게임과 같은 병합을 볼 수 있다:
`librarian-test -i <스캔> -r <룰> -m merged.json` 후 `treebuilder-test -i merged.json`.

**원칙: 규칙으로 동작해야 한다.** 이 태그는 개발자 한 사람의 로드오더를 손으로 고치는 것이 아니라
모든 플레이어의 로드오더에서 스스로 도는 규칙이다. 먼저 공통 구조(MGEF 키워드, archetype + 액터 값,
프레임워크 키워드, 테마 모드)를 룰로 쓰고, `spell` 로 주문을 직접 찍는 것은 기록으로 표현할 수 없는
진짜 예외에만 쓴다.

사서가 실패해도 스캔은 살아남는다. 예외를 잡아 로그만 남기고 빈 경로를 반환한다.

**효과가 하나도 없는 스캔은 카탈로그를 덮어쓰지 않는다(2026-09-27).** 스캔 필드 설정에서 효과가 빠진
스캔을 분류하면 모든 주문이 태그 없이 나온다. 실제로 1,440개 전부가 원소·시전·대상 없이 덮어써진
카탈로그가 발견됐다. 이제 어떤 주문에도 효과 배열이 없으면 경고만 남기고 기존 카탈로그를 둔다.

## 2. 파일

| 경로 | 내용 |
|---|---|
| `SKSE/Plugins/SpellLearning/librarian/*.json` | 분류 룰. 파일명 순으로 병합 |
| `SKSE/Plugins/SpellLearning/librarian/20_conflict.json` | 룰 없이 증거 충돌 단계가 읽는 표식만(`unspecifiedDamageKeywords`, 3절 "증거 충돌") |
| `SKSE/Plugins/SpellLearning/spell_catalog.json` | 산출물. `persistentId` 키 |
| `src/librarian/LibrarianRules.cpp` | 룰 로드·검증·병합 |
| `src/librarian/LibrarianClassify.cpp` | `Classify(spell, rules) -> TagSet`. 순수 함수 |
| `src/librarian/LibrarianCatalog.cpp` | 네 축 도출, 카탈로그 생성·읽기·쓰기 |
| `include/librarian/TagVocabulary.h` | 어휘. `modules/tagVocabulary.js` 와 수동 동기화 |
| `tools/librarian-test` | 게임 밖 하네스. 커버리지·정밀도·재현율·축 채점 |

`LibrarianRules.cpp` 와 `LibrarianClassify.cpp` 는 **RE/SKSE 타입을 쓰지 않는다.** 그래서 같은
소스가 플러그인과 하네스 양쪽에 컴파일되고, 하네스가 내는 숫자가 곧 플러그인의 숫자다.

## 3. 룰

```json
{ "match": { "mgefKeyword": "MagicDamageFire" }, "add": { "elements": ["fire"] } }
```

**룰은 코드가 아니라 데이터다.** 사용자나 다른 모더가 패치 없이 `90_user.json` 을 얹어 분류를
추가할 수 있다. 이게 호환성 전략의 핵심이다.

**룰은 집합이다 (2026-09-30).** 룰 하나는 스캔이 기록한 필드(archetype, 키워드, actor value, `applies`)로
정의되는 주문의 집합이다. 소환수 종족(`summonedAny`/`summonedNone`)과 거는 대상(`targetRequires`)도 조건이다. `match` 안의 조건들은 교집합, 같은 태그를 붙이는 여러
룰은 합집합, `remove` 는 차집합이다(모든 룰이 붙인 뒤에 뗀다). "참나무 피부는 자연이다" 같은 판단은
주문의 뜻을 읽는 명제라 기계적 룰로는 만들 수 없다. 퍽도 방어 주문을 재료별로 가르지 않는다. 이런
태그는 수동 목록이나 대체 경로의 몫이고, 정답셋이 기대해도 룰의 실패로 세지 않는다.

`creature`·`human` 은 **주문을 거는 대상**이다. 정신계와 되살리기(시체에 건다)는 대상이 산 것이나
시체라 둘을 받는다. 언데드 퇴치는 대상이 언데드라 둘을 떼고, 광분·마비에 부품으로 든 고무·진정
이펙트는 그 주문이 하는 일이 아니라 `courage`·`pacify` 를 뗀다(`00_mgef.json`). 마비는 그 부품이 가져온
`creature`·`human` 도 뗀다 — 마비는 몸을 붙드는 것(`flesh`)이다(2026-10-10). 대상 없는 소환은
둘을 받지 않는다. 이펙트 조건이 대상을 좁히면 그대로 따른다(`targetRequires`): 언데드만(`undead`, 둘 없음),
데이드라만(`daedra`), 사람만(`human` 만), 동물만(`creature` 만), 드워프 기계만(`construct`·`metal`).

소환은 **불러낸 것의 종족**을 따른다(`summonedAny`): 데이드라면 `daedra`, 언데드면 `undead`, 유령이면
`apparition`, 드워프 기계면 `construct`·`metal`. 데이드라와 기계는 묶인 영혼이 아니라 `soul` 을 뗀다.
데이드라는 두 번째 길로도 뗀다(2026-10-10, 프레임워크 등급): 소환 이펙트에 KIT `KIT_MagicSummonType_Daedric*`·
`KIT_MagicElement_Daedric` 이나 OCF `OCF_MgefSpellSummon_Daedra` 가 있으면 `soul` 을 뗀다. 스캔이 읽는 소환수 종족
키워드가 데이드라를 데이드라로 말하지 않는 경우가 있어서다(`ToDo.md` 참조). 아트로나크 퍽 고리
`MagicSummonFire/Frost/Shock` 로는 넓히지 않는다 — 모드가 온갖 소환에 따라 붙인다.

**2026-10-10 에 더한 구조 룰** (`00_mgef.json`, 같은 덤프에서 정답셋 F1 82.5 → 83.2, 숫자는 `MEASURED.md`):

- **흡수는 저주가 아니다.** 매지카·지구력 `detrimental` 룰이 흡수(`Absorb`)에 붙인 `curse` 를 뗀다. 흡수는 `siphon`
- **비틀거림은 `force`.** `Stagger` archetype 이고 다른 원소가 없을 때만(`noElement`). `noElement` 없이 붙이면 원소를
  가진 비틀거림 주문에까지 붙어 정답셋 정밀도가 80.8 로 떨어진다. `noElement` 룰은 처음 맞은 것이 정하므로
  파일 맨 끝에 둔다
- **모드의 `MagicDamage<원소>` 키워드** (`mgefKeywordSuffix`): `MagicDamagePoison` → `poison`, `MagicDamageSun` →
  `sun`, `MagicDamageNecro` → `necrotic`, `MagicDamageKinetic` → `force`, `MagicDamageDisease` → `disease`,
  `MagicDamageWind` → `air`, `MagicDamageEarth` → `earth`, `MagicDamageWater` → `water`(뒤의 둘은 2026-11-16,
  Beyond Skyrim: Assets 2026.11 의 `BSKMagicDamageEarth`·`BSKMagicDamageWater`). **엔진 구조가 아니라 이름 관례다**: 모드 제작자가 바닐라 `MagicDamageFire` 를 본떠
  접두어만 붙인 키워드를 잡는다. 관례를 따르지 않은 키워드는 놓친다
- **체력 밖의 능력치** (`PeakValueModifier`): 이동 속도, 소지 무게, 점프, 무기 속도, 공격·맨손 피해, 무기·방어구·
  은신·화술 기술, 재생 속도. 올리면 `strengthen`, 내리면 다른 원소가 없을 때만 `curse`. 능력치마다 룰 하나.
  `MovementNoiseMult`(소리 죽이기)는 일부러 뺐다

**혈 룰이 있는 곳 (2026-10-10).** 기록으로 읽는 혈 룰은 `00_mgef.json` 에 있다: 적대 효과의 `MagicVampireDrain`,
같은 Dawnguard 키워드 `DLC1VampireDrainEffect`(Vigilant 의 혈 퍽이 둘 중 하나를 묻는다. 이 덤프에서 2개 주문이 더 받는다),
뱀파이어가 쓰는(`castByVampires`) 체력·지구력 흡수. KIT 흡수 키워드(`KIT_MagicAbsorbType_Health*`/`Stamina*`)에
`castByVampires` 를 건 둘은 `10_kit.json`. 전에는 `80_manual.json`(tier `manual`)에 있어서 `-t mgef` 로 재면 혈이
0개였다. 옮겨도 전체 룰의 태그는 같다(하네스로 전후 카탈로그 비교, 위 2개만 다름). 구조 등급 숫자는 이 룰들이
들어와 바뀌었다(`MEASURED.md` 2-1절).

**소환·되살림·방어는 혈이 아니다 (2026-10-10, 사용자 결정).** KIT 는 `KIT_MagicElement_Blood`·`Vampiric` 을 흡혈귀
군주의 시체 되살림, 가고일·사냥개·거머리 소환, 용혈 같은 방어 주문에도 붙인다. 그래서 두 룰은 **같은 이펙트**가
`primaryAV: Health` 일 때만 혈을 준다(이펙트 조건은 한 이펙트에서 함께 성립해야 하므로, 키워드는 소환 이펙트에, Health 는
다른 이펙트에 있는 주문은 맞지 않는다). Sacrilege 가 제 혈 마법에 붙이는 `SQL_VampireLord_Keyword_IsBloodMagic` 은
`10_sacrilege.json` 이 받는다(Health 를 건드리지 않는 "마력의 소용돌이" 둘이 이것으로 혈에 남는다). Sacrilege 는 이 키워드를
흡혈귀 군주의 시체 되살림에도 붙이므로, `00_mgef.json` 이 모든 `Reanimate` 이펙트 주문에서 혈을 뗀다(`remove`, 어느 룰이 준 혈이든: 체력 비용 이펙트와 되살림을 함께 가진 혈마법 모드의 주문도 `sacrifice` 만 남는다. 사용자 결정의 범위).
고정 덤프에서 혈 136 → 115, 빠진 21개는 `MEASURED.md` 2-1절.
처음에는 이 결정이 KIT 룰에만 들어갔다. OCF `OCF_MgefClassBlood`(`10_ocf.json`)와 Arcanum `ADAR_SPEL_Blood_`(`10_adar.json`)는
여전히 소환에 혈을 줘서, 같은 날 `00_mgef.json` 이 `Reanimate` 와 똑같이 모든 `SummonCreature` 이펙트 주문에서도 혈을 뗀다
(`remove`, 어느 룰이 준 혈이든: 되살림과 같이, 체력 비용 이펙트와 소환을 함께 가진 혈마법 모드의 주문도 `sacrifice` 만 남는다). 고정 덤프에서 115 → 109: Mysticism 가고일·가고일 브루트·죽음의 사냥개·볼키하 사냥개,
Bloodmoon 혈의 변이체·혈류의 변이체 소환. **AI 채점의 낡은 판정 둘:** 1회차(`2026-09-30`)는 혈류의 변이체 소환
(`Bloodmoon.esp|0x000944`), 2회차(`2026-09-30b`)는 볼키하 사냥개 소환(`MysticismMagic.esp|0xE7FECB`)의 `blood` 를 이 결정 전에
"맞음"으로 매겼다. 이제 그 태그가 없어 회차마다 맞은 태그가 하나씩 준다(247 → 246, 273 → 272. 89.49 → 89.46%,
92.23 → 92.20%, 소수 한 자리로는 그대로). 다시 채점할 때 두 판정에서 `blood` 를 뺀다.

혈 마법 모드의 **자체 키워드**는 프레임워크 등급 파일 셋이 받는다(Sacrilege 는 위). `10_hemomancy.json`: `Kata_BloodMagicPower*` → `blood`,
`Kata_BloodCost*` → `blood` + `sacrifice`. `10_everdamned.json`: `ED_Mechanics_Keyword_Hemomancy` → `blood`,
`ED_Mechanics_Keyword_BloodCost*` · `DeductBloodCost` → `blood` + `sacrifice`(피로 값을 치르는 주문). 고정 덤프에 두 모드가
없어 0개 주문에 맞았다 — **측정하지 않은 룰이다.** 퍽 어댑터(`adapters/hemomancy.json`·`everdamned.json`)가 다른 혈 주문에
붙이는 같은 키워드는 스캐너가 빼므로(`SpellScannerJson.cpp`, `IsInjected`) 태그가 제 자신을 다시 먹지 않는다.

**통째로 혈마법인 모드 (2026-10-10, 사용자 결정).** 모드 전체가 혈 마법인 넷은 플러그인 이름으로도 혈을 준다:
`70_mods.json`(tier `manual`) — `Bloodmoon.esp`, `Sacrilege - Minimalistic Vampires of Skyrim.esp`, `hemomancy.esp`·`hemomancy.esl`
(`adapters/hemomancy.json` 의 `requires`), `Everdamned.esp`. 룰은 `pluginContains` 에 **적대이고 `primaryAV: Health` 인 이펙트**를
함께 묻는다(체력 피해·흡수. 같은 모드의 버프·방어·보조 주문은 혈이 아니다). 소환·되살림은 `00_mgef.json` 의 `remove` 가 여전히
뗀다(빼기는 모든 더하기 뒤). 이름 룰이지 기록 룰이 아니어서 위의 기록·키워드 룰이 1차 근거로 남는다. 고정 덤프에서 프레임워크가
깔린 채로는 0개 주문이 바뀐다(Bloodmoon 22·Sacrilege 12 가 이미 혈). 쓸모는 KIT·OCF·ADAR 가 **없는** 로드오더다: `10_*.json` 을 뺀
룰로 재면 Bloodmoon 24개 중 혈 5 → 21, Sacrilege 12개 중 9 → 10(나머지 둘은 Health 를 건드리지 않는 "마력의 소용돌이",
`10_sacrilege.json` 키워드가 있어야 혈), 전체 혈 57 → 74. Hemomancy·Everdamned 는 덤프에 없어 재지 못했다. **주의:** 파일 이름으로
가르므로 이름을 바꾸거나 병합한 플러그인에서는 룰이 말없이 꺼진다(기록 룰은 그대로 돈다). `pluginContains` 는 부분 일치라
확장자까지 적는다. **AncientBlood II 는 넣지 않았다:** 보스의 화염·전격 주문 넷이 Health 피해라서 혈이 되어 버린다.

같은 날 `10_kit.json` 에 주문 레벨 순간이동을 더했다: SPEL 키워드 `KIT_SpellTeleportType_Normal` → `teleport`.
이펙트 레벨 `KIT_MagicTeleportType_Normal` 은 여전히 쓰지 않는다(모든 소환에 붙는다, `MEASURED.md` 3-1절). **주의:** 이 SPEL
키워드는 동료를 플레이어 곁으로 부르는 주문(세라노·여우 그레이 소환 등)에도 붙어 있어 그것도 `teleport` 가 된다.
기록만으로는 "내가 가는 것" 과 "그가 오는 것" 을 가를 수 없다. 이 덤프에서 12개 주문이 받는다.

**키워드는 붙인 제작자의 의도로 읽는다.** 키워드 하나를 태그로 옮기기 전에, 그 키워드가 실제로 어느
주문들에 붙어 있는지 보고 제작자가 무엇을 표시하려 했는지부터 정한다. `MagicSummonFamiliar` 는 이름과
달리 아트로나크가 아닌 모든 소환(드레모라 군주, 아바크, 시커)에 붙어 "어떤 소환인가" 를 말할 뿐 불러낸
것을 말하지 않으므로 원소를 주지 않는다. `MagicDamageResist` 는 "마법 저항이 막는, 원소 없는 피해" 라는
게임 규칙의 표시라 `resistance`(저항 수치를 다루는 것)가 아니다. 그래서 다른 원소가 없는 적대 주문에만
`arcane` 을 준다(`noElement`).

같은 기준으로 프레임워크 키워드를 다시 읽었다(2026-09-30, 에이전트 전수 점검): NSV 의 `Tag_Undead`·
`Tag_Vampiric`·`Magic_Teleport` 는 NPC AI 에게 "누구에게 쓰라, 누가 쓴다" 를 알리는 표시라 원소를 주지
않는다. KIT 의 `MagicElement_Undead` 는 참나무 피부에까지 붙어 있어 지웠고, `ColdFire` 는 파란 불꽃이라는
겉모습이라 화염만 준다(기록이 서리 피해인 냉기 화염에서는 증거 충돌 단계가 그 화염을 뗀다, 아래 "증거 충돌"). 흡혈(`MagicElement_Vampiric`)은 언데드가 아니라 혈이다. ADAR `Necromancy_` 는
괴저만(언데드는 되살리는 쪽 키워드가 준다). `MagicSummonFire/Frost/Shock` 는 아트로나크 퍽의 고리라 모드가
따라 붙이므로, 같은 이펙트에 KIT 가 데이드라·언데드·엘드리치·흡혈 소환이라 하면 그 원소를 뗀다. 소울 트랩은
함정(`trap`)이 아니다.

### 매칭 조건

| 키 | 대상 | 비고 |
|---|---|---|
| `spell` | 주문 자체 | `persistentId` 하나 또는 목록(`"Natura.esp|0x000B2C"`). 수동 룰용 |
| `pluginContains` | 주문이 온 플러그인 파일 이름 | 문자열 하나 또는 목록, 대소문자 무시 부분 일치(`"blood"`). 테마 모드를 이름으로. 출하 룰은 2026-09-30 부터 쓰지 않다가(이름이 아니라 레코드로 가른다), 2026-10-10 사용자 결정으로 통째로 혈마법인 모드 넷에만 다시 쓴다(`70_mods.json`, 위 "통째로 혈마법인 모드") — 그 밖에는 사용자 룰용 |
| `castByVampires` | 스캐너의 `castByVampires` | 뱀파이어 NPC 가 가진 주문(NPC·종족 주문 목록과 그 안의 레벨드 리스트, Data 의 SPID `*_DISTR.ini` 에서 `Vampire` 필터로 배포되는 주문). 뱀파이어 NPC = NPC 나 그 종족에 `Vampire` 키워드가 있거나, **종족의 에디터 ID 에 `vamp` 가 든 NPC**(대소문자 무시, 2026-10-10). 키워드 없는 흡혈귀 종족(바닐라 `FalmerFrozenVampRace`, CC `ccBGSSSE001_HorkerRaceVampire`, Vigilant 의 `zzzBM*Vamp*Race` 들과 `zzzCHMntrRaceVampire`) 때문이다. 이 이름은 주문이 아니라 **종족 레코드**의 것이고, 엔진이 종족의 에디터 ID 는 po3 Tweaks 없이도 갖고 있다. 특성(Traits)을 템플릿에서 받는 NPC 는 템플릿 NPC 의 종족으로 판정한다(소환수 종족과 같은 `CollectSummonedNPCs`, 템플릿마다 한 번만 걷는다). 주문(Spells)을 템플릿에서 받는 NPC 는 제 주문 목록을 게임에서 쓰지 않으므로 그 목록은 읽지 않는다(템플릿 NPC 들은 따로 읽힌다). 이름으로만 흡혈귀로 본 종족의 에디터 ID 는 debug 로그에, 걸린 시간은 info 한 줄에 남는다. 고정 덤프(2026-09-30)는 이 변경 전 것이라 재지 못했다 — Vigilant 라마에 흡수 6개(`zzzBMLamVampireDrain00-05`)가 혈을 더 받을 것으로 본다 |
| `noElement` | 다른 룰이 원소를 하나도 주지 않은 주문 (`true` 만 뜻이 있다) | 원소 태그를 받은 집합의 여집합. 모든 룰이 붙이고 뗀 뒤 마지막에 본다. "원소 없음" 을 뜻하는 표식(Bethesda 의 `MagicDamageResist`)이 더 구체적인 증거가 없을 때만 근거가 되게 한다. 처음 맞은 룰이 정하고 다음 룰은 얹지 않으며, `remove` 와 함께 쓴 룰은 로드하지 않는다 (2026-09-30) |
| `spellKeyword` `spellKeywordPrefix` `spellKeywordSuffix` | SPEL 키워드 | |
| `mgefKeyword` `mgefKeywordPrefix` `mgefKeywordSuffix` | MGEF 키워드 | |
| `archetype` | 이펙트 archetype | `SummonCreature` 등 |
| `primaryAV` `secondaryAV` `resistance` | 이펙트 액터값 | **`FireResist` 꼴** (`ResistFire` 아님) |
| `magicSkill` | 이펙트 유파 | |
| `hostile` `detrimental` | 이펙트 플래그 | 없으면 조건 없음, `false` 와 다르다 |
| (모르는 키) | — | `match` 에 문법에 없는 키(`_` 로 시작하는 주석 제외)가 있으면 그 룰은 로드하지 않고 경고한다. 오타가 조건 없음으로 읽혀 모든 주문에 맞는 것보다 낫다 (2026-09-30) |
| `summonedAny` `summonedNone` | 이펙트의 `summonedKeywords` | 소환되는 것의 종족 키워드가 하나라도 있어야 / 하나도 없어야. 퍽 어댑터와 같은 판정(`Detail::SummonedMatches`) (2026-09-30) |
| `targetRequires` | 이펙트의 `targetKeywords` | 이펙트가 이 키워드 중 하나를 가진 대상에게만 걸린다(`has: true`). 언데드 퇴치의 `ActorTypeUndead` (2026-09-30) |

한 룰의 조건은 모두 성립해야 한다(AND). **이펙트 레벨 조건은 하나의 같은 이펙트에서** 성립해야
하고, 접두사와 접미사도 **같은 키워드 하나**에서 성립해야 한다. 서로 다른 이펙트에서 긁어모은
archetype 과 resistance 는 그 룰이 말하는 것의 증거가 아니기 때문이다.

**어떤 이펙트가 근거가 되나 (2026-09-30).** 이펙트 조건은 아래 이펙트에만 대 본다.
- **보이는 이펙트**(`hideInUI` 아님)는 전부
- **숨김 이펙트**는 실제로 해칠 때만 — 해로움, 수치 > 0, 수치를 바꾸는 archetype(ValueModifier,
  DualValueModifier, PeakValueModifier, Absorb). 숨김 이펙트는 대부분 퍽이나 모드가 끼워 넣은 보조다.
  Mysticism 의 화면 흔들림(`MAG_ScreenShakeEffect`)이 `FrostResist`·`MagicDamageFrost` 를 달고 있어
  언데드의 파멸·대규모 공포 등에 서리가 붙었고, Impact 비틀거림이 얼음 가시에 화염을 붙였다. 피해를
  숨겨서 주는 주문(독 분사, 서리 분출)은 그대로 근거가 된다
- **이펙트가 남에게 거는 주문**(그 이펙트 자신이 근거가 될 때만)(스캔의 `applies`): 망토가 가까이 온 대상에게 거는 주문, 장판이 안에 든
  대상에게 거는 주문, 폭발의 마법부여. 망토의 실제 피해는 망토 이펙트가 아니라 여기에 있다. 그 안의 숨김 이펙트도 위와 같은 기준으로 거른다

- 주문의 이펙트가 **전부** 숨김이라 위 기준을 통과하는 게 하나도 없으면(Mysticism 의 원·샘, 설명만 보이는
  소환) 모든 이펙트가 근거가 된다. 그 주문에는 달리 볼 것이 없다

같은 덤프·정답셋으로 잰 효과는 `MEASURED.md` 2-1절.

### 증거 등급 (`tier`)

파일 단위로 선언한다. 룰마다 반복할 필요가 없다.

| tier | 뜻 | confidence |
|---|---|---:|
| `mgef` (기본) | MGEF 구조. **모든 로드오더에 있다** | 1.0 |
| `framework` | KIT · OCF · ADAR · NSV · Hemomancy · Everdamned 키워드. 그 모드가 깔려야 있다 | 0.8 |
| `manual` | 사람이 정한 태그. 파일 둘: `80_manual.json`(주문을 보고 붙인 `spell` 룰, 그 주문이 있는 곳엔 항상 있다)과 `70_mods.json`(통째로 혈마법인 모드의 플러그인 이름 룰, 그 파일 이름 그대로 깔린 곳에 있다) | 1.0 |

`confidence` 는 **증거가 남의 환경에도 존재할 가능성**이지 태그가 맞을 확률이 아니다.
정확도 숫자는 `MEASURED.md` 에 있다. 한 항목의 confidence 는 두 축 중 **약한 쪽**을 따른다.

**한 축의 등급은 그 축에 남은 태그를 준 가장 강한 등급이다 (2026-10-20).** 강한 순서는 `mgef` > `manual` >
`framework` > 모르는 등급(사용자 파일이 붙인 제 이름의 tier)이고(`TIER_RANK_*`), 같은 순위면 병합 순서에서 먼저 오는 룰이 정한다
(태그 이름 순이 아니다). 전에는 **처음 맞은 룰**의 등급이었다. 파일 순서가 `00_mgef` → `10_*` → `70_mods`·`80_manual` 이라
프레임워크와 수동 룰이 같이 준 태그가 `framework` 로 남았고, `remove` 로 뗀 태그를 준 룰의 등급이 그대로 남았다(예: 데이드라
소환에서 뗀 `soul` 의 `mgef`). 이제 등급은 빼기와 충돌 단계가 끝난 뒤 남은 태그로만 다시 계산한다. **축의 등급은 가장 강한
태그 하나의 등급일 뿐이다:** `mgef` 화염과 `framework` 괴저를 가진 주문의 `source.elements` 는 `mgef` 다. 태그 하나가 남의 환경에도
있을지는 카탈로그의 `elementSources` 에서 태그마다 읽는다(4절).

### 증거 충돌 (2026-10-20)

`remove` 는 어느 룰이 붙인 태그든 떼고, 룰 문법에는 "이 주문의 기록이 그 원소를 부정한다" 는 조건이 없다. 그래서
프레임워크 키워드가 기록과 어긋나는 원소를 붙여도 JSON 룰로는 뗄 수 없었다(Desecration 의 "괴저 화염" 주문 25개가
`OCF_MgefSpellDamage_NecroticFire`·`ADAR_SPEL_NecroticFire_` 로 화염을 받았다. 이 주문들의 피해는 마법 저항이 막는
"지정되지 않은 마법 피해"다). 모든 룰이 붙이고 뗀 뒤, `noElement` 룰 전에 도는 단계가 이것을 맡는다
(`LibrarianClassify.cpp` 의 `DropContradicted`).

- **떼는 원소는 엔진이 아는 피해 원소 넷뿐이다:** `fire`·`frost`·`shock`·`poison`(`ENGINE_DAMAGE_ELEMENTS`). 엔진에
  저항이 따로 있는 것(FireResist·FrostResist·ElectricResist·PoisonResist)만 기록이 "아니다" 라고 말할 수 있다. 물·바람·흙·
  괴저 같은 원소는 저항이 없어 모드 주문이 대개 `MagicResist` 로 막으므로 기록에 그것을 부정하는 것이 없다.
  **`MagicResist` 자체는 표식이 아니다**
- **증거 조각 단위로 본다:** 룰 하나가 원소 하나에 준 것이 증거 조각 하나다(등급, 룰 순서, 맞은 이펙트들). 기록 등급
  (`mgef`·`manual`)보다 낮은 조각 — `framework` 와 사용자 파일의 제 이름 tier — 은 **맞은 이펙트가 모두** 반박될 때 빠진다.
  조각이 하나도 남지 않으면 원소가 빠진다. 기록 등급 조각, 주문 레벨 조각(SPEL 키워드처럼 이펙트에 묶이지 않은 룰),
  반박되지 않은 이펙트에도 맞은 조각은 남는다. 그래서 주문 어디에든 그 원소의 기록 증거가 있으면 원소는 남고, 빠진 조각은
  등급 계산에도 들지 않는다
- **이펙트 하나가 반박되는 조건:**
  - (a) 그 이펙트에 "지정되지 않은 마법 피해" 표식 키워드가 있다(`unspecifiedDamageKeywords`)
  - (b) 기록 등급 룰이 **그 같은 이펙트에** 다른 엔진 피해 원소를 주었다(서리 피해 이펙트에 붙은 KIT 화염). **이펙트 조건이
    있는 기록 룰만** 반박할 수 있다: `spell`·`pluginContains` 처럼 이펙트 조건이 없는 수동 룰은 이펙트에 묶이지 않아 반박하지
    않는다(80_manual 의 저항 강화 룰처럼 이펙트 조건이 있는 수동 룰은 반박한다). `remove` 로 뗀 기록 원소도 반박하지 않는다
    (뗀 태그의 증거는 함께 지워진다)
- **이펙트마다 따로, 망토는 거는 피해로 (2026-10-20 리뷰 수정):** 주문의 이펙트와 그것이 남에게 거는 이펙트(`applies`)는
  각자 제 번호를 가진다(`ForEachEvidenceEffect`, 룰과 같은 번호). 형제 이펙트는 서로를 반박하지 않는다: 망토가 거는 두 이펙트
  중 하나의 서리나 표식은 다른 하나의 KIT 화염을 떼지 않는다. 예외는 **스스로 피해를 주지 않는 운반체**(스스로는 실제로 해치지 않고
  실제로 해치는 `applies` 이펙트가 있는 것. "실제로 해친다" 는 숨김 이펙트를 근거로 칠 때와 같은 기준이다: 해로움, 수치 > 0, archetype 이 ValueModifier·DualValueModifier·PeakValueModifier·Absorb. 함께 거는 회복은 피해가 아니라 셈에 들지 않는다 — 망토 몸체, 장판,
  폭발)다. 운반체에 붙은 키워드는 운반체 자신이 반박되거나, **피해를 주는 거는 이펙트 전부가** 반박할 때 반박된다. Desecration
  괴저 불꽃 망토(`0x00081C`, `0x0009A6`)는 화염 키워드가 망토 몸체에, 표식이 거는 피해에 있어 이 길로 화염을 잃는다. 근거가 되는
  이펙트는 룰과 같은 기준이다(3절 "어떤 이펙트가 근거가 되나"). 숨김 보조 이펙트에 붙은 표식은 근거가 아니다
- **표식은 데이터다:** 룰 파일 최상위의 `"unspecifiedDamageKeywords": [...]`(어느 파일이든 합쳐진다, 지금은 `20_conflict.json`).
  표식은 룰이 아니라 `-t <tier>` 로 걸러지지 않는다. `APO_MagicDamageUnspecified` 와 `DAR_UnspecificMagicDamage` 는 같은 키워드
  (`Update.esm|0x1EA6002`)를 Apostasy·Ascension 이 각자 이름으로 정의한 것이라 로드오더에서 이긴 쪽 이름이 스캔에 남는다. **스캔은
  키워드를 에디터 ID 로만 적어**(`SpellScannerJson.cpp`) FormID 로는 대 볼 수 없다. 둘 다 적었다. 고정 덤프와 TAKEALOOK 덤프에는
  APO 이름만 있어 `DAR_` 이름은 자가 시험으로만 확인했다. 표식이 하나도 로드되지 않으면 경고한다(`conflict (a) disabled`)
- 단계가 원소를 모두 떼면 그 주문은 원소 없는 주문이라 `noElement` 룰(`MagicDamageResist` → `arcane`)이 이어서 본다.
  `remove` 로 뗀 태그는 `noElement` 룰도 다시 붙이지 않는다(2026-10-20)
- 뗀 것은 게임 로그에 남는다: 주문마다 debug 한 줄(`lost [...] - framework keywords the record contradicts`), 카탈로그를 쓸 때
  info 한 줄(`conflict stage dropped contradicted framework elements from N spells {...}`). 하네스는 `CONFLICT STAGE` 줄에 같은
  집계를 찍는다

**냉기 화염은 서리다 (2026-10-20, 사용자 결정).** Flames of Coldharbour 의 "냉기 화염" 같은 주문은 기록이 서리 피해다
(`MagicDamageFrost`·`FrostResist`, 설명 "냉기 피해"). 파란 불꽃은 겉모습일 뿐이라 서리만 남고, (b) 가 프레임워크
(`ColdFire`·`FrostFire`)가 준 화염을 뗀다. **`10_kit.json` 의 `KIT_MagicElement_ColdFire` 룰은 그대로 화염을 준다.** KIT 는 이
키워드를 세 종류에 붙이기 때문이다(TAKEALOOK 덤프, 이 키워드가 있는 근거 이펙트 기준 56개 주문): 기록이 서리인 냉기 화염 31개
(전부 화염을 잃고 서리를 지킨다), 기록이 화염인 파란 불꽃 15개(mihail 11, Lucien 3, Glenmoril 1), 표식 없이 `MagicResist` 인
Vigilant 성스러운 불꽃·불화살 10개(이 25개는 화염 그대로, 서리 0). 그 밖에 mihail·Lucien 의 파란 불꽃 망토 4개는
`KIT_MagicDamageType_DispelColdFireCloak` 같은 ColdFire 망토·피해 키워드만 있다(역시 화염 그대로). 룰을 서리로 바꾸면 파란 불꽃은
(b) 가 다시 서리를 떼어 결과가 같지만, 기록에 원소가 없는 성스러운 불꽃이 서리가 된다. 지금처럼 화염을 주고 기록이 서리라고
말하는 이펙트에서만 단계가 떼는 쪽이 세 종류 모두 맞는다. 숫자는 `MEASURED.md` 7절.

**AI 채점의 낡은 판정 다섯 (2026-10-20 고침).** 두 회차가 이 단계 전에 효과 설명을 읽고 `fire` 를 "맞음" 으로 매긴 주문 다섯이 있다:
1회차(`2026-09-30`) Desecration 괴저 화염구(`Desecration.esp|0x000819`)·괴저 연소(`0x0009A1`), 2회차(`2026-09-30b`) Desecration 괴저 불꽃
손길(`0x00082F`)과 Flames of Coldharbour 냉기 화염의 손길(`Flames of Coldharbour.esp|0x00082F`)·냉기 작열(`0x000833`). Desecration 셋은
설명이 "마법 피해"이고 표식이 있으며, Flames of Coldharbour 둘은 위 결정으로 서리다. 혈의 낡은 판정(위 "소환·되살림·방어는 혈이
아니다")은 적어 두기만 했지만, 이번에는 `verdicts.json` 에서 `fire` 를 `correct` 에서 `wrong` 으로 옮기고 까닭(`stale (judged before
2026-10-20)...`)을 달았다. 화염이 다시 붙으면 틀린 태그로 센다. 지금 카탈로그에는 화염이 없어 이 판정은 점수에 들지 않고, 회차마다
맞은 태그가 그만큼 준다(1회차 246/275 → 244/273, 89.45 → 89.38%, 2회차 272/295 → 269/292, 92.20 → 92.12%).

### 수동 룰 (`80_manual.json`, 2026-09-27)

기록만으로는 알 수 없는 주문이 있다. 스크립트로 평범한 체력 피해를 주는 혈·물·바람 마법, 원소
키워드도 저항도 없이 스크립트로만 원소를 쓰는 주문이다. 이런 주문은 `spell` 조건으로 주문을 직접
집어 태그를 **더하거나**(`add`) 기록이 잘못 붙인 태그를 **뺀다**(`remove`). 빼기는 모든 룰이 더한
뒤에 적용되므로 파일 순서와 상관없이 이긴다. `persistentId` 는 플러그인 안의 ID라 로드오더와 무관하고,
설치되지 않은 주문은 그냥 매칭되지 않는다. 플러그인 이름은 스캔 JSON에 나오는 그대로(UTF-8) 적는다. 파일 이름이
UTF-8이 아닌 플러그인(시스템 코드 페이지의 한글·일본어 이름 등)은 1.1.0부터 UTF-8로 바꾼 이름이 키다.

`80_manual.json` 은 1,440개 주문 로드오더의 스캔(2026-09-21)을 보고 만든 것이다(73개 주문이 바뀐다):

- 혈(주문 직접 지정, 혈 기준 규칙으로는 안 잡히는 예외): Mysticism 의 Blood Lance(피의 창)와 Vampiric 다섯 개(Touch·Bolt·Grasp·Blast·Rune - 한국어 번역에서는
  "엔트로피"라 헷갈리지만 원문은 Vampiric, 원작자 설명도 산 자의 체력을 흡수하는 흡혈 마법이다). AncientBlood II 주문은 KIT·OCF 혈 키워드가 잡는다(이름 룰은 2026-09-30 에 지웠고, 보스 주문이 섞여 있어 70_mods 에도 넣지 않았다). Occult Cradle 의 내면의 힘은
  새 기준으로 혈이 아니라 뺐다(2026-09-27)
- 혈(2026-10-10, 스크립트나 설명으로만 혈인 것 8개. 이펙트는 평범한 체력 흡수·바닐라 아트·키워드 없음이고 지닌 NPC 도
  흡혈귀가 아니다): Midnight Sun `_NV_ArkaneFlurry`, Vigilant `zzzCOSpellCrimsonBallLeft`·`zzzCOBloodBall`·
  `zzzCHSpMBloodcurse01`·`02`, King-Priest `KP_RahgotSacrificeSpell`, Lost Grimoire `GRIM_SPELL_RES50_SplitLifeforce`·
  `RES75_ExchangeLifeforce`. 고정 덤프에서 혈 109 → 117. Vigilant 라마에 흡수는 넣지 않았다(종족 이름 판정이 잡는다,
  위 `castByVampires`). Daughter of Coldharbor 의 박쥐 떼 둘(`_CH_BatAbsorbConc_SP` 체력·지구력 흡수와 그것을 거는 망토
  `_CH_BatsCloak_SP`, 2026-10-10): 흡혈귀의 박쥐가 피를 빤다. 혈 키워드가 없고 이 스캔은 `castByVampires` 로 잡지 않는다.
  고정 덤프에서 혈 117 → 119
- 물: Natura 의 물 튀김(같은 세트에서 혼자 물 키워드가 없다)
- 흙: Natura 의 돌 던지기(같은 이유)
- 바람: Lost Grimoire 의 울부짖는 돌풍, 속박 풀린 빙결(차가운 바람)
- 원소 없던 파괴 마법: 혼돈의 용광로(화염·냉기·전격), Lost Grimoire 의 극지 요새·서리 장막(냉기),
  폭풍 균열·전기장(전격), 살라맨더 비늘(화염), 죽음의 손길(영혼)
- 괴저: Necromancer's Magic 의 해골 무덤과 부정한 저주 둘(양들의 침묵, 어둠의 무게)
- 혈 기준(구조 룰, 2026-09-30 개정. 2026-10-10 부터 이 파일이 아니라 `00_mgef.json`, KIT 키워드 둘은 `10_kit.json` —
  아래 "혈 룰이 있는 곳"): 흡혈은 혈에 든다. **(1)** 흡혈 표시 — 적대 효과의
  `MagicVampireDrain`(시전자와 무관. Mysticism 의 해제 주문에도 이 키워드가 붙어 있어 적대로 좁혔다)와
  `KIT_MagicElement_Vampiric`(2026-10-10 부터 같은 이펙트가 Health 일 때만, 위 "소환·되살림·방어는 혈이 아니다"), **(2)** 뱀파이어가 쓰는(`castByVampires`) 흡수(체력·지구력 Absorb,
  `KIT_MagicAbsorbType_Health*`/`Stamina*`), 그리고 피 속성 키워드(10_kit, 10_ocf). 뱀파이어가 쓰는 얼음
  가시 같은 일반 마법은 혈이 아니고, 마법사의 체력 흡수도 혈이 아니다. 매지카 흡수는 비전(키워드·망토 변형
  포함). 2026-09-27 의 "이름에 blood·vampir·sanguin 이 든 모드의 주문 전부" 룰은 지웠다 — 흡혈 모드의 번개
  주문까지 혈로 만들었고, 흡혈 주문은 (1)(2) 가 이미 잡는다
- 저항 강화(구조 룰): 적대가 아닌 `PeakValueModifier`/`ValueModifier` 가 FireResist·FrostResist·
  ElectricResist·PoisonResist·DiseaseResist 를 올리면 그 원소 + 저항(약점 저주가 이미 그렇듯)
- KIT 망토 변형(`10_kit.json`, 구조 룰): `KIT_MagicDamageType_Dispel<X>Cloak`,
  `KIT_MagicAbsorbType_Dispel<X>Cloak`, `KIT_MagicSoulTrapType_DispelNormalCloak` 는 접두어 룰이 놓치던
  망토용 키워드라 따로 받는다(맹독 망토 → 독, Mysticism 영혼 수확 → 영혼 등)
- 설명으로 판단한 예외(주문 직접 지정, 기록에 신호가 없다): Glenmoril 성 바즈라의 횃불(화염 피해 →
  화염), Lightpower 천벌(태양빛 → 태양)
- 빼기(기록이 잘못 붙인 것): 바닐라 화염 폭풍의 냉기, Natura 룬 여섯 개의 화염(룬이 공유하는 폭발
  효과 탓)과 바람의 룬의 물, Natura 바람 손 주문 세 개의 흙, 돌풍의 전격, Arclight 뇌광의 벽의 화염,
  Mysticism 폭풍격류의 냉기와 냉기 취약의 바람(북풍 퍽 키워드 탓, 설명은 냉기 화살), 소환·무기 생성 주문 네 개(불꽃심장, 파이어-브랜드, 아이스-브레이커,
  과급 도깨비불)의 영혼

이 파일을 적용하면 원소 없는 파괴 마법이 8 → 0 이 되고, 위 73개 말고는 바뀌지 않는다(하네스로
전후 카탈로그 비교). 사용자가 직접 추가할 때는 이 파일이 업데이트로 덮이지 않도록 `90_user.json`
에 두면 된다. 애매한 주문은 먼저 효과 설명(스캔의 `effects[].description`)을 읽고 판단한다. 번역과 원문이
어긋나면 번역 이름이 아니라 원문 이름과 원작자 설명을 따른다. 일부러 뺀 것: Natura 의
바위 주문들은 "출혈 피해"를 주지만 흙 마법이다. Creation Club 주문 팩(`ccBGSSSE014-SpellPack01.esl`)의
Oblivion 체력 흡수 네 개(Choking Grasp, Strangulation, Hangman's Noose, Touch of Death)는 질식시켜
흡수하는 컨셉이라 혈도 바람도 아닌 무속성으로 둔다(흡수 룰이 붙인 혈을 `remove` 로 뗀다); 체력 흡수지만 이펙트는 바닐라 매지카 흡수의 파란
`AbsorbBlueFXS` 를 쓴다). 흡수 룰은 효과만 보고 붙인다: 매지카도 흡수하는 전격 주문 감전사는 전격과
비전, 효과가 체력 흡수인 Mysticism 뼈 약화는 혈이다(2026-09-27 확인). 이름만 폭풍·소용돌이인 주문(번개 폭풍, 얼음 폭풍, 냉기 화염
폭풍우, 피의 소용돌이 등)에는 바람을 붙이지 않는다 - 바람을 부리는 마법이 아니라 제 원소가 휘몰아치는
모양일 뿐이다.

### 어휘 게이트

어휘(`TagVocabulary.h`) 밖의 태그는 로드 시 경고와 함께 버려진다. 사용자 룰 파일의 오타가
아무도 번역할 수 없는 태그를 만들어내지 못한다.

```
librarian-test --check-vocab -r <룰 디렉터리> -j <tagVocabulary.js>
```

룰의 태그가 어휘 안에 있는지, 그리고 C++ 목록과 JS 거울이 어긋나지 않았는지 검사하고
어긋나면 종료 코드 1 을 낸다.

## 4. 카탈로그

```json
{
  "version": 1, "vocab": "tags-v1", "generated": "2026-09-10T02:17:36Z",
  "spells": {
    "Skyrim.esm|0x10FD5F": {
      "school": "destruction", "tier": "expert",
      "casting": "fireforget", "targeting": ["actor", "aoe"],
      "elements": ["fire"], "techniques": [],
      "source": { "elements": "mgef", "techniques": "" },
      "elementSources": { "fire": "mgef" },
      "confidence": 1.0
    }
  }
}
```

키는 `persistentId` 라 로드오더가 바뀌어도 안전하다. `elementSources`(2026-10-20)는 원소마다 그것을 준 가장 강한
등급이다(3절 "증거 등급"). 더한 필드라 `version` 은 1 그대로이고, 옛 카탈로그를 읽는 쪽은 이 필드가 없을 수 있다.
`source.elements` 는 이 값들 중 가장 강한 등급이다. 퍽 어댑터 줄의 `tierMin`(`PERK_ADAPTERS.md` 3절, 환경 파일은 6-5절)이
원소마다 이 값을 읽는다 — 이 필드가 없는 옛 카탈로그는 framework 로 본다.

### 네 축은 룰이 아니라 도출이다

`school` `tier` 는 스캐너 값을 소문자화한 것, `casting` 은 `"Fire and Forget"` → `fireforget`,
`targeting` 은 delivery 와 이펙트 area 에서 나온다. **`Aimed` 는 `location` 이 아니라 `actor` 다** —
Firebolt · Flames · Fear · Ice Spike 로 실측했고 초기 추측이 틀렸다.

정답셋 104쌍 대비 일치율 (2026-09-10):

| 축 | 일치율 | |
|---|---:|---|
| school | 97.1% | |
| casting | 95.2% | |
| tier | 78.8% | HoM 의 티어 판정(하프코스트 퍽·minimumSkill)과 SR 라벨은 **정의가 다르다.** 불일치 22건이 양방향으로 흩어져 있다. **2026-09-30 이전 빌드에서 잰 값이다:** 그때는 하프코스트 퍽 단계가 한 번도 돌지 않고 전부 minimumSkill 로 정해졌다(`docs/ARCHITECTURE.md` 의 "Spell tier from the half-cost perk"). 수정 후 다시 재야 한다 |
| targeting | 66.3% | 다중 라벨이라 완전일치 기준이 엄격하다 |

**targeting 을 올리려다 실패한 기록**: 클록에 `actor`(주변을 태우니까), 클록·해저드에 `aoe`
(해저드 반경은 해저드 레코드에 있어 이펙트 area 가 0이니까)를 더해봤다. 기계적으로는 말이 되는데
**66.3% → 61.5% 로 떨어졌다.** 열두 건쯤 고치고 그보다 많이 깨뜨렸다. SR 이 `self` 와 `aoe` 를
그렇게 겹쳐 쓰지 않기 때문이다. 되돌렸고 `LibrarianCatalog.cpp` 주석에 남겼다.

## 5. 검증

게임 없이:

```
librarian-test -i <덤프> -r <룰> -a <정답셋>            # 전체
librarian-test -i <덤프> -r <룰> -a <정답셋> -t mgef    # 프레임워크 없는 환경
librarian-test --catalog <카탈로그> -a <정답셋>          # 게임이 쓴 카탈로그를 채점
librarian-test --self-test                               # 만든 주문으로 충돌 단계·등급 확인, 실패 시 종료 코드 1
```

자가 시험(`tools/librarian-selftest.cpp`, 2026-10-20, 42개)은 덤프 없이 작은 룰과 주문을 만들어 증거 충돌 단계(표식 두 이름,
서리·전격·독, 같은 이펙트의 서리, 이펙트 조건이 있는 수동 룰, 사용자 tier, 기법은 그대로, 비워진 주문의 `arcane`, 이펙트가 전부
숨김인 주문), `applies`(망토 몸체의 화염과 거는 피해의 표식·서리, 거는 피해 둘 중 하나만 표식, 표식 붙은 피해와 함께 거는 회복, 형제 이펙트끼리는 서로 반박하지
않음), 떼지 않는 경우(다른 이펙트, 한 룰이 반박된 이펙트와 아닌 이펙트에 함께 맞음, 기록 화염, 수동 화염, 주문 레벨, 물, 재(ash)의
흙, 숨김 보조 이펙트, 표식 없는 룰), 등급과 빼기(가장 강한 등급, 같은 순위는 룰 순서, 빼기 뒤 재계산, `noElement` 를 지나도 뗀 태그는
떨어진 채, 섞인 기법 축, 카탈로그의 `elementSources`·confidence·통계), 잘못된 입력(표식만 있는 파일이 경고 없이 읽힘 포함)을 본다.
`node tools/librarian-check.js` 가 이것부터 돌린다.

**2026-09-10 확인**: 게임이 쓴 카탈로그와 하네스가 만든 카탈로그가 1440건 전부 항목 단위로
동일했다(`generated` 만 다름). 게임 안 경로와 게임 밖 경로가 같은 결과를 낸다.

**AI 채점 루프 (2026-09-30).** 정답셋은 바닐라 위주라 모드 주문은 AI 가 효과 설명을 읽고 채점한다.
`lab/librarian-judge/judge.js sample <덤프> <카탈로그> <sample.json>` 이 모드 주문을 시드로 뽑고, AI 가 TAGS.md 와
이 문서 3절을 기준으로 태그마다 맞다·틀리다·빠졌다(구조적/서사적)를 `verdicts.json` 에 적는다.
`judge.js score <verdicts.json> <카탈로그>` 가 어떤 카탈로그든 그 판정으로 채점하고, 판정에 없던 새 태그는 따로 세어
(`--rejudge`) 다음 회차에 그것만 다시 판정한다. 회차마다 `lab/librarian-judge/<날짜>/` 에 표본·판정·메모를 둔다.

**회귀 검사 (2026-09-30).** `node tools/librarian-check.js` 가 고정 덤프(`lab/librarian-judge/dumps/`)로 정답셋
(전체·구조 등급), 모든 AI 채점 회차, 태그 0개 비율을 재서 `tools/librarian-baseline.json` 보다 나빠지면 실패한다.
Spell Research 라벨(`librarian-test --spellresearch -a`)의 정답셋 점수도 같은 기준선에 든다(2026-10-03).
분류·트리 빌드·(로그를 주면) 게임의 퍽 어댑터 시간은 예산을 넘으면 경고만 한다. 의도한 변경 뒤에는
`--update` 로 기준선을 새로 쓴다.

## 6. 퍽 모드 호환 — 퍽 어댑터 (2026-09-30)

> Spell Research 호환(카탈로그의 세 번째 손님, 같은 판정기)은 `SPELL_RESEARCH.md`.

카탈로그의 두 번째 손님. 퍽 모드마다 어댑터 파일(`librarian/adapters/*.json`)이 "어떤 태그와 어떤
이펙트 구조면 이 퍽 모드가 찾는 키워드를 붙인다"를 적고, 게임 시작 때와 전체 스캔 뒤에 이펙트에
키워드를 메모리에서 붙인다. 형식·규칙·측정은 `PERK_ADAPTERS.md`.

2026-09-21 에 뺐던 M6 보정(`LibrarianKeywordPatch.cpp`, 커밋 `c7e7670`)과 무엇이 다른가:

- **M6 은 이펙트를 태그 하나로 판정했다.** `MagicNightEye` 가 생명 감지 82개, `MagicRune` 이
  SpawnHazard 장판 31개, `MagicArmorSpell` 이 퍽 보조 이펙트에 붙었다. 어댑터는 태그와 이펙트
  구조를 함께 보고, 줄마다 원작자가 붙인 키워드와 대조해 쟀다(`MagicRune` 원작과 54건 일치, 새로 0)
- **공유 이펙트 누출을 막는다.** 이펙트를 쓰는 모든 아이템이 같은 줄을 통과해야 쓴다. 마법부여·
  스크롤이 쓰는 이펙트는 건드리지 않는다
- **조건 걸린 이펙트(퍽 보너스)에는 붙이지 않는다**
- **스캔이 오염되지 않는다.** 스캐너가 붙인 키워드를 빼고 기록하므로 사서가 자기 출력으로 다시
  분류하지 않는다. M6 이 덤프에 `keywordPatchApplied` 도장을 찍어 경고만 하던 것을 대신한다
- **다시 돌면 결과에 맞춘다** — 지난번에 붙였는데 이번에 필요 없는 것은 거둔다
- 기본값은 켜짐이다(`config.json` 의 `perkAdapters.enabled` 로 끈다). 위 장치와 측정이 그 근거다

옛 덤프에 찍힌 `keywordPatchApplied` 는 `librarian-test` 가 여전히 읽고 경고한다.

## 7. 아직 없는 것

- **텍스트 룰 · LLM 폴백 (M7)** — 태그 0개가 (a) 14.9% / (b) 6.7% (3,155 주문 덤프, 2026-10-10). Stoneflesh 와 Ironflesh 는
  MGEF 구조가 완전히 같아 `earth` 와 `metal` 을 구조로는 가릴 수 없다
- **손님 어댑터 (M5 트리)** — 트리는 카탈로그의 원소를 받는다(4절). 퍽 모드 손님은 6절
- 룰은 스캔마다 다시 읽는다. 스캔이 드물어 문제가 없지만 캐시할 여지는 있다
