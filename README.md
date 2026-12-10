# HR Portal — نظام موارد بشرية متعدد الشركات

نظام موارد بشرية عربي (RTL) كامل: بوابة موظف، لوحة مدير، لوحة موارد بشرية، وموقع تعريفي عام.
الواجهة مبنية بـ React، والخادم Fastify + Prisma + PostgreSQL، ومصمم من البداية لخدمة أكثر من شركة
(Multi-tenant) بأقل تكلفة تشغيل ممكنة.

```
web/                 الواجهة (React + Vite)
└── server/          الـ API (Fastify + Prisma)
```

---

## المكوّنات

| الطبقة | التقنية |
|---|---|
| الواجهة | React 19 · TypeScript · Vite · React Router (HashRouter) · Zustand · Tailwind CSS 4 |
| الخادم | Node.js 22 · TypeScript · Fastify 5 · Zod |
| قاعدة البيانات | PostgreSQL على Neon + Prisma 7 |
| المصادقة | JWT (Access 15 دقيقة + Refresh قابل للتدوير) · تشفير كلمات المرور بـ scrypt |
| الملفات | تخزين محلي في التطوير، أو S3 متوافق (Neon Object Storage) في الإنتاج |

## التشغيل المحلي

المتطلبات: **Node.js 22** و npm، وحساب Neon مجاني.

### 1. قاعدة البيانات

1. أنشئ مشروعاً في [Neon](https://neon.tech) (المنطقة الأقرب: Frankfurt).
2. من **Connection Details** انسخ رابطين:
   - **Pooled** → `DATABASE_URL`
   - **Direct** (بدون `-pooler`) → `DIRECT_URL`
3. أنشئ ملف `server/.env` من `server/.env.example` واملأ القيم.
   - غيّر `JWT_SECRET` بقيمة عشوائية طويلة:
     ```bash
     node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
     ```
   - اترك `SEED_DEMO=true` في التطوير فقط.

### 2. الخادم

```bash
cd server
npm install
npm run db:migrate     # ينشئ الجداول
npm run db:seed        # بيانات تجريبية (يمسح شركة العرض ويعيد إنشاءها)
npm run dev            # http://localhost:3000
```

### 3. الواجهة

في طرفية أخرى، من جذر المشروع:

```bash
npm install
npm run dev            # http://localhost:5173
```

في التطوير لا تحتاج إلى ضبط `VITE_API_BASE_URL`: Vite يمرر `/api` تلقائياً إلى `http://localhost:3000`.

### الحسابات التجريبية

| الدور | البريد | كلمة المرور |
|---|---|---|
| موظف | `employee@hr.com` | `123456` |
| مدير مباشر | `manager@hr.com` | `123456` |
| موارد بشرية | `admin@hr.com` | `123456` |
| مالك المنصة | `owner@hrportal.local` | `ChangeMe123!` |

> أزرار «تجربة سريعة» في صفحة الدخول تملأ بيانات الحسابات التجريبية فقط. **قبل التسويق:**
> غيّر كلمات المرور، واضبط `SEED_DEMO=false`، ولا تنشر بيانات العرض.

## كيف يعمل تعدد الشركات

- كل صف في قاعدة البيانات مرتبط بـ `tenantId`.
- تسجيل الدخول يحدد الشركة من البريد، أو من `tenant` في جسم الطلب، أو من هيدر `X-Tenant`.
- كل استعلام في الخادم مقيّد بالشركة الحالية؛ لا يمكن قراءة بيانات شركة أخرى حتى مع تغيير الهيدر.
- المستخدم العادي لا يرى رواتب الآخرين، والمدير يرى فريقه، والـ HR يرى كل الشركة.
- الطلبات والموافقات والأرصدة والمستندات كلها معزولة لكل شركة.

## إضافة شركة عميل جديدة

ينشئ الأمر التالي الشركة + أول حساب HR + نسخة من كتالوج الطلبات (31 نوعاً) + أقسام ومسميات أساسية:

```bash
cd server
npm run tenant:create -- \
  --name "اسم الشركة" --slug client \
  --email hr@client.com --admin-name "اسم مسؤول HR"
```

- يطبع كلمة مرور مؤقتة مرة واحدة؛ غيّرها بعد أول دخول.
- رابط الدخول: `https://your-site.pages.dev/?tenant=client#/login`
- الدخول بالبريد يعمل تلقائياً؛ استخدم `?tenant=` فقط إذا تكرر نفس البريد في أكثر من شركة.
- `--departments` و`--positions` لتخصيص القوائم الأولية، و`--password` لاختيار كلمة المرور.
- لتشغيله على قاعدة الإنتاج، ضع `DATABASE_URL` الخاص بالإنتاج في `server/.env` مؤقتاً ثم نفّذ الأمر.

## الأدوار والصلاحيات

| الدور | يستطيع |
|---|---|
| `employee` | تقديم طلباته، متابعة حالتها، إلغاؤها، رؤية ملفه ومستنداته وحضوره ورصيده |
| `manager` | كل ما سبق + اعتماد/رفض طلبات فريقه في مرحلة المدير |
| `admin` | إدارة الموظفين والأقسام وأنواع الطلبات والإعدادات، واعتماد المرحلة النهائية |
| `platform_admin` | صلاحيات إدارية على مستوى المنصة (بدون عرض بيانات شركة أخرى من الواجهة) |

## واجهات API

كل المسارات تحت `/api`:

| المجموعة | المسارات |
|---|---|
| الصحة والمصادقة | `GET /health` · `POST /auth/login` · `POST /auth/refresh` · `POST /auth/logout` · `GET /auth/me` · `POST /auth/change-password` |
| الموظفون | `GET/POST /employees` · `GET/PATCH/DELETE /employees/:id` · `POST /employees/:id/status` · `GET/POST /employees/:id/dependents` · `DELETE /employees/:id/dependents/:dependentId` |
| الطلبات | `GET/POST /requests` · `GET /requests/pending-approvals` · `GET/PATCH /requests/:id` · `POST /requests/:id/approve` · `POST /requests/:id/reject` · `POST /requests/:id/cancel` · `POST /requests/:id/status` |
| أنواع الطلبات | `GET/POST /request-types` · `PATCH/DELETE /request-types/:key` · `POST /request-types/:key/toggle` · `POST/PATCH/DELETE /request-types/:key/fields` |
| الموارد البشرية | `GET/PUT /hr/balances` · `GET /hr/attendance` · `GET /hr/documents` · `DELETE /hr/documents/:id` · `GET /hr/stats` · `GET /hr/notifications` |
| التنظيم والإعدادات | `GET /organization` · `POST/PATCH/DELETE /organization/departments` و `/positions` · `GET/PATCH /settings` · `GET /settings/tenant` |
| الملفات | `POST /uploads` · `GET /uploads/:id/download` · `DELETE /uploads/:id` |

## النشر (بدون تكلفة حتى وصول العملاء)

### الخادم على Render Free

1. أنشئ **Web Service** جديداً واربط المستودع.
2. اضبط:
   - **Root Directory:** `server`
   - **Build Command:** `npm ci && npm run build`
   - **Start Command:** `npm start`
3. أضف متغيرات البيئة من `server/.env.example`، مع:
   - `DATABASE_URL` (Pooled) و `DIRECT_URL` (Direct)
   - `JWT_SECRET` عشوائي طويل
   - `CORS_ORIGIN=https://your-site.pages.dev`
   - `PUBLIC_API_URL=https://your-api.onrender.com`
   - `SEED_DEMO=false`
   - `STORAGE_DRIVER=s3` وبقية متغيرات `S3_*` (لأن قرص Render مؤقت)
4. نفّذ المايغريشن مرة واحدة بعد أول نشر:
   ```bash
   npm run db:deploy
   ```

> الخطة المجانية تنام بعد فترة خمول، وأول طلب بعد النوم قد يستغرق ثواني. التطبيق يضبط مهلة
> الاتصال بقاعدة البيانات لتتحمل استيقاظ Neon.

### الواجهة على Cloudflare Pages

المشروع الحالي `hr-web` على Cloudflare Pages من نوع **Direct Upload** (غير موصول بـGit)،
لذلك النشر يتم بأحد طريقين:

**أ. نشر يدوي بأمر واحد** (يبني ثم يرفع):
```bash
npm run deploy
```
- رابط الـAPI للإنتاج محفوظ في `.env.production` (وهو ملف عام وليس سراً).
- يرفع على مشروع `hr-web` وفرع `main` مباشرة.

**ب. نشر تلقائي عند كل push** (موصى به):
1. أنشئ API Token من Cloudflare: My Profile ← API Tokens ← Create Token ←
   قالب **Edit Cloudflare Workers** أو صلاحية **Cloudflare Pages: Edit**.
   - Account ID: `624b35ca8dac20614248a82664f8c927`
2. في GitHub ← Settings ← Secrets and variables ← Actions، أضف:
   - `CLOUDFLARE_API_TOKEN`
   - `CLOUDFLARE_ACCOUNT_ID`
3. بعدها أي push على `main` يشغّل `.github/workflows/deploy-pages.yml` وينشر تلقائياً.

> ملاحظة: مشروع **Worker** منفصل بنفس الاسم `hr-web` لا يخدم موقع `pages.dev`؛
> يمكن حذفه لتجنّب اللبس، أو استخدامه لاحقاً عند الانتقال إلى Workers.

3. أضف نطاق Cloudflare إلى `CORS_ORIGIN` في الخادم.

### التخزين

- `STORAGE_DRIVER=local` (الافتراضي): مناسب للتطوير فقط.
- `STORAGE_DRIVER=s3`: استخدم Neon Object Storage أو أي خدمة S3 متوافقة. املأ `S3_ENDPOINT`،
  `S3_REGION`، `S3_BUCKET`، والمفاتيح. الملفات الخاصة تُحمَّل عبر الخادم بعد التحقق من الصلاحيات.

## الفحص والاختبارات

```bash
# الواجهة
npm run build

# الخادم
cd server
npm run typecheck
node scripts/smoke.mjs    # يتطلب تشغيل الخادم
node scripts/crud.mjs     # اختبار إضافة/تعديل/حذف الموظفين وأنواع الطلبات
node --env-file=.env scripts/platform-check.mjs   # لوحة المنصة: إنشاء/إيقاف/حذف شركة وعزل البيانات
node scripts/accounts-check.mjs   # دورة حساب الموظف: باسورد مؤقت، تغيير إجباري، إعادة تعيين، واستيراد جماعي
```

> `platform-check` يستخدم `PLATFORM_ADMIN_EMAIL` / `PLATFORM_ADMIN_PASSWORD` إن وُجدا (القيم الافتراضية
> موجودة في السكربت)، وكل السكربتات تحذف البيانات التي تنشئها في النهاية.

## قبل التسويق — قائمة إلزامية

- [ ] **تغيير كلمة مرور قاعدة بيانات Neon** (تم تسريبها في محادثة سابقة).
- [ ] توليد `JWT_SECRET` جديد وقوي، وعدم مشاركته.
- [ ] `SEED_DEMO=false` في الإنتاج؛ أمر `db:seed` يرفض العمل عندها (استخدم `tenant:create` للعملاء).
- [ ] حذف بيانات العرض من قاعدة الإنتاج إن كانت موجودة.
- [ ] تغيير كلمات مرور الحسابات التجريبية أو حذفها.
- [ ] ضبط `CORS_ORIGIN` على نطاق الواجهة فقط.
- [ ] إنشاء شركة العميل الأولى بحساب HR خاص بها (وليست شركة العرض).
- [ ] أخذ موافقة العميل كتابياً على التسويق باسمه/بياناته.
- [ ] استبدال بريد وهاتف التواصل في `src/pages/website/ContactPage.tsx` ببياناتك الحقيقية؛
      نموذج التواصل يفتح تطبيق البريد لديك ولا يرسل من الخادم.
- [ ] مراجعة الأسعار والمزايا في صفحات التسويق قبل النشر (لا يوجد نظام دفع بعد).

## قيود معروفة

- إشعارات البريد غير مفعّلة بعد (تحتاج Resend أو مزوّد SMTP).
- «نسيت كلمة المرور» غير منفّذ كرابط ذاتي؛ يستطيع الـ HR إعادة تعيين كلمة مرور الموظف مؤقتاً،
  وكل موظف يستطيع تغيير كلمته من قائمة الحساب أعلى الصفحة.
- تصدير التقارير CSV يتم في المتصفح من البيانات المحمّلة.
- لا توجد فواتير/اشتراكات دفع؛ إدارة العملاء يدوية حالياً.
- إنشاء شركة جديدة يتم حالياً من مالك المنصة/قاعدة البيانات؛ لا توجد صفحة تسجيل ذاتي.
