# واجهات البرمجة (API)

كل الخدمات بتتكلم JSON. الخدمات الداخلية بتحتاج هيدر `x-internal-key`.

## الخادم المركزي — http://localhost:4000

| Method | Path | الوصف | Auth |
|---|---|---|---|
| POST | `/api/auth/login` | `{phone, password}` → `{token, user, balance}` | — |
| POST | `/api/auth/logout` | إنهاء الجلسة | Bearer |
| GET | `/api/me` | بيانات المستخدم + الرصيد + حالة الإيقاف | Bearer |
| GET | `/api/network` | حالة البنكين والـ IPN وزمن الاستجابة | Bearer |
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
| GET | `/health` | حالة الشبكة + البنكين |
| POST | `/v1/directory` | تسجيل حساب في دليل الشبكة |
| GET | `/v1/resolve?phone=` / `?name=` | البحث في الدليل |
| POST | `/v1/transfers` | تنفيذ تحويل (خصم + إيداع + تسوية) |
| GET | `/v1/transfers/:reference` | حالة رسالة تحويل |

## بنك (A و B) — 4201 / 4202

| Method | Path | الوصف |
|---|---|---|
| GET | `/health` | صحة البنك وعدد الحسابات |
| GET | `/internal/accounts/:acc` | بيانات الحساب والرصيد |
| GET | `/internal/accounts/:acc/ledger` | دفتر اليومية |
| GET | `/internal/lookup?phone=` | بحث بالرقم |
| POST | `/internal/accounts` | إنشاء حساب (تجهيز بيانات) |
| POST | `/internal/debit` | خصم (idempotent) |
| POST | `/internal/credit` | إيداع (idempotent) |
| POST | `/internal/reverse` | عكس خصم |
