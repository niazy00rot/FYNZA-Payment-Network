# واجهات البرمجة (API)

كل الخدمات بتتكلم JSON. الخدمات الداخلية بتحتاج هيدر `x-internal-key`.

## الخادم المركزي — http://localhost:4000

| Method | Path | الوصف | Auth |
|---|---|---|---|
| POST | `/api/auth/login` | `{phone \| email, password}` → `{token, user, balance}` — the identifier is a mobile number or an email address | — |
| POST | `/api/auth/logout` | إنهاء الجلسة | Bearer |
| GET | `/api/me` | بيانات المستخدم + الرصيد + حالة الإيقاف | Bearer |
| GET | `/api/network` | حالة البنوك والـ IPN وزمن الاستجابة | Bearer |
| GET | `/api/resolve?phone=` | دليل الشبكة بالرقم | Bearer |
| GET | `/api/resolve?name=` | بحث بالاسم | Bearer |
| GET | `/api/beneficiaries` | قائمة المستفيدين | Bearer |
| POST | `/api/beneficiaries` | `{phone}` | Bearer |
| DELETE | `/api/beneficiaries/:id` | حذف مستفيد | Bearer |
| POST | `/api/transfers` | `{amount, phone \| beneficiaryId, note?}` + `Idempotency-Key` | Bearer |
| GET | `/api/transfers/:id` | تفاصيل تحويل | Bearer |
| GET | `/api/transactions?limit=` | السجل (وارد + صادر) | Bearer |
| GET | `/api/alerts` | التنبيهات + حالة الإيقاف | Bearer |
| POST | `/api/alerts/:id/release` | رفع الإيقاف (وضع العرض فقط) | Bearer |
| GET | `/api/events?token=` | SSE للأحداث اللحظية | token |
| GET | `/api/demo/accounts` | حسابات العرض (وضع العرض فقط) | — |
| POST | `/api/demo/reset` | إعادة ضبط حالة العرض | Bearer |
| GET | `/health` | صحة الخادم + الشبكة | — |

### أخطاء التحويل
| الكود | HTTP | المعنى |
|---|---|---|
| `INSUFFICIENT_FUNDS` | 409 | الرصيد مش كافي |
| `FRAUD_BLOCKED` | 403 | القاعدة اشتغلت، التحويل اترفض، وتنبيه اتعمل |
| `ACCOUNT_FLAGGED` | 423 | الحساب موقوف من تنبيه سابق |
| `SELF_TRANSFER` | 400 | تحويل لنفس الحساب |
| `RECIPIENT_NOT_FOUND` | 404 | الرقم مش على الشبكة |

## شبكة IPN — http://localhost:4100

| Method | Path | الوصف |
|---|---|---|
| GET | `/health` | حالة الشبكة + البنوك الخمسة |
| POST | `/v1/directory` | تسجيل حساب في دليل الشبكة |
| GET | `/v1/resolve?phone=` / `?name=` | البحث في الدليل |
| POST | `/v1/transfers` | تنفيذ تحويل (خصم + إيداع + تسوية) |
| GET | `/v1/transfers/:reference` | حالة رسالة تحويل |

## البنوك (A–E) — 4201–4205

| Method | Path | الوصف |
|---|---|---|
| GET | `/health` | صحة البنك وعدد الحسابات |
| GET | `/internal/accounts/:acc` | بيانات الحساب والرصيد |
| GET | `/internal/accounts/:acc/ledger` | دفتر اليومية |
| GET | `/internal/lookup?phone=` | بحث بالرقم |
| POST | `/internal/accounts` | إنشاء حساب (تجهيز بيانات) — يبدأ من صفر، والفلوس بتيجي من تحويل من الخزينة |
| POST | `/internal/debit` | خصم (idempotent) |
| POST | `/internal/credit` | إيداع (idempotent) |
| POST | `/internal/reverse` | عكس خصم |

## الرصيد والخزينة

مفيش عمود رصيد في أي مكان: رصيد الحساب هو مجموع قيود دفتر اليومية بتاعه
(الإيداع وعكس الخصم بالموجب، والخصم بالسالب). أي فلوس بتدخل حساب جديد
بتيجي من **حساب الخزينة** (`900000000001` في Nile Bank) كتحويل حقيقي
(خصم من الخزينة + إيداع في الحساب) وبيتسجّل في سجل التحويلات: مكافأة
الترحيب 1,000 جنيه عند التسجيل، و500 جنيه رصيد افتتاحي لكل حساب عرض.
الخزينة نفسها اتموّلت مرة واحدة بقيد افتتاحي، ومش مسجّلة في دليل الشبكة
فمحدش يقدر يحوّل لها من التطبيق.
