# Behzod Code Agent

Windows + PowerShell + VS Code muhiti uchun `@anthropic-ai/claude-agent-sdk` va `Ink` (React) asosida qurilgan interaktiv terminal coding agent.

> **VS Code kengaytmasi (HB AI):** tayyor `.vsix` fayllar (Windows / macOS / Linux) — [Releases](https://github.com/BehzodHamroyev/ai-tool-for-vscode/releases/latest) sahifasida. O‘rnatish, yangilash, versiyalar va o‘chirish: **[INSTALL.md](INSTALL.md)**.

## Imkoniyatlar

- **Real-time Streaming TUI**: Javoblar token/event kelishi bilan buffered holatda ko‘rsatiladi.
- **Built-in SDK Tools**: `Read`, `Edit`, `Write`, `Bash`, `Glob`, `Grep` va boshqa SDK tool faoliyatlari `ActivityPanel`’da real vaqtda ko‘rinadi.
- **File Diff Preview**: Fayl o‘zgarishlaridan oldin/keyin xavfsiz snapshot olinib, `+`/`-` diff preview ko‘rsatiladi.
- **Xavfsiz Permission Tizimi**:
  - `default` permission mode (`bypassPermissions` hech qachon ishlatilmaydi).
  - `Write`, `Edit`, `Bash`, `PowerShell` va project root’dan tashqaridagi murojaatlar uchun tasdiq so‘raladi.
  - Xavfli buyruqlar (`rm -rf`, `Remove-Item`, `reg`, `format`, `iex`, credential export) alohida ogohlantiriladi.
- **SQLite Session Persistence**: Sessiyalar, xabarlar va tool activity `data/agent.db` da saqlanadi; `/resume <id>` bilan SDK conversation konteksti davom ettiriladi.
- **Secret Redaction**: API kalitlar va tokenlar UI, log va SQLite’ga saqlanishidan oldin tozalanadi.

## O‘rnatish va ishga tushirish (Windows PowerShell)

```powershell
cd C:\Users\user\.gemini\antigravity\scratch\behzod-code-agent

# Dependencylarni o'rnatish
npm install

# TypeScript tekshiruvi va testlar
npm run typecheck
npm test

# Production build
npm run build

# TUI ni ishga tushirish (development)
npm run dev

# Yoki build qilingan versiyani ishga tushirish
npm start
```

### CLI argumentlar

- `--cwd <path>` — Boshlang‘ich loyiha papkasini ko‘rsatish
- `--resume <session_id>` — Avvalgi SQLite sessiyani tiklash
- `--model <model_id>` — Boshlang‘ich modelni tanlash

## API Key va Authentication

Dastur `ANTHROPIC_API_KEY` ni faqat process environment’dan o‘qiydi. Kalitni hech qachon `.env` orqali Git’ga, chatga yoki loglarga yubormang.

Windows PowerShell’da User Environment Variable sifatida sozlash:

```powershell
[Environment]::SetEnvironmentVariable("ANTHROPIC_API_KEY", "YOUR_NEW_KEY", "User")
$env:ANTHROPIC_API_KEY = [Environment]::GetEnvironmentVariable("ANTHROPIC_API_KEY", "User")
```

O‘zgartirishdan so‘ng yangi terminal yoki VS Code oynasini qayta ochish talab qilinishi mumkin.

## Billing va $200 Ultra API Credit haqida

- Rasmiy billing sahifasi: https://platform.claude.com/settings/billing
- Ultra obunasidagi oylik $200 promotional API credit faqat linked Console organization’dagi **Claude API / Agent SDK** sarfi uchun ishlaydi.
- Oddiy interaktiv `claude` CLI yoki IDE extension sessiyalari bu promotional credit bilan qoplanmaydi.
- `ANTHROPIC_API_KEY` aynan credit ulangan Console organization’dan yaratilgan bo‘lishi shart.
- Promotional credit har billing davri oxirida tugaydi (rollover yo‘q).
- Dastur `$200` bonus balansini to‘g‘ridan-to‘g‘ri o‘qiy olmaydi — faqat SDK qaytargan turn usage/cost ma’lumotini ko‘rsatadi. Aniq balans va spending limitlarni Console Billing sahifasida tekshiring.

## Slash Komandalar

| Komanda | Vazifasi |
| --- | --- |
| `/help` | Yordam va komandalar ro‘yxatini ko‘rsatish |
| `/clear` | Faqat UI chat oynasini tozalash (DB saqlanadi) |
| `/new` | Yangi sessiya boshlash |
| `/sessions` | Saqlangan oxirgi sessiyalar ro‘yxati |
| `/resume <id>` | Saqlangan sessiyani davom ettirish |
| `/model [id]` | Joriy modelni ko‘rish yoki o‘zgartirish |
| `/cost` | SDK qaytargan token va taxminiy xarajat ma’lumoti |
| `/cd <path>` | Working directory’ni o‘zgartirish |
| `/pwd` | Joriy working directory’ni ko‘rish |
| `/permissions [reset]` | Ruxsat siyosatini ko‘rish / session allowlarni tozalash |
| `/stop` | Faol agent jarayonini to‘xtatish |
| `/compact` | Context compaction holati haqida ma’lumot |
| `/copy` | Oxirgi assistant javobini clipboard’ga nusxalash |
| `/quit` / `/exit` | Dasturdan chiqish |

## Troubleshooting

- **`ANTHROPIC_API_KEY topilmadi`**: PowerShell’da `[Environment]::SetEnvironmentVariable(...)` orqali kalitni o‘rnating va terminalni qayta oching.
- **401 Unauthorized**: API kalit faol ekanligini va to‘g‘ri Console organization’ga tegishli ekanligini tekshiring.
- **Credit balance exhausted**: API kalit noto‘g‘ri emas; Console Billing sahifasida promotional credit qoldig‘i va amal qilish muddatini tekshiring.
- **TUI chiqish / to‘xtatish**: Agent ishlayotganda `Ctrl+C` yoki `/stop` joriy run’ni to‘xtatadi; bo‘sh holatda `Ctrl+C` dasturdan chiqadi.
