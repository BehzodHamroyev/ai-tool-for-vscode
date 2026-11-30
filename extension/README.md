# HB AI

VS Code ichidagi AI coding agent (Claude Agent SDK asosida), Claude Code uslubidagi interfeys bilan.

📘 **To‘liq qo‘llanma (o‘rnatish, yangilash, versiyalar, o‘chirish, ruxsatlar):** [INSTALL.md](https://github.com/BehzodHamroyev/ai-tool-for-vscode/blob/main/INSTALL.md)
⬇️ **Yuklab olish:** [Eng so‘nggi release](https://github.com/BehzodHamroyev/ai-tool-for-vscode/releases/latest) · [Barcha versiyalar](https://github.com/BehzodHamroyev/ai-tool-for-vscode/releases)

## Imkoniyatlar
- **Ruxsatlar va qoidalar** — *bir marta*, *shu suhbatda (shu buyruq/fayl)*, *shu suhbatda butun tool* yoki *qoida qilib saqlash* (loyiha yoki global). Claude Code uslubidagi qoidalar: `Bash(npm test:*)`, `Edit(src/**)`, `WebFetch(domain:github.com)`. Avtomatik ruxsat toifalari (tahrir / buyruq / veb / MCP). Xavfli va loyihadan tashqari amallar har doim so‘raladi.
- **Checkpoint / qaytarish** — har bir xabardagi `↶`: fayllarni va/yoki suhbatni shu nuqtaga qaytarish.
- **Editor diff** — taklif qilingan tahrir VS Code diff oynasida, **✓ / ✕** bilan qabul/rad.
- **Rasm va fayl biriktirish** — joylashtirish, sudrab tashlash, 📎 tugmasi, `@fayl`.
- **Editor konteksti** — ochiq fayl va belgilangan kod avtomatik qo‘shiladi; `Ctrl/Cmd+Alt+K` — belgilangan kodni `@fayl#L1-5` sifatida qo‘shish.
- **Yangilash** — yangi versiya haqida xabar, bir tugma bilan o‘rnatish (SHA256 tekshiruvi bilan), **istalgan versiyani tanlab o‘rnatish**.
- **Uninstall va ma’lumotlarni tozalash** — `⋯` menyusidan.
- **Boshlang‘ich sozlash** — birinchi ochilganda API kalit, ruxsat profili, yangilanish sozlamalari.
- **Model, effort va fast mode** — Claude Code kabi: model chipi `Opus · xhigh ⚡`, effort darajalari model bo‘yicha (SDK’dan), 💭 fikrlash bloki.
- **Suhbatlar tarixi**, model tanlash (Opus / Sonnet / Haiku), ruxsat rejimi (`Shift+Tab`), to‘liq markdown, tool qatorlari, vazifalar kartasi.
- **Buyruqlar** — `/new` `/history` `/model` `/mode` `/permissions` `/attach` `/update` `/versions` `/settings` `/help`.

## O‘rnatish (qisqacha)
1. [Releases](https://github.com/BehzodHamroyev/ai-tool-for-vscode/releases/latest) dan o‘z tizimingizga mos faylni yuklang:

   | Tizim | Fayl |
   |---|---|
   | Windows (64-bit) | `hb-ai-win32-x64-<versiya>.vsix` |
   | macOS — Apple Silicon (M1–M4) | `hb-ai-darwin-arm64-<versiya>.vsix` |
   | macOS — Intel | `hb-ai-darwin-x64-<versiya>.vsix` |
   | Linux (64-bit) | `hb-ai-linux-x64-<versiya>.vsix` |
2. VS Code: `Ctrl/Cmd+Shift+P` → **Extensions: Install from VSIX…** → faylni tanlang.
3. Chap paneldagi **✻ HB AI** → boshlang‘ich sozlashni bajaring.

## Xavfsizlik va maxfiylik
- API kalit **faqat sizning kompyuteringizda** (VS Code SecretStorage). Kengaytmada umumiy kalit yo‘q.
- Kod va xabarlar faqat Anthropic API'ga yuboriladi; telemetriya o‘chirilgan.
- Suhbatlar faqat diskingizda; kalit/token ko‘rinishidagi matnlar yashiriladi.
- Agent buyruqlariga `*_TOKEN`, `*_SECRET`, `*_API_KEY`, `*PASSWORD*` muhit o‘zgaruvchilari berilmaydi.
- Loyiha qoidalari faqat sizning kompyuteringizda saqlanadi (repo orqali ruxsat “yozib qo‘yib” bo‘lmaydi); ruxsat sozlamalari faqat foydalanuvchi darajasida.
- Ishonchsiz (Restricted Mode) papkalarda ishlamaydi. Yangilanishlar faqat rasmiy release’dan, SHA256 bilan.

## Sozlamalar
| Kalit | Tavsif |
|---|---|
| `hbAi.model` | `sonnet`, `opus`, `haiku` yoki to‘liq model ID |
| `hbAi.effort` | `auto`, `low`, `medium`, `high`, `xhigh`, `max` — fikrlash chuqurligi |
| `hbAi.fastMode` | ⚡ Fast mode (qo‘llab-quvvatlaydigan modellarda; ~2× narx) |
| `hbAi.showThinking` | Fikrlash xulosasini chatda ko‘rsatish |
| `hbAi.permissionMode` | `default`, `acceptEdits`, `plan` |
| `hbAi.autoApprove` | `{ edits, commands, web, mcp }` — avtomatik ruxsat toifalari |
| `hbAi.permissions.allow` / `.ask` / `.deny` | Barcha loyihalar uchun qoidalar |
| `hbAi.includeEditorContext` | Ochiq fayl / belgilangan kodni qo‘shish |
| `hbAi.diff.autoOpen` | Tahrir so‘ralganda diff oynasini avtomatik ochish |
| `hbAi.checkpoints.enabled` | Checkpointlar (↶ qaytarish) |
| `hbAi.updates.checkOnStartup` / `.includePrerelease` | Yangilanishlarni tekshirish |

## Ishlab chiqish
```
npm install
npm run build        # dist/ va media/ ni yig‘adi
npm run typecheck
npm run package      # joriy platforma uchun .vsix (~190 MB — ichida SDK'ning native binary'si bor)
```
F5 — Extension Development Host.

### Release chiqarish
1. `extension/package.json` da `version` ni oshiring va `CHANGELOG.md` ga `## <versiya>` bo‘limi yozing.
2. `git tag v<versiya> && git push origin v<versiya>` (beta uchun: `v1.2.0-beta.1`).
3. GitHub Actions Windows / macOS (arm64, x64) / Linux uchun `.vsix` yig‘adi, maxfiy ma’lumot yo‘qligini tekshiradi, `SHA256SUMS.txt` bilan Release'ga qo‘yadi.
4. *(Ixtiyoriy)* Repo **Settings → Secrets** da `VSCE_PAT` (VS Code Marketplace) va/yoki `OVSX_PAT` (Open VSX) bo‘lsa, avtomatik o‘sha yerlarga ham chiqadi. Marketplace publisher ID `package.json` dagi `publisher` (`behzod`) bilan bir xil bo‘lishi kerak.

`.vsix` fayllarni repoga **commit qilmang** (GitHub 100 MB limiti; `.gitignore` da bor).
