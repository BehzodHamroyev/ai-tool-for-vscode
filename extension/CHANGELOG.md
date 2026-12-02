# Changelog

## 0.3.3
- **⏰ Rejalashtirilgan vazifalar:** masalan “har kuni 09:00 da backend o‘zgarishlarini tekshir” — belgilangan kun va vaqtda HB AI o‘zi yangi suhbatda ishga tushadi va natijani xabarnoma bilan bildiradi (VS Code ochiq bo‘lishi kerak; kechroq ochilsa o‘sha kuni bir marta ishlaydi). `/schedule`, `⋯` menyusi yoki “HB AI: Rejalashtirilgan vazifalar”. Ruxsat kerak bo‘lsa xabarnoma chiqadi.
- **Tuzatildi — ortiqcha “xavfli” belgilash:** aniq fayl(lar)ni o‘chirish (masalan `curl … ; rm -f /tmp/r.json`) endi xavfli hisoblanmaydi, shuning uchun “Hammasiga ruxsat” rejimida so‘ralmaydi. Rekursiv (`rm -r`, `Remove-Item -Recurse`, `rmdir /s`) va keng (`*`, `/`, `~`, `..`) o‘chirish avvalgidek so‘raladi.

## 0.3.2
- **⚡ Hammasiga ruxsat:** ruxsat kartasida “Shu suhbatda hammasiga ruxsat” — bir marta bosasiz, shu suhbatda boshqa so‘ralmaydi. Doimiy variant — “Hammasiga ruxsat” rejimi (`Shift+Tab` yoki 🛡 panel). Xavfli buyruqlar, taqiq/so‘rash qoidalari va loyihadan tashqariga yozish baribir so‘raladi.
- **📁 Qo‘shimcha papkalar:** loyihadan tashqaridagi papkalarni (masalan git worktree `A:\work\.wt\...`) loyiha ichidagidek ishlatish. Ruxsat kartasidagi “Papkani qo‘shish” tugmasi git ildizini avtomatik taklif qiladi; 🛡 panelida boshqarish; global: `hbAi.additionalDirectories`.
- **Tuzatildi — qotib qolish:** agent bir nechta tool'ni parallel so'raganda (masalan ikkita `Read`) birinchi ruxsat kartasi javob bermay qolardi va agent cheksiz kutardi. Endi har bir karta mustaqil ishlaydi, `Enter` navbatdagi kartaga o'tadi.
- "Shu suhbatda…" yoki yangi qoida qo'shilganda unga mos keladigan boshqa kutayotgan so'rovlar avtomatik tasdiqlanadi.

## 0.3.1
- **Model, effort va fast mode tanlash** (Claude Code kabi): composer’dagi model chipi (`Opus · xhigh ⚡`) — model, effort darajasi (`auto` / `low` / `medium` / `high` / `xhigh` / `max`), ⚡ fast mode va 💭 fikrlashni ko‘rsatish. Model ro‘yxati va har bir model qo‘llab-quvvatlaydigan effort darajalari SDK’dan (`supportedModels()`) olinadi.
- **Fikrlash bloki:** model o‘ylash jarayonining qisqacha xulosasi chatda yig‘iladigan blok sifatida.
- **Klaviatura bilan ruxsat:** `Enter` — tanlanganni tasdiqlash (sukut bo‘yicha “Ruxsat”), `↑`/`↓` — tanlash, `1`–`5` — raqam bilan, `Esc` — rad etish.
- `0.3.0` ni `.vsix` orqali qo‘lda o‘rnatganlar uchun: bu versiya avtomatik yangilanish orqali ham keladi.

## 0.3.0
- **Ruxsatlar qayta-qayta so‘ralmaydi:** ruxsat kartasida *Ruxsat*, *Shu suhbatda (shu buyruq/fayl)*, *Shu suhbatda butun tool*, *Qoida qilib saqlash* (loyiha yoki global). Oldin Bash/Edit/Write uchun “Doim ruxsat” ishlamas edi — tuzatildi.
- **Ruxsat qoidalari** (Claude Code uslubida): `Bash(npm test:*)`, `Edit(src/**)`, `WebFetch(domain:…)`, `mcp__*`; deny > ask > allow; murakkab buyruqlarda har bir qism tekshiriladi.
- **Ruxsatlar paneli** (🛡, `/permissions`): avtomatik ruxsat toifalari va qoidalarni boshqarish.
- **Boshlang‘ich sozlash:** birinchi ochilganda API kalit, ruxsat profili (Ehtiyotkor / Muvozanatli / Erkin), yangilanish sozlamalari.
- **Checkpoint / qaytarish:** har bir xabardagi `↶` — fayllar va/yoki suhbatni shu nuqtaga qaytarish.
- **Editor diff:** taklif qilingan tahrir VS Code diff oynasida, ✓ / ✕ bilan qabul/rad; bajarilgan tahrirlar uchun ham diff.
- **Rasm biriktirish** (joylashtirish, sudrab tashlash, 📎), fayllarni sudrab `@fayl` qilish.
- **Editor konteksti:** ochiq fayl / belgilangan kod chipi; `Ctrl/Cmd+Alt+K` — belgilangan kodni qo‘shish; `Ctrl/Cmd+Esc` — HB AI’ni ochish.
- **Yangilash:** GitHub Releases’dan avtomatik tekshirish, bir tugma bilan o‘rnatish (SHA256 tekshiruvi), istalgan versiyani tanlab o‘rnatish.
- **Uninstall** va **ma’lumotlarni tozalash** (`⋯` menyusi va view sarlavhasi menyusi).
- Xavfli buyruqlar ro‘yxati aniqlashtirildi (`npm run format` endi “xavfli” emas; `git push --force`, `git reset --hard` qo‘shildi).
- Release’larda `SHA256SUMS.txt`; ixtiyoriy Marketplace / Open VSX’ga chiqarish.

## 0.2.1
- **Xavfsizlik:** build vaqtida umumiy API kalitni kodga joylash imkoniyati olib tashlandi; agent buyruqlariga begona maxfiy muhit o‘zgaruvchilari berilmaydi; telemetriya o‘chirildi; suhbat tarixida kalitlar yashiriladi; webview faqat loyiha ichidagi fayllarni ochadi; ishonchsiz papkalarda ishlamaydi.
- Tugma ranglari kontrasti oshirildi (oq matn to‘qroq aksent fonda, AA talabiga mos).
- Xabarni nusxalash tugmasi hoverda endi to‘q sariq bo‘lib qolmaydi.
- `kbd` belgilari (1/2/3) och mavzuda ham ko‘rinadi.

## 0.2.0
- Claude Code uslubida yangi interfeys: header, bo‘sh holat, yumaloq composer.
- Suhbatlar tarixi (diskda saqlanadi; eski workspace suhbati avtomatik ko‘chiriladi).
- Composer ichida model va ruxsat rejimi tanlagichlari.
- `/` buyruqlar va `@` fayl eslatmalari.
- To‘liq markdown, kod nusxalash, bosiladigan fayl yo‘llari va havolalar.
- Tool guruhlari, diff kartasi, vazifalar kartasi, klaviatura bilan ruxsat berish.
- Aqlli avto-scroll va "pastga" tugmasi, "O‘ylamoqda…" indikatori.

## 0.1.0
- Birinchi versiya.
