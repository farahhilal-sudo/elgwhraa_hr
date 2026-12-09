# ربط تطبيق Flutter بنظام الموارد البشرية

السيرفر بيتعامل بـ **REST + JSON** وتسجيل الدخول بـ **JWT** (Bearer)، فمفيش حاجة تتغيّر في الباك إند عشان فلاتر يشتغل. الحزمة الجاهزة في `flutter_client/` (حزمة Dart اسمها `hr_api`).

## التركيب
في `pubspec.yaml` بتاع التطبيق:
```yaml
dependencies:
  hr_api:
    path: ../hr-repo/flutter_client   # أو انسخ فولدر flutter_client جوه مشروعك
  geolocator: ^13.0.0               # الموقع
  image_picker: ^1.1.0              # السيلفي (أو camera)
  flutter_secure_storage: ^9.2.0    # حفظ الـ token
```
```dart
final api = HrApi('https://رابط-السيرفر', token: savedToken, onUnauthorized: goToLogin);
final user = await api.login(username, password);   // وخزّن api.token
```

## قواعد عامة
| البند | القيمة |
|---|---|
| العنوان | `https://<server>/api/...` (لازم HTTPS في الإنتاج) |
| الدخول | `POST /api/login` ← `{token, user}`، الـ token صالح 30 يوم، وبيتلغي لو اتغيّرت كلمة المرور |
| كل الطلبات | `Authorization: Bearer <token>` + `Content-Type: application/json` |
| تسجيل الحضور | لازم الهيدر `x-app-mode: 1` (الحزمة بتبعته لوحدها) |
| الأخطاء | كود 4xx/5xx وجسم `{"error": "رسالة عربي جاهزة للعرض"}` |
| 401 | الجلسة انتهت ← ارجع لشاشة الدخول |
| 403 + `must_change` | كلمة مرور مؤقتة ← اعرض شاشة تغيير كلمة المرور (`changePassword`) قبل أي حاجة تانية |
| الوقت | السيرفر هو المرجع (توقيت الشركة)، ما تعتمدش على ساعة الموبايل |

## الدوال في `HrApi` وعناوينها
| الدالة | الطلب |
|---|---|
| `login / changePassword / me / profile` | `POST /login`، `POST /me/password`، `GET /me`، `GET /app/profile` |
| `punch('in' \| 'out', ...)` | `POST /attendance/punch` |
| `attendanceMine(month)` / `history(month)` | `GET /attendance/mine?month=`، `GET /app/history?month=` |
| `penaltiesMine(from, to)` | `GET /att/penalties/mine?from=&to=` |
| `ping(lat, lng)` | `POST /me/ping` |
| `requestsMine / createRequest / meta` | `GET /requests/mine`، `POST /requests`، `GET /meta` |
| `payrollMine(month) / payrollHistory(year)` | `GET /payroll/mine?month=`، `GET /payroll/mine/history?year=` |
| `loansMine / adjustments` | `GET /loans/mine`، `GET /app/adjustments` |
| `breaks / startBreak / endBreak` | `GET /app/breaks`، `POST /app/breaks/start`، `/end` |
| `assignments / announcements / directory` | `GET /app/assignments`، `/app/announcements`، `/app/directory` |
| `notifications / markNotificationsRead` | `GET /app/notifications`، `POST /notifications/read` |

## تسجيل الحضور والانصراف (`punch`)
- يحتاج: **الموقع** (`lat/lng`) و**سيلفي JPEG**. لو الموظف خارج نطاق مواقعه أو خارج موعد العمل السيرفر بيرفض برسالة عربي (`ApiException.message`).
- **حجم الصورة:** الحد الأقصى حوالي **120KB** (160 ألف حرف base64). صغّرها لعرض ~480px وجودة ~70 قبل الإرسال (`image_picker` فيه `maxWidth` و`imageQuality`).
- **التسجيل مفتوح** قبل بداية الوردية بنص ساعة. ساعات العمل بتتعدّ من بداية الوردية، والتأخير بيأجّل نهاية اليوم بنفس مدته.
- **بصمة الوجه:** النظام على الويب بيحسب بصمة الوجه بمكتبة face-api.js (128 رقم)، وتطبيق فلاتر **مش هيقدر يطلّع بصمة متوافقة**. عندك حلّين:
  1. تقفل «بصمة الوجه» في موعد العمل للموظفين اللي هيسجّلوا من تطبيق فلاتر (الإعدادات ← الحضور ← مواعيد العمل). السيلفي بيتحفظ كصورة إثبات.
  2. بعدين نضيف مطابقة وجه على السيرفر تستقبل الصورة نفسها، وده شغل إضافي في الباك إند.

## الموقع المباشر في الخلفية (اللي ما كانش ينفع على الويب)
الباك إند جاهز: `POST /api/me/ping` بياخد `{lat, lng, acc}` ويرد `{tracking: true|false}`. بيحفظ آخر نقطة بس، وبيقول `false` (ويمسح النقطة) لما الموظف يسجّل انصراف. صفحة **الحضور ← الخريطة المباشرة** بتعرضها تلقائي وبتفضّلها على موقع الحضور لو حديثة (آخر 10 دقايق).

اللي محتاج تعمله في تطبيق فلاتر:
1. بعد `punch('in')` ابدأ خدمة خلفية بتنادي `ping` كل 60 ثانية. وبعد `punch('out')` أو لما `ping` يرجّع `false` اوقفها.
2. **أندرويد:** foreground service مع إشعار دائم («بنشارك موقعك أثناء الدوام»). استخدم `flutter_background_service` أو `geolocator` بـ `AndroidSettings(foregroundNotificationConfig: ...)`. الصلاحيات: `ACCESS_FINE_LOCATION` و`ACCESS_BACKGROUND_LOCATION` و`FOREGROUND_SERVICE_LOCATION`.
3. **iOS:** صلاحية «Always» + `UIBackgroundModes: location` + نص `NSLocationAlwaysAndWhenInUseUsageDescription` واضح.
4. اطلب موافقة الموظف صراحة قبل التفعيل، واتأكد إن التتبع أثناء الدوام بس مسموح في لوائح الشركة والقانون عندكم.

مثال لحلقة الإرسال (بسيطة):
```dart
Timer.periodic(const Duration(seconds: 60), (t) async {
  final p = await Geolocator.getCurrentPosition(locationSettings: const LocationSettings(accuracy: LocationAccuracy.medium));
  final still = await api.ping(p.latitude, p.longitude, accuracy: p.accuracy);
  if (!still) t.cancel();
});
```

## تطبيق الموبايل `/api/mobile/v1` (الرد دايماً `{ "data": ... }`)
| الطلب | الوصف |
|---|---|
| `GET /me` | بيرجّع `is_admin` و`can_approve`؛ لو `is_admin` التطبيق بيفتح واجهة المالك (لوحة المعلومات، الطلبات، الموظفون، القائمة) من غير تاب الجدول |
| `GET /loans` | قروضي: طلبات القروض (pending/rejected) + القروض الموافق عليها بأقساطها (`schedule`, `paid`, `remaining`) |
| `POST /loans` | طلب قرض `{amount, installments, reason}` ← بيتسجل كطلب نوع `loan` فيظهر في الموقع «الطلبات ← وارد ← قرض» وعند المدير في التطبيق |
| `GET /admin/dashboard` | أرقام اليوم: `employees, on_time, late, day_off, no_punch, on_leave, absent, pending_requests` (صلاحية `dashboard.view`) |
| `GET /admin/requests?status=pending` | الطلبات الواردة بكل أنواعها (صلاحية `requests.view_all`) |
| `POST /admin/requests/:id/approve` / `/reject` | قبول/رفض (صلاحية `requests.approve`). قبول القرض بيعمل أقساط شهرية متساوية بعدد الأقساط المطلوبة (التخصيص الكامل من الموقع) |
| `GET /admin/employees?date=YYYY-MM-DD` | الموظفون مع الوردية ووقت الحضور والانصراف في اليوم (صلاحية `employees.view`) |

## ملاحظات
- **الإشعارات الفورية (Push/FCM) غير موجودة** في الباك إند حاليًا. التطبيق يقرأ `unread` من `GET /me` و`GET /app/notifications` (polling عند فتح التطبيق). لو عايز Push حقيقي نضيف FCM في السيرفر.
- **Flutter Web:** السيرفر ما فيهوش CORS. التطبيق المحمول مش محتاجه. لو هتبني نسخة ويب من فلاتر على دومين تاني لازم نضيف `cors` للسيرفر.
- **أندرويد:** استخدم HTTPS. لو بتجرّب على سيرفر محلي HTTP فعّل `android:usesCleartextTraffic="true"` في وضع التطوير بس.
- الحزمة ما اتجرّبتش بـ Flutter فعلي (مفيش Dart SDK في بيئة العمل)، اتكتبت على أساس عناوين السيرفر الموجودة.
