# HB AI — ko‘p provayderli (Claude + boshqa AI) qo‘llab-quvvatlash rejasi

> Holat: **reja** (kod yozilmagan). Maqsad: foydalanuvchi composer'dagi model tanlagichdan Claude, GPT, Gemini, DeepSeek, lokal (Ollama) va boshqa modellarni tanlab ishlata olsin — bir xil interfeys, bir xil xavfsizlik qoidalari bilan.

## 1. Hozirgi holat (nima bog‘langan)

| Qatlam | Fayl | Claude'ga bog‘liqligi |
|---|---|---|
| UI (webview) | `extension/webview/*`, `src/protocol.ts` | **Yo‘q** — faqat `NormalizedAgentEvent` va `ModelOption` ko‘radi |
| Host | `extension/src/extension.ts` | Kalit nomi (`hbAi.apiKey`), `sk-ant-` tekshiruvi |
| Agent | `src/agent/client.ts`, `options.ts`, `session.ts` | **To‘liq** — `@anthropic-ai/claude-agent-sdk` `query()` |
| Tool'lar | SDK ichida (Read/Edit/Write/Bash/Glob/Grep…) | SDK'ning native `claude` binary'si bajaradi |
| Xavfsizlik | `permissions.ts`, `redact.ts`, `paths.ts` | Mustaqil — qayta ishlatiladi |
| Event'lar | `events.ts` (`SdkEventNormalizer`) | SDK xabarlarini UI formatiga o‘giradi |

Muhim: UI allaqachon provayderdan mustaqil. Ishning asosiy qismi **agent qatlami** (tool'larni kim bajaradi va model bilan qanday gaplashiladi).

## 2. Variantlar

### A. Anthropic-mos shlyuz (eng tez, eng cheklangan)
`ANTHROPIC_BASE_URL` + `ANTHROPIC_AUTH_TOKEN` orqali SDK'ni LiteLLM / OpenRouter / claude-code-router kabi proksiga yo‘naltirish.
- (+) Kod deyarli o‘zgarmaydi (bir necha kun), tool'lar o‘z-o‘zidan ishlaydi.
- (−) Foydalanuvchi proksi o‘rnatishi kerak; tool-calling sifati modelga bog‘liq; `claude` binary (~190 MB) baribir kerak.
- Foydasi: DeepSeek, Kimi, GLM, OpenRouter modellari (ular Anthropic-mos endpoint beradi) uchun darrov ishlaydi.

### B. Provayder abstraksiyasi + o‘z tool-loop (tavsiya etiladi)
`AgentProvider` interfeysi; Claude uchun hozirgi SDK, boshqalar uchun **OpenAI-mos** provayder (`/v1/chat/completions` + tool calling). Bu bitta amalga oshirish bilan OpenAI, Gemini (OpenAI-compat endpoint), DeepSeek, Groq, OpenRouter, Together, **Ollama / LM Studio / llama.cpp** (lokal, internetsiz) ni qoplaydi.
- (+) Foydalanuvchiga proksi shart emas; lokal modellar bilan ma’lumot kompyuterdan chiqmaydi; Claude binary'siz yengil build mumkin.
- (−) Tool'larni (Read/Edit/Write/Bash/Glob/Grep) o‘zimiz yozishimiz kerak; model sifati farqlarini boshqarish kerak.

### C. Har bir provayder uchun native SDK (Gemini, Bedrock…)
Faqat B yetmagan joyda (masalan, Gemini'ning o‘ziga xos funksiyalari) keyinroq qo‘shiladi.

**Qaror: A → B ketma-ketligi.** A tezkor natija beradi (1-bosqich), B — asosiy uzoq muddatli yechim.

## 3. Maqsadli arxitektura

```
webview (o‘zgarmaydi)
   │  protocol.ts (+ provider maydoni)
extension.ts ── ProviderRegistry ──┬─ ClaudeProvider      (hozirgi BehzodAgentClient)
                                   ├─ OpenAICompatProvider (OpenAI, Gemini, DeepSeek, Groq, OpenRouter, Ollama…)
                                   └─ (keyinroq) GeminiNative / Bedrock …
                      │
          umumiy: PermissionManager · redactSecrets · validatePathWithinRoot · SessionStore
                      │
          ToolRuntime (faqat B uchun): Read · Glob · Grep · Edit · Write · Bash  — bitta xavfsiz amalga oshirish
```

Interfeys (taxminiy):
```ts
interface AgentProvider {
  id: string;                       // 'claude' | 'openai-compat:<profil>'
  models(): ModelOption[];
  runTurn(req: TurnRequest): Promise<void>;   // onEvent(NormalizedAgentEvent), onPermissionRequest(...)
  interrupt(): Promise<void>;
  validateKey(key: string): string | undefined;
}
```
`NormalizedAgentEvent` o‘zgarmaydi — shuning uchun UI, tarix va ruxsat kartalari har qanday provayder bilan ishlaydi.

## 4. Bosqichlar

### 0-bosqich — Tayyorgarlik (refaktor, xatti-harakat o‘zgarmaydi)
- [ ] `AgentProvider` interfeysi va `ProviderRegistry`.
- [ ] `BehzodAgentClient` → `ClaudeProvider` (nomi va papkasi: `src/providers/claude/`).
- [ ] `ModelOption` ga `provider` maydoni; `hbAi.model` → `hbAi.provider` + `hbAi.model`.
- [ ] Kalitlar: `hbAi.apiKey.<providerId>` (SecretStorage); `sk-ant-` tekshiruvi provayderga o‘tadi.
- [ ] Mavjud testlar yashil qolishi shart.

### 1-bosqich — Anthropic-mos endpoint (variant A)
- [ ] Sozlama `hbAi.baseUrl` (faqat `https://` yoki `http://localhost`), kalit alohida.
- [ ] Profil ro‘yxati (nom, baseUrl, model ID'lari) — `hbAi.profiles`.
- [ ] README: DeepSeek / OpenRouter / LiteLLM namunalari.
- Qabul mezoni: DeepSeek (Anthropic-mos endpoint) bilan oddiy suhbat + `Read` tool ishlaydi.

### 2-bosqich — OpenAI-mos provayder (variant B)
- [ ] `ToolRuntime`: `Read`, `Glob`, `Grep`, `Edit`, `Write`, `Bash` — **hammasi mavjud `PermissionManager`, `validatePathWithinRoot`, `redactSecrets`, diff preview** orqali (xavfsizlik qoidalari Claude bilan bir xil).
- [ ] Tool-loop: model → tool_call → ruxsat kartasi → natija → model (maks. N aylanish, to‘xtatish/AbortController).
- [ ] Streaming (SSE) → `assistant_text_delta`, `tool_started/completed`, `usage_updated` ga o‘girish.
- [ ] Narx/token hisobi (provayder `usage` maydonidan; narxlar jadvali sozlanadigan).
- [ ] Xatolarni `mapAgentError` kategoriyalariga moslash (401/429/5xx, kontekst to‘lishi).
- [ ] Sessiya davomi: Claude'da SDK `resume`; boshqalarda xabarlar tarixi `SessionStore`dan qayta yuboriladi (+ kontekstni qisqartirish).
- Qabul mezoni: GPT-class model va lokal Ollama modeli bilan "faylni o‘qi → tahrirla → diff ko‘rsat → ruxsat so‘ra" oqimi.

### 3-bosqich — UI
- [ ] Composer'dagi model chip'i provayder bo‘yicha guruhlangan menyuga aylanadi (Claude / OpenAI / Gemini / Lokal…).
- [ ] "Provayder qo‘shish" oynasi: nom, baseUrl, kalit, model ID'lari, "Ulanishni tekshirish".
- [ ] Har bir suhbat o‘z provayderi/modelini eslab qoladi (`StoredSession.provider`).
- [ ] Sarlavha/ikonkalardagi "Claude" so‘zlarini neytrallashtirish (HB AI).

### 4-bosqich — Sifat, xavfsizlik, tarqatish
- [ ] Kichik modellar uchun "tool-calling zaif" ogohlantirishi va xavfsiz default (`Bash` doim so‘raydi).
- [ ] Provayder bo‘yicha maxfiylik eslatmasi (kod qaysi serverga ketayotgani ko‘rsatiladi; lokal = "hech qayerga ketmaydi").
- [ ] **Yengil build**: Claude'siz (`claude` binary'siz) ~2 MB `.vsix` — faqat OpenAI-mos provayderlar. Release'da alohida fayl: `hb-ai-lite-<versiya>.vsix` (barcha platformalar uchun bitta).
- [ ] Testlar: provayder uchun mock server (SSE) bilan integratsiya testlari; ToolRuntime uchun yo‘l/ruxsat testlari.
- [ ] Hujjatlar: har bir mashhur provayder uchun sozlash yo‘riqnomasi.

## 5. Xavfsizlik talablari (har bir provayder uchun majburiy)
1. Kalitlar faqat SecretStorage'da, provayder bo‘yicha alohida; log/UI/diskka chiqmaydi (`redactSecrets` har qanday provayder kalitlari naqshlarini ham qamrab oladigan qilib kengaytiriladi: `sk-`, `AIza…`, `gsk_…` va h.k.).
2. `baseUrl` ni foydalanuvchi bergan bo‘lsa — kod/kalit shu serverga ketishi aniq ogohlantiriladi; `http://` faqat `localhost` uchun.
3. `ToolRuntime` yo‘l tekshiruvi (`validatePathWithinRoot`), `.env`/kalit fayllarini o‘qishni cheklash (`isSensitiveOrIgnoredPath`) — Claude'dagi kabi.
4. Agent buyruqlariga beriladigan muhit `buildChildEnv` orqali tozalanadi (begona token'lar yo‘q).
5. Ishonchsiz papkalarda ishlamaydi (hozirgi `untrustedWorkspaces: false` saqlanadi).
6. Model chiqishi (markdown, fayl yo‘llari, havolalar) hamisha ishonchsiz deb hisoblanadi — hozirgi escape/CSP qoidalari o‘zgarmaydi.

## 6. Xavflar
| Xavf | Yumshatish |
|---|---|
| Boshqa modellarda tool-calling sifati past | Qat’iy JSON-schema, aylanishlar chegarasi, tool natijalarini qisqartirish, "tavsiya etilgan modellar" ro‘yxati |
| Provayderlar orasida streaming/usage formatlari farqi | Provayder adapteri ichida normalizatsiya; mock-server testlari |
| Tool'larni o‘zimiz yozish = yangi xavfsizlik yuzasi | Mavjud `PermissionManager` ni majburiy darvoza qilish; Bash doim tasdiq; yo‘l testlari |
| Katta hajm (`claude` binary) | Lite build (4-bosqich) |
| Narx/limit hisobi noto‘g‘ri | Narxlar sozlanadigan jadval; noma’lum model uchun narx ko‘rsatilmaydi |

## 7. Foydalanuvchidan kerakli qarorlar
1. Birinchi navbatda qaysi provayderlar? (taklif: OpenAI, Gemini, DeepSeek, **Ollama lokal**)
2. 1-bosqich (proksi/baseUrl) kerakmi yoki to‘g‘ridan 2-bosqichdan boshlaymizmi?
3. Yengil (Claude'siz) build kerakmi yoki bitta katta `.vsix` yetarlimi?
4. Mahsulot nomi/ikonka: "HB AI" ko‘p provayderli brend sifatida qoladimi?

## 8. Taxminiy hajm
0-bosqich ~1–2 kun · 1-bosqich ~1 kun · 2-bosqich ~1–1.5 hafta (asosiy qism) · 3-bosqich ~3–4 kun · 4-bosqich ~3–5 kun.
