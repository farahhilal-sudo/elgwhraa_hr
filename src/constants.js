'use strict';
/* src/constants.js — ثوابت: الصلاحيات وأنواع الطلبات والإعدادات الافتراضية */


/* ---------------- الصلاحيات ---------------- */
const PERMISSIONS = {
  'dashboard.view': 'عرض لوحة المعلومات',
  'employees.view': 'عرض الموظفين',
  'employees.manage': 'إضافة وتعديل الموظفين',
  'attendance.view_all': 'عرض حضور الجميع',
  'attendance.edit': 'تعديل سجلات الحضور',
  'requests.view_all': 'عرض طلبات الجميع',
  'requests.approve': 'قبول ورفض الطلبات',
  'payroll.view': 'عرض المرتبات',
  'payroll.manage': 'إدارة الخصومات والمكافآت',
  'reports.view': 'عرض التقارير',
  'settings.manage': 'تعديل إعدادات النظام',
};
const REQUEST_TYPES = {
  overtime: 'وقت إضافي',
  permission: 'إذن',
  annual_leave: 'إجازة سنوية',
  sick_leave: 'إجازة مرضية',
  emergency_leave: 'إجازة طارئة',
  work_mission: 'مهمة عمل',
  shift_change: 'تغيير وردية',
  attendance_edit: 'طلب تعديل حضور',
};
// day_off / day_holiday: عطلة لموظف في يوم معيّن من شاشة تعديل الحضور (مش نوع طلب بيتقدّم) — مدفوعة ومن غير خصم
const LEAVE_TYPES = ['annual_leave', 'sick_leave', 'emergency_leave', 'work_mission', 'unpaid_leave', 'day_off', 'day_holiday'];
// أنواع إضافية بيقدمها الموظف نفسه
Object.assign(REQUEST_TYPES, { unpaid_leave: 'إجازة بدون مرتب', unpaid_permission: 'إذن بدون مرتب', ignore_exception: 'تجاهل استثناء', expense: 'مطالبة نفقات', loan: 'قرض', shift_swap: 'تبادل ورديات', leave_swap: 'تبادل إجازات' });
// أنواع بيبدأها المدير/الموارد البشرية (محتاجة صلاحية requests.approve) وليها أثر لما تتقبل
const MGR_TYPES = { bonus_req: 'مكافأة', deduction_req: 'خصم', allowance_req: 'صرف بدل', join_req: 'انضمام', suspend_req: 'إيقاف', transfer_req: 'تحويل', schedule_req: 'جدول', bulk_req: 'طلب جماعي', penalty_req: 'جزاء' };
const ALL_TYPES = { ...REQUEST_TYPES, ...MGR_TYPES };
const AMOUNT_TYPES = ['expense', 'loan', 'bonus_req', 'deduction_req', 'allowance_req', 'penalty_req'];
const ON_BEHALF = ['bonus_req', 'deduction_req', 'allowance_req', 'suspend_req', 'transfer_req', 'schedule_req'];

const DEFAULT_SETTINGS = {
  company_name: 'GWHRAA HR',
  penalty_days_divisor: '30', // لما الجزاءات على الأساسي: أجر اليوم = الأساسي ÷ الرقم ده (ثابت 30)
  leave_start_year: '0', // أول سنة بيتطبق فيها ترحيل/تحويل رصيد الإجازات (بيتضبط تلقائي على السنة الجاية أول تشغيل)
  penalty_base_cap: '3000', // حد أقصى لأساس الجزاءات بالجنيه شهرياً (0 = بدون حد). موارد بتستخدم 3000: أساسي 4000 ← الجزاء على 3000
  penalty_basis: 'basic', // الجزاءات (تأخير/انصراف مبكر/غياب) بتتحسب على: 'basic' = الأساسي بس، 'total' = الأساسي + البدلات
  timezone: 'Africa/Cairo',
  work_lat: '',
  work_lng: '',
  radius_m: '150',
  grace_minutes: '5',
  face_threshold: '0.5',
  weekend_days: '5,6', // الجمعة والسبت (0=الأحد)
  signup_enabled: '1', // السماح بإنشاء حساب جديد من صفحة الدخول (بيحتاج موافقة المدير)
  late_factor: '1',
  absence_factor: '1',
  overtime_factor: '2',
  task_penalty_on: '1', // جزاء تأخير المهام: طلب تلقائي للمدير لما الموظف يتأخر في تسليم المهمة
  task_penalty_days: '0.5', // قيمة الجزاء بالأيام (× أجر اليوم)
  wage_days_mode: 'month', // أجر اليوم في المرتب = إجمالي المرتب ÷ عدد أيام الشهر الفعلي ('month') أو ÷ رقم ثابت ('fixed')
  wage_days_fixed: '30', // الرقم الثابت لو الوضع 'fixed'
  adjust_days_divisor: '26', // قيمة اليوم في المكافآت والجزاءات والخصومات بالأيام = المرتب ÷ الرقم ده
  absence_on: '1', // الغياب بيتخصم (للموظفين اللي مواعيدهم مش مربوطة بسياسة جزاءات)
  absence_rep: '[]', // مستويات تكرار الغياب [{from, mult}]
  absence_approval: '0', // 1 = خصم الغياب بيستنى موافقة المدير
  absence_rank: '1', // 1 = الغياب الملغي ما بيتحسبش في ترتيب التكرار
  overtime_minute_rate: '0', // قيمة الدقيقة الإضافية بالجنيه (لو مفيش سياسة إضافي مربوطة بالوردية). صفر = أجر الساعة × المعامل
  overtime_auto_approve: '0', // 0 (الافتراضي) = الإضافي بعد نهاية الشفت بيتبعت طلب للمدير يقبله/يرفضه. 1 = اعتماد تلقائي فوراً
  country: 'Egypt',
  currency: 'EGP',
  language: 'arabic',
  month_start: '1',
  first_month: 'January',
  week_start: '6', // السبت (0=الأحد)
};

module.exports = { ALL_TYPES, AMOUNT_TYPES, DEFAULT_SETTINGS, LEAVE_TYPES, MGR_TYPES, ON_BEHALF, PERMISSIONS, REQUEST_TYPES };