export interface AppReleaseInfo {
  version: string;
  buildNumber: number;
  date: string;
  title: string;
  reasons: string[];
}

/**
 * يتم تحديث هذا الملف مع كل تحديث جديد للتطبيق ليظهر رقم التحديث وأسبابه
 * مباشرة أسفل كلمة «كيك الأميرة» في الصفحة الرئيسية.
 */
export const CURRENT_RELEASE: AppReleaseInfo = {
  version: "v2.6.2",
  buildNumber: 28,
  date: "2026/12/09",
  title: "إرفاق وقص الفاتورة عند الإضافة والتعديل والدفع",
  reasons: [
    "إضافة خيار إرفاق وقص صورة الفاتورة (اختيارياً لشهر أو شهرين أو أكثر) داخل نافذة «إضافة فاتورة» أيضاً بالإضافة للدفع والتعديل.",
    "قص تلقائي ذكي لصورة الفاتورة لأخذ ورقة الفاتورة فقط مع إمكانية تعديل القص يدوياً.",
  ],
};
