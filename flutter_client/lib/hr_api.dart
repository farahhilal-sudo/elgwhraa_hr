/// hr_api — عميل REST لنظام الموارد البشرية.
/// الاستخدام الأساسي:
///   final api = HrApi('https://hr.example.com');
///   await api.login('user', 'pass');           // بيحفظ الـ token جوه الكائن (خزّنه إنت في flutter_secure_storage)
///   final me = await api.me();
///   await api.punch('in', lat: .., lng: .., photoJpeg: bytes);
library hr_api;

import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:http/http.dart' as http;

/// خطأ جاي من السيرفر: [message] بالعربي جاهز يتعرض للمستخدم.
class ApiException implements Exception {
  ApiException(this.status, this.message);
  final int status;
  final String message;

  /// الجلسة انتهت أو الحساب اتقفل: ودّي المستخدم لشاشة الدخول.
  bool get isUnauthorized => status == 401;
  @override
  String toString() => message;
}

class HrApi {
  HrApi(String baseUrl, {this.token, http.Client? client, this.onUnauthorized})
      : baseUrl = baseUrl.replaceAll(RegExp(r'/+$'), ''),
        _http = client ?? http.Client();

  final String baseUrl;
  final http.Client _http;

  /// الـ JWT (صلاحيته 30 يوم). خزّنه بشكل آمن واديه للكونستركتور عند فتح التطبيق.
  String? token;

  /// بيتنادى لما السيرفر يرد 401 (اعمل تسجيل خروج وارجع لشاشة الدخول).
  final void Function()? onUnauthorized;

  // ---------- أساسيات ----------
  Future<dynamic> _send(String method, String path, {Map<String, String>? query, Object? body}) async {
    final uri = Uri.parse('$baseUrl/api$path').replace(queryParameters: query);
    final headers = <String, String>{
      'Content-Type': 'application/json; charset=utf-8',
      'Accept': 'application/json',
      // لازم لتسجيل الحضور والانصراف: السيرفر بيقبله من «التطبيق» بس
      'x-app-mode': '1',
      if (token != null) 'Authorization': 'Bearer $token',
    };
    final enc = body == null ? null : utf8.encode(jsonEncode(body));
    http.Response r;
    try {
      final Future<http.Response> req;
      switch (method) {
        case 'GET':
          req = _http.get(uri, headers: headers);
        case 'POST':
          req = _http.post(uri, headers: headers, body: enc);
        case 'PUT':
          req = _http.put(uri, headers: headers, body: enc);
        case 'DELETE':
          req = _http.delete(uri, headers: headers);
        default:
          throw ArgumentError(method);
      }
      r = await req.timeout(const Duration(seconds: 30));
    } on TimeoutException {
      throw ApiException(0, 'انتهت مهلة الاتصال، حاول تاني');
    } on http.ClientException {
      throw ApiException(0, 'تعذّر الاتصال بالسيرفر، تأكد من الإنترنت');
    }
    dynamic data;
    try {
      data = r.body.isEmpty ? null : jsonDecode(utf8.decode(r.bodyBytes));
    } catch (_) {
      data = null;
    }
    if (r.statusCode >= 200 && r.statusCode < 300) return data;
    if (r.statusCode == 401 && token != null) onUnauthorized?.call();
    final msg = data is Map && data['error'] is String ? data['error'] as String : 'خطأ غير متوقع (${r.statusCode})';
    throw ApiException(r.statusCode, msg);
  }

  Future<Map<String, dynamic>> _map(Future<dynamic> f) async => Map<String, dynamic>.from(await f as Map);
  Future<List<dynamic>> _list(Future<dynamic> f) async => List<dynamic>.from(await f as List);

  // ---------- الدخول والحساب ----------
  /// بيرجّع بيانات المستخدم ويحفظ [token]. لو الحساب عليه كلمة مرور مؤقتة، `user.must_change == true`.
  Future<Map<String, dynamic>> login(String username, String password) async {
    final r = await _map(_send('POST', '/login', body: {'username': username, 'password': password}));
    token = r['token'] as String?;
    return Map<String, dynamic>.from(r['user'] as Map);
  }

  void logout() => token = null;

  /// المستخدم + سجل اليوم (`today`) + `today_date` + `unread` + الإعدادات.
  Future<Map<String, dynamic>> me() => _map(_send('GET', '/me'));

  /// بيرجّع token جديد ويحفظه.
  Future<void> changePassword(String newPassword) async {
    final r = await _map(_send('POST', '/me/password', body: {'new_password': newPassword}));
    if (r['token'] is String) token = r['token'] as String;
  }

  Future<Map<String, dynamic>> profile() => _map(_send('GET', '/app/profile'));

  // ---------- الحضور والانصراف ----------
  /// [type] = 'in' | 'out'. الصورة JPEG (سيلفي) لازم تكون صغيرة: حوالي 480px وجودة 70 (الحد ~120KB).
  /// [faceDescriptor] = 128 رقم لو موعد العمل بيطلب بصمة الوجه (شوف docs/MOBILE_API.md).
  Future<Map<String, dynamic>> punch(
    String type, {
    double? lat,
    double? lng,
    required Uint8List photoJpeg,
    List<double>? faceDescriptor,
  }) =>
      _map(_send('POST', '/attendance/punch', body: {
        'type': type,
        'lat': lat,
        'lng': lng,
        'photo': 'data:image/jpeg;base64,${base64Encode(photoJpeg)}',
        if (faceDescriptor != null) 'descriptor': faceDescriptor,
      }));

  /// حضور شهر (YYYY-MM).
  Future<Map<String, dynamic>> attendanceMine(String month) => _map(_send('GET', '/attendance/mine', query: {'month': month}));

  Future<Map<String, dynamic>> history(String month) => _map(_send('GET', '/app/history', query: {'month': month}));

  /// الجزاءات في فترة (YYYY-MM-DD).
  Future<dynamic> penaltiesMine(String from, String to) => _send('GET', '/att/penalties/mine', query: {'from': from, 'to': to});

  // ---------- الموقع المباشر ----------
  /// ابعت موقعك كل ~60 ثانية طول ما إنت مسجّل حضور. لو الرد `tracking == false` اوقف الخدمة (إنت سجّلت انصراف).
  Future<bool> ping(double lat, double lng, {double? accuracy}) async {
    final r = await _map(_send('POST', '/me/ping', body: {'lat': lat, 'lng': lng, 'acc': accuracy}));
    return r['tracking'] == true;
  }

  // ---------- الطلبات ----------
  Future<dynamic> requestsMine() => _send('GET', '/requests/mine');

  /// [type] زي: leave, sick, overtime, permission, loan... (شوف GET /meta). التواريخ YYYY-MM-DD.
  Future<Map<String, dynamic>> createRequest({
    required String type,
    String? fromDate,
    String? toDate,
    num hours = 0,
    num amount = 0,
    String reason = '',
    Map<String, dynamic> meta = const {},
  }) =>
      _map(_send('POST', '/requests', body: {
        'type': type,
        'from_date': fromDate,
        'to_date': toDate ?? fromDate,
        'hours': hours,
        'amount': amount,
        'reason': reason,
        'meta': meta,
      }));

  Future<Map<String, dynamic>> meta() => _map(_send('GET', '/meta'));

  // ---------- المرتب والقروض ----------
  Future<Map<String, dynamic>> payrollMine(String month) => _map(_send('GET', '/payroll/mine', query: {'month': month}));
  Future<dynamic> payrollHistory(int year) => _send('GET', '/payroll/mine/history', query: {'year': '$year'});
  Future<dynamic> loansMine() => _send('GET', '/loans/mine');
  Future<dynamic> adjustments() => _send('GET', '/app/adjustments');

  // ---------- استراحات وتكليفات وإشعارات ----------
  Future<dynamic> breaks() => _send('GET', '/app/breaks');
  Future<dynamic> startBreak() => _send('POST', '/app/breaks/start', body: {});
  Future<dynamic> endBreak() => _send('POST', '/app/breaks/end', body: {});
  Future<dynamic> assignments() => _send('GET', '/app/assignments');
  Future<dynamic> announcements() => _send('GET', '/app/announcements');
  Future<dynamic> directory() => _send('GET', '/app/directory');
  Future<dynamic> notifications() => _send('GET', '/app/notifications');
  Future<void> markNotificationsRead() async => _send('POST', '/notifications/read', body: {});

  void close() => _http.close();
}
