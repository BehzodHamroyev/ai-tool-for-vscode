# HB AI

VS Code ichidagi coding agent (Claude Agent SDK asosida), Claude Code uslubidagi interfeys bilan.

## Imkoniyatlar
- **Suhbatlar tarixi** — barcha suhbatlar saqlanadi; qidirish, ochish (davom ettirish), qayta nomlash, o‘chirish. Sarlavha birinchi xabardan avtomatik beriladi; sarlavhani ikki marta bosib ham nomlash mumkin.
- **Model tanlash** — composer ichidagi chip orqali Sonnet / Opus / Haiku (yoki `hbAi.model` da maxsus ID).
- **Ruxsat rejimi** — Ruxsat so‘rash / Tahrirni avto / Reja rejimi (`Shift+Tab` bilan almashadi). `bypassPermissions` ataylab qo‘llab-quvvatlanmaydi.
- **Buyruqlar** — `/new`, `/clear`, `/history`, `/model`, `/mode`, `/help`.
- **`@fayl`** — loyiha fayllarini eslatish (avtoto‘ldirish).
- To‘liq markdown, kod blokida "Nusxa", fayl yo‘llari bosilsa VS Code'da ochiladi.
- Tool qatorlari yig‘iladi/ochiladi, diff ko‘rinishi, vazifalar (TodoWrite) kartasi.
- Ruxsat kartasida klaviatura: `1` ruxsat, `2` doim (sessiya), `3` rad etish. `Esc` — to‘xtatish.

## O‘rnatish (foydalanuvchilar uchun)

1. GitHub'dagi **[Releases](https://github.com/BehzodHamroyev/ai-tool-for-vscode/releases/latest)** sahifasiga o‘ting (eng so‘nggi versiya).
2. O‘z tizimingizga mos `.vsix` faylni yuklab oling:

   | Tizim | Fayl |
   |---|---|
   | Windows (64-bit) | `hb-ai-win32-x64-<versiya>.vsix` |
   | macOS — Apple Silicon (M1/M2/M3/M4) | `hb-ai-darwin-arm64-<versiya>.vsix` |
   | macOS — Intel | `hb-ai-darwin-x64-<versiya>.vsix` |
   | Linux (64-bit) | `hb-ai-linux-x64-<versiya>.vsix` |

   > Mac turini bilmasangiz: Apple menyusi → **Ushbu Mac haqida** → "Chip" Apple bo‘lsa `arm64`, "Intel" bo‘lsa `x64`.
3. VS Code'da: `Ctrl+Shift+P` (Mac: `Cmd+Shift+P`) → **Extensions: Install from VSIX…** → yuklangan faylni tanlang.
   Yoki terminalda: `code --install-extension hb-ai-win32-x64-<versiya>.vsix`
4. Chap paneldagi **HB AI** ikonkasini bosing va birinchi xabarda o‘zingizning Anthropic API kalitingizni kiriting.

Yangilash uchun xuddi shu yo‘l bilan yangi versiyani o‘rnating (eskisi almashadi).

## Xavfsizlik va maxfiylik
- API kalit **faqat sizning kompyuteringizda**, VS Code SecretStorage'da (OS kalit zanjiri) saqlanadi. Kengaytma ichida hech qanday umumiy yoki o‘rnatilgan kalit yo‘q.
- Suhbatlar faqat sizning diskingizda (`globalStorage`) saqlanadi; yozishdan oldin kalit/token ko‘rinishidagi matnlar yashiriladi.
- Kod va xabarlaringiz faqat Anthropic API'ga yuboriladi. Telemetriya va xato hisobotlari o‘chirilgan.
- Agent ishga tushiradigan buyruqlarga sizning muhitingizdagi `*_TOKEN`, `*_SECRET`, `*_API_KEY`, `*PASSWORD*` kabi o‘zgaruvchilar **berilmaydi**.
- Fayl yozish va buyruq bajarish har safar tasdiq so‘raydi; `bypassPermissions` yo‘q. Ishonchsiz (Restricted Mode) papkalarda kengaytma ishlamaydi.

## Boshlash
Birinchi ishga tushishda Anthropic API kalitingizni kiriting (VS Code SecretStorage'da saqlanadi, faylga yozilmaydi).

## Sozlamalar
| Kalit | Tavsif |
|---|---|
| `hbAi.model` | `sonnet`, `opus`, `haiku` yoki to‘liq model ID |
| `hbAi.permissionMode` | `default`, `acceptEdits`, `plan` |

## Ishlab chiqish
```
npm install
npm run build        # dist/ va media/ ni yig‘adi
npm run typecheck
npm run package      # joriy platforma uchun .vsix (SDK'ning ~385 MB native binary'si bor, shuning uchun vsix ~190 MB)
```

### Release chiqarish
1. `extension/package.json` da `version` ni oshiring va `CHANGELOG.md` ga `## <versiya>` bo‘limi yozing.
2. `git tag v<versiya> && git push origin v<versiya>`
3. GitHub Actions (`.github/workflows/release.yml`) Windows / macOS (arm64, x64) / Linux uchun `.vsix` yig‘adi, ichida kalit yo‘qligini tekshiradi va Release'ga biriktiradi.

`.vsix` fayllarni repoga **commit qilmang** (GitHub 100 MB limiti; `.gitignore` da bor) — faqat Releases orqali tarqating.
F5 — Extension Development Host.
