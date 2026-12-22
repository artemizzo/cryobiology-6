// Інструкція зі встановлення Mask Picker (docx) за СТЗВО-ХПІ-3.01:2026. Запуск: npm i docx && node docs/team_guide/build_docx.js
const fs = require("fs");
const path = require("path");
const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, AlignmentType, WidthType,
  BorderStyle, Header, PageNumber, VerticalAlign } = require("docx");
const DIR = __dirname, FONT = "Times New Roman", PT14 = 28, PT12 = 24, LINE15 = 360, INDENT = 709;
const mm = (v) => Math.round(v * 56.6929);
const run = (t, o = {}) => new TextRun({ text: t, font: FONT, size: o.size || PT14, bold: o.bold });
const sp = { line: LINE15, before: 0, after: 0 };
const P = (t, o = {}) => new Paragraph({ children: [run(t, o)], alignment: o.align || AlignmentType.JUSTIFIED,
  indent: o.noIndent ? undefined : { firstLine: INDENT }, spacing: sp, keepNext: o.keepNext, keepLines: o.keepLines });
const blank = () => new Paragraph({ children: [run("")], spacing: sp });
const H1 = (t) => [blank(), P(t, { bold: true, align: AlignmentType.CENTER, noIndent: true, keepNext: true, keepLines: true }), blank()];
const H2 = (t) => [blank(), P(t, { bold: true, align: AlignmentType.LEFT, keepNext: true, keepLines: true })];
// Перелік із закінчених фраз (п. 6.2.9): номер без дужки й крапки, з великої літери.
const steps = (arr) => arr.map((t, i) => P(`${i + 1} ${t}`));
// Перелік зі знаком тире (пп. 6.2.6–6.2.7).
const dash = (arr) => arr.map((t, i) => P(`– ${t}${i === arr.length - 1 ? "." : ";"}`));

const TW = mm(170) - 10, COLS = [Math.round(TW * 0.45), TW - Math.round(TW * 0.45)];
const line = { style: BorderStyle.SINGLE, size: 6, color: "000000" };
const borders = { top: line, bottom: line, left: line, right: line };
const cell = (t, i, center) => new TableCell({ width: { size: COLS[i], type: WidthType.DXA }, borders,
  verticalAlign: VerticalAlign.CENTER, margins: { top: 40, bottom: 40, left: 100, right: 100 },
  children: [new Paragraph({ children: [run(t, { size: PT12 })], spacing: { line: 240, before: 0, after: 0 },
    alignment: center ? AlignmentType.CENTER : AlignmentType.LEFT })] });
const trouble = [
  ["Повідомлення «Virtualization support not detected»", "Увімкнути віртуалізацію в BIOS (розділ 2)"],
  ["Повідомлення «WSL not installed» або «Virtual Machine Platform»", "Виконати команду «wsl --install» у PowerShell від імені адміністратора, перезавантажити комп’ютер"],
  ["Повідомлення «WSL needs updating»", "Виконати команду «wsl --update», перезавантажити комп’ютер"],
  ["Docker Desktop тривалий час перебуває у стані «Starting»", "Перезавантажити комп’ютер"],
  ["Браузер повідомляє, що не вдається отримати доступ до сайту", "Зачекати 1 хв і оновити сторінку (клавіша F5) або повторно запустити ярлик"],
  ["Повідомлення «no space left on device»", "Звільнити на диску C не менше 15 ГБ"],
  ["Команда «git pull» повідомляє про «conflict» або «local changes»", "Не виконувати інших дій, звернутися до відповідального за проєкт"],
  ["Ярлик не працює після перенесення папки застосунку", "Повторно запустити файл «create_shortcuts.bat»"],
];
const table = new Table({ width: { size: TW, type: WidthType.DXA }, columnWidths: COLS, rows: [
  new TableRow({ tableHeader: true, height: { value: mm(8), rule: "atLeast" }, children: [cell("Ознака", 0, true), cell("Спосіб усунення", 1, true)] }),
  ...trouble.map((r) => new TableRow({ cantSplit: true, height: { value: mm(8), rule: "atLeast" }, children: [cell(r[0], 0), cell(r[1], 1)] })),
] });

const body = [
  P("ІНСТРУКЦІЯ ЗІ ВСТАНОВЛЕННЯ ЗАСТОСУНКУ MASK PICKER", { bold: true, align: AlignmentType.CENTER, noIndent: true, keepNext: true }),
  blank(),
  P("Інструкція призначена для анотаторів, які встановлюють застосунок Mask Picker для розмітки мікроскопічних зображень клітин. Застосунок розміщено в репозиторії https://github.com/artemizzo/cryobiology-6."),

  ...H1("1 ВИМОГИ ДО КОМП’ЮТЕРА"),
  P("Для встановлення та роботи застосунку комп’ютер повинен відповідати таким вимогам:", { keepNext: true }),
  ...dash([
    "операційна система Windows 10 або Windows 11, 64-розрядна, процесор архітектури x64",
    "обсяг оперативної пам’яті не менше 8 ГБ",
    "не менше 15 ГБ вільного місця на диску C",
    "увімкнена апаратна віртуалізація процесора",
    "підключення до мережі Інтернет (під час встановлення завантажується близько 2–3 ГБ даних)",
  ]),
  P("Встановлення виконують один раз, воно триває 40–60 хв. Застосунок працює в середовищі Docker, тому окремо встановлювати мову Python і бібліотеки не потрібно. Для завантаження та оновлення застосунку використовують систему керування версіями Git."),

  ...H1("2 ПЕРЕВІРКА КОМП’ЮТЕРА"),
  ...steps([
    "У меню «Пуск» вибрати «Параметри», далі «Система» і «Про систему». Переконатися, що обсяг встановленої оперативної пам’яті становить не менше 8 ГБ, а тип системи – «64-розрядна операційна система, процесор x64».",
    "Відкрити «Диспетчер завдань» (комбінація клавіш Ctrl + Shift + Esc), перейти на вкладку «Продуктивність», вибрати «ЦП» і перевірити значення параметра «Віртуалізація». Значення «Увімкнено» означає, що комп’ютер готовий до встановлення.",
    "Якщо віртуалізацію вимкнено, її вмикають у налаштуваннях BIOS (UEFI). У Windows 11 для цього в меню «Параметри» вибирають «Система», «Відновлення», навпроти пункту «Розширений запуск» натискають «Перезавантажити зараз», далі вибирають «Усунення несправностей», «Додаткові параметри», «Настройки вбудованого ПЗ UEFI» і «Перезавантажити». У BIOS знаходять параметр «Intel Virtualization Technology» (для процесорів Intel) або «SVM Mode» (для процесорів AMD), встановлюють значення «Enabled», зберігають зміни і виходять (зазвичай клавіша F10). Інші параметри BIOS змінювати не можна.",
  ]),

  ...H1("3 ВСТАНОВЛЕННЯ WSL І DOCKER DESKTOP"),
  ...steps([
    "Запустити Windows PowerShell від імені адміністратора: у меню «Пуск» ввести «PowerShell», натиснути правою кнопкою миші на «Windows PowerShell» і вибрати «Запуск від імені адміністратора».",
    "Виконати команду «wsl --install», яка встановлює підсистему Windows для Linux (WSL), після завершення перезавантажити комп’ютер. Якщо після перезавантаження відкриється вікно Ubuntu із запитом імені користувача, його можна закрити.",
    "Завантажити інсталятор Docker Desktop з офіційного сайту https://www.docker.com/products/docker-desktop/, варіант «Download for Windows – AMD64».",
    "Запустити файл «Docker Desktop Installer.exe» і дозволити внесення змін. У вікні «Configuration» залишити позначку «Use WSL 2 instead of Hyper-V (recommended)». Якщо інсталятор пропонує вибір типу встановлення, вибрати «All-users installation». Після завершення натиснути «Close and restart», щоб перезавантажити комп’ютер.",
    "Після перезавантаження у вікні Docker Desktop прийняти угоду користувача («Accept»), пропустити реєстрацію («Skip») і дочекатися повідомлення «Engine running» у лівому нижньому куті вікна. Для навчального та особистого використання Docker Desktop безкоштовний.",
  ]),
  P("Рекомендовано в налаштуваннях Docker Desktop («Settings», «General») увімкнути параметр «Start Docker Desktop when you sign in to your computer» – тоді застосунок запускатиметься швидше."),

  ...H1("4 ВСТАНОВЛЕННЯ GIT"),
  ...steps([
    "Завантажити інсталятор Git for Windows з офіційного сайту https://git-scm.com/download/win.",
    "Запустити інсталятор, пройти всі кроки з параметрами за замовчуванням (кнопка «Next»), натиснути «Install», а після завершення – «Finish».",
  ]),

  ...H1("5 ЗАВАНТАЖЕННЯ ЗАСТОСУНКУ"),
  ...steps([
    "Відкрити Windows PowerShell: у меню «Пуск» ввести «PowerShell» і натиснути Enter.",
    "Перейти до папки «Документи» командою «cd $HOME\\Documents».",
    "Завантажити застосунок командою «git clone https://github.com/artemizzo/cryobiology-6.git». Після виконання команди в папці «Документи» з’явиться папка «cryobiology-6».",
  ]),
  P("Повідомлення «NativeCommandError», яке PowerShell інколи виводить червоним кольором після команди «git clone», не є помилкою, якщо папка «cryobiology-6» містить файли."),

  ...H1("6 СТВОРЕННЯ ЯРЛИКА ТА ПЕРШИЙ ЗАПУСК"),
  ...steps([
    "У папці «cryobiology-6» запустити файл «create_shortcuts.bat». На робочому столі буде створено ярлик «Mask Picker».",
    "Запустити застосунок ярликом «Mask Picker». Ярлик самостійно запускає Docker Desktop, збирає та запускає застосунок і відкриває його в браузері за адресою http://localhost:5000. Перший запуск триває 10–20 хв, оскільки завантажуються необхідні компоненти, наступні – кілька секунд.",
    "У разі помилки відкривається вікно з текстом журналу запуску. Цей текст, а також файл «_logs\\launcher.log» з папки застосунку слід передати відповідальному за проєкт для аналізу.",
  ]),

  ...H1("7 РОБОТА ІЗ ЗАСТОСУНКОМ"),
  ...steps([
    "Перед початком роботи ввести ім’я анотатора в поле «Хто розмічає» у верхній частині сторінки.",
    "Додати зображення кнопкою «Імпорт» (ZIP-архів або окремі файли формату JPG чи PNG). Після імпорту вибрати набір класів об’єктів для цих зображень.",
    "Вибрати зображення у списку та відкрити редактор ручної розмітки. Перелік гарячих клавіш відкривається кнопкою «?».",
    "Після завершення роботи натиснути «Зберегти все». Щоб вимкнути застосунок, закрити Docker Desktop: у контекстному меню значка Docker в області сповіщень вибрати «Quit Docker Desktop».",
  ]),
  P("Результати розмітки зберігаються в папці «Документи\\cryobiology-6\\data». Цю папку не можна видаляти. У разі перенесення папки «cryobiology-6» ярлик необхідно створити повторно файлом «create_shortcuts.bat»."),

  ...H1("8 ПЕРЕДАВАННЯ РОЗМІТКИ"),
  ...steps([
    "Натиснути «Експорт» і позначити потрібні зображення. Якщо в отримувача цих зображень немає, встановити позначку «Додати фото».",
    "Натиснути «Експортувати». ZIP-архів буде збережено в папці «Завантаження».",
    "Передати архів отримувачу будь-яким способом (месенджер, хмарне сховище, електронна пошта). Отримувач додає архів кнопкою «Імпорт».",
  ]),
  P("Одну серію кадрів доцільно розмічати одному анотатору, оскільки номери треків, створені на різних комп’ютерах, не об’єднуються."),

  ...H1("9 ОНОВЛЕННЯ ЗАСТОСУНКУ"),
  ...steps([
    "Відкрити Windows PowerShell і по черзі виконати команди «cd $HOME\\Documents\\cryobiology-6» та «git pull».",
    "Запустити застосунок ярликом «Mask Picker», після чого нову версію буде зібрано автоматично (1–3 хв). Дані в папці «data» під час оновлення не змінюються.",
  ]),

  ...H1("10 УСУНЕННЯ ТИПОВИХ НЕСПРАВНОСТЕЙ"),
  P("Типові несправності, що виникають під час встановлення та запуску застосунку, і способи їх усунення наведено в таблиці 1."),
  blank(),
  P("Таблиця 1 – Типові несправності та способи їх усунення", { align: AlignmentType.LEFT, keepNext: true }),
  table,
];

const doc = new Document({
  title: "Інструкція зі встановлення застосунку Mask Picker",
  styles: { default: { document: { run: { font: FONT, size: PT14 }, paragraph: { spacing: sp } } } },
  sections: [{
    properties: { page: { size: { width: 11906, height: 16838 },
      margin: { top: mm(20), bottom: mm(20), left: mm(25), right: mm(15), header: mm(10) } } },
    headers: { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT,
      children: [new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: PT14 })] })] }) },
    children: body,
  }],
});
Packer.toBuffer(doc).then((b) => { fs.writeFileSync(path.join(DIR, "..", "Mask_Picker_Instrukciya.docx"), b); console.log("ok"); });
