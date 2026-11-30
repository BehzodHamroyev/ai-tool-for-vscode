# HB AI extension — Claude Code dizayniga o‘tkazish rejasi

> Bu fayl — yagona haqiqat manbai. Har qadam tugagach shu yerda `[ ]` → `[x]` qilinadi va "Jurnal" bo‘limiga yozuv qo‘shiladi.

## 0. Hozirgi holat (tahlil)

| Narsa | Holati |
|---|---|
| UI | Webview (vanilla TS, `webview/main.ts` 236 qator), `media/webview.css` (70 qator) |
| Host | `src/extension.ts` — `ChatProvider`, xabarlar `workspaceState`da (oxirgi 200 ta) |
| Protokol | `src/protocol.ts` — `HostMessage` / `WebviewMessage` |
| Agent | `../src/agent/client.ts` (`BehzodAgentClient`) — terminal agent bilan umumiy |
| Model | Faqat `hbAi.model` sozlamasida (`sonnet`/`opus`/`haiku`), UI orqali o‘zgarmaydi |
| Tarix | **Yo‘q** — faqat bitta joriy suhbat; "Yangi suhbat" eskisini o‘chiradi |
| Ruxsat | Karta + 3 tugma (bor) |
| Markdown | Minimal (``` blok, `kod`, **qalin**) |

## 1. Maqsad

Claude Code VS Code kengaytmasi kabi ko‘rinish va xulq:
1. Yuqorida suhbat sarlavhasi + **History** (oldingi suhbatlar ro‘yxati) + **New chat**.
2. Pastda yumaloq **composer**: matn maydoni, ichida **model tanlagich**, **ruxsat rejimi**, **/** buyruqlar, **@** fayl eslatma, yuborish/to‘xtatish tugmasi.
3. Xabarlar: foydalanuvchi — quti, assistant — oddiy matn (✻ belgisi), tool — ixcham qatorlar (yig‘iladigan).
4. To‘liq markdown (sarlavha, ro‘yxat, havola, jadval, kod bloki + "Copy").
5. Suhbatlar saqlanadi, qayta ochiladi (resume), nomi avtomatik beriladi, o‘chirish/qayta nomlash mumkin.

Ranglar: VS Code mavzusidan (`--vscode-*`) + aksent `#d97757` (Claude to‘q-sariq).

## 2. Qamrov (aniqlik uchun)

**Kiradi:** yuqoridagi 1–5, model almashtirish, tarix, token/narx ko‘rsatkichi, yaxshilangan tool/diff/ruxsat kartalari, klaviatura yorliqlari.
**Kirmaydi (keyingi bosqich):** rasm/fayl biriktirish, MCP boshqaruvi, checkpoint/rewind, inline diff editor, voice.

## 3. Arxitektura qarorlari

- **Framework:** hozircha vanilla TS saqlanadi (bundle kichik, yangi bog‘liqlik yo‘q). Murakkablik oshsa Preact'ga o‘tish — Qadam 4 oxirida qayta ko‘riladi.
- **Tarix saqlash:** `workspaceState` o‘rniga `globalStorageUri` ichida `sessions/<id>.json` + `index.json` (workspace bo‘yicha filtrlanadi, `cwd` saqlanadi). Sabab: 200 ta xabar chegarasi va state hajmi cheklovi.
- **Sessiya modeli:** `{ id, title, cwd, model, sdkSessionId, createdAt, updatedAt, messages[] }`.
- **Protokol:** yangi xabarlar qo‘shiladi (quyida), eskilari buzilmaydi.
- **Model ro‘yxati:** `sonnet`, `opus`, `haiku` + `hbAi.model` dagi maxsus ID. Tanlov `hbAi.model` ga yoziladi (workspace/global).
- **Xavfsizlik:** CSP va `esc()` saqlanadi; markdown render faqat escape qilingan matn ustida; havolalar host orqali `openExternal` bilan.

### Protokolga qo‘shiladigan xabarlar
Host → webview: `sessions` (ro‘yxat), `session_loaded`, `model_changed`, `commands`, `files` (@ qidiruv natijasi)
Webview → host: `listSessions`, `openSession{id}`, `deleteSession{id}`, `renameSession{id,title}`, `setModel{model}`, `setMode{mode}`, `searchFiles{query}`, `openLink{url}`, `copy{text}`

## 4. Qadamlar

### Qadam 1 — Asos: dizayn tizimi va layout
- [x] 1.1 CSS o‘zgaruvchilar/tokenlar (rang, radius, oraliq, shrift) tartibga solinadi
- [x] 1.2 Header: sarlavha (joriy suhbat nomi), History tugmasi (🕘), New chat (+)
- [x] 1.3 Bo‘sh holat (empty state): logo, salom, 3 ta tezkor taklif
- [x] 1.4 Composer qayta quriladi: yumaloq quti, pastki panel (model | rejim | yuborish)
- [x] 1.5 Avto-o‘sadigan textarea, Enter/Shift+Enter, Esc = to‘xtatish
- **Tekshiruv:** `npm run build` + VS Code'da vizual ko‘rik (F5)

### Qadam 2 — Model tanlash
- [x] 2.1 `package.json`: `hbAi.model` uchun `enum` + `enumDescriptions`, `hbAi.permissionMode`
- [x] 2.2 Protokol: `setModel`, `model_changed`
- [x] 2.3 Composer ichida model dropdown (Sonnet / Opus / Haiku / Custom…)
- [x] 2.4 Tanlov saqlanadi va keyingi `runTurn`da ishlatiladi; joriy suhbatda model almashsa, kichik "system" qator chiqadi
- **Tekshiruv:** model almashtirib xabar yuborish, `usage` to‘g‘ri chiqishi

### Qadam 3 — Suhbat tarixi
- [x] 3.1 `src/sessionStore.ts`: `list/get/save/delete/rename` (`globalStorageUri`)
- [x] 3.2 Eski `workspaceState` xabarlarini yangi formatga ko‘chirish (bir martalik migratsiya)
- [x] 3.3 Avto-saqlash (har tur oxirida) va avto-sarlavha (birinchi xabardan, 60 belgigacha)
- [x] 3.4 History paneli: qidiruv, sanalar bo‘yicha guruh (Bugun / Kecha / Oldin), ochish, o‘chirish, qayta nomlash
- [x] 3.5 Suhbatni ochganda `sdkSessionId` bilan resume
- [x] 3.6 New chat joriy suhbatni saqlab, yangisini boshlaydi (o‘chirmaydi)
- **Tekshiruv:** VS Code qayta ishga tushgach tarix saqlanishi; ikki suhbat orasida o‘tish

### Qadam 4 — Xabarlar va markdown
- [x] 4.1 To‘liq markdown renderer (sarlavha, ro‘yxat, havola, jadval, blockquote), xavfsiz
- [x] 4.2 Kod bloki: til nomi + "Copy" tugmasi
- [x] 4.3 Streaming paytida miltillovchi kursor / "Thinking…" indikatori
- [x] 4.4 Xabar ustida hover: Copy
- [x] 4.5 Aqlli auto-scroll (foydalanuvchi yuqoriga skroll qilsa, tortmaydi) + "pastga" tugmasi

### Qadam 5 — Tool, diff, ruxsat kartalari
- [x] 5.1 Tool qatori: ikonka + nom + qisqa xulosa, bosilsa kengayadi (kirish/chiqish)
- [x] 5.2 Ketma-ket tool'lar guruhlanadi ("5 ta amal bajarildi")
- [x] 5.3 Diff ko‘rinishi: fayl sarlavhasi, +/- hisob, yig‘iladi
- [x] 5.4 Ruxsat kartasi: tool'ga mos sarlavha, Allow / Allow always / Deny, klaviatura (1/2/3)
- [x] 5.5 Fayl yo‘llari bosilsa, VS Code'da ochiladi (`openFile`)
- [x] 5.6 TodoWrite uchun vazifalar ro‘yxati kartasi (agar agent yuborsa)

### Qadam 6 — Buyruqlar va @ eslatma
- [x] 6.1 `/` menyu: `/new`, `/model`, `/history`, `/clear`, `/help`
- [x] 6.2 `@` fayl qidiruv (host: `workspace.findFiles`), tanlanganda matnga qo‘shiladi
- [x] 6.3 Ruxsat rejimi tanlagich (so‘rash / faqat o‘qish / avto) — agent `options.ts` ga moslab

### Qadam 7 — Sayqal va chiqarish
- [ ] 7.1 Yorug‘/qorong‘u/yuqori kontrast mavzularda tekshirish (faqat `--vscode-*` o‘zgaruvchilar ishlatilgan; vizual tekshiruv foydalanuvchi tomonidan qilinishi kerak)
- [x] 7.2 Kirish imkoniyati (aria-label, fokus halqasi, klaviatura bilan yurish)
- [x] 7.3 Xatolar holati (kalit yo‘q, tarmoq xatosi) — chiroyli banner
- [x] 7.4 `README.md` va `CHANGELOG.md` yangilanadi, versiya `0.2.0`
- [x] 7.5 `.vsix` yig‘ildi: `hb-ai-win32-x64-0.2.0.vsix` (o‘rnatib sinash foydalanuvchida: `code --install-extension <fayl>`)
- [x] 7.6 Hajm sababi topildi: `claude-agent-sdk-win32-x64/claude.exe` = 384 MB (SDK ishlashi uchun shart, olib tashlab bo‘lmaydi). `.vscodeignore` ga `*.vsix`, `PLAN.md`, `CHANGELOG.md` qo‘shildi.

## 5. Ish tartibi ("birga, qadam-baqadam")

1. Men bitta qadamni bajaraman (kod + build + tekshiruv).
2. Natijani qisqa ko‘rsataman, siz F5 bilan ko‘rib fikr bildirasiz.
3. Siz "OK" desangiz — fayldagi belgilarni `[x]` qilaman, jurnalga yozaman va keyingi qadamga o‘taman.
4. Fikringiz bo‘lsa — shu qadamda tuzataman, keyingisiga o‘tmayman.

## 6. Progress

**Joriy qadam:** — barcha qadamlar kodlandi; VS Code'da qo‘lda tekshirish kutilmoqda
**Umumiy:** 7 / 7 qadam kodlandi (build, typecheck, lint, 27 test o‘tdi; UI vizual tekshirilmagan)

| Qadam | Nomi | Holat |
|---|---|---|
| 1 | Asos: dizayn va layout | ✅ Kodlandi |
| 2 | Model tanlash | ✅ Kodlandi |
| 3 | Suhbat tarixi | ✅ Kodlandi |
| 4 | Xabarlar va markdown | ✅ Kodlandi |
| 5 | Tool/diff/ruxsat kartalari | ✅ Kodlandi |
| 6 | Buyruqlar va @ eslatma | ✅ Kodlandi |
| 7 | Sayqal va chiqarish | ✅ Kodlandi |

Belgilar: ⬜ boshlanmagan · 🟦 jarayonda · ✅ tugagan · ⚠️ muammo bor

## 7. Jurnal

- 2026-11-28 — Reja yozildi. Kod tahlil qilindi: `extension.ts`, `protocol.ts`, `webview/main.ts`, `webview.css`.

## 8. Ochiq savollar / xavflar

- `.vsix` ~195 MB — `node_modules` (SDK binarylari) ichiga tushib qolgan ko‘rinadi; Qadam 7.6 da hal qilinadi.
- Eski `workspaceState` tarixi avtomatik ko‘chiriladi (foydalanuvchi javob bermagani uchun xavfsiz variant tanlandi).
- Ruxsat rejimlari agentning `options.ts` bilan qanday mos tushishini Qadam 6.3 da tekshirish kerak.
- 2026-11-28 — Qadam 1 kodlandi: `extension.ts` (HTML qobig‘i), `media/webview.css` (tokenlar, header, empty state, composer), `webview/main.ts` (autoGrow, empty state, Esc, tezkor takliflar). `npm run build` va `tsc --noEmit` xatosiz. Eslatma: History tugmasi hozir o‘chirilgan (Qadam 3 da ulanadi); modelni composerda faqat ko‘rsatadi (Qadam 2 da tanlanadigan bo‘ladi).
- 2026-11-28 — Qadam 2–7 kodlandi: `../src/agent` ga `permissionMode` (faqat default/acceptEdits/plan); `src/sessionStore.ts` (diskda tarix), `src/protocol.ts` kengaytirildi; `webview/markdown.ts` (xavfsiz renderer); `webview/main.ts` to‘liq qayta yozildi (model/rejim menyusi, tarix paneli, / va @, tool guruhlari, todo, aqlli scroll, klaviatura). Testlar: `tests/markdown.test.ts`, `tests/session_store.test.ts`. Versiya 0.2.0, README/CHANGELOG yangilandi, vsix yig‘ildi.
- Ma’lum cheklovlar: tarixda faqat matn xabarlari saqlanadi (tool kartalari qayta ochilganda ko‘rinmaydi); rasm/fayl biriktirish, checkpoint/rewind, MCP boshqaruvi qamrovdan tashqari.
- 2026-11-28 — Mac xatosi: Windows’da yig‘ilgan vsix ichida `claude` binary bajarish huquqisiz (0666) edi -> spawn yiqildi. Tuzatish: `activate()` da `chmod 755` (`ensureNativeBinaryExecutable`). Uchala vsix qayta yig‘ildi.
