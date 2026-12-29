"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlarmClock, BellRing, CheckCircle2, Clock, Sparkles, Volume2, VolumeX, X } from "lucide-react";
import { toast } from "sonner";
import type { FamilyMemberNeed } from "@/app/admin/home-finance/familyTypes";

interface TheatricalDutyAlertProps {
  familyNeeds: FamilyMemberNeed[];
  familyAvatars?: Record<string, string>;
  onCompleteDuty: (duty: FamilyMemberNeed) => void;
}

const DUTY_SNOOZE_KEY = "cake_duty_theatrical_snoozed_v1";
const DUTY_MUTE_KEY = "cake_duty_theatrical_muted_v1";

function playDutyChime() {
  try {
    if (typeof window === "undefined") return;
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.1);
      gain.gain.setValueAtTime(0, now + idx * 0.1);
      gain.gain.linearRampToValueAtTime(0.16, now + idx * 0.1 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.1 + 0.75);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.1);
      osc.stop(now + idx * 0.1 + 0.8);
    });
  } catch {}
}

function parseDutyDueMs(d: FamilyMemberNeed): number {
  if (!d.dueDate) return 0;
  const timePart = d.dueTime && /^\d{1,2}:\d{2}/.test(d.dueTime) ? d.dueTime : "09:00";
  const dt = new Date(`${d.dueDate}T${timePart}:00`);
  return isNaN(dt.getTime()) ? 0 : dt.getTime();
}

export default function TheatricalDutyAlert({
  familyNeeds,
  familyAvatars = {},
  onCompleteDuty,
}: TheatricalDutyAlertProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set());
  const [snoozedMap, setSnoozedMap] = useState<Record<string, number>>(() => {
    if (typeof window === "undefined") return {};
    try {
      const parsed = JSON.parse(localStorage.getItem(DUTY_SNOOZE_KEY) || "{}") as Record<string, number>;
      const now = Date.now();
      return Object.fromEntries(Object.entries(parsed).filter(([, until]) => until > now));
    } catch {
      return {};
    }
  });
  const [muted, setMuted] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem(DUTY_MUTE_KEY) === "1";
  });
  const lastChimedIdRef = useRef<string>("");

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  const dueDuties = useMemo(() => {
    return familyNeeds
      .filter((d) => {
        if (d.type !== "duty" || d.status !== "pending") return false;
        if (dismissedIds.has(d.id)) return false;
        if (snoozedMap[d.id] && snoozedMap[d.id] > nowMs) return false;
        const dueMs = parseDutyDueMs(d);
        if (!dueMs) return false;
        return dueMs <= nowMs + 60 * 1000; // يظهر عند حلول وقت الواجب
      })
      .sort((a, b) => parseDutyDueMs(a) - parseDutyDueMs(b));
  }, [familyNeeds, dismissedIds, snoozedMap, nowMs]);

  const activeDuty = dueDuties[0] || null;

  useEffect(() => {
    if (!activeDuty || muted) return;
    if (lastChimedIdRef.current !== activeDuty.id) {
      lastChimedIdRef.current = activeDuty.id;
      playDutyChime();
    }
  }, [activeDuty, muted]);

  if (!activeDuty) return null;

  const avatar = familyAvatars[activeDuty.member];

  const handleSnooze30 = () => {
    const next = { ...snoozedMap, [activeDuty.id]: Date.now() + 30 * 60 * 1000 };
    setSnoozedMap(next);
    try {
      localStorage.setItem(DUTY_SNOOZE_KEY, JSON.stringify(next));
    } catch {}
    toast.info(`تم تأجيل واجب ${activeDuty.member} لمدة 30 دقيقة ⏰`);
  };

  const handleDismiss = () => {
    setDismissedIds((prev) => new Set(prev).add(activeDuty.id));
  };

  const toggleMute = () => {
    setMuted((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(DUTY_MUTE_KEY, next ? "1" : "0");
      } catch {}
      return next;
    });
  };

  return (
    <div dir="rtl" className="fixed inset-0 z-[9998] flex items-center justify-center p-4 bg-black/75 backdrop-blur-md animate-in fade-in duration-200">
      <div className="relative w-full max-w-md bg-gradient-to-b from-indigo-950 via-[#171130] to-[#0a0817] border-2 border-violet-400/70 rounded-[2.2rem] shadow-[0_0_65px_rgba(139,92,246,0.45)] p-6 text-white overflow-hidden animate-in zoom-in-95 duration-200">
        <div className="absolute -top-20 -right-20 w-56 h-56 bg-violet-500/20 rounded-full blur-3xl pointer-events-none animate-pulse" />
        <div className="absolute -bottom-20 -left-20 w-56 h-56 bg-pink-500/20 rounded-full blur-3xl pointer-events-none animate-pulse" />

        <div className="relative z-10 flex items-center justify-between mb-4">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-violet-500/25 border border-violet-400/40 text-violet-200 text-xs font-black">
            <BellRing className="w-3.5 h-3.5 text-amber-300 animate-bounce" />
            <span>🎭 إشعار مسرحي — حان وقت الواجب!</span>
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleMute}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition"
              title={muted ? "تفعيل الصوت" : "كتم الصوت"}
            >
              {muted ? <VolumeX className="w-4 h-4 text-rose-300" /> : <Volume2 className="w-4 h-4 text-emerald-300" />}
            </button>
            <button
              type="button"
              onClick={handleDismiss}
              className="p-2 rounded-xl bg-white/10 hover:bg-rose-500/30 text-white transition"
              title="إغلاق"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="relative z-10 flex items-center gap-4 mb-4">
          <div className="w-16 h-16 rounded-2xl overflow-hidden bg-gradient-to-br from-violet-500 to-fuchsia-600 flex items-center justify-center border-2 border-white/30 shadow-lg shrink-0">
            {avatar ? (
              <img src={avatar} alt={activeDuty.member} className="w-full h-full object-cover" />
            ) : (
              <span className="text-3xl">🎯</span>
            )}
          </div>
          <div className="min-w-0">
            <div className="text-xs font-black text-violet-300 flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5 text-amber-300" />
              <span>واجب خاص بـ: {activeDuty.member}</span>
            </div>
            <h3 className="text-lg font-black text-white leading-snug mt-0.5">{activeDuty.title}</h3>
            <div className="text-[11px] font-bold text-violet-200/80 flex items-center gap-1.5 mt-1">
              <Clock className="w-3.5 h-3.5 text-amber-300" />
              <span>
                {activeDuty.dueDate}
                {activeDuty.dueTime ? ` — ${activeDuty.dueTime}` : ""}
              </span>
            </div>
          </div>
        </div>

        {activeDuty.notes && (
          <div className="relative z-10 mb-4 p-3 rounded-2xl bg-white/10 border border-white/10 text-xs font-bold text-violet-100 leading-relaxed">
            {activeDuty.notes}
          </div>
        )}

        <div className="relative z-10 flex flex-col sm:flex-row gap-2">
          <button
            type="button"
            onClick={() => {
              onCompleteDuty(activeDuty);
              handleDismiss();
            }}
            className="flex-1 py-3 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-white font-black text-xs sm:text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/25 active:scale-95 transition"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>تم إنجاز الواجب ✅</span>
          </button>
          <button
            type="button"
            onClick={handleSnooze30}
            className="py-3 px-4 rounded-2xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 font-black text-xs flex items-center justify-center gap-1.5 active:scale-95 transition"
          >
            <AlarmClock className="w-4 h-4" />
            <span>تأجيل 30د</span>
          </button>
        </div>
      </div>
    </div>
  );
}
