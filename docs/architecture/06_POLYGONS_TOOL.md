# 06. Polygons tool

> **Статус: ✅ заповнено** (2026-06-01, Phase 2). Індекс: [README.md](README.md).
> Джерело: `editor/polygons.js` (повністю, 1088 р.), `polygons.py`, `baking._bake_polygons_into_labels`,
> `routes/api_polygons.py`, `multiseed.js`, `labels.js`.

## Призначення
Polygons — ручна доразмітка: домалювати ядра/везикули полігонами там, де модель помилилась.
SoT — `pg.shapes` (браузер) → `polygons/<stem>.json` (LabelMe envelope). Полігони — окремий шар
над raw-масками; при bake матеріалізуються у reserved-id (→ `09`). Найбільший фронт-модуль;
тісно звʼязаний з cleanup (covered) і groups (polygon_indices).

---

## 1. Інструменти (`pg.tool`)
- **`null`** = дефолт «навігація + редагування»: клік по полігону/вершині/ребру редагує, клік по
  пустоті — нічого (lasso-select вершин). Edit більше НЕ окрема кнопка (v1.16.2 UX).
- **`"draw"`**: малювання draft; клік по пустоті додає точку; **edit-in-draw** — клік по вершині
  (не mid-draft) захоплює її для drag.
- **`"pick"`**: клік по інстансу → seed-from-mask його контур у полігон (клік по існуючому shape →
  auto-switch у `null`+select).
- **`"break"`** (B, `editor/repair.js`): розрив контуру → видалення ділянки → домальовування →
  з'єднання/замикання. Окремий сеанс ремонту, відкриті лінії не потрапляють у `pg.shapes` → [`16`](16_MANUAL_MODE.md)§2.
- **`"pick"` + тінь** (2026-11-17, окремий tool `ghost` прибрано; G = alias до Pick): у Pick порядок — (1) полігон-тінь
  сусіднього фото → копія в `pg.shapes` (той самий клас; невідомий → перший; дубль → toast, Pick лишається), (2) власний
  полігон → Edit+select (QA-2c), (3) instance маски → seed; у `manual` без тіні — підказка увімкнути тінь. Див. §11.
- **Toggle:** повторний клік по активному tool / хоткей / Esc → `null`. open→null; `KeyE`→null.

## 2. Диспетч подій (важливо — спільний SVG для polygons І groups)
`_onSvgMouseDown/Move/Up` (events.js біндить на `#polygonSvg`) спершу **делегують** у
`_onGroupsSvgMouseDown/...` якщо `activeTab==="groups"` (polygons.js:75/211/303). Тобто SVG один,
а логіка розгалужується по активному табу.

## 3. Draw flow
- Draft: `pg.draft={points:[]}`; клік додає точку; **Shift+рух** = freehand (точка кожні `FREEHAND_MIN_DIST=15`px).
- **Закриття:** Space (keys.js, ≥3 точки) / Enter / dblclick mid-draft (`_polyCloseDraft` → push у `pg.shapes` з `activeLabel`).
- **Cancel** (Esc): `_polyCancelDraft` — draft окремий до замикання → **НЕ пушить undo** (інакше фантом, → `10`).
- Draft рендериться у **кольорі активного лейбла** (`_polyRedrawDraft`, було завжди синє).

## 4. Edit (tool=null) — взаємодія
| Жест | Дія | Метод |
|---|---|---|
| клік по вершині | select + почати drag | `_polyHitVertex` → `draggingVertex` |
| Shift+вершина | toggle у multi-select | `_polyToggleVertexSelected` |
| Alt+вершина | видалити вершину (<3→видалити shape) | `_polyDeleteVertex` |
| клік по тілу | select shape | `_polyHitShape` |
| **drag по тілу** | пересунути ВЕСЬ полігон (поріг 3 CSS-px — клік/тремтіння лише обирає) | `draggingGroup` з усіма вершинами shape + `minMove` (2026-11-10) |
| клік по вершині у multi-select | group-drag усіх вибраних | `_polyStartGroupDrag` |
| drag **всередині рамки виділення** або полігона з вибраними вершинами (≥1 вибрана, без Shift/Alt) | group-drag усіх вибраних (полігон деформується); клік без руху = старий клік (select shape / зняти виділення) | `_polyInSelectionArea` → `_polyStartGroupDrag` (+`clickShape`), mouseup (2026-11-10) |
| стрілки ←↑→↓ (Shift ×10) при вибраних вершинах або обраному полігоні | зсув вибраних вершин, а без них — усього обраного полігона, на 1/10 image-px; серія натискань <700 мс = 1 undo | `_polyNudgeSelected` (keys.js) |
| клік по пустоті | lasso-select вершин (replace/add(Shift)/sub(Alt)) | `pg.lasso` → `_polyApplyLasso` |
| **dblclick по ребру** | вставити вершину | `_polyOnDblClick`→`_polyHitEdge` (адаптивний поріг) |
| Align (≥3 верш.) | підтягнути проміжні на пряму між 1-ю і останньою | `_polyAlignToLine` |

Рамка виділення: `_polySelectionBBox` (bbox вибраних + `VERTEX_CLICK_PX`), малюється пунктиром у vertices-шарі при ≥2
вибраних (`.polygon-selection-box`, `pointer-events:none`); над зоною — курсор `move` (скидається в `_setPolyTool`/`switchTab`).

### dblclick — ручна детекція (Bug G, polygons.js:90-104)
Native `dblclick` НЕ долітає: кожен `_polyRedrawShapes` робить `innerHTML=""` → DOM-ціль 1-го кліку
зникає. Тому в `_onSvgMouseDown` — власна детекція (2 кліки <`DBL_CLICK_MS=350`ms + близькість
`VERTEX_CLICK_PX`). `_onSvgDblClick` лишений лише як запасний (порожній фон). Guard `_dblHandledT`
проти подвійного спрацювання manual+native.

### Drag undo — на ПОЧАТКУ жесту
`draggingVertex/Group.pushed` — push на ПЕРШОМУ mousemove (стан ДО зсуву), не mouseup (off-by-one
fix). Клік без руху → нема push (нема фантома). → `10` §3.

## 5. Pick → derived rejection (КЛЮЧ — звʼязок з cleanup)
`_polyPickSeed` (polygons.js:739): hit-test `cu.labelsInt32` (raw_iid) → `seed-from-mask` контур →
push у `pg.shapes`. **НЕ пише в `rejectedSet`!** Instance під полігоном стає **covered** (derived,
`_polyCoveredInstances` >50%) → автоматично червоний + невибірний. Видалив полігон → `_polyMarkDirty`
→ `coveredCache=null` → instance повертається сам. (Bug A/B fix — раніше explicit reject застрягав.)

## 6. Видалення shape → ремап груп (СКЛАДЕНА undo-дія)
`_polyDeleteSelectedShape`/`_polyDeleteSelectedVertices` (shape<3 точок) → `splice` →
`_polyRemapGroupsAfterShapeDelete(removedIdxs)` (polygons.js:584): для кожної групи фільтрує точне
співпадіння + зрушує `polygon_indices > removed` на −1 (Bug 5). Before-snap груп кладеться у ТОЙ
САМИЙ undo-запис через `_historyAttachSnap("groups")` → один Ctrl+Z відкочує shape+ремап (→ `10` §4).
Mark groups dirty + `_groupsScheduleAutosave`.

## 7. covered-кеш інвалідація
`_polyMarkDirty` (polygons.js:802) ЗАВЖДИ `cu.coveredCache=null` (полігони змінились). `_polyRedraw`
кінчається `_drawBaseIfCoveredChanged()` → база перемальовується, якщо covered-набір змінився
(covered instance зникає/повертається ОДРАЗУ). → `05` §3, `02` §3.

## 8. Front↔back контракт
| Дія | Ендпоінт | Ефект |
|---|---|---|
| open | GET `/api/polygons/<stem>` | ← shapes + envelope (`_loadPolygons`) |
| autosave / Save | POST `/api/polygons/<stem>` (5с debounce) | пише `polygons.json`; **JSON only, НЕ пече** (Day 7) |
| Save + bake | POST `/api/polygons-export/<stem>` | `bake_with_resync` (server) |
| Pick / Seed | POST `/api/polygons/<stem>/seed-from-mask` | контур instance(s) → shapes (без write) |
| Multi-seed | POST `.../multi-seed` | bulk seed cross-model (`multiseed.js`) |

> ⚠ `_polySave`/`_polyAutosave` — JSON-only (lazy-bake). Bake — лише Save all/Finalize. (як cleanup, → `05`§4.)

## 9. Рендер (SVG-шари)
`_polyRedrawShapes` (#polygonShapesLayer, fill+stroke per label color, select/hover alpha) ·
`_polyRedrawVertices` (#polygonVerticesLayer, кружки, selected=білий/hover=блакитний) ·
`_polyRedrawDraft` (#polygonDraftLayer, label-колір) · `_polyDrawLasso` (#polygonLasso) ·
`_polyRedrawMarkersOnly` (#polygonMarkersLayer — cleanup-маркери, видимі з обох табів, ghost поза cleanup).
`_polyShapeIsRejected` завжди `false` (manual polygons зберігаються навіть над rejected-зонами).

## 10. Lifecycle + посилання
- shape add/close → push pg.shapes; delete → remap groups (compound); edit-drag → push on first move.
- Reserved-id при bake + Layer 2 → [`09`](09_BAKING_AND_RESERVED_IDS.md). polygon_index нестабільність → [`01`](01_DATA_MODEL_AND_ID_SPACES.md)§3.3.
- Pick→covered споживачі → [`05`](05_CLEANUP_TOOL.md). polygon_indices у групах → [`07`](07_GROUPS_TOOL.md). Undo → [`10`](10_UNDO_HISTORY.md).

## 11. Тінь сусідніх фото — onion skin (`editor/ghost.js`, 2026-11-13)
- Перемикачі `#polyGhostPrev` / `#polyGhostNext` («👻◀ Попереднє» / «Наступне ▶👻»): полігони сусіднього фото
  за `state.catalog` (без виключених; НЕ фільтр сайдбара) — GET `/api/polygons/<сусід>`. Стан `pg.ghost =
  {showPrev, showNext, prev, next, hover}`; перемикачі в `localStorage["mask_picker_ghost"]` → лишаються
  увімкненими при переході до іншого фото (`_ghostOnOpen` з `open()`, async після того, як відомі W/H).
- Шар `#polygonGhostLayer` (під `#polygonShapesLayer`, `pointer-events:none`): попереднє — рожевий `#ff6b9d`,
  наступне — зелений `#5ee08a`, пунктир; підсвітка під курсором лише в tool `ghost`. Схований у Cleanup/Groups і
  при hold-O. Тінь НЕ входить у `pg.shapes` → не зберігається/не запікається.
- Інший розмір сусіднього фото → координати масштабуються (`imageWidth/Height` з його polygons.json).
- Hit-test: серед перекритих тіней береться менша за площею (дрібна везикула поверх великої клітини).
- Обмеження: тінь будується лише з полігонів сусіда; маска моделі сусіда (растр) у тінь не потрапляє.

## 12. Чіткість при зумі (2026-11-13)
- Зум = CSS `transform: scale()` контейнера `.cleanup__zoom` (canvas + SVG). Було `will-change: transform`
  постійно → браузер растеризував шар один раз і розтягував → SVG-полігони пікселі/розмиті. Тепер клас
  `.is-zooming` (і `will-change`) лише під час зуму/пану, знімається через 150 мс (`zoompan._applyZoomTransform`).
- `vector-effect: non-scaling-stroke` компенсує лише viewBox, не CSS-scale → лінії товщали. Усі stroke-width
  редакторного SVG = `calc(Npx * var(--zinv, 1))`, `--zinv = 1/scale` ставиться на `#polygonSvg` при зумі
  (style.css, polygons/repair/ghost/groups.js). Нові SVG-елементи редактора — так само.
- Радіус точок: `_polyVertexR(cssPx=4.5) = cssPx * _pxPerCss()` — сталий на екрані (було `max(3, 7/scale)` →
  при ~15× точка 217 px на екрані; тепер 9 px).


## 13. Перехід між фото і камера (2026-11-25, гілка `nav-speed`)
Код: `editor/index.js` (`gotoPhoto`, `_navRun`, `open(…, {view})`, `_sizeCanvases`), `zoompan.js` (`_follow*`), `keys.js`.
- **Клавіші:** Q / W (ліва рука), PageUp / PageDown, ◀ / ▶ у шапці. F — камера за курсором.
- **Стрибок на кілька фото:** натискання накопичуються в `_navTarget`; лічильник `N / M` одразу показує ціль.
  `_navRun` — один цикл: `catalog.goto(target)` (flush + close поточного) → `open(model, {tab, view})`. Якщо під
  час завантаження прийшло нове натискання на інше фото, `_openSeq++` перериває `open` (після кожного `await`
  перевірка `stale()` → `return false`), і цикл іде одразу до нової цілі. Перерване `open` нічого не зберігає:
  dirty-прапори скинуто на старті `open`, autosave-таймери не запущені.
- **Без «затемнення»:** під час `_navRun` `close()` не ховає модалку (`_navKeepModal`); `open` очищує SVG-шари й
  marks-canvas, а нове фото малює одразу після завантаження зображення (`_drawBase` до маски/полігонів/груп).
  `_sizeCanvases` НЕ перевизначає width базового canvas, якщо розмір той самий (присвоєння width очищує canvas).
- **Зум/камера:** `open(…, {view: {scale, panX, panY}})` замість скидання на 100% (лише при ◀/▶; звичайне відкриття — як було).
- **🎥 Камера** (`mp.cameraMode` у localStorage, `zoompan._camVelocity`): `edge` (F) — як у Dota: курсор у смузі
  біля краю вікна (7% меншої сторони, 30–70 px) → pan до 1100 px/с, лінійно сильніше ближче до краю; `follow` —
  🌀 пасхалка Alt+Shift+F (перша версія «камери за курсором», мейнтейнер попросив сховати; у HOTKEYS/довідці
  НЕ згадується): швидкість `2.2 × (відстань від центру − мертва зона 12%)`. Обидва — лише при scale > 1, не під
  час pan; межа — точка в центрі вікна лишається в межах контейнера зображення.
- **Shift+Q / Shift+W — фон сусіднього кадру** (`zoompan._bgPeekStep`, `state.bgPeek {offset, stem, img}`):
  `_drawBase` малює фото кадру `idx±k` (filtered-список) замість свого; полігони/вибір/інструмент — свої. Кеш 12
  зображень; бейдж `#editorBgPeek`; Esc (першим) або offset 0 — назад; скидається в `open()`.
- Перевірено Playwright 22/22: зум і полігон зберігаються при W, W×3 → +3, W+Q миттєво → лишається повністю
  відкритим, модалка не ховається, фото на полотні через 120 мс, F рухає/зупиняє/межі, вікно класів після імпорту.
- **Tab — схована нижня панель** (2026-12-10, `zoompan._toggleCompact` / `_keepImageOnResize`, `mp.editorCompact`):
  клас `editor--compact` ховає все в `.modal__content--cleanup`, крім шапки й wrap. Фото не стрибає: до/після зміни
  розміру wrap перераховуються scale/pan (fit = contain: `f = min(w/W, h/H)`, центроване), щоб кожен піксель фото
  лишився на місці екрана (Playwright: зсув < 1 px). Вкладки перемикає **Shift+Tab** (раніше Tab).
- **O під час гортання кадрів** (2026-12-10): `_oHeld` (фізично затиснута) + `_holdOrigApply()` після кожного
  `open()` → новий кадр теж без розмітки; keyup O завжди знімає `hold-orig`; `#polygonScrubLayer` теж ховається;
  blur вікна з затиснутою O → як keyup. Раніше `open()` скидав `bgPreviewPrev`, і після переходу розмітка
  з'являлась, а після відпускання O могла лишитись схованою.
