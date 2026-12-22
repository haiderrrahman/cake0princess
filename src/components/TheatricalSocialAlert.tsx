"use client";

import React, { useEffect, useState, useRef, useMemo } from "react";
import { db } from "@/lib/firebase";
import { collection, query, where, onSnapshot, doc, updateDoc, serverTimestamp } from "firebase/firestore";
import {
  Sparkles, X, ArrowLeft, Eye, Clock, Phone, MapPin,
  CheckCircle2, AlertTriangle, ExternalLink,
  ShoppingBag, Coins, Volume2, VolumeX, BellRing,
  ChevronRight, ChevronLeft, AlarmClock, Flame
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

  /** نغمة مسرحية مخصصة حسب مستوى الأهمية */
  playStageChime(tier: "overdue" | "critical" | "today" | "new_order") {
    try {
      const ctx = this.getContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      const melodies: Record<typeof tier, { notes: number[]; type: OscillatorType; step: number }> = {
        overdue:   { notes: [587.33, 440.0, 587.33, 880.0], type: "triangle", step: 0.11 },
        critical:  { notes: [659.25, 880.0, 1046.5],        type: "triangle", step: 0.11 },
        today:     { notes: [659.25, 880.0, 1108.73],       type: "sine",     step: 0.12 },
        new_order: { notes: [523.25, 659.25, 783.99, 1046.5], type: "sine",   step: 0.1  },
      };

      const { notes, type, step } = melodies[tier];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now + idx * step);

        gain.gain.setValueAtTime(0, now + idx * step);
        gain.gain.linearRampToValueAtTime(0.18, now + idx * step + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * step + 0.85);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * step);
        osc.stop(now + idx * step + 0.9);
      });
    } catch {
      // ignore autoplay blocks
    }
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

export type AlertUrgency = "overdue" | "critical" | "today" | "new_order";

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
  urgencyRank: number;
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
  if (diffMin < 0) {
    const late = Math.abs(diffMin);
    if (late < 60) return `متأخر منذ ${late} دقيقة`;
    const hrs = Math.floor(late / 60);
    const rem = late % 60;
    if (hrs < 24) return rem > 0 ? `متأخر منذ ${hrs} ساعة و ${rem} دقيقة` : `متأخر منذ ${hrs} ساعة`;
    const days = Math.floor(hrs / 24);
    return `متأخر منذ ${days === 1 ? "يوم واحد" : `${days} أيام`}`;
  }
  if (diffMin === 0) return "الآن تماماً!";
  if (diffMin < 60) return `باقي ${diffMin} دقيقة`;
  const hrs = Math.floor(diffMin / 60);
  const rem = diffMin % 60;
  return rem > 0 ? `باقي ${hrs} ساعة و ${rem} دقيقة` : `باقي ${hrs} ساعة`;
}

export default function TheatricalSocialAlert() {
  const router = useRouter();
  const pathname = usePathname();
  const [socialRaw, setSocialRaw] = useState<any[]>([]);
  const [appRaw, setAppRaw] = useState<any[]>([]);
  const [newOrderIds, setNewOrderIds] = useState<Set<string>>(new Set());
  const [snoozedMap, setSnoozedMap] = useState<Record<string, number>>(() => loadSnoozed());
  const [dismissedSession, setDismissedSession] = useState<Set<string>>(new Set());
  const [muted, setMuted] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem(MUTE_KEY) === "1";
  });
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isDelivering, setIsDelivering] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const initialSocialLoadedRef = useRef(false);
  const knownSocialIdsRef = useRef<Set<string>>(new Set());
  const initialAppLoadedRef = useRef(false);
  const knownAppIdsRef = useRef<Set<string>>(new Set());
  const lastChimedKeyRef = useRef<string>("");

  // تحديث العداد كل 30 ثانية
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
      // 1. طلبات السوشيال عبر المخزن المشترك
      unsubSocial = subscribeSocialOrders((st) => {
        if (st.loading) return;
        const orders = st.orders || [];
        if (!initialSocialLoadedRef.current) {
          orders.forEach((o) => knownSocialIdsRef.current.add(o.id));
          initialSocialLoadedRef.current = true;
        } else if (!st.fromCache) {
          const fresh: string[] = [];
          orders.forEach((o) => {
            if (!knownSocialIdsRef.current.has(o.id)) {
              knownSocialIdsRef.current.add(o.id);
              const finished = ["delivered", "completed", "cancelled", "rejected"].includes(o.status);
              if (!finished) fresh.push(`external:${o.id}`);
            }
          });
          if (fresh.length > 0) {
            setNewOrderIds((prev) => {
              const next = new Set(prev);
              fresh.forEach((k) => next.add(k));
              return next;
            });
          }
        }
        setSocialRaw(orders);
      });

      // 2. طلبات التطبيق المفتوحة
      const qApp = query(
        collection(db, "orders"),
        where("status", "not-in", ["delivered", "completed", "cancelled", "rejected"])
      );
      unsubApp = onSnapshot(
        qApp,
        (snap) => {
          const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          if (!initialAppLoadedRef.current) {
            docs.forEach((o) => knownAppIdsRef.current.add(o.id));
            initialAppLoadedRef.current = true;
          } else {
            const fresh: string[] = [];
            docs.forEach((o) => {
              if (!knownAppIdsRef.current.has(o.id)) {
                knownAppIdsRef.current.add(o.id);
                fresh.push(`app:${o.id}`);
              }
            });
            if (fresh.length > 0) {
              setNewOrderIds((prev) => {
                const next = new Set(prev);
                fresh.forEach((k) => next.add(k));
                return next;
              });
            }
          }
          setAppRaw(docs);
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

  // بناء قائمة التنبيهات الذكية المرتبة حسب الأولوية
  const alertQueue = useMemo<SmartOrderAlertItem[]>(() => {
    const startOfToday = new Date(nowMs);
    startOfToday.setHours(0, 0, 0, 0);
    const endOfTodayMs = startOfToday.getTime() + 86400000;
    const list: SmartOrderAlertItem[] = [];

    const classify = (o: any, source: "external" | "app") => {
      const key = `${source}:${o.id}`;
      if (dismissedSession.has(key)) return;
      if (snoozedMap[key] && snoozedMap[key] > nowMs) return;
      if (["delivered", "completed", "cancelled", "rejected"].includes(o.status)) return;

      const isBrandNew = newOrderIds.has(key);
      const dueMs = toMillis(o.deliveryDate);
      let urgency: AlertUrgency | null = null;
      let urgencyRank = 9;

      if (dueMs > 0) {
        const diffHours = (dueMs - nowMs) / 3600000;
        if (dueMs < nowMs) {
          urgency = "overdue";
          urgencyRank = 0;
        } else if (diffHours <= 3) {
          urgency = "critical";
          urgencyRank = 1;
        } else if (dueMs < endOfTodayMs) {
          urgency = "today";
          urgencyRank = 2;
        }
      }

      if (!urgency && isBrandNew) {
        urgency = "new_order";
        urgencyRank = 0.5;
      }

      if (!urgency) return;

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
        urgencyRank,
        dueMs,
      });
    };

    socialRaw.forEach((o) => classify(o, "external"));
    appRaw.forEach((o) => classify(o, "app"));

    return list.sort((a, b) => a.urgencyRank - b.urgencyRank || (a.dueMs || 0) - (b.dueMs || 0));
  }, [socialRaw, appRaw, dismissedSession, snoozedMap, newOrderIds, nowMs]);

  const safeIndex = alertQueue.length > 0 ? Math.min(currentIndex, alertQueue.length - 1) : 0;
  const activeAlert = alertQueue[safeIndex] || null;

  // تشغيل النغمة المسرحية عند ظهور إشعار جديد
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

  const handleMarkDeliveredInstantly = async () => {
    if (!activeAlert) return;
    setIsDelivering(true);
    try {
      const col = activeAlert.source === "external" ? "external_orders" : "orders";
      await updateDoc(doc(db, col, activeAlert.id), {
        status: "delivered",
        isDebtSettled: true,
        paidAmount: activeAlert.price,
        deliveredAt: serverTimestamp(),
      });
      if (!muted) theatricalAudio.playSuccessChime();
      toast.success(`تم تسليم وتوثيق طلب ${activeAlert.customerName} بنجاح! 🎉`);
      handleDismiss();
    } catch (e) {
      console.error("Failed to mark delivered:", e);
      toast.error("حدث خطأ أثناء تحديث حالة التسليم");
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

  const stageTheme: Record<
    AlertUrgency,
    {
      border: string;
      glow: string;
      badgeBg: string;
      badgeText: string;
      iconBg: string;
      emoji: string;
      title: string;
    }
  > = {
    overdue: {
      border: "border-rose-500/80",
      glow: "shadow-[0_0_70px_rgba(244,63,94,0.45)]",
      badgeBg: "bg-rose-500/20 border-rose-400/50 text-rose-200",
      badgeText: "🚨 تنبيه مسرحي حرج: طلب متأخر عن موعد التسليم!",
      iconBg: "from-rose-600 via-red-500 to-orange-500 shadow-rose-500/40",
      emoji: "🔥",
      title: "متأخر عن الموعد",
    },
    critical: {
      border: "border-amber-500/80",
      glow: "shadow-[0_0_70px_rgba(245,158,11,0.4)]",
      badgeBg: "bg-amber-500/20 border-amber-400/50 text-amber-200",
      badgeText: "⚡ إشعار مسرحي عاجل: موعد التسليم خلال ساعات!",
      iconBg: "from-amber-500 via-orange-500 to-rose-500 shadow-amber-500/40",
      emoji: "⏰",
      title: "تسليم قريب جداً",
    },
    new_order: {
      border: "border-fuchsia-500/80",
      glow: "shadow-[0_0_70px_rgba(217,70,239,0.4)]",
      badgeBg: "bg-fuchsia-500/20 border-fuchsia-400/50 text-fuchsia-200",
      badgeText: "✨ إشعار مسرحي مباشر: وصل طلب جديد الآن!",
      iconBg: "from-fuchsia-600 via-purple-500 to-pink-500 shadow-fuchsia-500/40",
      emoji: "🎉",
      title: "طلب جديد",
    },
    today: {
      border: "border-emerald-500/75",
      glow: "shadow-[0_0_65px_rgba(16,185,129,0.38)]",
      badgeBg: "bg-emerald-500/20 border-emerald-400/50 text-emerald-200",
      badgeText: "🎭 إشعار مسرحي ذكي: طلب يستحق التسليم اليوم",
      iconBg: "from-emerald-600 via-teal-500 to-emerald-400 shadow-emerald-500/35",
      emoji: "🎂",
      title: "تسليم اليوم",
    },
  };

  const theme = stageTheme[activeAlert.urgency];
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
      <div className={`relative w-full max-w-xl bg-gradient-to-b from-slate-900 via-[#101322] to-[#070913] border-2 ${theme.border} rounded-[2.2rem] ${theme.glow} overflow-hidden p-5 sm:p-7 animate-in zoom-in-95 duration-300 max-h-[92vh] flex flex-col`}>
        {/* إضاءة مسرحية متحركة */}
        <div className="absolute -top-24 -right-24 w-72 h-72 bg-emerald-500/15 rounded-full blur-3xl pointer-events-none animate-pulse" />
        <div className="absolute -bottom-24 -left-24 w-72 h-72 bg-fuchsia-500/15 rounded-full blur-3xl pointer-events-none animate-pulse" />

        {/* شريط التحكم العلوي: التنقل بين التنبيهات + الصوت + الإغلاق */}
        <div className="relative z-20 flex items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-1.5">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 text-white text-[11px] font-black border border-white/15">
              <BellRing className="w-3.5 h-3.5 text-amber-300" />
              <span>{alertQueue.length > 1 ? `طلب ${safeIndex + 1} من ${alertQueue.length}` : "تنبيه مباشر"}</span>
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
              aria-label="التحكم بالصوت"
            >
              {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-emerald-400" />}
            </button>
            <button
              type="button"
              onClick={handleDismiss}
              className="p-2 rounded-xl bg-slate-800/80 hover:bg-rose-500/20 text-slate-300 hover:text-rose-400 border border-slate-700 hover:border-rose-500/40 transition active:scale-95"
              title="إغلاق مؤقت"
              aria-label="إغلاق"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* رأس الإشعار المسرحي */}
        <div className="relative z-10 flex items-center gap-3.5 mb-4 flex-shrink-0">
          <div className="relative shrink-0">
            <div className={`w-16 h-16 rounded-2xl bg-gradient-to-tr ${theme.iconBg} flex items-center justify-center shadow-lg`}>
              <span className="text-3xl animate-bounce">{theme.emoji}</span>
            </div>
            <div className="absolute -bottom-1 -right-1 p-1 bg-amber-500 rounded-lg text-white shadow-md">
              <Sparkles className="w-3.5 h-3.5" />
            </div>
          </div>

          <div className="flex-1 min-w-0">
            <div className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-black border mb-1.5 ${theme.badgeBg}`}>
              <span>{theme.badgeText}</span>
            </div>
            <h2 className="text-lg sm:text-2xl font-black text-white leading-tight truncate">
              {activeAlert.cakeName}
            </h2>
            <p className="text-xs text-slate-300 mt-1 flex items-center gap-1.5 flex-wrap">
              <span>الزبون:</span>
              <strong className="text-emerald-400 font-black">{activeAlert.customerName}</strong>
              <span className="text-gray-500">•</span>
              <span className="bg-slate-800 text-slate-200 px-2 py-0.5 rounded-md font-bold text-[10px]">
                {platformEmoji} {platform}
              </span>
            </p>
          </div>
        </div>

        {/* شريط العد التنازلي الذكي */}
        {activeAlert.dueMs > 0 && (
          <div className={`relative z-10 mb-3 flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl border ${
            activeAlert.urgency === "overdue"
              ? "bg-rose-950/60 border-rose-500/40 text-rose-200"
              : activeAlert.urgency === "critical"
              ? "bg-amber-950/60 border-amber-500/40 text-amber-200"
              : "bg-emerald-950/50 border-emerald-500/30 text-emerald-200"
          }`}>
            <div className="flex items-center gap-2 text-xs font-black">
              {activeAlert.urgency === "overdue" ? <Flame className="w-4 h-4 text-rose-400 shrink-0" /> : <Clock className="w-4 h-4 shrink-0" />}
              <span>{formatArabicCountdown(activeAlert.dueMs, nowMs)}</span>
            </div>
            <span className="text-[11px] font-bold opacity-85">
              {new Date(activeAlert.dueMs).toLocaleTimeString("ar-IQ", { hour: "2-digit", minute: "2-digit" })}
            </span>
          </div>
        )}

        {/* تفاصيل الطلب */}
        <div className="relative z-10 overflow-y-auto flex-1 mb-4 space-y-2.5">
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
        </div>

        {/* أزرار الإجراء المسرحي الذكي */}
        <div className="relative z-10 flex flex-col sm:flex-row items-center gap-2 flex-shrink-0 pt-2 border-t border-slate-800">
          <button
            type="button"
            onClick={handleMarkDeliveredInstantly}
            disabled={isDelivering}
            className="w-full sm:flex-1 py-3 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white font-black text-xs sm:text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/30 active:scale-95 transition"
          >
            <CheckCircle2 className="w-5 h-5" />
            <span>{isDelivering ? "جاري التوثيق..." : "تم التسليم فوراً ✅"}</span>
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
        </div>
      </div>
    </div>
  );
}
