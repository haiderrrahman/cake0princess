"use client";

import React, { useEffect, useState, useRef, useMemo } from "react";
import { db } from "@/lib/firebase";
import { collection, query, where, onSnapshot, doc, updateDoc, addDoc, serverTimestamp } from "firebase/firestore";
import {
  Sparkles, X, ArrowLeft, Eye, Clock, Phone, MapPin,
  CheckCircle2, ExternalLink, ShoppingBag, Coins,
  Volume2, VolumeX, BellRing, ChevronRight, ChevronLeft,
  AlarmClock, Flame, Wallet
} from "lucide-react";
import { useRouter, usePathname } from "next/navigation";
import { toast } from "sonner";
import { subscribeSocialOrders, orderImage, toMillis } from "@/lib/socialOrders";

// ══════════════════════════════════════════════════════════════
// THEATRICAL WEB AUDIO SYNTHESIZER (ZERO-DEPENDENCY NATIVE AUDIO)
// ══════════════════════════════════════════════════════════════
class TheatricalSoundManager {
  private audioCtx: AudioContext | null = null;

  private getContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.audioCtx) {
      const AudioContextClass =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioContextClass) {
        this.audioCtx = new AudioContextClass();
      }
    }
    if (this.audioCtx && this.audioCtx.state === "suspended") {
      this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  playStageChime(tier: "overdue" | "due_now") {
    try {
      const ctx = this.getContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const notes =
        tier === "overdue"
          ? [587.33, 440.0, 587.33, 880.0]
          : [659.25, 880.0, 1108.73];
      const type: OscillatorType = tier === "overdue" ? "triangle" : "sine";

      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now + idx * 0.12);

        gain.gain.setValueAtTime(0, now + idx * 0.12);
        gain.gain.linearRampToValueAtTime(0.18, now + idx * 0.12 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.12 + 0.85);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.12);
        osc.stop(now + idx * 0.12 + 0.9);
      });
    } catch {}
  }

  playSuccessChime() {
    try {
      const ctx = this.getContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      [523.25, 659.25, 783.99].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, now + i * 0.08);
        gain.gain.setValueAtTime(0.16, now + i * 0.08);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.08 + 0.45);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.08);
        osc.stop(now + i * 0.08 + 0.5);
      });
    } catch {}
  }
}

const theatricalAudio = new TheatricalSoundManager();

export type AlertUrgency = "overdue" | "due_now";

export interface SmartOrderAlertItem {
  id: string;
  source: "external" | "app";
  customerName: string;
  customerPhone?: string;
  cakeName: string;
  price: number;
  paidAmount: number;
  platform?: string;
  deliveryDate?: string;
  address?: string;
  notes?: string;
  image?: string;
  status: string;
  urgency: AlertUrgency;
  dueMs: number;
}

const SNOOZE_KEY = "cake_theatrical_snoozed_v2";
const MUTE_KEY = "cake_theatrical_muted_v2";

function loadSnoozed(): Record<string, number> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(SNOOZE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, number>;
    const now = Date.now();
    const cleaned: Record<string, number> = {};
    Object.entries(parsed).forEach(([k, until]) => {
      if (until > now) cleaned[k] = until;
    });
    return cleaned;
  } catch {
    return {};
  }
}

function saveSnoozed(map: Record<string, number>) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(SNOOZE_KEY, JSON.stringify(map));
  } catch {}
}

function formatArabicCountdown(dueMs: number, nowMs: number): string {
  const diffMin = Math.round((dueMs - nowMs) / 60000);
  if (diffMin <= -1) {
    const late = Math.abs(diffMin);
    if (late < 60) return `متأخر منذ ${late} دقيقة`;
    const hrs = Math.floor(late / 60);
    const rem = late % 60;
    if (hrs < 24) return rem > 0 ? `متأخر منذ ${hrs} ساعة و ${rem} دقيقة` : `متأخر منذ ${hrs} ساعة`;
    const days = Math.floor(hrs / 24);
    return `متأخر منذ ${days === 1 ? "يوم واحد" : `${days} أيام`}`;
  }
  if (diffMin <= 0) return "حان وقت التسليم الآن!";
  return `وقت التسليم خلال ${diffMin} دقيقة`;
}

export default function TheatricalSocialAlert() {
  const router = useRouter();
  const pathname = usePathname();
  const [socialRaw, setSocialRaw] = useState<any[]>([]);
  const [appRaw, setAppRaw] = useState<any[]>([]);
  const [snoozedMap, setSnoozedMap] = useState<Record<string, number>>(() => loadSnoozed());
  const [dismissedSession, setDismissedSession] = useState<Set<string>>(new Set());
  const [muted, setMuted] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem(MUTE_KEY) === "1";
  });
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isDelivering, setIsDelivering] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Settlement step (مطابق تماماً لآلية التسليم في غرفة العمليات: صندوق الكيك أو تسديد دين الراتب + حالة الدفع)
  const [showSettleForm, setShowSettleForm] = useState(false);
  const [settleDebtType, setSettleDebtType] = useState<"none" | "customer_owes" | "we_owe">("none");
  const [settleRemainingAmount, setSettleRemainingAmount] = useState("");
  const [settleDestination, setSettleDestination] = useState<"cake" | "salary_debt">("cake");
  const [settleSalaryAmount, setSettleSalaryAmount] = useState("");

  const lastChimedKeyRef = useRef<string>("");

  // تحديث الساعة كل 30 ثانية لرصد وقت التسليم بدقة
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  // الاستماع الحي لطلبات السوشيال (external_orders) + طلبات التطبيق (orders)
  useEffect(() => {
    if (pathname?.includes("home-finance")) return;

    let unsubSocial: () => void = () => {};
    let unsubApp: () => void = () => {};

    const startTimer = setTimeout(() => {
      unsubSocial = subscribeSocialOrders((st) => {
        if (st.loading) return;
        setSocialRaw(st.orders || []);
      });

      const qApp = query(
        collection(db, "orders"),
        where("status", "not-in", ["delivered", "completed", "cancelled", "rejected"])
      );
      unsubApp = onSnapshot(
        qApp,
        (snap) => {
          setAppRaw(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        },
        (err) => console.error("Theatrical app orders snapshot error:", err)
      );
    }, 1800);

    return () => {
      clearTimeout(startTimer);
      unsubSocial();
      unsubApp();
    };
  }, [pathname]);

  // إظهار الإشعار المسرحي **حصراً عند حلول وقت التسليم الفعلي** (أو عند تأخره)، وليس قبله!
  const alertQueue = useMemo<SmartOrderAlertItem[]>(() => {
    const list: SmartOrderAlertItem[] = [];
    const DUE_WINDOW_MS = 5 * 60 * 1000; // 5 دقائق سماح عند حلول الوقت

    const classify = (o: any, source: "external" | "app") => {
      const key = `${source}:${o.id}`;
      if (dismissedSession.has(key)) return;
      if (snoozedMap[key] && snoozedMap[key] > nowMs) return;
      if (["delivered", "completed", "cancelled", "rejected"].includes(o.status)) return;

      const dueMs = toMillis(o.deliveryDate);
      // لا يظهر الإشعار إلا بوقت تسليمه الفعلي (أو بعد فوات موعده)
      if (!dueMs || dueMs > nowMs + DUE_WINDOW_MS) return;

      const urgency: AlertUrgency = dueMs < nowMs - 15 * 60 * 1000 ? "overdue" : "due_now";
      const firstItemName = Array.isArray(o.items) && o.items[0]?.name ? o.items[0].name : "";
      const priceNum = Number(o.price ?? o.total ?? 0);
      const paidNum = Number(o.paidAmount ?? priceNum);

      list.push({
        id: o.id,
        source,
        customerName: o.customerName || o.userName || o.name || "زبون",
        customerPhone: o.customerPhone || o.phone || "",
        cakeName: o.cakeName || firstItemName || (source === "app" ? "طلب متجر التطبيق" : "طلب سوشيال"),
        price: priceNum,
        paidAmount: paidNum,
        platform: source === "app" ? "تطبيق كيك الأميرة" : (o.platform || "واتساب"),
        deliveryDate: o.deliveryDate || "",
        address: o.address || "",
        notes: o.notes || "",
        image: source === "external" ? orderImage(o) : (o.image || o.items?.[0]?.image || ""),
        status: o.status || "pending",
        urgency,
        dueMs,
      });
    };

    socialRaw.forEach((o) => classify(o, "external"));
    appRaw.forEach((o) => classify(o, "app"));

    // الأقرب/الأقدم موعداً أولاً
    return list.sort((a, b) => a.dueMs - b.dueMs);
  }, [socialRaw, appRaw, dismissedSession, snoozedMap, nowMs]);

  const safeIndex = alertQueue.length > 0 ? Math.min(currentIndex, alertQueue.length - 1) : 0;
  const activeAlert = alertQueue[safeIndex] || null;

  // إعادة ضبط نموذج التسوية عند تغير الطلب المعروض
  useEffect(() => {
    setShowSettleForm(false);
    setSettleDebtType("none");
    setSettleRemainingAmount("");
    setSettleDestination("cake");
    setSettleSalaryAmount("");
  }, [activeAlert?.id]);

  // تشغيل النغمة المسرحية عند ظهور إشعار جديد بوقته
  useEffect(() => {
    if (!activeAlert || muted) return;
    const key = `${activeAlert.source}:${activeAlert.id}:${activeAlert.urgency}`;
    if (lastChimedKeyRef.current !== key) {
      lastChimedKeyRef.current = key;
      theatricalAudio.playStageChime(activeAlert.urgency);
    }
  }, [activeAlert, muted]);

  const toggleMute = () => {
    setMuted((prev) => {
      const next = !prev;
      if (typeof window !== "undefined") localStorage.setItem(MUTE_KEY, next ? "1" : "0");
      toast.info(next ? "تم كتم صوت الإشعارات المسرحية 🔇" : "تم تفعيل صوت الإشعارات المسرحية 🔊");
      return next;
    });
  };

  const handleDismiss = () => {
    if (!activeAlert) return;
    const key = `${activeAlert.source}:${activeAlert.id}`;
    setDismissedSession((prev) => new Set(prev).add(key));
  };

  const handleSnooze30 = () => {
    if (!activeAlert) return;
    const key = `${activeAlert.source}:${activeAlert.id}`;
    const next = { ...snoozedMap, [key]: Date.now() + 30 * 60 * 1000 };
    setSnoozedMap(next);
    saveSnoozed(next);
    toast.info(`تم تأجيل تنبيه ${activeAlert.customerName} لمدة 30 دقيقة ⏰`);
  };

  // تنفيذ التسليم بنفس آلية غرفة العمليات (صندوق الكيك أو تسديد دين الراتب + المتبقي)
  const handleConfirmSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAlert) return;

    const basePrice = Number(activeAlert.price) || 0;
    let finalPaidAmount = basePrice;
    const remAmt = Number(settleRemainingAmount) || 0;

    if (settleDebtType !== "none" && remAmt <= 0) {
      toast.error("أدخل المبلغ المتبقي أو الإضافي");
      return;
    }
    if (settleDebtType === "customer_owes") {
      if (remAmt > basePrice) {
        toast.error("المبلغ المتبقي أكبر من سعر الطلب");
        return;
      }
      finalPaidAmount = basePrice - remAmt;
    } else if (settleDebtType === "we_owe") {
      finalPaidAmount = basePrice + remAmt;
    }

    const salaryAmt = Number(settleSalaryAmount) || 0;
    if (settleDestination === "salary_debt") {
      if (salaryAmt <= 0) {
        toast.error("أدخل المبلغ المراد تحويله لتسديد دين الراتب");
        return;
      }
      if (salaryAmt > finalPaidAmount) {
        toast.error("مبلغ تسديد دين الراتب أكبر من المبلغ المستلم");
        return;
      }
    }

    setIsDelivering(true);
    try {
      const col = activeAlert.source === "external" ? "external_orders" : "orders";
      const isSettled = finalPaidAmount === basePrice;

      await updateDoc(doc(db, col, activeAlert.id), {
        status: "delivered",
        paidAmount: finalPaidAmount,
        isDebtSettled: isSettled,
        deliveredAt: serverTimestamp(),
      });

      if (settleDestination === "salary_debt") {
        const refName = activeAlert.customerName || activeAlert.id;
        // مطابق تماماً لـ hub/page.tsx
        await addDoc(collection(db, "expenses"), {
          amount: -salaryAmt,
          category: "تسديد دين",
          description: `تسديد جزء من الدين المستحق (طلب ${activeAlert.source === "external" ? "سوشيال" : "تطبيق"} ${refName})`,
          month: new Date().getMonth() + 1,
          createdAt: serverTimestamp(),
          isDebt: true,
        });
        await addDoc(collection(db, "expenses"), {
          amount: salaryAmt,
          category: "تسديد دين",
          description: `تسديد جزء من الدين المستحق (طلب ${activeAlert.source === "external" ? "سوشيال" : "تطبيق"} ${refName})`,
          month: new Date().getMonth() + 1,
          createdAt: serverTimestamp(),
          isDebt: false,
        });
      }

      if (!muted) theatricalAudio.playSuccessChime();
      toast.success(
        settleDestination === "salary_debt"
          ? `تم التسليم وتسديد ${salaryAmt.toLocaleString()} د.ع من دين الراتب ✅`
          : `تم تسليم طلب ${activeAlert.customerName} وتوثيقه في صندوق الكيك ✅`
      );
      handleDismiss();
    } catch (err) {
      console.error("Failed to settle from theatrical alert:", err);
      toast.error("حدث خطأ أثناء تأكيد التسليم");
    } finally {
      setIsDelivering(false);
    }
  };

  const handleOpenInHub = () => {
    if (!activeAlert) return;
    const targetTab = activeAlert.source === "external" ? "external" : "orders";
    handleDismiss();
    router.push(`/admin/hub?tab=${targetTab}`);
  };

  if (!activeAlert || pathname?.includes("home-finance")) return null;

  const isOverdue = activeAlert.urgency === "overdue";
  const platform = activeAlert.platform || "واتساب";
  const platformEmoji =
    activeAlert.source === "app"
      ? "👑"
      : platform.includes("انست") || platform.includes("إنست")
      ? "📸"
      : platform.includes("واتس")
      ? "💬"
      : "📱";
  const remaining = Math.max(0, activeAlert.price - activeAlert.paidAmount);

  return (
    <div dir="rtl" className="fixed inset-0 z-[9999] flex items-center justify-center p-3.5 sm:p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-300">
      <div className={`relative w-full max-w-xl bg-gradient-to-b from-slate-900 via-[#101322] to-[#070913] border-2 ${isOverdue ? "border-rose-500/80 shadow-[0_0_70px_rgba(244,63,94,0.45)]" : "border-emerald-500/75 shadow-[0_0_65px_rgba(16,185,129,0.38)]"} rounded-[2.2rem] overflow-hidden p-5 sm:p-7 animate-in zoom-in-95 duration-300 max-h-[92vh] flex flex-col`}>
        {/* إضاءة مسرحية */}
        <div className="absolute -top-24 -right-24 w-72 h-72 bg-emerald-500/15 rounded-full blur-3xl pointer-events-none animate-pulse" />
        <div className="absolute -bottom-24 -left-24 w-72 h-72 bg-fuchsia-500/15 rounded-full blur-3xl pointer-events-none animate-pulse" />

        {/* شريط التحكم العلوي */}
        <div className="relative z-20 flex items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-1.5">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 text-white text-[11px] font-black border border-white/15">
              <BellRing className="w-3.5 h-3.5 text-amber-300" />
              <span>{alertQueue.length > 1 ? `طلب ${safeIndex + 1} من ${alertQueue.length}` : "حان موعد التسليم"}</span>
            </span>
            {alertQueue.length > 1 && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setCurrentIndex((i) => (i - 1 + alertQueue.length) % alertQueue.length)}
                  className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white transition active:scale-95"
                  aria-label="الطلب السابق"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setCurrentIndex((i) => (i + 1) % alertQueue.length)}
                  className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white transition active:scale-95"
                  aria-label="الطلب التالي"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleMute}
              className="p-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition active:scale-95"
              title={muted ? "تفعيل الصوت" : "كتم الصوت"}
            >
              {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-emerald-400" />}
            </button>
            <button
              type="button"
              onClick={handleDismiss}
              className="p-2 rounded-xl bg-slate-800/80 hover:bg-rose-500/20 text-slate-300 hover:text-rose-400 border border-slate-700 hover:border-rose-500/40 transition active:scale-95"
              title="إغلاق مؤقت"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* رأس الإشعار المسرحي */}
        <div className="relative z-10 flex items-center gap-3.5 mb-3 flex-shrink-0">
          <div className="relative shrink-0">
            <div className={`w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-tr ${isOverdue ? "from-rose-600 via-red-500 to-orange-500" : "from-emerald-600 via-teal-500 to-emerald-400"} flex items-center justify-center shadow-lg`}>
              <span className="text-3xl animate-bounce">{isOverdue ? "🔥" : "🎂"}</span>
            </div>
            <div className="absolute -bottom-1 -right-1 p-1 bg-amber-500 rounded-lg text-white shadow-md">
              <Sparkles className="w-3.5 h-3.5" />
            </div>
          </div>

          <div className="flex-1 min-w-0">
            <div className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-black border mb-1 ${isOverdue ? "bg-rose-500/20 border-rose-400/50 text-rose-200" : "bg-emerald-500/20 border-emerald-400/50 text-emerald-200"}`}>
              <span>{isOverdue ? "🚨 موعد التسليم فات ولم يُسلّم بعد" : "🎭 حان وقت تسليم الطلب الآن"}</span>
            </div>
            <h2 className="text-lg sm:text-xl font-black text-white leading-tight truncate">
              {activeAlert.cakeName}
            </h2>
            <p className="text-xs text-slate-300 mt-0.5 flex items-center gap-1.5 flex-wrap">
              <span>الزبون:</span>
              <strong className="text-emerald-400 font-black">{activeAlert.customerName}</strong>
              <span className="text-gray-500">•</span>
              <span className="bg-slate-800 text-slate-200 px-2 py-0.5 rounded-md font-bold text-[10px]">
                {platformEmoji} {platform}
              </span>
            </p>
          </div>
        </div>

        {/* شريط الوقت */}
        <div className={`relative z-10 mb-3 flex items-center justify-between gap-2 px-3.5 py-2 rounded-2xl border ${isOverdue ? "bg-rose-950/60 border-rose-500/40 text-rose-200" : "bg-emerald-950/50 border-emerald-500/30 text-emerald-200"}`}>
          <div className="flex items-center gap-2 text-xs font-black">
            {isOverdue ? <Flame className="w-4 h-4 text-rose-400 shrink-0" /> : <Clock className="w-4 h-4 shrink-0" />}
            <span>{formatArabicCountdown(activeAlert.dueMs, nowMs)}</span>
          </div>
          <span className="text-[11px] font-bold opacity-85">
            {new Date(activeAlert.dueMs).toLocaleTimeString("ar-IQ", { hour: "2-digit", minute: "2-digit" })}
          </span>
        </div>

        {/* المحتوى: إما تفاصيل الطلب أو نموذج التسوية (صندوق الكيك / دين الراتب) */}
        <div className="relative z-10 overflow-y-auto flex-1 mb-4">
          {showSettleForm ? (
            <form id="theatrical-settle-form" onSubmit={handleConfirmSettlement} className="space-y-3 bg-slate-800/60 p-4 rounded-2xl border border-emerald-500/40 text-xs">
              <div className="flex items-center justify-between pb-2 border-b border-slate-700/70">
                <span className="font-black text-emerald-300 text-sm flex items-center gap-1.5">
                  <Wallet className="w-4 h-4" /> تأكيد التسليم والمحاسبة
                </span>
                <span className="font-black text-white">السعر: {activeAlert.price.toLocaleString()} د.ع</span>
              </div>

              {/* 1. حالة استلام المبلغ */}
              <div className="space-y-1.5">
                <label className="block font-black text-slate-300">حالة استلام المبلغ:</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { k: "none" as const, l: "استلام كامل" },
                    { k: "customer_owes" as const, l: "نطلبه باقي" },
                    { k: "we_owe" as const, l: "دفع أكثر" },
                  ].map((opt) => (
                    <button
                      key={opt.k}
                      type="button"
                      onClick={() => {
                        setSettleDebtType(opt.k);
                        if (opt.k === "none") setSettleRemainingAmount("");
                      }}
                      className={`py-2 px-2 rounded-xl font-black text-[11px] border transition ${
                        settleDebtType === opt.k
                          ? "bg-emerald-500 text-white border-emerald-400"
                          : "bg-slate-900/70 text-slate-300 border-slate-700"
                      }`}
                    >
                      {opt.l}
                    </button>
                  ))}
                </div>
                {settleDebtType !== "none" && (
                  <input
                    type="number"
                    required
                    min={1}
                    value={settleRemainingAmount}
                    onChange={(e) => setSettleRemainingAmount(e.target.value)}
                    placeholder={settleDebtType === "customer_owes" ? "المبلغ المتبقي بذمة الزبون (د.ع)" : "المبلغ الزائد بذمتنا للزبون (د.ع)"}
                    className="w-full mt-1.5 bg-slate-900 border border-slate-600 rounded-xl px-3 py-2 text-white font-bold outline-none focus:border-emerald-400"
                  />
                )}
              </div>

              {/* 2. وجهة المبلغ: صندوق الكيك أم تسديد دين الراتب */}
              <div className="space-y-1.5 pt-1">
                <label className="block font-black text-slate-300">وجهة المبلغ المستلم:</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setSettleDestination("cake")}
                    className={`py-2.5 px-3 rounded-xl font-black text-xs border transition ${
                      settleDestination === "cake"
                        ? "bg-pink-600 text-white border-pink-400 shadow-md"
                        : "bg-slate-900/70 text-slate-300 border-slate-700"
                    }`}
                  >
                    🎂 صندوق الكيك
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSettleDestination("salary_debt");
                      if (!settleSalaryAmount) setSettleSalaryAmount(String(activeAlert.price));
                    }}
                    className={`py-2.5 px-3 rounded-xl font-black text-xs border transition ${
                      settleDestination === "salary_debt"
                        ? "bg-amber-500 text-slate-950 border-amber-300 shadow-md"
                        : "bg-slate-900/70 text-slate-300 border-slate-700"
                    }`}
                  >
                    💼 تسديد دين الراتب
                  </button>
                </div>
                {settleDestination === "salary_debt" && (
                  <input
                    type="number"
                    required
                    min={1}
                    value={settleSalaryAmount}
                    onChange={(e) => setSettleSalaryAmount(e.target.value)}
                    placeholder="المبلغ المحوّل لتسديد دين الراتب (د.ع)"
                    className="w-full mt-1.5 bg-slate-900 border border-amber-500/60 rounded-xl px-3 py-2 text-white font-bold outline-none focus:border-amber-400"
                  />
                )}
              </div>
            </form>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 bg-slate-800/45 p-3.5 rounded-2xl border border-slate-700/60 text-xs">
              <div className="flex items-center justify-between p-2.5 bg-slate-900/70 rounded-xl border border-slate-700/40">
                <span className="flex items-center gap-1 text-slate-400 font-bold">
                  <Coins className="w-3.5 h-3.5 text-amber-400" /> السعر:
                </span>
                <span className="font-black text-white">{activeAlert.price.toLocaleString()} د.ع</span>
              </div>

              <div className="flex items-center justify-between p-2.5 bg-slate-900/70 rounded-xl border border-slate-700/40">
                <span className="flex items-center gap-1 text-slate-400 font-bold">
                  <ShoppingBag className="w-3.5 h-3.5 text-teal-400" /> الواصل:
                </span>
                <span className={`font-black ${remaining > 0 ? "text-rose-400" : "text-emerald-400"}`}>
                  {activeAlert.paidAmount.toLocaleString()}
                  {remaining > 0 && <span className="text-[10px] text-rose-300 mr-1">(باقي {remaining.toLocaleString()})</span>}
                </span>
              </div>

              {activeAlert.customerPhone && (
                <div className="col-span-2 flex items-center justify-between p-2.5 bg-slate-900/70 rounded-xl border border-slate-700/40">
                  <div className="flex items-center gap-2 text-slate-200 font-bold">
                    <Phone className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span className="font-mono text-white text-xs sm:text-sm" dir="ltr">{activeAlert.customerPhone}</span>
                  </div>
                  <a
                    href={`https://wa.me/${activeAlert.customerPhone.replace(/[^0-9]/g, "")}`}
                    target="_blank"
                    rel="noreferrer"
                    className="bg-emerald-500 hover:bg-emerald-600 active:scale-95 text-white px-3 py-1.5 rounded-lg text-[11px] font-black flex items-center gap-1 shadow-sm transition"
                  >
                    <span>واتساب</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}

              {activeAlert.address && (
                <div className="col-span-2 flex items-start gap-2 text-slate-200 p-2.5 bg-slate-900/70 rounded-xl border border-slate-700/40">
                  <MapPin className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span className="font-bold text-xs leading-snug">{activeAlert.address}</span>
                </div>
              )}

              {activeAlert.notes && (
                <div className="col-span-2 p-2.5 bg-amber-500/10 border border-amber-500/25 rounded-xl">
                  <span className="text-amber-300 font-black text-[11px] block mb-0.5">ملاحظات:</span>
                  <p className="text-xs text-slate-200 font-bold leading-relaxed">{activeAlert.notes}</p>
                </div>
              )}

              {activeAlert.image && (
                <div className="col-span-2 flex items-center gap-3 p-2 bg-slate-900/80 rounded-xl border border-slate-700/40">
                  <img
                    src={activeAlert.image}
                    alt="صورة الكيكة"
                    className="w-16 h-16 rounded-xl object-cover border border-emerald-500/40 shrink-0"
                  />
                  <div className="min-w-0">
                    <span className="text-xs font-black text-emerald-400 block">صورة الطلب المرفقة</span>
                    <span className="text-[10px] text-slate-400">موثقة وجاهزة للمطابقة قبل التسليم</span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* أزرار الإجراء المسرحي */}
        <div className="relative z-10 flex flex-col sm:flex-row items-center gap-2 flex-shrink-0 pt-2 border-t border-slate-800">
          {showSettleForm ? (
            <>
              <button
                type="submit"
                form="theatrical-settle-form"
                disabled={isDelivering}
                className="w-full sm:flex-1 py-3 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white font-black text-xs sm:text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/30 active:scale-95 transition"
              >
                <CheckCircle2 className="w-5 h-5" />
                <span>{isDelivering ? "جاري التوثيق..." : "حفظ وتأكيد التسليم ✅"}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowSettleForm(false)}
                className="w-full sm:w-auto py-3 px-4 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-black text-xs border border-slate-700 transition"
              >
                رجوع للتفاصيل
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setShowSettleForm(true)}
                className="w-full sm:flex-1 py-3 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white font-black text-xs sm:text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/30 active:scale-95 transition"
              >
                <CheckCircle2 className="w-5 h-5" />
                <span>تسليم الطلب (كيك / راتب) ✅</span>
              </button>

              <div className="w-full sm:w-auto flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSnooze30}
                  className="flex-1 sm:flex-none py-3 px-3.5 rounded-2xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 font-black text-xs flex items-center justify-center gap-1.5 border border-amber-500/35 active:scale-95 transition"
                >
                  <AlarmClock className="w-4 h-4 text-amber-400" />
                  <span>تأجيل 30د</span>
                </button>

                <button
                  type="button"
                  onClick={handleOpenInHub}
                  className="flex-1 sm:flex-none py-3 px-3.5 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-100 font-black text-xs flex items-center justify-center gap-1.5 border border-slate-700 active:scale-95 transition"
                >
                  <Eye className="w-4 h-4 text-emerald-400" />
                  <span>غرفة العمليات</span>
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
