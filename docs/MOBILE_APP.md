# ربط تطبيق الفلاتر (hr_app) بالنظام

الواجهة: `/api/mobile/v1/*` (ملف `routes/mobile.js`). كل رد ناجح `{ "data": ... }` والخطأ `{ "error": "..." }`.

## التشغيل
```
flutter pub get
flutter run --dart-define=API_BASE_URL=https://دومين-النظام/api/mobile/v1
```
محاكي أندرويد مع سيرفر محلي: `http://10.0.2.2:3000/api/mobile/v1`. للتجربة بدون سيرفر: `--dart-define=USE_MOCK=true`.

## المسارات
auth: login (اسم مستخدم/بريد/موبايل) · register (بانتظار موافقة المدير) · forgot-password (طلب للإدارة) · logout
me · me/details · me/password · me/ping (الموقع المباشر)
schedule · attendance/punch (in/out + selfie + lat/lng) · schedule/history · attendance/corrections
dashboard · requests (GET/POST) · claims · penalties · assignments · adjustments · payroll · notifications · notifications/settings · employees

## حدود معروفة
- بصمة الوجه: التطبيق مش بيبعت descriptor، فلازم «مطابقة الوجه» تكون مقفولة في موعد عمل موظفي الموبايل.
- المرفقات (مطالبات/تصحيحات) مش بتترفع حالياً.
- نسيت كلمة المرور: بيوصل طلب للإدارة وهي تدي كلمة مؤقتة، ولازم الموظف يغيّرها من الموقع أول مرة.
- طلب تصحيح الحضور بيوصل للمدير كطلب، وهو اللي يعدّل الحضور يدوياً.
- مفيش إشعارات Push (FCM). الموقع المباشر بيتبعت كل دقيقتين والتطبيق مفتوح.
