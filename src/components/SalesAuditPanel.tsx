"use client";

import React, { useMemo, useState } from "react";
import {
  BarChart3,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Layers,
  Truck,
  Wallet,
} from "lucide-react";

type PeriodKey = "today" | "week" | "month" | "day" | "range" | "all";

interface NormalizedSale {
  id: string;
  title: string;
  customer: string;
  amount: number;
  fullPrice: number;
  profit: number;
  category: string;
  isDelivered: boolean;
  isCancelled: boolean;
  isScheduledDelivery: boolean;
  dateMs: number;
  deliveryMs: number;
}

interface SalesAuditPanelProps {
  mode: "social" | "finances";
  socialOrders?: any[];
  appOrders?: any[];
  storeSales?: any[];
  defaultOpen?: boolean;
  className?: string;
}

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const toMs = (raw: any): number => {
  if (!raw) return 0;
  if (typeof raw === "number") return raw;
  if (raw?.toDate) return raw.toDate().getTime();
  if (typeof raw?.seconds === "number") return raw.seconds * 1000;
  const parsed = new Date(raw).getTime();
  return isNaN(parsed) ? 0 : parsed;
};

const fmt = (n: number) => Math.round(Number(n) || 0).toLocaleString("en-US");

export default function SalesAuditPanel({
  mode,
  socialOrders = [],
  appOrders = [],
  storeSales = [],
  defaultOpen = false,
  className = "",
}: SalesAuditPanelProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [period, setPeriod] = useState<PeriodKey>("today");
  const [pickedDay, setPickedDay] = useState<string>(todayIso);
  const [rangeStart, setRangeStart] = useState<string>(todayIso);
  const [rangeEnd, setRangeEnd] = useState<string>(todayIso);
  const [selectedCategory, setSelectedCategory] = useState<string>("الكل");
  const [showOrdersList, setShowOrdersList] = useState(false);

  // توحيد جميع المبيعات والتوصيلات في هيكل واحد دقيق
  const normalizedSales = useMemo<NormalizedSale[]>(() => {
    const rows: NormalizedSale[] = [];

    // 1. طلبات السوشيال
    socialOrders.forEach((o) => {
      const isCancelled = ["cancelled", "rejected"].includes(o.status);
      const isDelivered = o.status === "delivered" || o.status === "completed";
      const price = Number(o.price) || 0;
      let paid = price;
      if (isDelivered && o.paidAmount !== undefined && !o.isDebtSettled) {
        const p = Number(o.paidAmount);
        if (p < price) paid = p;
      }
      const deliveryMs = toMs(o.deliveryDate);
      const deliveredMs = toMs(o.deliveredAt);
      const createdMs = toMs(o.createdAt);
      const dateMs = isDelivered ? (deliveredMs || deliveryMs || createdMs) : (deliveryMs || createdMs);

      rows.push({
        id: `ext_${o.id}`,
        title: o.cakeName || "طلب سوشيال",
        customer: o.customerName || "زبون",
        amount: isDelivered ? paid : price,
        fullPrice: price,
        profit: Number(o.profit) || (Number(o.cost) > 0 ? Math.max(0, price - Number(o.cost)) : price),
        category: mode === "social" ? (o.platform || "واتساب") : "طلبات السوشيال",
        isDelivered,
        isCancelled,
        isScheduledDelivery: deliveryMs > 0,
        dateMs,
        deliveryMs: deliveryMs || dateMs,
      });
    });

    if (mode === "finances") {
      // 2. طلبات التطبيق
      appOrders.forEach((o) => {
        const isCancelled = ["cancelled", "rejected"].includes(o.status);
        const isDelivered = o.status === "delivered" || o.status === "completed";
        let amt = Number(o.total || o.toPayNow) || 0;
        if (o.isDebt && o.debtAmount > 0 && o.customerOwesUs !== false) {
          amt = Math.max(0, amt - Number(o.debtAmount));
        }

        let cat = "كيك التطبيق";
        if (Array.isArray(o.items)) {
          const hasAcademy = o.items.some((i: any) => i.type === "course" || i.id?.includes("course"));
          const hasSupplies = o.items.some(
            (i: any) => i.type === "supply" || i.isSupply || i.category === "supplies" || i.id?.includes("supply")
          );
          if (hasAcademy) cat = "الأكاديمية";
          else if (hasSupplies) cat = "مواد الكيك (التطبيق)";
        }

        const deliveryMs = toMs(o.deliveryDate);
        const createdMs = toMs(o.createdAt);
        const dateMs = toMs(o.deliveredAt) || deliveryMs || createdMs;

        rows.push({
          id: `app_${o.id}`,
          title: o.items?.[0]?.name || "طلب تطبيق",
          customer: o.customerName || o.userName || "زبون",
          amount: amt,
          fullPrice: Number(o.total || o.toPayNow) || amt,
          profit: Math.round(amt * 0.3),
          category: cat,
          isDelivered,
          isCancelled,
          isScheduledDelivery: deliveryMs > 0 || cat !== "الأكاديمية",
          dateMs,
          deliveryMs: deliveryMs || dateMs,
        });
      });

      // 3. مبيعات المحل المباشرة
      storeSales.forEach((o) => {
        if (["rejected", "cancelled"].includes(o.status)) return;
        if (o.category === "تسديد ديون" || (o.itemName && o.itemName.includes("تسديد دين"))) return;
        const amt = Number(o.price) || 0;
        const dateMs = toMs(o.createdAt) || toMs(o.date);

        rows.push({
          id: `store_${o.id || Math.random()}`,
          title: o.itemName || o.category || "بيع محل",
          customer: o.customerName || "بيع مباشر",
          amount: amt,
          fullPrice: amt,
          profit: Math.round(amt * 0.3),
          category: "مبيعات المحل",
          isDelivered: true,
          isCancelled: false,
          isScheduledDelivery: false,
          dateMs,
          deliveryMs: dateMs,
        });
      });
    }

    return rows.filter((r) => !r.isCancelled);
  }, [socialOrders, appOrders, storeSales, mode]);

  // قائمة الفئات المتاحة
  const categories = useMemo(() => {
    const set = new Set<string>();
    normalizedSales.forEach((r) => set.add(r.category));
    return ["الكل", ...Array.from(set)];
  }, [normalizedSales]);

  // حساب نطاق التاريخ المختار
  const dateBounds = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const endOfToday = startOfToday + 86400000 - 1;

    if (period === "today") return { start: startOfToday, end: endOfToday, label: "اليوم" };
    if (period === "week") return { start: startOfToday - 6 * 86400000, end: endOfToday, label: "آخر 7 أيام" };
    if (period === "month") {
      const startMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
      const endMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999).getTime();
      return { start: startMonth, end: endMonth, label: "هذا الشهر" };
    }
    if (period === "day") {
      const d = new Date(`${pickedDay}T00:00:00`);
      const s = isNaN(d.getTime()) ? startOfToday : d.getTime();
      return { start: s, end: s + 86400000 - 1, label: pickedDay };
    }
    if (period === "range") {
      const sDate = new Date(`${rangeStart}T00:00:00`);
      const eDate = new Date(`${rangeEnd}T23:59:59`);
      const s = isNaN(sDate.getTime()) ? 0 : sDate.getTime();
      const e = isNaN(eDate.getTime()) ? Number.MAX_SAFE_INTEGER : eDate.getTime();
      return { start: Math.min(s, e), end: Math.max(s, e), label: `${rangeStart} ← ${rangeEnd}` };
    }
    return { start: 0, end: Number.MAX_SAFE_INTEGER, label: "كل الفترات" };
  }, [period, pickedDay, rangeStart, rangeEnd]);

  // تصفية السجلات حسب الفترة والفئة
  const stats = useMemo(() => {
    const inPeriod = normalizedSales.filter((r) => {
      if (period === "all") return true;
      const t = r.isDelivered ? r.dateMs : r.deliveryMs;
      return t >= dateBounds.start && t <= dateBounds.end;
    });

    const filtered = selectedCategory === "الكل" ? inPeriod : inPeriod.filter((r) => r.category === selectedCategory);

    const delivered = filtered.filter((r) => r.isDelivered);
    const pendingDelivery = filtered.filter((r) => !r.isDelivered);

    const soldTotal = delivered.reduce((s, r) => s + r.amount, 0);
    const profitTotal = delivered.reduce((s, r) => s + r.profit, 0);
    const pendingTotal = pendingDelivery.reduce((s, r) => s + r.fullPrice, 0);
    const deliveredDeliveryCount = delivered.filter((r) => r.isScheduledDelivery).length;
    const directStoreCount = delivered.filter((r) => !r.isScheduledDelivery).length;

    // تفصيل حسب الفئة (دائماً على inPeriod ليعطي صورة شاملة)
    const byCatMap = new Map<string, { amount: number; deliveredCount: number; pendingCount: number }>();
    inPeriod.forEach((r) => {
      const cur = byCatMap.get(r.category) || { amount: 0, deliveredCount: 0, pendingCount: 0 };
      if (r.isDelivered) {
        cur.amount += r.amount;
        cur.deliveredCount += 1;
      } else {
        cur.pendingCount += 1;
      }
      byCatMap.set(r.category, cur);
    });
    const byCategory = Array.from(byCatMap.entries())
      .map(([cat, v]) => ({ category: cat, ...v }))
      .sort((a, b) => b.amount - a.amount);

    return {
      filtered: filtered.sort((a, b) => b.dateMs - a.dateMs),
      deliveredCount: delivered.length,
      deliveredDeliveryCount,
      directStoreCount,
      pendingCount: pendingDelivery.length,
      soldTotal,
      profitTotal,
      pendingTotal,
      byCategory,
    };
  }, [normalizedSales, dateBounds, period, selectedCategory]);

  return (
    <div dir="rtl" className={`bg-white dark:bg-zinc-900 rounded-3xl border border-gray-200/80 dark:border-zinc-800 shadow-sm overflow-hidden ${className}`}>
      {/* شريط مختصر يظهر دائماً ملخص اليوم/الفترة ويفتح الجرد بضغطة */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-4 py-3.5 flex items-center justify-between gap-2 text-right hover:bg-gray-50/70 dark:hover:bg-zinc-800/40 transition cursor-pointer"
      >
        <div className="flex items-center gap-2.5 flex-wrap min-w-0">
          <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shadow-sm shrink-0">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-black text-gray-900 dark:text-white">جرد المبيعات والتوصيل</span>
              <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                {dateBounds.label}: {fmt(stats.soldTotal)} د.ع
              </span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300">
                🚚 {stats.deliveredCount} مسلّم {stats.pendingCount > 0 ? `• ${stats.pendingCount} قيد التوصيل` : ""}
              </span>
            </div>
            <p className="text-[11px] font-bold text-gray-400 mt-0.5">
              يومي • أسبوعي • شهري • يوم محدد • حسب الفئة
            </p>
          </div>
        </div>
        <span className="text-xs font-black text-emerald-600 dark:text-emerald-400 flex items-center gap-1 shrink-0">
          <span>{open ? "إخفاء" : "جرد"}</span>
          {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </span>
      </button>

      {open && (
        <div className="px-4 pb-4 pt-2 border-t border-gray-100 dark:border-zinc-800 space-y-3.5 animate-in fade-in duration-150">
          {/* 1. اختيار الفترة */}
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { k: "today", l: "اليوم" },
                { k: "week", l: "هذا الأسبوع" },
                { k: "month", l: "هذا الشهر" },
                { k: "day", l: "يوم محدد 📅" },
                { k: "range", l: "من — إلى" },
                { k: "all", l: "الكل" },
              ] as { k: PeriodKey; l: string }[]
            ).map((p) => (
              <button
                key={p.k}
                type="button"
                onClick={() => setPeriod(p.k)}
                className={`px-3 py-1.5 rounded-xl text-xs font-black transition cursor-pointer ${
                  period === p.k
                    ? "bg-emerald-600 text-white shadow-sm"
                    : "bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-zinc-700"
                }`}
              >
                {p.l}
              </button>
            ))}
          </div>

          {period === "day" && (
            <div className="flex items-center gap-2 bg-gray-50 dark:bg-zinc-800/60 p-2.5 rounded-2xl">
              <Calendar className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="text-xs font-bold text-gray-600 dark:text-gray-300">اختر اليوم:</span>
              <input
                type="date"
                value={pickedDay}
                onChange={(e) => setPickedDay(e.target.value)}
                className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-700 rounded-xl px-3 py-1.5 text-xs font-black text-gray-900 dark:text-white outline-none"
              />
            </div>
          )}

          {period === "range" && (
            <div className="grid grid-cols-2 gap-2 bg-gray-50 dark:bg-zinc-800/60 p-2.5 rounded-2xl">
              <label className="text-[11px] font-bold text-gray-500 flex flex-col gap-1">
                <span>من تاريخ:</span>
                <input
                  type="date"
                  value={rangeStart}
                  onChange={(e) => setRangeStart(e.target.value)}
                  className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs font-black text-gray-900 dark:text-white"
                />
              </label>
              <label className="text-[11px] font-bold text-gray-500 flex flex-col gap-1">
                <span>إلى تاريخ:</span>
                <input
                  type="date"
                  value={rangeEnd}
                  onChange={(e) => setRangeEnd(e.target.value)}
                  className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs font-black text-gray-900 dark:text-white"
                />
              </label>
            </div>
          )}

          {/* 2. اختيار الفئة / المنصة */}
          {categories.length > 2 && (
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11px] font-black text-gray-400 flex items-center gap-1 ml-1">
                <Layers className="w-3.5 h-3.5" /> الفئة:
              </span>
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-black transition cursor-pointer ${
                    selectedCategory === cat
                      ? "bg-indigo-600 text-white shadow-xs"
                      : "bg-gray-50 dark:bg-zinc-800 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-zinc-700"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}

          {/* 3. بطاقات الجرد (البيع الفعلي + التوصيل + قيد التوصيل + الربح) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-2xl p-3 bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/40">
              <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                <Wallet className="w-3.5 h-3.5" /> المبيعات (المسلّم)
              </div>
              <div className="text-base sm:text-lg font-black text-emerald-800 dark:text-emerald-200 mt-1 tabular-nums">
                {fmt(stats.soldTotal)} <span className="text-[10px]">د.ع</span>
              </div>
              <div className="text-[10px] font-bold text-emerald-600/80 dark:text-emerald-400 mt-0.5">
                {stats.deliveredCount} عملية بيع
              </div>
            </div>

            <div className="rounded-2xl p-3 bg-sky-50/80 dark:bg-sky-950/30 border border-sky-200/70 dark:border-sky-800/40">
              <div className="text-[11px] font-bold text-sky-700 dark:text-sky-300 flex items-center gap-1">
                <Truck className="w-3.5 h-3.5" /> التوصيلات المسلّمة
              </div>
              <div className="text-base sm:text-lg font-black text-sky-800 dark:text-sky-200 mt-1 tabular-nums">
                {stats.deliveredDeliveryCount} <span className="text-[10px]">توصيل</span>
              </div>
              <div className="text-[10px] font-bold text-sky-600/80 dark:text-sky-400 mt-0.5">
                {stats.directStoreCount > 0 ? `+ ${stats.directStoreCount} بيع مباشر بالمحل` : "توصيل وتسليم للزبائن"}
              </div>
            </div>

            <div className="rounded-2xl p-3 bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/40">
              <div className="text-[11px] font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" /> بانتظار التوصيل
              </div>
              <div className="text-base sm:text-lg font-black text-amber-800 dark:text-amber-200 mt-1 tabular-nums">
                {stats.pendingCount} <span className="text-[10px]">طلب</span>
              </div>
              <div className="text-[10px] font-bold text-amber-700/80 dark:text-amber-400 mt-0.5">
                بقيمة {fmt(stats.pendingTotal)} د.ع
              </div>
            </div>

            <div className="rounded-2xl p-3 bg-violet-50/80 dark:bg-violet-950/30 border border-violet-200/70 dark:border-violet-800/40">
              <div className="text-[11px] font-bold text-violet-700 dark:text-violet-300 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> {mode === "social" ? "الربح التقديري" : "إجمالي اليوم/الفترة"}
              </div>
              <div className="text-base sm:text-lg font-black text-violet-800 dark:text-violet-200 mt-1 tabular-nums">
                {fmt(mode === "social" ? stats.profitTotal : stats.soldTotal + stats.pendingTotal)} <span className="text-[10px]">د.ع</span>
              </div>
              <div className="text-[10px] font-bold text-violet-600/80 dark:text-violet-400 mt-0.5">
                {mode === "social" ? "من الطلبات المسلّمة" : "مسلّم + قيد التوصيل"}
              </div>
            </div>
          </div>

          {/* 4. تفصيل المبيعات حسب الفئة */}
          {stats.byCategory.length > 0 && (
            <div className="bg-gray-50 dark:bg-zinc-800/50 rounded-2xl p-3 space-y-2">
              <div className="text-xs font-black text-gray-700 dark:text-gray-200">تفصيل حسب الفئة ({dateBounds.label}):</div>
              {stats.byCategory.map((row) => {
                const maxAmt = Math.max(1, stats.byCategory[0]?.amount || 1);
                const pct = Math.min(100, Math.round((row.amount / maxAmt) * 100));
                return (
                  <div key={row.category} className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-bold">
                      <span className="text-gray-800 dark:text-gray-200">
                        {row.category}{" "}
                        <span className="text-gray-400">
                          ({row.deliveredCount} مسلّم{row.pendingCount > 0 ? ` • ${row.pendingCount} معلق` : ""})
                        </span>
                      </span>
                      <span className="font-black text-emerald-700 dark:text-emerald-300 tabular-nums">{fmt(row.amount)} د.ع</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-gray-200 dark:bg-zinc-700 overflow-hidden">
                      <div className="h-full rounded-full bg-gradient-to-l from-emerald-500 to-teal-500" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* 5. عرض تفاصيل الطلبات في الفترة المختارة */}
          {stats.filtered.length > 0 && (
            <div>
              <button
                type="button"
                onClick={() => setShowOrdersList((v) => !v)}
                className="text-xs font-black text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                {showOrdersList ? "إخفاء قائمة الطلبات ▴" : `عرض قائمة الطلبات في هذه الفترة (${stats.filtered.length}) ▾`}
              </button>

              {showOrdersList && (
                <div className="mt-2 max-h-60 overflow-y-auto space-y-1.5">
                  {stats.filtered.slice(0, 50).map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-gray-50 dark:bg-zinc-800/70 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-black text-gray-900 dark:text-white truncate">
                          {item.customer} — <span className="font-bold text-gray-500 dark:text-gray-400">{item.title}</span>
                        </div>
                        <div className="text-[10px] font-bold text-gray-400 flex items-center gap-1.5">
                          <span>{item.category}</span>
                          <span>•</span>
                          <span className={item.isDelivered ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}>
                            {item.isDelivered ? "✅ تم التسليم" : "🚚 بانتظار التوصيل"}
                          </span>
                        </div>
                      </div>
                      <span className="font-black text-emerald-700 dark:text-emerald-300 tabular-nums shrink-0">
                        {fmt(item.amount)} د.ع
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
