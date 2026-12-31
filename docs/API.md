# واجهات البرمجة (API)

كل الخدمات بتتكلم JSON. الخدمات الداخلية بتحتاج هيدر `x-internal-key`.

الجداول دي متولّدة من تسجيل المسارات في الكود نفسه (٣١ ديسمبر ٢٠٢٦): `src/central/app.ts` لواجهات
العميل، `src/central/admin.ts` للكونسول، `src/ipn/app.ts` للشبكة، و`src/bank-core/app.ts` للبنوك.
كل مسار مسجّل في الكود موجود هنا، والوصف التفصيلي لكل طلب ورد موجود في الكود اللي بيخدمه.

## المصادقة

- كل `/api/...` ما عدا `login` و`register` و`forgot` و`reset` و`/api/demo/accounts` بيتطلب
  `Authorization: Bearer <token>`.
- كل `/api/admin/...` بيعدّي على `requireUser` ثم `requireAdmin`.
- كل `/internal/...` في البنوك، وكتابات `/v1/...` في الـIPN، بتتطلب هيدر `x-internal-key`.

## الخادم المركزي — واجهات العميل (47 مسار)

| Method | Path |
|---|---|
| GET | `/health` |
| POST | `/api/auth/login` |
| POST | `/api/auth/register` |
| POST | `/api/auth/forgot` |
| POST | `/api/auth/reset` |
| POST | `/api/auth/logout` |
| POST | `/api/me/password` |
| GET | `/api/me` |
| GET | `/api/network` |
| GET | `/api/resolve` |
| GET | `/api/beneficiaries` |
| POST | `/api/beneficiaries` |
| PATCH | `/api/beneficiaries/:id` |
| DELETE | `/api/beneficiaries/:id` |
| POST | `/api/transfers` |
| GET | `/api/transfers/:id` |
| GET | `/api/transactions` |
| POST | `/api/me/deposit` |
| POST | `/api/me/withdraw` |
| POST | `/api/me/statement` |
| GET | `/api/me/qr` |
| GET | `host` |
| GET | `/api/alerts` |
| POST | `/api/alerts/:id/release` |
| GET | `/api/demo/accounts` |
| POST | `/api/demo/reset` |
| GET | `/api/events` |
| GET | `/api/me/key` |
| GET | `/api/me/key/demo` |
| POST | `/api/me/key/request` |
| POST | `/api/me/key` |
| GET | `/api/me/pin` |
| POST | `/api/me/pin` |
| POST | `/api/me/pin/verify` |
| POST | `/api/me/pin/demo` |
| POST | `/api/me/pin/otp/request` |
| POST | `/api/me/pin/reset` |
| GET | `/api/me/savings` |
| POST | `/api/me/savings/reveal` |
| POST | `/api/me/savings` |
| POST | `/api/me/savings/:id/release` |
| GET | `/api/me/limit` |
| POST | `/api/me/limit/request` |
| POST | `/api/me/limit/confirm` |
| GET | `/api/me/sessions` |
| POST | `/api/me/sessions/:id/end` |
| POST | `/api/me/sessions/end-others` |

## الخادم المركزي — الكونسول (37 مسار)

| Method | Path |
|---|---|
| GET | `/api/admin/tts` |
| GET | `/api/admin/overview` |
| GET | `/api/admin/live` |
| GET | `/api/admin/incidents` |
| POST | `/api/admin/ask-log` |
| GET | `/api/admin/ask-log` |
| GET | `/api/admin/rules` |
| POST | `/api/admin/rules/:rule` |
| GET | `/api/admin/queue` |
| GET | `/api/admin/alerts/:id/detail` |
| POST | `/api/admin/alerts/:id/review` |
| POST | `/api/admin/alerts/:id/release` |
| POST | `/api/admin/alerts/:id/close` |
| POST | `/api/admin/alerts/:id/confirm` |
| GET | `/api/admin/simulate` |
| POST | `/api/admin/simulate` |
| POST | `/api/admin/simulate/clear` |
| GET | `/api/admin/users` |
| POST | `/api/admin/users` |
| POST | `/api/admin/users/:id/transfer-key` |
| PATCH | `/api/admin/users/:id` |
| POST | `/api/admin/users/:id/unlock` |
| DELETE | `/api/admin/users/:id` |
| GET | `/api/admin/alerts` |
| POST | `/api/admin/alerts/:id/ack` |
| POST | `/api/admin/users/:id/review` |
| GET | `/api/admin/transfers` |
| GET | `/api/admin/logs` |
| GET | `/api/admin/reconciliation` |
| POST | `/api/admin/reconciliation` |
| GET | `/api/admin/reconciliation/runs` |
| GET | `/api/admin/transfers.csv` |
| GET | `/api/admin/logs.csv` |
| GET | `/api/admin/reconciliation/runs/:id.csv` |
| GET | `/api/admin/savings/pots` |
| POST | `/api/admin/savings/:id/mature` |
| POST | `/api/admin/users/:id/age` |

## شبكة IPN — http://localhost:4100 (6 مسار)

| Method | Path |
|---|---|
| GET | `/health` |
| POST | `/v1/directory` |
| GET | `/v1/directory` |
| GET | `/v1/resolve` |
| POST | `/v1/transfers` |
| GET | `/v1/transfers/:reference` |

## البنوك (A–E) — 4201–4205 (10 مسار)

| Method | Path |
|---|---|
| GET | `/health` |
| GET | `/internal/accounts` |
| GET | `/internal/accounts/:accountNumber` |
| GET | `/internal/lookup` |
| POST | `/internal/accounts` |
| POST | `/internal/debit` |
| POST | `/internal/credit` |
| POST | `/internal/reverse` |
| GET | `/internal/reconciliation` |
| GET | `/internal/accounts/:accountNumber/ledger` |

### أخطاء التحويل
| الكود | HTTP | المعنى |
|---|---|---|
| `INSUFFICIENT_FUNDS` | 409 | الرصيد مش كافي |
| `FRAUD_BLOCKED` | 403 | القاعدة اشتغلت، التحويل اترفض، وتنبيه اتعمل |
| `ACCOUNT_FLAGGED` | 423 | الحساب موقوف من تنبيه سابق |
| `SELF_TRANSFER` | 400 | تحويل لنفس الحساب |
| `RECIPIENT_NOT_FOUND` | 404 | الرقم مش على الشبكة |

## الرصيد والخزينة

مفيش عمود رصيد في أي مكان: رصيد الحساب هو مجموع قيود دفتر اليومية بتاعه
(الإيداع وعكس الخصم بالموجب، والخصم بالسالب). أي فلوس بتدخل حساب جديد
بتيجي من **حساب الخزينة** (`900000000001` في Nile Bank) كتحويل حقيقي
(خصم من الخزينة + إيداع في الحساب) وبيتسجّل في سجل التحويلات: مكافأة
الترحيب 1,000 جنيه عند التسجيل، و500 جنيه رصيد افتتاحي لكل حساب عرض.
الخزينة نفسها اتموّلت مرة واحدة بقيد افتتاحي، ومش مسجّلة في دليل الشبكة
فمحدش يقدر يحوّل لها من التطبيق.
