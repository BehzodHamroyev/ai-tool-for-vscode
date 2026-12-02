# HB AI — o‘rnatish, yangilash va foydalanish qo‘llanmasi

HB AI — VS Code ichidagi AI coding agent (Claude asosida). Bu sahifada kengaytmani qanday yuklab olish, o‘rnatish, yangilash, kerakli versiyaga qaytish va o‘chirish haqida hammasi bor.

**Mundarija**
1. [Qayerdan yuklab olaman?](#1-qayerdan-yuklab-olaman)
2. [Qaysi faylni tanlayman?](#2-qaysi-faylni-tanlayman)
3. [O‘rnatish](#3-ornatish)
4. [Birinchi ishga tushirish](#4-birinchi-ishga-tushirish)
5. [Yangilash va boshqa versiyani o‘rnatish](#5-yangilash-va-boshqa-versiyani-ornatish)
6. [Versiyalar ro‘yxati](#6-versiyalar-royxati)
7. [O‘chirish (Uninstall)](#7-ochirish-uninstall)
8. [Ruxsatlar va qoidalar](#8-ruxsatlar-va-qoidalar)
9. [Asosiy imkoniyatlar](#9-asosiy-imkoniyatlar)
10. [Maxfiylik va xavfsizlik](#10-maxfiylik-va-xavfsizlik)
11. [Muammolar va yechimlar](#11-muammolar-va-yechimlar)

---

## 1. Qayerdan yuklab olaman?

| Manba | Havola | Afzalligi |
|---|---|---|
| **GitHub Releases** (asosiy) | **[Eng so‘nggi versiya →](https://github.com/BehzodHamroyev/ai-tool-for-vscode/releases/latest)** · [Barcha versiyalar](https://github.com/BehzodHamroyev/ai-tool-for-vscode/releases) | Har bir versiya, o‘zgarishlar ro‘yxati va SHA256 nazorat summasi |
| VS Code Marketplace *(e’lon qilingan bo‘lsa)* | Extensions panelida `HB AI` deb qidiring | VS Code o‘zi avtomatik yangilaydi |
| Open VSX *(Cursor, Windsurf, VSCodium)* | [open-vsx.org](https://open-vsx.org) da `HB AI` | Marketplace’siz muharrirlar uchun |

> Kengaytmaning o‘zi ham yangi versiya chiqqanini aytadi va bir tugma bilan o‘rnatadi (5-bo‘lim).

## 2. Qaysi faylni tanlayman?

Release sahifasidagi **Assets** bo‘limidan **o‘z tizimingizga mos bitta** `.vsix` faylni yuklang:

| Tizim | Yuklanadigan fayl |
|---|---|
| **Windows** 10/11 (64-bit) | `hb-ai-win32-x64-<versiya>.vsix` |
| **macOS — Apple Silicon** (M1, M2, M3, M4) | `hb-ai-darwin-arm64-<versiya>.vsix` |
| **macOS — Intel** | `hb-ai-darwin-x64-<versiya>.vsix` |
| **Linux** (64-bit) | `hb-ai-linux-x64-<versiya>.vsix` |

**Mac turini qanday bilaman?** Apple menyusi () → **Ushbu Mac haqida** → *Chip* qatorida **Apple M…** bo‘lsa `darwin-arm64`, *Processor* qatorida **Intel** bo‘lsa `darwin-x64`.

> Fayl ~180 MB — ichida agentning native dasturi bor, bu normal holat.

## 3. O‘rnatish

**A usul — VS Code ichidan (oson):**
1. VS Code’ni oching.
2. `Ctrl+Shift+P` (Mac: `Cmd+Shift+P`) → **Extensions: Install from VSIX…** ni tanlang.
3. Yuklangan `.vsix` faylni tanlang → **Install**.
4. So‘ralsa **Reload** bosing.

**B usul — Extensions panelidan:** Extensions paneli (`Ctrl+Shift+X`) → yuqoridagi `⋯` → **Install from VSIX…**

**C usul — terminal:**
```bash
code --install-extension hb-ai-win32-x64-0.3.3.vsix
```

O‘rnatilgach chap paneldagi **✻ HB AI** ikonkasini bosing.

**Fayl butunligini tekshirish (ixtiyoriy):** Release’dagi `SHA256SUMS.txt` bilan solishtiring:
```bash
# Windows (PowerShell)
Get-FileHash .\hb-ai-win32-x64-0.3.3.vsix -Algorithm SHA256
# macOS / Linux
shasum -a 256 hb-ai-darwin-arm64-0.3.3.vsix
```

## 4. Birinchi ishga tushirish

Birinchi ochilganda HB AI sizdan 3 narsani so‘raydi:

1. **Anthropic API kalit** — [console.anthropic.com](https://console.anthropic.com) dan olinadi. Kalit faqat sizning kompyuteringizda (VS Code SecretStorage / OS kalit zanjiri) saqlanadi.
2. **Ruxsat profili:**
   | Profil | Nima bo‘ladi |
   |---|---|
   | Ehtiyotkor | Har bir tahrir va buyruq uchun so‘raydi |
   | **Muvozanatli** (tavsiya) | Loyiha ichidagi fayl tahrirlari avtomatik, terminal buyruqlari so‘raladi |
   | Erkin | Tahrir, buyruq, veb avtomatik (xavfli buyruqlar baribir so‘raladi) |
3. **Qo‘shimcha:** yangilanishlarni avtomatik tekshirish, ochiq fayl/belgilangan kodni xabarga qo‘shish.

Keyin istalgan vaqtda o‘zgartirish: `⋯` → **Boshlang‘ich sozlash** yoki chatda `/settings`.

## 5. Yangilash va boshqa versiyani o‘rnatish

| Nima qilmoqchisiz | Qanday |
|---|---|
| **Avtomatik xabar olish** | HB AI kuniga bir marta tekshiradi va *“HB AI x.y.z chiqdi”* deb xabar beradi → **O‘rnatish** |
| **Hozir tekshirish** | `⋯` → **Yangilanishni tekshirish**, yoki `/update`, yoki `Ctrl+Shift+P` → *HB AI: Yangilanishni tekshirish* |
| **Kerakli (eski yoki beta) versiyani o‘rnatish** | `⋯` → **Boshqa versiyani o‘rnatish…** (yoki `/versions`) → ro‘yxatdan tanlang |
| **O‘zgarishlarni o‘qish** | `⋯` → **Release’lar va o‘zgarishlar** |
| **Qo‘lda** | Release sahifasidan yangi `.vsix` ni yuklab, 3-bo‘limdagidek o‘rnating (eskisi almashadi) |

Kengaytma yangi versiyani **o‘zingizning platformangiz uchun** avtomatik tanlaydi, yuklab olgach **SHA256 bilan tekshiradi** va shundan keyingina o‘rnatadi.

Sozlamalar (`Ctrl+,` → `HB AI`):
- `hbAi.updates.checkOnStartup` — avtomatik tekshirish (yoq/o‘chir)
- `hbAi.updates.includePrerelease` — beta versiyalarni ham taklif qilish

> **Eslatma:** `.vsix` orqali o‘rnatilgan kengaytmalarni VS Code o‘zi avtomatik yangilamaydi — shuning uchun HB AI’ning o‘z yangilovchisi bor. Marketplace’dan o‘rnatgan bo‘lsangiz, VS Code’ning odatiy *Update* / *Install Another Version…* tugmalari ham ishlaydi.

## 6. Versiyalar ro‘yxati

To‘liq va doim yangi ro‘yxat: **[GitHub Releases](https://github.com/BehzodHamroyev/ai-tool-for-vscode/releases)** (har biri uchun Windows/macOS/Linux fayllari) va [CHANGELOG](extension/CHANGELOG.md).

| Versiya | Asosiy o‘zgarishlar | Yuklab olish |
|---|---|---|
| **0.3.3** | ⏰ Rejalashtirilgan vazifalar (masalan har kuni ertalab review), ortiqcha “xavfli” belgilash tuzatildi | [v0.3.3](https://github.com/BehzodHamroyev/ai-tool-for-vscode/releases/tag/v0.3.3) |
| 0.3.2 | “Hammasiga ruxsat” (bir bosishda), qo‘shimcha papkalar (worktree), parallel ruxsatlarda qotib qolish tuzatildi | [v0.3.2](https://github.com/BehzodHamroyev/ai-tool-for-vscode/releases/tag/v0.3.2) |
| 0.3.1 | Model, effort (fikrlash chuqurligi) va fast mode tanlash, fikrlash bloki, ruxsatni `Enter` bilan tasdiqlash | [v0.3.1](https://github.com/BehzodHamroyev/ai-tool-for-vscode/releases/tag/v0.3.1) |
| 0.3.0 | Ruxsat qoidalari va “Shu suhbatda” tugmalari, checkpoint/qaytarish, editor diff (✓/✕), rasm biriktirish, editor konteksti, yangilash va versiya tanlash, Uninstall, boshlang‘ich sozlash | [v0.3.0](https://github.com/BehzodHamroyev/ai-tool-for-vscode/releases/tag/v0.3.0) |
| 0.2.1 | Xavfsizlik tuzatishlari, tugmalar kontrasti | [v0.2.1](https://github.com/BehzodHamroyev/ai-tool-for-vscode/releases/tag/v0.2.1) |
| 0.2.0 | Claude Code uslubidagi interfeys, suhbatlar tarixi, model/rejim tanlash | — |
| 0.1.0 | Birinchi versiya | — |

## 7. O‘chirish (Uninstall)

**A usul — HB AI ichidan:** `⋯` → **Kengaytmani o‘chirish (Uninstall)…**
- **O‘chirish** — faqat kengaytma o‘chadi (suhbatlaringiz qoladi, qayta o‘rnatsangiz tiklanadi).
- **Ma’lumotlari bilan o‘chirish** — suhbatlar, checkpointlar, ruxsat qoidalari va API kalit ham o‘chadi.

**B usul — VS Code’ning odatiy usuli:** Extensions paneli (`Ctrl+Shift+X`) → **HB AI** → ⚙ → **Uninstall**.

**Faqat ma’lumotlarni tozalash** (kengaytma qoladi): `⋯` → **Ma’lumotlarni tozalash…**

## 8. Ruxsatlar va qoidalar

HB AI fayl yozishdan yoki buyruq bajarishdan oldin ruxsat so‘raydi. Ruxsat kartasidagi tugmalar:

| Tugma | Ma’nosi |
|---|---|
| **Ruxsat** | Faqat shu safar |
| **Shu suhbatda: `Bash(npm test:*)`** | Shu suhbat davomida shunga o‘xshash buyruqlar/fayllar qayta so‘ralmaydi |
| **Shu suhbatda barcha …** | Shu suhbat davomida butun tool (barcha tahrirlar yoki barcha buyruqlar) |
| **Qoida qilib saqlash…** | Qoidani tahrirlab, **shu loyiha** yoki **barcha loyihalar** uchun doimiy saqlash |
| **Rad etish** | Taqiqlash |

**Tez-tez so‘ramasligi uchun:**
- **⚡ Shu suhbatda hammasiga ruxsat** — kartadagi tugma: bir bosishda shu suhbat oxirigacha so‘ramaydi.
- **Hammasiga ruxsat rejimi** — composer’dagi rejim chipi yoki `Shift+Tab`: barcha suhbatlarda so‘ramaydi.
- **📁 Papkani qo‘shish** — loyihadan tashqaridagi papka (masalan git worktree) uchun: qo‘shgach u loyiha ichidagidek ishlaydi.
- Bularning hammasida ham xavfli buyruqlar, *taqiq/so‘rash* qoidalari va loyihadan tashqariga **yozish** so‘raladi.

Klaviatura:
- **`Enter`** — tanlangan tugmani tasdiqlash (sukut bo‘yicha **Ruxsat** tanlangan bo‘ladi)
- **`↑` / `↓`** (yoki `←` / `→`) — boshqa variantni tanlash
- **`1`, `2`, `3`…** — tugmani raqami bilan darhol tanlash
- **`Esc`** — rad etish

> **Xavfli buyruqlar** (`rm -rf`, `git push --force`, `format`, registry va h.k.) va **loyihadan tashqaridagi** fayllar har doim so‘raladi — hech bir qoida ularni ochmaydi.

**Ruxsatlar paneli** (🛡 tugmasi yoki `/permissions`):
- **Avtomatik ruxsat:** fayl tahrirlari, terminal buyruqlari, veb, MCP — yoqish/o‘chirish.
- **Qoidalar:** 3 daraja — *shu suhbat*, *shu loyiha* (faqat sizning kompyuteringizda, repoga tushmaydi), *barcha loyihalar*. Qo‘shish va o‘chirish shu yerda.

**Qoida yozish:**

| Qoida | Ma’nosi |
|---|---|
| `Bash` | Barcha terminal buyruqlari |
| `Bash(npm test)` | Aynan shu buyruq |
| `Bash(npm run test:*)` | `npm run test` bilan boshlanadigan buyruqlar |
| `Bash(git * --dry-run)` | `*` — istalgan matn |
| `Edit` | Barcha fayl tahrirlari (Edit, Write, MultiEdit) |
| `Edit(src/**)` | `src` ichidagi istalgan fayl |
| `Read(.env)` | Loyiha ildizidagi `.env` |
| `Read(//etc/hosts)` | Absolyut yo‘l (`//` bilan) · `~/` — uy papkasi |
| `WebFetch(domain:github.com)` | Shu domen va uning subdomenlari |
| `mcp__server__*` | MCP serverining barcha tool’lari |

Ustuvorlik: **taqiq (deny) > so‘rash (ask) > ruxsat (allow)**. `npm test && rm x` kabi buyruqlarda **har bir qism** ruxsatli bo‘lishi kerak.

Barcha loyihalar uchun qoidalarni `settings.json` da ham yozish mumkin:
```json
"hbAi.permissions.allow": ["Bash(npm test:*)", "Bash(git status)", "Edit(src/**)"],
"hbAi.permissions.ask":   ["Bash(git push:*)"],
"hbAi.permissions.deny":  ["Read(.env)", "Edit(.env)"]
```

## 9. Asosiy imkoniyatlar

| Imkoniyat | Qanday ishlatiladi |
|---|---|
| **Checkpoint / qaytarish** | Har bir xabaringizda `↶` tugmasi → *Fayllar va suhbat* / *Faqat suhbat* / *Faqat fayllar*. HB AI tahrirlagan fayllar shu xabardan oldingi holatga qaytadi. (Terminal buyruqlari bilan qilingan o‘zgarishlar kuzatilmaydi.) |
| **Diffni editor’da ko‘rish** | Fayl tahriri uchun ruxsat so‘ralganda VS Code diff oynasi ochiladi; yuqoridagi **✓** (qabul, `Ctrl/Cmd+Enter`) yoki **✕** (rad). Bajarilgan tahrirlar uchun: tool qatorini oching → *Editor’da diffni ochish*. |
| **Rasm biriktirish** | Rasmni composer’ga joylashtiring (`Ctrl/Cmd+V`), sudrab tashlang yoki 📎 tugmasi (PNG/JPG/GIF/WebP, 5 MB gacha, 5 tagacha) |
| **Fayl biriktirish** | 📎 tugmasi yoki Explorer’dan sudrab tashlash → `@fayl` qo‘shiladi; yoki `@` yozib qidiring |
| **Editor konteksti** | Composer’dagi `📄 fayl.ts:10-20` chipi — ochiq fayl va belgilangan kod xabarga qo‘shiladi (bosib o‘chirish/yoqish) |
| **Belgilangan kodni qo‘shish** | Kodni belgilab `Ctrl+Alt+K` (Mac: `Cmd+Alt+K`) yoki o‘ng tugma → *Belgilangan kodni HB AI’ga qo‘shish* |
| **HB AI’ni ochish** | `Ctrl+Esc` (Mac: `Cmd+Esc`) |
| **⏰ Rejalashtirilgan vazifalar** | `/schedule` yoki `⋯` → *Rejalashtirilgan vazifalar* → *Yangi vazifa*: nom, prompt (masalan “backend o‘zgarishlar jurnali va swagger’ni tekshir, yangilik bo‘lsa xabar ber”), soat (`09:00`) va kunlar. Belgilangan vaqtda HB AI o‘zi yangi suhbatda ishlaydi va natijani xabarnoma bilan bildiradi. VS Code ochiq bo‘lishi kerak (kechroq ochilsa o‘sha kuni bir marta ishlaydi). So‘ramasdan ishlashi uchun “Hammasiga ruxsat” rejimini yoqing. Vazifalar faqat shu loyiha uchun, faqat sizning kompyuteringizda saqlanadi |
| **Suhbatlar tarixi** | 🕘 tugmasi yoki `/history` — qidirish, ochish, qayta nomlash, o‘chirish |
| **Model, effort, fast mode** | Composer’dagi model chipi (masalan `Opus · xhigh ⚡`): model; **effort** — fikrlash chuqurligi (`auto` — model o‘zi tanlaydi, `low` tez/tejamkor … `xhigh` coding uchun eng yaxshisi, `max` eng chuqur); **⚡ fast mode** — tezroq, ~2× narx (faqat qo‘llab-quvvatlaydigan modellarda); **💭 fikrlashni ko‘rsatish**. Ro‘yxat birinchi suhbatdan keyin aniq model imkoniyatlari bilan yangilanadi |
| **Ruxsat rejimi** | Composer’dagi chip; `Shift+Tab` bilan almashtirish |
| **Buyruqlar** | `/new` `/history` `/model` `/mode` `/permissions` `/attach` `/update` `/versions` `/settings` `/help` |

## 10. Maxfiylik va xavfsizlik

- API kalit faqat sizning kompyuteringizda saqlanadi; kengaytma ichida hech qanday umumiy kalit yo‘q.
- Kod va xabarlar faqat Anthropic API’ga yuboriladi. Telemetriya va xato hisobotlari o‘chirilgan.
- Suhbatlar faqat diskingizda saqlanadi; yozishdan oldin kalit/token ko‘rinishidagi matnlar yashiriladi.
- `.env` kabi maxfiy fayllardagi belgilangan kod editor konteksti sifatida yuborilmaydi.
- Agent buyruqlariga muhitingizdagi `*_TOKEN`, `*_SECRET`, `*_API_KEY`, `*PASSWORD*` o‘zgaruvchilari berilmaydi.
- Ishonchsiz (Restricted Mode) papkalarda kengaytma ishlamaydi.
- Yangilanishlar faqat rasmiy repo release’laridan, SHA256 tekshiruvi bilan o‘rnatiladi.

## 11. Muammolar va yechimlar

| Muammo | Yechim |
|---|---|
| Release sahifasi ochilmaydi / “404” | Repo hali ochiq (public) qilinmagan yoki release chiqmagan — muallifga murojaat qiling |
| “Yangilanishni tekshirib bo‘lmadi” | Internet / proksi’ni tekshiring; GitHub so‘rov limiti (soatiga 60) tugagan bo‘lishi mumkin — keyinroq urinib ko‘ring |
| “bu platforma uchun fayl yo‘q” | O‘sha versiyada sizning tizimingiz uchun build chiqmagan — boshqa versiyani tanlang |
| Ruxsat qayta-qayta so‘ralyapti | *Shu suhbatda…* tugmasini bosing yoki 🛡 panelida qoida qo‘shing. Xavfli/loyihadan tashqari amallar ataylab har safar so‘raladi |
| macOS’da “spawn EACCES” | Kengaytmani qayta o‘rnating; muammo qolsa issue oching |
| HB AI ikonkasi ko‘rinmaydi | `Ctrl+Shift+P` → *Developer: Reload Window*; papka **Trusted** ekanini tekshiring |
| Eski versiyaga qaytish ishlamadi | `⋯` → *Boshqa versiyani o‘rnatish…* xato bersa, faylni Release’dan yuklab *Install from VSIX…* bilan o‘rnating |

Savol yoki xato: **[Issues](https://github.com/BehzodHamroyev/ai-tool-for-vscode/issues)**
