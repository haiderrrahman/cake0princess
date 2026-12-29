// Client-side AI Medical Scanner & Smart Health Advisor using Google Gemini Vision
import type {
  FamilyHealthRecord,
  HealthLabValue,
  HealthRecordType,
  HealthVitaminRecommendation,
} from "@/app/admin/home-finance/familyTypes";

const CANDIDATE_MODELS = [
  "gemini-2.5-flash",
  "gemini-2.0-flash",
  "gemini-2.5-flash-lite",
];

export interface ScannedHealthData {
  title: string;
  type: HealthRecordType;
  typeNameArabic: string;
  suggestedMember?: string;
  doctorOrClinic?: string;
  date?: string;
  diagnosisOrReason?: string;
  findings?: string;
  instructions?: string;
  cost?: number;
  medications?: {
    name: string;
    dosage?: string;
    duration?: string;
    notes?: string;
  }[];
  symptoms?: string[];
  diseases?: string[];
  labValues?: HealthLabValue[];
  recommendedVitamins?: HealthVitaminRecommendation[];
  smartAdvice?: string[];
  notes?: string;
}

export interface MemberHealthAIProfile {
  summary: string;
  recommendedVitamins: HealthVitaminRecommendation[];
  smartAdvice: string[];
  warnings: string[];
  analyzedAt: string;
}

function getGeminiKey(): string {
  const apiKey =
    process.env.NEXT_PUBLIC_GEMINI_API_KEY ||
    process.env.GEMINI_API_KEY ||
    "";
  if (!apiKey) {
    throw new Error("مفتاح الذكاء الاصطناعي (NEXT_PUBLIC_GEMINI_API_KEY) غير مهيأ");
  }
  return apiKey;
}

function parseJsonResponse<T>(rawText: string): T {
  let cleaned = rawText.trim();
  if (cleaned.startsWith("```json")) {
    cleaned = cleaned.replace(/^```json\s*/, "").replace(/\s*```$/, "");
  } else if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```\s*/, "").replace(/\s*```$/, "");
  }
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (jsonMatch) return JSON.parse(jsonMatch[0]) as T;
    throw new Error("لم يتمكن الذكاء الاصطناعي من إرجاع بيانات صالحة");
  }
}

export async function scanHealthRecordWithGemini(
  base64DataUrls: string | string[],
  onProgress?: (status: string) => void
): Promise<ScannedHealthData> {
  const apiKey = getGeminiKey();
  const urls = Array.isArray(base64DataUrls) ? base64DataUrls : [base64DataUrls];
  if (urls.length === 0) {
    throw new Error("لم يتم تمرير أي صورة طبية للفحص");
  }

  onProgress?.(`جاري تجهيز ${urls.length > 1 ? `${urls.length} صور طبية` : "الصورة الطبية"}...`);

  const imageParts = urls.map((url) => {
    let mimeType = "image/jpeg";
    let base64 = url;

    if (url.includes(";base64,")) {
      const parts = url.split(";base64,");
      const mimeMatch = parts[0].match(/data:(.*?)$/);
      if (mimeMatch) mimeType = mimeMatch[1];
      base64 = parts[1];
    }

    if (mimeType.toLowerCase().includes("heic") || mimeType.toLowerCase().includes("heif")) {
      mimeType = "image/jpeg";
    }

    return {
      inline_data: {
        mime_type: mimeType,
        data: base64,
      },
    };
  });

  onProgress?.("جاري قراءة التحليل / الوصفة / السونار / الأشعة وتوليد النصائح والفيتامينات 🧠🩺...");

  const systemPrompt = `أنت طبيب ومستشار صحي ذكي خبير بقراءة المستندات والصور الطبية (التحاليل المختبرية، الوصفات العلاجية، السونار، الأشعة X-Ray/MRI/CT، علب الأدوية، تقارير الأمراض والأعراض) بالعربية والإنجليزية والعراقية.

استخرج البيانات الطبية بدقة، واقترح فيتامينات ومكملات ونصائح صحية ذكية بناءً على ما يظهر في المستند، وأعد كائن JSON نقي فقط بدون أي نص إضافي:
{
  "title": "عنوان واضح ومختصر (مثال: تحليل دم شامل CBC، وصفة التهاب، سونار بطن، أشعة صدر)",
  "type": "lab", // اختر بدقة من: ["lab", "prescription", "sonar", "xray", "medication", "disease", "report", "other"]
  "typeNameArabic": "تحليل مختبري", // "تحليل مختبري" | "وصفة علاجية" | "سونار" | "أشعة" | "دواء" | "مرض وأعراض" | "تقرير طبي" | "أخرى"
  "suggestedMember": "", // إذا ظهر اسم يشير لأحد أفراد العائلة اختر من ["حيدر", "إيمان", "رقية", "قنوت", "إيڤا"] وإلا ""
  "doctorOrClinic": "اسم الطبيب أو المختبر أو العيادة",
  "date": "YYYY-MM-DD",
  "diagnosisOrReason": "التشخيص أو سبب الفحص",
  "findings": "ملخص النتائج الطبية والملاحظات المهمة",
  "instructions": "تعليمات الاستخدام أو المراجعة",
  "cost": 0,
  "medications": [
    { "name": "اسم الدواء والعيار", "dosage": "الجرعة", "duration": "المدة", "notes": "ملاحظة" }
  ],
  "symptoms": ["أعراض ظاهرة أو مرتبطة بالحالة"],
  "diseases": ["الأمراض أو التشخيصات المكتشفة"],
  "labValues": [
    { "name": "اسم الفحص (مثل Vitamin D أو Hb)", "value": "القيمة", "unit": "الوحدة", "status": "low" }
  ],
  "recommendedVitamins": [
    { "name": "اسم الفيتامين أو المكمل (مثل فيتامين D3 أو حديد أو B12)", "reason": "سبب التوصية بناءً على التحليل أو العلاج", "dosage": "إرشاد عام للاستشارة مع الطبيب" }
  ],
  "smartAdvice": [
    "نصيحة طبية أو غذائية عملية واضحة بالعربية مخصصة لهذه النتيجة"
  ],
  "notes": "ملاحظات إضافية"
}`;

  let lastError: Error | null = null;
  const validTypes: HealthRecordType[] = [
    "lab",
    "prescription",
    "sonar",
    "xray",
    "medication",
    "disease",
    "report",
    "other",
  ];

  for (const model of CANDIDATE_MODELS) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [...imageParts, { text: systemPrompt }] }],
          generationConfig: {
            temperature: 0.15,
            maxOutputTokens: 2500,
            responseMimeType: "application/json",
          },
        }),
      });

      if (!response.ok) continue;
      const resData = await response.json();
      const rawText = resData.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText) continue;

      const parsed = parseJsonResponse<ScannedHealthData>(rawText);

      if (!parsed.type || !validTypes.includes(parsed.type)) {
        const titleLower = (parsed.title || "").toLowerCase();
        if (titleLower.includes("سونار") || titleLower.includes("sonar")) parsed.type = "sonar";
        else if (titleLower.includes("أشعة") || titleLower.includes("اشعة") || titleLower.includes("x-ray") || titleLower.includes("xray")) parsed.type = "xray";
        else if (titleLower.includes("وصفة") || titleLower.includes("راشيت")) parsed.type = "prescription";
        else if (parsed.medications && parsed.medications.length > 0) parsed.type = "medication";
        else if (titleLower.includes("تحليل") || titleLower.includes("lab")) parsed.type = "lab";
        else parsed.type = "report";
      }

      if (!parsed.typeNameArabic) {
        const map: Record<HealthRecordType, string> = {
          lab: "تحليل مختبري",
          prescription: "وصفة علاجية",
          sonar: "سونار",
          xray: "أشعة",
          medication: "دواء",
          disease: "مرض وأعراض",
          report: "تقرير طبي",
          other: "سجل صحي",
        };
        parsed.typeNameArabic = map[parsed.type] || "سجل صحي";
      }

      if (!parsed.date) parsed.date = new Date().toISOString().split("T")[0];
      return parsed;
    } catch (err: any) {
      lastError = err;
    }
  }

  throw lastError || new Error("تعذر قراءة المستند الطبي بالذكاء الاصطناعي. تأكد من وضوح الصورة وحاول مجدداً.");
}

/**
 * مستشار صحي ذكي يقرأ جميع سجلات فرد العائلة (تحاليل، سونار، أشعة، وصفات، أدوية، أمراض وأعراض)
 * ويقدّم خطة فيتامينات ونصائح مخصصة له.
 */
export async function analyzeMemberHealthProfileWithGemini(
  memberName: string,
  records: FamilyHealthRecord[]
): Promise<MemberHealthAIProfile> {
  const apiKey = getGeminiKey();
  const compact = records.slice(0, 25).map((r) => ({
    date: r.date,
    type: r.typeNameArabic || r.type,
    title: r.title,
    diagnosis: r.diagnosisOrReason,
    findings: r.findings,
    instructions: r.instructions,
    medications: r.medications,
    symptoms: r.symptoms,
    diseases: r.diseases,
    labValues: r.labValues,
    notes: r.notes,
  }));

  const prompt = `أنت طبيب استشاري ذكي. لديك السجل الصحي الكامل لفرد العائلة "${memberName}" (تحاليل، وصفات، سونار، أشعة، أدوية، أمراض وأعراض):
${JSON.stringify(compact)}

قدّم تحليلاً صحياً ذكياً وشاملاً بالعربية لهذا الفرد، واقتراحات فيتامينات ومكملات مناسبة ونصائح غذائية ويومية وتنبيهات مهمة (مع التذكير بأنها إرشادات لا تغني عن الطبيب).
أعد JSON نقي فقط بهذا الشكل:
{
  "summary": "ملخص واضح لحالة الفرد الصحية بناءً على مرفقاته وسجلاته (2-3 جمل)",
  "recommendedVitamins": [
    { "name": "اسم الفيتامين / المكمل", "reason": "لماذا يناسب هذا الفرد تحديداً", "dosage": "وقت الاستخدام المقترح" }
  ],
  "smartAdvice": [
    "نصيحة عملية مخصصة رقم 1",
    "نصيحة عملية مخصصة رقم 2"
  ],
  "warnings": [
    "أي تنبيه طبي أو تداخل دوائي أو فحص متابعة مقترح"
  ]
}`;

  let lastError: Error | null = null;
  for (const model of CANDIDATE_MODELS) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 1800,
            responseMimeType: "application/json",
          },
        }),
      });
      if (!response.ok) continue;
      const resData = await response.json();
      const rawText = resData.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText) continue;
      const parsed = parseJsonResponse<Omit<MemberHealthAIProfile, "analyzedAt">>(rawText);
      return {
        summary: parsed.summary || "تم تحليل السجل الصحي بنجاح.",
        recommendedVitamins: Array.isArray(parsed.recommendedVitamins) ? parsed.recommendedVitamins : [],
        smartAdvice: Array.isArray(parsed.smartAdvice) ? parsed.smartAdvice : [],
        warnings: Array.isArray(parsed.warnings) ? parsed.warnings : [],
        analyzedAt: new Date().toISOString(),
      };
    } catch (err: any) {
      lastError = err;
    }
  }

  throw lastError || new Error("تعذر تحليل السجل الصحي بالذكاء الاصطناعي حالياً.");
}
