// مثال مختصر: دخول ثم تسجيل حضور بالموقع والسيلفي.
// يحتاج في تطبيقك: geolocator (الموقع)، image_picker أو camera (السيلفي)، flutter_secure_storage (حفظ الـ token).
import 'dart:typed_data';

import 'package:hr_api/hr_api.dart';

Future<void> demo(Uint8List selfieJpeg, double lat, double lng) async {
  final api = HrApi('https://hr.example.com', onUnauthorized: () {/* ارجع لشاشة الدخول */});
  final user = await api.login('ahmed', 'password');
  if (user['must_change'] == true) await api.changePassword('NewStrongPass#1');

  final me = await api.me();
  final today = me['today']; // null = لسه ما سجّلش حضور اليوم
  final signedIn = today != null && today['check_in'] != null && today['check_out'] == null;

  try {
    await api.punch(signedIn ? 'out' : 'in', lat: lat, lng: lng, photoJpeg: selfieJpeg);
  } on ApiException catch (e) {
    // e.message جاهزة للعرض: «أنت خارج موعد العمل…» / «أنت خارج نطاق العمل…» / «الوجه غير مطابق…»
    print(e.message);
  }
}
