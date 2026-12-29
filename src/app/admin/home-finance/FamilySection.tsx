"use client";

import React, { useState, useMemo, useRef } from "react";
import {
  Target,
  ShoppingCart,
  ShoppingBag,
  Trophy,
  Plus,
  Check,
  Trash2,
  Edit2,
  Camera,
  Image as ImageIcon,
  Sparkles,
  Loader2,
  X,
  Calendar,
  Stethoscope,
  Pill,
  Flower2,
  AlertTriangle,
  Clock,
  Activity,
  CheckCircle2,
  ArrowRight,
  Brain,
  ShieldAlert,
  BellRing
} from "lucide-react";
import { toast } from "sonner";
import { customConfirm } from "@/lib/customConfirm";
import { uploadImageResiliently, compressToTinyThumbnail } from "@/lib/hfImageStore";
import {
  scanHealthRecordWithGemini,
  analyzeMemberHealthProfileWithGemini,
  MemberHealthAIProfile,
} from "@/lib/scanHealthRecordClient";
import WomenCycleCare from "./WomenCycleCare";
import FamilyCompetition from "./FamilyCompetition";
import {
  FamilyMemberNeed,
  FamilyHealthRecord,
  HealthRecordType,
} from "./familyTypes";

interface FamilySectionProps {
  familyNeeds: FamilyMemberNeed[];
  setFamilyNeeds: React.Dispatch<React.SetStateAction<FamilyMemberNeed[]>>;
  expenses: any[];
  setExpenses?: React.Dispatch<React.SetStateAction<any[]>>;
  familyHealth: FamilyHealthRecord[];
  setFamilyHealth: React.Dispatch<React.SetStateAction<FamilyHealthRecord[]>>;
  settings?: any;
  setSettings?: React.Dispatch<React.SetStateAction<any>>;
  syncToFirebase: (key: string, data: any) => Promise<void>;
  fmt: (n: number) => string;
}

interface MemberDef {
  name: string;
  role: string;
  emoji: string;
  gradient: string;
  ring: string;
  hasCycle?: boolean;
}

const FIVE_MEMBERS: MemberDef[] = [
  {
    name: "حيدر",
    role: "الأب",
    emoji: "👨🏻",
    gradient: "from-sky-500 via-blue-600 to-indigo-700",
    ring: "ring-sky-400/50",
  },
  {
    name: "إيمان",
    role: "الأم",
    emoji: "👩🏻",
    gradient: "from-pink-500 via-rose-500 to-fuchsia-600",
    ring: "ring-pink-400/50",
    hasCycle: true,
  },
  {
    name: "رقية",
    role: "الابنة",
    emoji: "👧🏻",
    gradient: "from-violet-500 via-purple-600 to-fuchsia-600",
    ring: "ring-purple-400/50",
    hasCycle: true,
  },
  {
    name: "قنوت",
    role: "الابنة",
    emoji: "👧🏻",
    gradient: "from-emerald-500 via-teal-500 to-cyan-600",
    ring: "ring-emerald-400/50",
  },
  {
    name: "إيڤا",
    role: "الصغيرة",
    emoji: "👶🏻",
    gradient: "from-amber-400 via-orange-500 to-rose-500",
    ring: "ring-amber-400/50",
  },
];

const HEALTH_TYPES: { key: HealthRecordType; label: string; emoji: string }[] = [
  { key: "lab", label: "تحليل مختبري", emoji: "🧪" },
  { key: "prescription", label: "وصفة علاجية", emoji: "📋" },
  { key: "sonar", label: "سونار", emoji: "🩻" },
  { key: "xray", label: "أشعة", emoji: "🦴" },
  { key: "medication", label: "دواء", emoji: "💊" },
  { key: "disease", label: "مرض وأعراض", emoji: "🤒" },
  { key: "report", label: "تقرير طبي", emoji: "📄" },
  { key: "other", label: "أخرى", emoji: "🩺" },
];

const todayStr = () => new Date().toISOString().split("T")[0];

export default function FamilySection({
  familyNeeds,
  setFamilyNeeds,
  expenses,
  setExpenses,
  familyHealth,
  setFamilyHealth,
  settings,
  setSettings,
  syncToFirebase,
  fmt,
}: FamilySectionProps) {
  // null = شاشة البطاقات الـ 5 الكبيرة، وعند اختيار اسم نفتح ملفه الكامل
  const [selectedMember, setSelectedMember] = useState<string | null>(null);
  const [activeSubTab, setActiveSubTab] = useState<"duties" | "health" | "shopping" | "competitions">("duties");
  const [healthSubView, setHealthSubView] = useState<"records" | "cycle">("records");
  const [healthTypeFilter, setHealthTypeFilter] = useState<string>("all");

  // Modals
  const [showDutyModal, setShowDutyModal] = useState(false);
  const [editDuty, setEditDuty] = useState<FamilyMemberNeed | null>(null);

  const [showNeedModal, setShowNeedModal] = useState(false);
  const [editNeed, setEditNeed] = useState<FamilyMemberNeed | null>(null);

  const [showPurchaseModal, setShowPurchaseModal] = useState(false);
  const [purchaseAddToExpenses, setPurchaseAddToExpenses] = useState(true);

  const [showHealthModal, setShowHealthModal] = useState(false);
  const [editHealth, setEditHealth] = useState<FamilyHealthRecord | null>(null);
  const [healthImagePreview, setHealthImagePreview] = useState<string | null>(null);
  const [isScanningHealth, setIsScanningHealth] = useState(false);
  const [scanHealthStatus, setScanHealthStatus] = useState("");
  const [lightboxImage, setLightboxImage] = useState<{ url: string; title: string } | null>(null);

  // Smart AI Health Advisor per member
  const [aiProfiles, setAiProfiles] = useState<Record<string, MemberHealthAIProfile>>(() => {
    return (settings?.familyHealthAIProfiles as Record<string, MemberHealthAIProfile>) || {};
  });
  const [isAnalyzingMember, setIsAnalyzingMember] = useState(false);

  // Avatar upload refs
  const avatarTargetRef = useRef<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [uploadingAvatarFor, setUploadingAvatarFor] = useState<string | null>(null);

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const familyAvatars: Record<string, string> = settings?.familyAvatars || {};

  // ──────────────────────────────────────────
  // STATS PER MEMBER FOR THE 5 BIG CARDS
  // ──────────────────────────────────────────
  const statsByMember = useMemo(() => {
    const map: Record<string, { duties: number; health: number; needs: number; purchasesCount: number }> = {};
    FIVE_MEMBERS.forEach((m) => {
      const duties = familyNeeds.filter((n) => n.member === m.name && n.type === "duty" && n.status === "pending").length;
      const needs = familyNeeds.filter((n) => n.member === m.name && n.type !== "duty" && n.type !== "expense" && n.status === "pending").length;
      const health = familyHealth.filter((h) => h.member === m.name).length;
      const purchasesCount =
        familyNeeds.filter((n) => n.member === m.name && n.type === "expense").length +
        expenses.filter((e: any) => (e.beneficiary === m.name || (e.name || "").includes(m.name))).length;
      map[m.name] = { duties, health, needs, purchasesCount };
    });
    return map;
  }, [familyNeeds, familyHealth, expenses]);

  // ──────────────────────────────────────────
  // CURRENT MEMBER FILTERED DATA
  // ──────────────────────────────────────────
  const currentMemberDef = useMemo(
    () => FIVE_MEMBERS.find((m) => m.name === selectedMember) || null,
    [selectedMember]
  );

  const memberDuties = useMemo(() => {
    if (!selectedMember) return [];
    return familyNeeds
      .filter((n) => n.member === selectedMember && n.type === "duty")
      .sort((a, b) => {
        if (a.status !== b.status) return a.status === "pending" ? -1 : 1;
        return (a.dueDate || "9999").localeCompare(b.dueDate || "9999");
      });
  }, [familyNeeds, selectedMember]);

  const memberNeeds = useMemo(() => {
    if (!selectedMember) return [];
    return familyNeeds
      .filter((n) => n.member === selectedMember && n.type !== "duty" && n.type !== "expense")
      .sort((a, b) => (a.status === "pending" ? -1 : 1) - (b.status === "pending" ? -1 : 1));
  }, [familyNeeds, selectedMember]);

  const memberPurchases = useMemo(() => {
    if (!selectedMember) return [];
    const list: { id: string; title: string; amount: number; date: string; source: "direct" | "expense"; category?: string; place?: string }[] = [];

    familyNeeds.forEach((n) => {
      if (n.member !== selectedMember) return;
      if (n.type === "expense" || (n.type !== "duty" && (n.status === "available" || n.status === "completed") && (n.estimatedPrice || 0) > 0)) {
        list.push({
          id: n.id,
          title: n.title,
          amount: Number(n.estimatedPrice) || 0,
          date: n.expenseDate || n.createdAt?.split("T")[0] || "",
          source: "direct",
          category: n.category,
        });
      }
    });

    expenses.forEach((exp: any) => {
      const ben = exp.beneficiary || "";
      const expName = exp.name || "";
      const isForMember = ben === selectedMember || expName.includes(selectedMember);
      if (isForMember && !list.some((l) => l.id === exp.id)) {
        list.push({
          id: exp.id,
          title: exp.name || "مصروف",
          amount: Number(exp.amount) || 0,
          date: exp.date || "",
          source: "expense",
          category: exp.category,
          place: exp.place || exp.storeName,
        });
      }
    });

    return list.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  }, [familyNeeds, expenses, selectedMember]);

  const totalPurchasesSpend = useMemo(
    () => memberPurchases.reduce((s, p) => s + (Number(p.amount) || 0), 0),
    [memberPurchases]
  );

  const memberHealthRecords = useMemo(() => {
    if (!selectedMember) return [];
    return familyHealth
      .filter((h) => h.member === selectedMember)
      .sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  }, [familyHealth, selectedMember]);

  // Aggregate smart vitamins & advice from individual records + holistic AI profile
  const aggregatedHealthInsights = useMemo(() => {
    const vitaminsMap = new Map<string, { name: string; reason: string; dosage?: string }>();
    const adviceSet = new Set<string>();
    const warningsSet = new Set<string>();

    const savedProfile = selectedMember ? aiProfiles[selectedMember] : null;
    savedProfile?.recommendedVitamins?.forEach((v) => vitaminsMap.set(v.name, v));
    savedProfile?.smartAdvice?.forEach((a) => adviceSet.add(a));
    savedProfile?.warnings?.forEach((w) => warningsSet.add(w));

    memberHealthRecords.forEach((r) => {
      r.recommendedVitamins?.forEach((v) => {
        if (!vitaminsMap.has(v.name)) vitaminsMap.set(v.name, v);
      });
      r.smartAdvice?.forEach((a) => adviceSet.add(a));
    });

    return {
      summary: savedProfile?.summary || "",
      vitamins: Array.from(vitaminsMap.values()),
      advice: Array.from(adviceSet),
      warnings: Array.from(warningsSet),
    };
  }, [memberHealthRecords, aiProfiles, selectedMember]);

  // ──────────────────────────────────────────
  // HANDLERS: AVATAR UPLOAD
  // ──────────────────────────────────────────
  const handleAvatarSelected = async (file: File) => {
    const member = avatarTargetRef.current;
    if (!member) return;
    setUploadingAvatarFor(member);
    try {
      const reader = new FileReader();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const compact = await compressToTinyThumbnail(dataUrl, 360, 0.82);
      const uploadedUrl = await uploadImageResiliently("health", `avatar_${member}_${Date.now()}`, compact);
      const nextSettings = {
        ...(settings || {}),
        familyAvatars: {
          ...(settings?.familyAvatars || {}),
          [member]: uploadedUrl,
        },
      };
      setSettings?.(nextSettings);
      await syncToFirebase("settings", nextSettings);
      toast.success(`تم تحديث صورة ${member} بنجاح 📸`);
    } catch {
      toast.error("تعذر حفظ الصورة، حاول مرة أخرى");
    } finally {
      setUploadingAvatarFor(null);
      avatarTargetRef.current = null;
    }
  };

  // ──────────────────────────────────────────
  // HANDLERS: DUTIES (الواجبات والمهام)
  // ──────────────────────────────────────────
  const handleSaveDuty = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!selectedMember) return;
    const fd = new FormData(e.currentTarget);
    const title = (fd.get("title") as string || "").trim();
    if (!title) {
      toast.error("أدخل عنوان الواجب / المهمة");
      return;
    }
    const priority = (fd.get("priority") as string) || "مهم";
    const dueDate = (fd.get("dueDate") as string) || "";
    const dueTime = (fd.get("dueTime") as string) || "";
    const notes = (fd.get("notes") as string) || "";

    const item: FamilyMemberNeed = {
      id: editDuty ? editDuty.id : `duty_${Date.now()}`,
      member: selectedMember,
      title,
      type: "duty",
      category: "واجبات ومهام",
      priority,
      ...(dueDate ? { dueDate } : {}),
      ...(dueTime ? { dueTime } : {}),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
      status: editDuty ? editDuty.status : "pending",
      createdAt: editDuty ? editDuty.createdAt : new Date().toISOString(),
    };

    const updated = editDuty
      ? familyNeeds.map((n) => (n.id === editDuty.id ? item : n))
      : [item, ...familyNeeds];
    setFamilyNeeds(updated);
    await syncToFirebase("familyNeeds", updated);
    setShowDutyModal(false);
    setEditDuty(null);
    toast.success(
      dueDate
        ? `تم حفظ المهمة وسيظهر إشعار مسرحي في وقتها (${dueDate}${dueTime ? ` ${dueTime}` : ""}) 🎭`
        : "تم حفظ الواجب بنجاح ✅"
    );
  };

  const handleToggleDuty = async (duty: FamilyMemberNeed) => {
    const nextStatus: "pending" | "completed" = duty.status === "completed" ? "pending" : "completed";
    const updated = familyNeeds.map((n) => (n.id === duty.id ? { ...n, status: nextStatus } : n));
    setFamilyNeeds(updated);
    await syncToFirebase("familyNeeds", updated);
    toast.success(nextStatus === "completed" ? `أحسنت! تم إنجاز واجب ${duty.member} ✅` : "تمت إعادة الواجب لقيد التنفيذ");
  };

  const handleDeleteFamilyItem = async (id: string) => {
    if (!(await customConfirm("هل أنت متأكد من الحذف؟"))) return;
    const updated = familyNeeds.filter((n) => n.id !== id);
    setFamilyNeeds(updated);
    await syncToFirebase("familyNeeds", updated);
    toast.success("تم الحذف");
  };

  // ──────────────────────────────────────────
  // HANDLERS: NEEDS & DIRECT PURCHASES
  // ──────────────────────────────────────────
  const handleSaveNeed = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!selectedMember) return;
    const fd = new FormData(e.currentTarget);
    const title = (fd.get("title") as string || "").trim();
    if (!title) {
      toast.error("أدخل اسم الناقص / الاحتياج");
      return;
    }
    const estimatedPrice = Number(fd.get("estimatedPrice")) || 0;
    const notes = (fd.get("notes") as string) || "";

    const item: FamilyMemberNeed = {
      id: editNeed ? editNeed.id : `need_${Date.now()}`,
      member: selectedMember,
      title,
      type: "need",
      category: "نواقص العائلة",
      estimatedPrice,
      ...(notes.trim() ? { notes: notes.trim() } : {}),
      status: editNeed ? editNeed.status : "pending",
      createdAt: editNeed ? editNeed.createdAt : new Date().toISOString(),
    };

    const updated = editNeed
      ? familyNeeds.map((n) => (n.id === editNeed.id ? item : n))
      : [item, ...familyNeeds];
    setFamilyNeeds(updated);
    await syncToFirebase("familyNeeds", updated);
    setShowNeedModal(false);
    setEditNeed(null);
    toast.success("تم حفظ الناقص بنجاح");
  };

  const handleMarkNeedBought = async (need: FamilyMemberNeed) => {
    const updated = familyNeeds.map((n) =>
      n.id === need.id ? { ...n, status: "completed" as const, expenseDate: todayStr() } : n
    );
    setFamilyNeeds(updated);
    await syncToFirebase("familyNeeds", updated);
    toast.success(`تم نقل «${need.title}» إلى مشتريات ${need.member} ✅`);
  };

  const handleSaveDirectPurchase = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!selectedMember) return;
    const fd = new FormData(e.currentTarget);
    const title = (fd.get("title") as string || "").trim();
    const amount = Number(fd.get("amount")) || 0;
    const date = (fd.get("date") as string) || todayStr();
    const notes = (fd.get("notes") as string) || "";

    if (!title || amount <= 0) {
      toast.error("أدخل اسم المشترى والمبلغ");
      return;
    }

    const id = `fp_${Date.now()}`;
    const newNeedExp: FamilyMemberNeed = {
      id,
      member: selectedMember,
      title,
      type: "expense",
      category: "مشتريات العائلة",
      estimatedPrice: amount,
      ...(notes.trim() ? { notes: notes.trim() } : {}),
      status: "completed",
      expenseDate: date,
      createdAt: new Date().toISOString(),
    };

    const updatedNeeds = [newNeedExp, ...familyNeeds];
    setFamilyNeeds(updatedNeeds);
    await syncToFirebase("familyNeeds", updatedNeeds);

    if (purchaseAddToExpenses && setExpenses) {
      const exp = {
        id,
        name: `${title} (${selectedMember})`,
        category: "عائلة وأطفال",
        beneficiary: selectedMember,
        amount,
        date,
        createdAt: new Date().toISOString(),
      };
      const updatedExpenses = [exp, ...expenses];
      setExpenses(updatedExpenses);
      await syncToFirebase("expenses", updatedExpenses);
    }

    setShowPurchaseModal(false);
    toast.success(
      purchaseAddToExpenses
        ? `تمت إضافة المشترى لـ ${selectedMember} وتسجيله في المصاريف ✅`
        : `تمت إضافة المشترى في سجل ${selectedMember} فقط ✅`
    );
  };

  // ──────────────────────────────────────────
  // HANDLERS: SMART HEALTH RECORDS & AI ADVISOR
  // ──────────────────────────────────────────
  const handleHealthImageSelected = async (file: File) => {
    if (!selectedMember) return;
    setIsScanningHealth(true);
    setScanHealthStatus("جاري تجهيز الصورة الطبية...");
    try {
      const reader = new FileReader();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      setHealthImagePreview(dataUrl);
      const scanned = await scanHealthRecordWithGemini(dataUrl, (st) => setScanHealthStatus(st));

      const draft: FamilyHealthRecord = {
        id: `health_${Date.now()}`,
        member: selectedMember,
        title: scanned.title || "سجل طبي",
        type: scanned.type || "report",
        typeNameArabic: scanned.typeNameArabic,
        date: scanned.date || todayStr(),
        doctorOrClinic: scanned.doctorOrClinic || "",
        diagnosisOrReason: scanned.diagnosisOrReason || "",
        findings: scanned.findings || "",
        instructions: scanned.instructions || "",
        cost: scanned.cost || 0,
        medications: scanned.medications || [],
        symptoms: scanned.symptoms || [],
        diseases: scanned.diseases || [],
        labValues: scanned.labValues || [],
        recommendedVitamins: scanned.recommendedVitamins || [],
        smartAdvice: scanned.smartAdvice || [],
        notes: scanned.notes || "",
        createdAt: new Date().toISOString(),
      };

      setEditHealth(draft);
      setShowHealthModal(true);
      toast.success("تمت قراءة المستند الطبي واستخراج الفيتامينات والنصائح بالذكاء الاصطناعي 🧠🩺");
    } catch (err: any) {
      toast.error(err?.message || "تعذر مسح الصورة، يمكنك الإدخال يدوياً");
      setEditHealth({
        id: `health_${Date.now()}`,
        member: selectedMember,
        title: "",
        type: "lab",
        date: todayStr(),
        createdAt: new Date().toISOString(),
      });
      setShowHealthModal(true);
    } finally {
      setIsScanningHealth(false);
      setScanHealthStatus("");
    }
  };

  const handleSaveHealthRecord = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editHealth || !selectedMember) return;
    const fd = new FormData(e.currentTarget);
    const title = (fd.get("title") as string || "").trim();
    if (!title) {
      toast.error("أدخل عنوان السجل الصحي");
      return;
    }

    const type = ((fd.get("type") as HealthRecordType) || "report");
    const typeLabel = HEALTH_TYPES.find((t) => t.key === type)?.label || "سجل صحي";
    const symptomsRaw = (fd.get("symptoms") as string || "").trim();
    const diseasesRaw = (fd.get("diseases") as string || "").trim();

    let uploadedUrl = editHealth.imageUrl;
    if (healthImagePreview) {
      try {
        const compact = await compressToTinyThumbnail(healthImagePreview, 1200, 0.84);
        uploadedUrl = await uploadImageResiliently("health", `health_${selectedMember}_${Date.now()}`, compact);
      } catch {}
    }

    const record: FamilyHealthRecord = {
      ...editHealth,
      member: selectedMember,
      title,
      type,
      typeNameArabic: typeLabel,
      date: (fd.get("date") as string) || todayStr(),
      doctorOrClinic: (fd.get("doctorOrClinic") as string) || "",
      diagnosisOrReason: (fd.get("diagnosisOrReason") as string) || "",
      findings: (fd.get("findings") as string) || "",
      instructions: (fd.get("instructions") as string) || "",
      notes: (fd.get("notes") as string) || "",
      symptoms: symptomsRaw ? symptomsRaw.split(/[،,]/).map((s) => s.trim()).filter(Boolean) : (editHealth.symptoms || []),
      diseases: diseasesRaw ? diseasesRaw.split(/[،,]/).map((s) => s.trim()).filter(Boolean) : (editHealth.diseases || []),
      ...(uploadedUrl ? { imageUrl: uploadedUrl } : {}),
      updatedAt: new Date().toISOString(),
    };

    const exists = familyHealth.some((h) => h.id === record.id);
    const updated = exists
      ? familyHealth.map((h) => (h.id === record.id ? record : h))
      : [record, ...familyHealth];

    setFamilyHealth(updated);
    await syncToFirebase("familyHealth", updated);
    setShowHealthModal(false);
    setEditHealth(null);
    setHealthImagePreview(null);
    toast.success("تم حفظ السجل الصحي بنجاح 🩺✅");
  };

  const handleDeleteHealthRecord = async (id: string) => {
    if (!(await customConfirm("حذف هذا السجل الطبي؟"))) return;
    const updated = familyHealth.filter((h) => h.id !== id);
    setFamilyHealth(updated);
    await syncToFirebase("familyHealth", updated);
    toast.success("تم حذف السجل الطبي");
  };

  const handleRunSmartHealthAdvisor = async () => {
    if (!selectedMember) return;
    if (memberHealthRecords.length === 0) {
      toast.error("أضف تحليلاً أو وصفة أو سونار أولاً ليتمكن الذكاء الاصطناعي من تحليلها");
      return;
    }
    setIsAnalyzingMember(true);
    try {
      const profile = await analyzeMemberHealthProfileWithGemini(selectedMember, memberHealthRecords);
      const nextProfiles = { ...aiProfiles, [selectedMember]: profile };
      setAiProfiles(nextProfiles);
      if (setSettings) {
        const nextSettings = { ...(settings || {}), familyHealthAIProfiles: nextProfiles };
        setSettings(nextSettings);
        await syncToFirebase("settings", nextSettings);
      }
      toast.success(`تم تحديث التحليل الصحي الذكي والفيتامينات لـ ${selectedMember} 🧠✨`);
    } catch (err: any) {
      toast.error(err?.message || "تعذر تشغيل التحليل الذكي حالياً");
    } finally {
      setIsAnalyzingMember(false);
    }
  };

  // ════════════════════════════════════════════════════════════════
  // VIEW 1: THE 5 BIG FAMILY MEMBER CARDS (الشاشة الرئيسية للعائلة)
  // ════════════════════════════════════════════════════════════════
  if (!selectedMember || !currentMemberDef) {
    return (
      <div className="space-y-4">
        <input
          ref={avatarInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleAvatarSelected(file);
            e.target.value = "";
          }}
        />

        <div className="bg-white dark:bg-zinc-900 rounded-3xl p-4 border border-gray-100 dark:border-zinc-800 shadow-xs">
          <h2 className="text-base font-black text-gray-900 dark:text-white flex items-center gap-2">
            <span>👨‍👩‍👧‍👦</span>
            <span>أفراد العائلة (5)</span>
          </h2>
          <p className="text-xs font-bold text-gray-400 mt-0.5">
            اضغط على أي فرد لفتح ملفه: واجباته، سجله الصحي الذكي، مشترياته ونواقصه، ومسابقاته
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
          {FIVE_MEMBERS.map((m) => {
            const st = statsByMember[m.name] || { duties: 0, health: 0, needs: 0, purchasesCount: 0 };
            const avatarUrl = familyAvatars[m.name];
            return (
              <div
                key={m.name}
                onClick={() => {
                  setSelectedMember(m.name);
                  setActiveSubTab("duties");
                  setHealthSubView("records");
                }}
                className="group relative bg-white dark:bg-zinc-900 rounded-[2rem] p-4 border border-gray-200/80 dark:border-zinc-800 hover:border-purple-400 dark:hover:border-purple-500/60 shadow-sm hover:shadow-md transition cursor-pointer flex flex-col items-center text-center active:scale-[0.98]"
              >
                {/* زر تغيير صورة الفرد */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    avatarTargetRef.current = m.name;
                    avatarInputRef.current?.click();
                  }}
                  title={`تغيير صورة ${m.name}`}
                  className="absolute top-3 left-3 w-8 h-8 rounded-xl bg-gray-100 dark:bg-zinc-800 hover:bg-purple-100 dark:hover:bg-purple-950 text-gray-600 dark:text-gray-300 flex items-center justify-center shadow-xs transition z-10"
                >
                  {uploadingAvatarFor === m.name ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-purple-600" />
                  ) : (
                    <Camera className="w-3.5 h-3.5" />
                  )}
                </button>

                {/* الصورة الكبيرة */}
                <div className={`w-24 h-24 sm:w-28 sm:h-28 rounded-[1.8rem] overflow-hidden bg-gradient-to-br ${m.gradient} ring-4 ${m.ring} flex items-center justify-center shadow-lg mb-3 group-hover:scale-105 transition-transform`}>
                  {avatarUrl ? (
                    <img src={avatarUrl} alt={m.name} className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-5xl select-none">{m.emoji}</span>
                  )}
                </div>

                {/* الاسم والدور */}
                <div className="flex items-center gap-1.5">
                  <h3 className="text-lg font-black text-gray-900 dark:text-white">{m.name}</h3>
                  {m.hasCycle && <span className="text-sm" title="صحة المرأة">🌸</span>}
                </div>
                <span className="text-[11px] font-bold text-gray-400 mb-3">{m.role}</span>

                {/* شارات مختصرة */}
                <div className="w-full grid grid-cols-3 gap-1 pt-2 border-t border-gray-100 dark:border-zinc-800 text-[10px] font-black">
                  <div className="rounded-xl bg-violet-50 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300 py-1">
                    🎯 {st.duties}
                  </div>
                  <div className="rounded-xl bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 py-1">
                    🩺 {st.health}
                  </div>
                  <div className="rounded-xl bg-pink-50 dark:bg-pink-950/40 text-pink-700 dark:text-pink-300 py-1">
                    🛍️ {st.needs}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // ════════════════════════════════════════════════════════════════
  // VIEW 2: SELECTED MEMBER PROFILE WORKSPACE
  // ════════════════════════════════════════════════════════════════
  const avatarUrl = familyAvatars[selectedMember];

  return (
    <div className="space-y-4">
      {/* Hidden inputs */}
      <input
        ref={avatarInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleAvatarSelected(file);
          e.target.value = "";
        }}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleHealthImageSelected(file);
          e.target.value = "";
        }}
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleHealthImageSelected(file);
          e.target.value = "";
        }}
      />

      {/* AI Scanning overlay */}
      {isScanningHealth && (
        <div className="fixed inset-0 z-[150] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 rounded-3xl p-6 max-w-xs w-full text-center space-y-3 shadow-2xl border border-teal-200 dark:border-teal-800">
            <Loader2 className="w-10 h-10 animate-spin text-teal-500 mx-auto" />
            <p className="text-sm font-black text-gray-900 dark:text-white">{scanHealthStatus || "جاري القراءة بالذكاء الاصطناعي..."}</p>
          </div>
        </div>
      )}

      {/* ─── Top Profile Header + Back to 5 Cards ─── */}
      <div className="bg-white dark:bg-zinc-900 rounded-3xl p-4 border border-gray-200/80 dark:border-zinc-800 shadow-xs space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSelectedMember(null)}
              className="w-10 h-10 rounded-2xl bg-gray-100 dark:bg-zinc-800 hover:bg-gray-200 dark:hover:bg-zinc-700 flex items-center justify-center shrink-0 transition active:scale-95"
              title="العودة لأفراد العائلة"
            >
              <ArrowRight className="w-5 h-5 text-gray-700 dark:text-gray-200" />
            </button>

            <div
              onClick={() => {
                avatarTargetRef.current = selectedMember;
                avatarInputRef.current?.click();
              }}
              className={`relative w-14 h-14 rounded-2xl overflow-hidden bg-gradient-to-br ${currentMemberDef.gradient} flex items-center justify-center shadow-md shrink-0 cursor-pointer`}
              title="اضغط لتغيير الصورة"
            >
              {avatarUrl ? (
                <img src={avatarUrl} alt={selectedMember} className="w-full h-full object-cover" />
              ) : (
                <span className="text-3xl">{currentMemberDef.emoji}</span>
              )}
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="text-lg font-black text-gray-900 dark:text-white truncate">{selectedMember}</h2>
                {currentMemberDef.hasCycle && <span className="text-sm">🌸</span>}
              </div>
              <p className="text-[11px] font-bold text-gray-400">
                الواجبات • السجل الصحي الذكي • المشتريات والنواقص • المسابقات
              </p>
            </div>
          </div>

          {/* Quick switch between the 5 members */}
          <button
            type="button"
            onClick={() => setSelectedMember(null)}
            className="px-3 py-1.5 rounded-xl bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 text-xs font-black shrink-0"
          >
            الأفراد (5)
          </button>
        </div>

        {/* ─── THE 4 CLEAN PROFILE TABS ─── */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
          {[
            { key: "duties" as const, label: "الواجبات", icon: Target, count: memberDuties.filter((d) => d.status === "pending").length, active: "from-violet-600 to-indigo-600" },
            { key: "health" as const, label: "السجل الصحي", icon: Stethoscope, count: memberHealthRecords.length, active: "from-teal-600 to-emerald-600" },
            { key: "shopping" as const, label: "المشتريات والنواقص", icon: ShoppingCart, count: memberNeeds.filter((n) => n.status === "pending").length, active: "from-pink-600 to-rose-600" },
            { key: "competitions" as const, label: "المسابقات والجوائز", icon: Trophy, count: 0, active: "from-amber-500 to-orange-500" },
          ].map((tab) => {
            const on = activeSubTab === tab.key;
            const Icon = tab.icon;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveSubTab(tab.key)}
                className={`py-2.5 px-3 rounded-2xl font-black text-xs transition flex items-center justify-center gap-1.5 cursor-pointer ${
                  on
                    ? `bg-gradient-to-r ${tab.active} text-white shadow-md`
                    : "bg-gray-50 dark:bg-zinc-800 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-zinc-700"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{tab.label}</span>
                {tab.count > 0 && (
                  <span className={`text-[10px] px-1.5 rounded-full ${on ? "bg-white/25 text-white" : "bg-gray-200 dark:bg-zinc-700"}`}>
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* ════════════════════════════════════════════════════════════════
          TAB 1: الواجبات والمهام (مع وقت التنبيه المسرحي)
      ════════════════════════════════════════════════════════════════ */}
      {activeSubTab === "duties" && (
        <div className="space-y-3">
          <div className="flex items-center justify-between bg-white dark:bg-zinc-900 rounded-2xl p-3 border border-gray-100 dark:border-zinc-800">
            <div className="text-xs font-black text-gray-800 dark:text-white flex items-center gap-1.5">
              <BellRing className="w-4 h-4 text-violet-500" />
              <span>مهام وواجبات {selectedMember} (بإشعار مسرحي في وقتها)</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditDuty(null);
                setShowDutyModal(true);
              }}
              className="px-3 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-black flex items-center gap-1 shadow-sm active:scale-95 transition"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>مهمة جديدة</span>
            </button>
          </div>

          {memberDuties.length === 0 ? (
            <div className="bg-white dark:bg-zinc-900 rounded-3xl p-8 text-center border border-gray-100 dark:border-zinc-800">
              <span className="text-4xl block mb-2">🎯</span>
              <p className="text-xs font-bold text-gray-400">لا توجد واجبات مسجلة لـ {selectedMember}</p>
            </div>
          ) : (
            <div className="space-y-2">
              {memberDuties.map((duty) => {
                const done = duty.status === "completed";
                return (
                  <div
                    key={duty.id}
                    className={`bg-white dark:bg-zinc-900 rounded-2xl p-3.5 border transition flex items-start justify-between gap-3 ${
                      done ? "border-emerald-200 dark:border-emerald-900/40 opacity-65" : "border-gray-200/80 dark:border-zinc-800 shadow-xs"
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => handleToggleDuty(duty)}
                        className={`mt-0.5 w-6 h-6 rounded-xl flex items-center justify-center border-2 shrink-0 transition ${
                          done ? "bg-emerald-500 border-emerald-500 text-white" : "border-violet-400 hover:bg-violet-50"
                        }`}
                      >
                        {done && <Check className="w-3.5 h-3.5" />}
                      </button>
                      <div className="min-w-0">
                        <div className={`text-sm font-black ${done ? "line-through text-gray-400" : "text-gray-900 dark:text-white"}`}>
                          {duty.title}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px] font-bold">
                          {duty.dueDate && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-violet-50 dark:bg-violet-950/50 text-violet-700 dark:text-violet-300">
                              <Clock className="w-3 h-3" />
                              {duty.dueDate}
                              {duty.dueTime ? ` — ${duty.dueTime}` : ""}
                            </span>
                          )}
                          {duty.priority && (
                            <span className="px-2 py-0.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300">
                              {duty.priority}
                            </span>
                          )}
                        </div>
                        {duty.notes && <p className="text-[11px] font-bold text-gray-500 mt-1">{duty.notes}</p>}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditDuty(duty);
                          setShowDutyModal(true);
                        }}
                        className="p-1.5 rounded-lg bg-gray-100 dark:bg-zinc-800 text-gray-500 hover:text-blue-600"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteFamilyItem(duty.id)}
                        className="p-1.5 rounded-lg bg-gray-100 dark:bg-zinc-800 text-gray-500 hover:text-rose-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════
          TAB 2: السجل الصحي الذكي (تحاليل، وصفات، سونار، أشعة، أدوية، أمراض + فيتامينات ونصائح AI)
      ════════════════════════════════════════════════════════════════ */}
      {activeSubTab === "health" && (
        <div className="space-y-4">
          {currentMemberDef.hasCycle && (
            <div className="grid grid-cols-2 gap-2 bg-white dark:bg-zinc-900 p-1.5 rounded-2xl border border-gray-100 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => setHealthSubView("records")}
                className={`py-2 rounded-xl text-xs font-black transition ${
                  healthSubView === "records" ? "bg-teal-600 text-white shadow-sm" : "text-gray-600 dark:text-gray-300"
                }`}
              >
                🩺 السجل الطبي والتحاليل
              </button>
              <button
                type="button"
                onClick={() => setHealthSubView("cycle")}
                className={`py-2 rounded-xl text-xs font-black transition ${
                  healthSubView === "cycle" ? "bg-pink-600 text-white shadow-sm" : "text-gray-600 dark:text-gray-300"
                }`}
              >
                🌸 متابعة دورة المرأة
              </button>
            </div>
          )}

          {currentMemberDef.hasCycle && healthSubView === "cycle" ? (
            <WomenCycleCare currentMember={selectedMember} />
          ) : (
            <>
              {/* 🧠 المستشار الصحي الذكي (فيتامينات + نصائح مخصصة من المرفقات) */}
              <div className="bg-gradient-to-br from-teal-50 via-emerald-50/60 to-cyan-50/50 dark:from-teal-950/50 dark:via-zinc-900 dark:to-zinc-900 rounded-3xl p-4 border border-teal-200/80 dark:border-teal-800/50 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-teal-500 to-emerald-600 text-white flex items-center justify-center shadow-md">
                      <Brain className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-teal-950 dark:text-teal-200">
                        المستشار الصحي الذكي لـ {selectedMember}
                      </h3>
                      <p className="text-[10px] font-bold text-teal-700/80 dark:text-teal-300/70">
                        يقرأ التحاليل والوصفات والـسونار والأشعة والأدوية ويقترح الفيتامينات والنصائح
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleRunSmartHealthAdvisor}
                    disabled={isAnalyzingMember}
                    className="px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white text-xs font-black flex items-center gap-1.5 shadow-sm active:scale-95 transition"
                  >
                    {isAnalyzingMember ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                    <span>{isAnalyzingMember ? "جاري التحليل..." : "تحليل شامل بالذكاء 🧠"}</span>
                  </button>
                </div>

                {aggregatedHealthInsights.summary && (
                  <p className="text-xs font-bold text-gray-800 dark:text-gray-200 bg-white/80 dark:bg-zinc-900/70 rounded-2xl p-3 border border-teal-100 dark:border-teal-900/40 leading-relaxed">
                    {aggregatedHealthInsights.summary}
                  </p>
                )}

                {aggregatedHealthInsights.vitamins.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-black text-emerald-800 dark:text-emerald-300 flex items-center gap-1">
                      <Pill className="w-3.5 h-3.5" /> الفيتامينات والمكملات المقترحة:
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {aggregatedHealthInsights.vitamins.map((v, i) => (
                        <div key={i} className="bg-white dark:bg-zinc-900 rounded-2xl p-2.5 border border-emerald-200/70 dark:border-emerald-800/40">
                          <div className="text-xs font-black text-emerald-700 dark:text-emerald-300">💊 {v.name}</div>
                          <div className="text-[11px] font-bold text-gray-600 dark:text-gray-300 mt-0.5">{v.reason}</div>
                          {v.dosage && <div className="text-[10px] font-bold text-teal-600 dark:text-teal-400 mt-0.5">{v.dosage}</div>}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {aggregatedHealthInsights.advice.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-xs font-black text-teal-800 dark:text-teal-300">✨ نصائح صحية مخصصة:</div>
                    <ul className="space-y-1">
                      {aggregatedHealthInsights.advice.slice(0, 6).map((tip, i) => (
                        <li key={i} className="text-xs font-bold text-gray-700 dark:text-gray-300 flex items-start gap-1.5">
                          <span className="text-teal-500 shrink-0">✓</span>
                          <span>{tip}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {aggregatedHealthInsights.warnings.length > 0 && (
                  <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/50 rounded-2xl p-2.5 space-y-1">
                    <div className="text-[11px] font-black text-amber-800 dark:text-amber-300 flex items-center gap-1">
                      <ShieldAlert className="w-3.5 h-3.5" /> تنبيهات طبية:
                    </div>
                    {aggregatedHealthInsights.warnings.map((w, i) => (
                      <p key={i} className="text-[11px] font-bold text-amber-900 dark:text-amber-200">• {w}</p>
                    ))}
                  </div>
                )}

                {!aggregatedHealthInsights.summary && aggregatedHealthInsights.vitamins.length === 0 && aggregatedHealthInsights.advice.length === 0 && (
                  <p className="text-[11px] font-bold text-teal-800/70 dark:text-teal-300/70">
                    صوّر أو ارفع تحليل دم، وصفة علاجية، سونار، أو أشعة وسيقرأها الذكاء الاصطناعي تلقائياً ويقترح الفيتامينات والنصائح المناسبة لـ {selectedMember}.
                  </p>
                )}
              </div>

              {/* أزرار سحب المرفقات الطبية */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="py-2.5 px-2 rounded-2xl bg-gradient-to-r from-teal-500 to-emerald-600 text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition"
                >
                  <Camera className="w-4 h-4" />
                  <span>تصوير طبي 🧠</span>
                </button>
                <button
                  type="button"
                  onClick={() => galleryInputRef.current?.click()}
                  className="py-2.5 px-2 rounded-2xl bg-white dark:bg-zinc-900 border border-teal-200 dark:border-teal-800 text-teal-700 dark:text-teal-300 text-xs font-black flex items-center justify-center gap-1.5 active:scale-95 transition"
                >
                  <ImageIcon className="w-4 h-4" />
                  <span>رفع صورة</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setHealthImagePreview(null);
                    setEditHealth({
                      id: `health_${Date.now()}`,
                      member: selectedMember,
                      title: "",
                      type: "lab",
                      date: todayStr(),
                      createdAt: new Date().toISOString(),
                    });
                    setShowHealthModal(true);
                  }}
                  className="py-2.5 px-2 rounded-2xl bg-gray-100 dark:bg-zinc-800 text-gray-800 dark:text-gray-200 text-xs font-black flex items-center justify-center gap-1 active:scale-95 transition"
                >
                  <Plus className="w-4 h-4" />
                  <span>إدخال يدوي</span>
                </button>
              </div>

              {/* فلتر أنواع السجلات */}
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setHealthTypeFilter("all")}
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-black transition ${
                    healthTypeFilter === "all" ? "bg-teal-600 text-white" : "bg-white dark:bg-zinc-900 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-zinc-800"
                  }`}
                >
                  الكل ({memberHealthRecords.length})
                </button>
                {HEALTH_TYPES.map((ht) => {
                  const cnt = memberHealthRecords.filter((r) => r.type === ht.key).length;
                  if (cnt === 0) return null;
                  return (
                    <button
                      key={ht.key}
                      type="button"
                      onClick={() => setHealthTypeFilter(ht.key)}
                      className={`px-2.5 py-1 rounded-xl text-[11px] font-black transition ${
                        healthTypeFilter === ht.key ? "bg-teal-600 text-white" : "bg-white dark:bg-zinc-900 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-zinc-800"
                      }`}
                    >
                      {ht.emoji} {ht.label} ({cnt})
                    </button>
                  );
                })}
              </div>

              {/* قائمة السجلات الصحية */}
              {memberHealthRecords.filter((r) => healthTypeFilter === "all" || r.type === healthTypeFilter).length === 0 ? (
                <div className="bg-white dark:bg-zinc-900 rounded-3xl p-8 text-center border border-gray-100 dark:border-zinc-800">
                  <span className="text-4xl block mb-2">🩺</span>
                  <p className="text-xs font-bold text-gray-400">لا توجد سجلات طبية مسجلة لـ {selectedMember} بعد</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {memberHealthRecords
                    .filter((r) => healthTypeFilter === "all" || r.type === healthTypeFilter)
                    .map((rec) => {
                      const tInfo = HEALTH_TYPES.find((t) => t.key === rec.type) || HEALTH_TYPES[7];
                      return (
                        <div key={rec.id} className="bg-white dark:bg-zinc-900 rounded-3xl p-4 border border-gray-200/80 dark:border-zinc-800 shadow-xs space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-[10px] font-black px-2 py-0.5 rounded-lg bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300">
                                  {tInfo.emoji} {rec.typeNameArabic || tInfo.label}
                                </span>
                                <span className="text-[10px] font-bold text-gray-400">{rec.date}</span>
                              </div>
                              <h4 className="text-sm font-black text-gray-900 dark:text-white mt-1">{rec.title}</h4>
                              {rec.doctorOrClinic && (
                                <p className="text-[11px] font-bold text-gray-500">🏥 {rec.doctorOrClinic}</p>
                              )}
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              {rec.imageUrl && (
                                <button
                                  type="button"
                                  onClick={() => setLightboxImage({ url: rec.imageUrl!, title: rec.title })}
                                  className="p-1.5 rounded-lg bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300"
                                  title="عرض الصورة"
                                >
                                  <ImageIcon className="w-4 h-4" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setEditHealth(rec);
                                  setHealthImagePreview(null);
                                  setShowHealthModal(true);
                                }}
                                className="p-1.5 rounded-lg bg-gray-100 dark:bg-zinc-800 text-gray-500"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteHealthRecord(rec.id)}
                                className="p-1.5 rounded-lg bg-gray-100 dark:bg-zinc-800 text-rose-500"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {rec.diagnosisOrReason && (
                            <p className="text-xs font-bold text-gray-700 dark:text-gray-300">
                              <span className="text-teal-600 dark:text-teal-400">التشخيص:</span> {rec.diagnosisOrReason}
                            </p>
                          )}
                          {rec.findings && (
                            <p className="text-xs font-bold text-gray-600 dark:text-gray-300 bg-gray-50 dark:bg-zinc-800/60 p-2.5 rounded-xl">
                              {rec.findings}
                            </p>
                          )}

                          {rec.labValues && rec.labValues.length > 0 && (
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                              {rec.labValues.map((lv, i) => (
                                <div key={i} className="rounded-xl px-2.5 py-1.5 bg-slate-50 dark:bg-zinc-800 border border-slate-100 dark:border-zinc-700 text-[11px]">
                                  <div className="font-bold text-gray-500 truncate">{lv.name}</div>
                                  <div className={`font-black ${lv.status === "high" || lv.status === "low" ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"}`}>
                                    {lv.value} {lv.unit || ""}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}

                          {rec.medications && rec.medications.length > 0 && (
                            <div className="space-y-1">
                              <div className="text-[11px] font-black text-indigo-600 dark:text-indigo-400">💊 الأدوية:</div>
                              {rec.medications.map((med, i) => (
                                <div key={i} className="text-[11px] font-bold bg-indigo-50/70 dark:bg-indigo-950/30 rounded-xl px-2.5 py-1.5 text-gray-800 dark:text-gray-200">
                                  {med.name} {med.dosage ? `• ${med.dosage}` : ""} {med.duration ? `(${med.duration})` : ""}
                                </div>
                              ))}
                            </div>
                          )}

                          {((rec.diseases && rec.diseases.length > 0) || (rec.symptoms && rec.symptoms.length > 0)) && (
                            <div className="flex flex-wrap gap-1">
                              {rec.diseases?.map((d, i) => (
                                <span key={`d-${i}`} className="text-[10px] font-black px-2 py-0.5 rounded-full bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300">
                                  🤒 {d}
                                </span>
                              ))}
                              {rec.symptoms?.map((s, i) => (
                                <span key={`s-${i}`} className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300">
                                  • {s}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════
          TAB 3: المشتريات والنواقص (مشتريات من المصاريف + إضافة مباشرة + النواقص)
      ════════════════════════════════════════════════════════════════ */}
      {activeSubTab === "shopping" && (
        <div className="space-y-4">
          {/* أ) النواقص والاحتياجات */}
          <div className="bg-white dark:bg-zinc-900 rounded-3xl p-4 border border-gray-200/80 dark:border-zinc-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-black text-gray-900 dark:text-white flex items-center gap-1.5">
                <ShoppingBag className="w-4 h-4 text-pink-500" />
                <span>نواقص واحتياجات {selectedMember}</span>
              </h3>
              <button
                type="button"
                onClick={() => {
                  setEditNeed(null);
                  setShowNeedModal(true);
                }}
                className="px-3 py-1.5 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-xs font-black flex items-center gap-1 active:scale-95 transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة ناقص</span>
              </button>
            </div>

            {memberNeeds.length === 0 ? (
              <p className="text-xs font-bold text-gray-400 text-center py-3">لا توجد نواقص معلقة لـ {selectedMember}</p>
            ) : (
              <div className="space-y-2">
                {memberNeeds.map((need) => {
                  const done = need.status !== "pending";
                  return (
                    <div key={need.id} className={`flex items-center justify-between gap-2 p-3 rounded-2xl border ${done ? "bg-gray-50 dark:bg-zinc-800/40 border-gray-100 dark:border-zinc-800 opacity-60" : "bg-pink-50/40 dark:bg-pink-950/15 border-pink-100 dark:border-pink-900/30"}`}>
                      <div className="min-w-0">
                        <div className={`text-xs font-black ${done ? "line-through text-gray-400" : "text-gray-900 dark:text-white"}`}>{need.title}</div>
                        {(need.estimatedPrice || 0) > 0 && (
                          <div className="text-[11px] font-bold text-pink-600 dark:text-pink-400">{fmt(need.estimatedPrice || 0)} د.ع</div>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {!done && (
                          <button
                            type="button"
                            onClick={() => handleMarkNeedBought(need)}
                            className="px-2.5 py-1 rounded-xl bg-emerald-500 text-white text-[10px] font-black"
                          >
                            تم الشراء ✅
                          </button>
                        )}
                        <button type="button" onClick={() => handleDeleteFamilyItem(need.id)} className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* ب) المشتريات (من المصاريف + إضافة مباشرة) */}
          <div className="bg-white dark:bg-zinc-900 rounded-3xl p-4 border border-gray-200/80 dark:border-zinc-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-black text-gray-900 dark:text-white flex items-center gap-1.5">
                  <ShoppingCart className="w-4 h-4 text-emerald-500" />
                  <span>مشتريات {selectedMember}</span>
                </h3>
                <p className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                  الإجمالي: {fmt(totalPurchasesSpend)} د.ع ({memberPurchases.length} عملية)
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPurchaseAddToExpenses(true);
                  setShowPurchaseModal(true);
                }}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1 active:scale-95 transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>مشترى مباشر</span>
              </button>
            </div>

            {memberPurchases.length === 0 ? (
              <p className="text-xs font-bold text-gray-400 text-center py-3">لا توجد مشتريات مسجلة لـ {selectedMember}</p>
            ) : (
              <div className="space-y-2">
                {memberPurchases.map((p) => (
                  <div key={p.id} className="flex items-center justify-between gap-2 p-3 rounded-2xl bg-gray-50 dark:bg-zinc-800/60 border border-gray-100 dark:border-zinc-800">
                    <div className="min-w-0">
                      <div className="text-xs font-black text-gray-900 dark:text-white truncate">{p.title}</div>
                      <div className="text-[10px] font-bold text-gray-400 flex items-center gap-1.5">
                        <span>{p.date}</span>
                        <span>•</span>
                        <span>{p.source === "expense" ? "من المصاريف" : "إضافة مباشرة"}</span>
                      </div>
                    </div>
                    <span className="text-xs font-black text-emerald-600 dark:text-emerald-400 shrink-0">{fmt(p.amount)} د.ع</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════
          TAB 4: المسابقات والجوائز (للفرد وللعائلة)
      ════════════════════════════════════════════════════════════════ */}
      {activeSubTab === "competitions" && (
        <div className="space-y-3">
          <div className="bg-gradient-to-l from-amber-500 to-orange-500 text-white rounded-3xl p-4 shadow-md">
            <h3 className="text-base font-black flex items-center gap-2">
              <Trophy className="w-5 h-5" />
              <span>مسابقات وجوائز {selectedMember} والعائلة</span>
            </h3>
            <p className="text-xs font-bold text-amber-50 mt-0.5">
              تابع نقاط {selectedMember} وتحديات وجوائز جميع أفراد العائلة
            </p>
          </div>
          <FamilyCompetition />
        </div>
      )}

      {/* ─── MODAL: ADD / EDIT DUTY ─── */}
      {showDutyModal && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-white dark:bg-zinc-900 rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl border border-gray-100 dark:border-zinc-800">
            <div className="p-4 border-b border-gray-100 dark:border-zinc-800 flex justify-between items-center">
              <h3 className="font-black text-gray-900 dark:text-white text-base">
                {editDuty ? `تعديل مهمة (${selectedMember})` : `مهمة / واجب جديد لـ ${selectedMember}`}
              </h3>
              <button type="button" onClick={() => { setShowDutyModal(false); setEditDuty(null); }} className="p-1.5 rounded-full bg-gray-100 dark:bg-zinc-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveDuty} className="p-4 space-y-3">
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-1">عنوان الواجب / المهمة</label>
                <input name="title" type="text" required defaultValue={editDuty?.title} placeholder="مثال: مراجعة الطبيب، حفظ السورة..." className="w-full bg-gray-50 dark:bg-zinc-800 rounded-2xl px-3.5 py-2.5 text-sm font-bold outline-none" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-1">تاريخ التنبيه المسرحي</label>
                  <input name="dueDate" type="date" defaultValue={editDuty?.dueDate || todayStr()} className="w-full bg-gray-50 dark:bg-zinc-800 rounded-2xl px-3 py-2.5 text-xs font-bold outline-none" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-1">الوقت</label>
                  <input name="dueTime" type="time" defaultValue={editDuty?.dueTime || "18:00"} className="w-full bg-gray-50 dark:bg-zinc-800 rounded-2xl px-3 py-2.5 text-xs font-bold outline-none" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-1">الأولوية</label>
                <select name="priority" defaultValue={editDuty?.priority || "مهم"} className="w-full bg-gray-50 dark:bg-zinc-800 rounded-2xl px-3.5 py-2.5 text-xs font-bold outline-none">
                  <option value="عاجل">🔥 عاجل</option>
                  <option value="مهم">⭐ مهم</option>
                  <option value="عادي">📌 عادي</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-1">ملاحظات (اختياري)</label>
                <textarea name="notes" rows={2} defaultValue={editDuty?.notes} className="w-full bg-gray-50 dark:bg-zinc-800 rounded-2xl px-3.5 py-2 text-xs font-bold outline-none" />
              </div>
              <button type="submit" className="w-full py-3 rounded-2xl bg-violet-600 text-white font-black text-sm shadow-md">
                حفظ المهمة 🎭
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ─── MODAL: ADD / EDIT NEED ─── */}
      {showNeedModal && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-white dark:bg-zinc-900 rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl border border-gray-100 dark:border-zinc-800">
            <div className="p-4 border-b border-gray-100 dark:border-zinc-800 flex justify-between items-center">
              <h3 className="font-black text-gray-900 dark:text-white text-base">إضافة ناقص لـ {selectedMember}</h3>
              <button type="button" onClick={() => setShowNeedModal(false)} className="p-1.5 rounded-full bg-gray-100 dark:bg-zinc-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveNeed} className="p-4 space-y-3">
              <input name="title" type="text" required defaultValue={editNeed?.title} placeholder="اسم الغرض الناقص..." className="w-full bg-gray-50 dark:bg-zinc-800 rounded-2xl px-3.5 py-2.5 text-sm font-bold outline-none" />
              <input name="estimatedPrice" type="number" defaultValue={editNeed?.estimatedPrice} placeholder="السعر التقديري (د.ع)" className="w-full bg-gray-50 dark:bg-zinc-800 rounded-2xl px-3.5 py-2.5 text-sm font-bold outline-none" />
              <input name="notes" type="text" defaultValue={editNeed?.notes} placeholder="ملاحظة (اختياري)" className="w-full bg-gray-50 dark:bg-zinc-800 rounded-2xl px-3.5 py-2.5 text-xs font-bold outline-none" />
              <button type="submit" className="w-full py-3 rounded-2xl bg-pink-600 text-white font-black text-sm">حفظ الناقص</button>
            </form>
          </div>
        </div>
      )}

      {/* ─── MODAL: DIRECT PURCHASE ─── */}
      {showPurchaseModal && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-white dark:bg-zinc-900 rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl border border-gray-100 dark:border-zinc-800">
            <div className="p-4 border-b border-gray-100 dark:border-zinc-800 flex justify-between items-center">
              <h3 className="font-black text-gray-900 dark:text-white text-base">إضافة مشترى مباشر لـ {selectedMember}</h3>
              <button type="button" onClick={() => setShowPurchaseModal(false)} className="p-1.5 rounded-full bg-gray-100 dark:bg-zinc-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveDirectPurchase} className="p-4 space-y-3">
              <input name="title" type="text" required placeholder="اسم المشترى (ملابس، علاج، لعبة...)" className="w-full bg-gray-50 dark:bg-zinc-800 rounded-2xl px-3.5 py-2.5 text-sm font-bold outline-none" />
              <div className="grid grid-cols-2 gap-2">
                <input name="amount" type="number" required min={1} placeholder="المبلغ (د.ع)" className="w-full bg-gray-50 dark:bg-zinc-800 rounded-2xl px-3.5 py-2.5 text-sm font-bold outline-none" />
                <input name="date" type="date" defaultValue={todayStr()} className="w-full bg-gray-50 dark:bg-zinc-800 rounded-2xl px-3 py-2.5 text-xs font-bold outline-none" />
              </div>
              <label className="flex items-center gap-2 p-2.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 text-xs font-bold text-emerald-800 dark:text-emerald-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={purchaseAddToExpenses}
                  onChange={(e) => setPurchaseAddToExpenses(e.target.checked)}
                  className="w-4 h-4 accent-emerald-600"
                />
                <span>خصم المبلغ تلقائياً ضمن مصاريف الدورة الحالية</span>
              </label>
              <button type="submit" className="w-full py-3 rounded-2xl bg-emerald-600 text-white font-black text-sm">حفظ المشترى ✅</button>
            </form>
          </div>
        </div>
      )}

      {/* ─── MODAL: ADD / EDIT HEALTH RECORD ─── */}
      {showHealthModal && editHealth && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-white dark:bg-zinc-900 rounded-3xl w-full max-w-md max-h-[88vh] flex flex-col overflow-hidden shadow-2xl border border-gray-100 dark:border-zinc-800">
            <div className="p-4 border-b border-gray-100 dark:border-zinc-800 flex justify-between items-center">
              <h3 className="font-black text-gray-900 dark:text-white text-base">🩺 سجل صحي لـ {selectedMember}</h3>
              <button type="button" onClick={() => { setShowHealthModal(false); setEditHealth(null); setHealthImagePreview(null); }} className="p-1.5 rounded-full bg-gray-100 dark:bg-zinc-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveHealthRecord} className="p-4 space-y-3 overflow-y-auto flex-1">
              {(healthImagePreview || editHealth.imageUrl) && (
                <img src={healthImagePreview || editHealth.imageUrl} alt="مرفق طبي" className="w-full max-h-40 object-contain rounded-2xl bg-gray-50 dark:bg-zinc-800 border" />
              )}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-gray-500 mb-1">نوع السجل</label>
                  <select name="type" defaultValue={editHealth.type} className="w-full bg-gray-50 dark:bg-zinc-800 rounded-2xl px-3 py-2.5 text-xs font-bold outline-none">
                    {HEALTH_TYPES.map((t) => (
                      <option key={t.key} value={t.key}>{t.emoji} {t.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-500 mb-1">التاريخ</label>
                  <input name="date" type="date" defaultValue={editHealth.date || todayStr()} className="w-full bg-gray-50 dark:bg-zinc-800 rounded-2xl px-3 py-2.5 text-xs font-bold outline-none" />
                </div>
              </div>
              <input name="title" type="text" required defaultValue={editHealth.title} placeholder="العنوان (مثال: تحليل دم شامل، سونار، أشعة...)" className="w-full bg-gray-50 dark:bg-zinc-800 rounded-2xl px-3.5 py-2.5 text-sm font-bold outline-none" />
              <input name="doctorOrClinic" type="text" defaultValue={editHealth.doctorOrClinic} placeholder="الطبيب / المختبر / العيادة" className="w-full bg-gray-50 dark:bg-zinc-800 rounded-2xl px-3.5 py-2.5 text-xs font-bold outline-none" />
              <input name="diagnosisOrReason" type="text" defaultValue={editHealth.diagnosisOrReason} placeholder="التشخيص أو سبب الفحص" className="w-full bg-gray-50 dark:bg-zinc-800 rounded-2xl px-3.5 py-2.5 text-xs font-bold outline-none" />
              <input name="diseases" type="text" defaultValue={(editHealth.diseases || []).join("، ")} placeholder="الأمراض (افصل بفاصلة)" className="w-full bg-gray-50 dark:bg-zinc-800 rounded-2xl px-3.5 py-2.5 text-xs font-bold outline-none" />
              <input name="symptoms" type="text" defaultValue={(editHealth.symptoms || []).join("، ")} placeholder="الأعراض (افصل بفاصلة)" className="w-full bg-gray-50 dark:bg-zinc-800 rounded-2xl px-3.5 py-2.5 text-xs font-bold outline-none" />
              <textarea name="findings" rows={2} defaultValue={editHealth.findings} placeholder="النتائج والملاحظات الطبية..." className="w-full bg-gray-50 dark:bg-zinc-800 rounded-2xl px-3.5 py-2 text-xs font-bold outline-none" />
              <textarea name="instructions" rows={2} defaultValue={editHealth.instructions} placeholder="التعليمات والجرعات..." className="w-full bg-gray-50 dark:bg-zinc-800 rounded-2xl px-3.5 py-2 text-xs font-bold outline-none" />
              <button type="submit" className="w-full py-3 rounded-2xl bg-teal-600 text-white font-black text-sm shadow-md">
                حفظ السجل الصحي ✅
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Lightbox */}
      {lightboxImage && (
        <div className="fixed inset-0 z-[200] bg-black/85 flex items-center justify-center p-4" onClick={() => setLightboxImage(null)}>
          <div className="max-w-2xl w-full space-y-2" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between text-white">
              <span className="text-sm font-black">{lightboxImage.title}</span>
              <button type="button" onClick={() => setLightboxImage(null)} className="p-2 rounded-full bg-white/15">
                <X className="w-5 h-5" />
              </button>
            </div>
            <img src={lightboxImage.url} alt={lightboxImage.title} className="w-full max-h-[80vh] object-contain rounded-2xl" />
          </div>
        </div>
      )}
    </div>
  );
}
