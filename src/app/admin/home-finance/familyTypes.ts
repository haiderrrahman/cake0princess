export interface FamilyMemberNeed {
  id: string;
  member: string; // "حيدر" | "إيمان" | "رقية" | "قنوت" | "إيڤا" | "العائلة"
  title: string;
  type?: "need" | "duty" | "expense";
  category: string;
  quantity?: number;
  estimatedPrice?: number;
  priority?: "عاجل" | "مهم" | "متوسط" | "عادي" | string;
  notes?: string;
  status: "pending" | "available" | "completed";
  dueDate?: string; // YYYY-MM-DD (للواجبات والمهام المجدولة)
  dueTime?: string; // HH:mm (وقت التنبيه المسرحي للواجب)
  createdAt: string;
  expenseId?: string;
  expenseDate?: string;
}

export interface HealthMedicationItem {
  id?: string;
  name: string;
  dosage?: string;
  duration?: string;
  notes?: string;
}

export interface HealthLabValue {
  name: string;
  value: string;
  unit?: string;
  status?: "normal" | "high" | "low";
}

export interface HealthVitaminRecommendation {
  name: string;
  reason: string;
  dosage?: string;
}

export type HealthRecordType =
  | "lab"
  | "prescription"
  | "sonar"
  | "xray"
  | "medication"
  | "disease"
  | "report"
  | "other";

export interface FamilyHealthRecord {
  id: string;
  member: string; // "حيدر" | "إيمان" | "رقية" | "قنوت" | "إيڤا" | "العائلة"
  title: string;
  type: HealthRecordType;
  typeNameArabic?: string;
  date: string; // YYYY-MM-DD
  doctorOrClinic?: string;
  diagnosisOrReason?: string;
  findings?: string;
  instructions?: string;
  cost?: number;
  medications?: HealthMedicationItem[];
  symptoms?: string[];
  diseases?: string[];
  labValues?: HealthLabValue[];
  recommendedVitamins?: HealthVitaminRecommendation[];
  smartAdvice?: string[];
  imageUrl?: string;
  imageThumbnail?: string;
  notes?: string;
  createdAt: string;
  updatedAt?: string;
}
