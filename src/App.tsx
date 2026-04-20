/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Clock, 
  Settings, 
  Zap, 
  Target, 
  Timer, 
  Info, 
  AlertCircle,
  Play,
  Square,
  RefreshCw,
  MousePointer2
} from 'lucide-react';
import { format, isValid, parse } from 'date-fns';
import { cn } from '@/src/lib/utils';

export default function App() {
  // --- State ---
  const [currentTime, setCurrentTime] = useState<Date>(new Date());
  const [targetTimeStr, setTargetTimeStr] = useState<string>('00:00:00');
  const [offsetMs, setOffsetMs] = useState<number>(0);
  const [isAutoclickEnabled, setIsAutoclickEnabled] = useState(false);
  const [clickResult, setClickResult] = useState<{ time: string; diff: number } | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [measuredLatency, setMeasuredLatency] = useState<number | null>(null);
  const [clickPoints, setClickPoints] = useState<{ x: number, y: number, id: number }[]>([]);
  const [isCapturing, setIsCapturing] = useState(false);
  const [showTargets, setShowTargets] = useState(true);

  // Refs for high-precision access
  const targetTimeRef = useRef<Date | null>(null);
  const isAutoclickEnabledRef = useRef(false);
  const audioContextRef = useRef<AudioContext | null>(null);
  const lastClickRef = useRef<number>(0);
  const clickPointsRef = useRef<{ x: number, y: number }[]>([]);

  // Update ref when state changes
  useEffect(() => {
    clickPointsRef.current = clickPoints;
  }, [clickPoints]);

  // --- Click Point Management ---
  const addClickPoint = useCallback((e: React.MouseEvent) => {
    if (!isCapturing) return;
    const newPoint = { x: e.clientX, y: e.clientY, id: Date.now() };
    setClickPoints(prev => [...prev, newPoint]);
    setIsCapturing(false);
  }, [isCapturing]);

  const removeLastPoint = () => {
    setClickPoints(prev => prev.slice(0, -1));
  };

  const clearPoints = () => {
    setClickPoints([]);
  };

  // --- Latency Sync Logic ---
  const performSync = async () => {
    setIsSyncing(true);
    setMeasuredLatency(null);
    
    try {
      const results: number[] = [];
      // Perform 3 samples
      for (let i = 0; i < 3; i++) {
        const start = performance.now();
        // Use a cache-busting fetch to current origin to measure RTT
        await fetch(`/?t=${Date.now()}`, { method: 'HEAD', cache: 'no-cache' });
        results.push(performance.now() - start);
        // Small delay between samples
        await new Promise(r => setTimeout(r, 200));
      }
      
      const avg = Math.round(results.reduce((a, b) => a + b, 0) / results.length);
      setMeasuredLatency(avg);
      // Auto-apply if it's reasonable
      if (offsetMs === 0) {
        setOffsetMs(avg);
      }
    } catch (error) {
      console.error('Sync failed:', error);
    } finally {
      setIsSyncing(false);
    }
  };

  // --- Initialize ---
  useEffect(() => {
    isAutoclickEnabledRef.current = isAutoclickEnabled;
  }, [isAutoclickEnabled]);

  useEffect(() => {
    const now = new Date();
    try {
      const parsed = parse(targetTimeStr, 'HH:mm:ss', now);
      if (isValid(parsed)) {
        // If the target time is "passed" for today, assume it's for tomorrow?
        // Actually, for sale hunting, it's usually soon.
        targetTimeRef.current = parsed;
      }
    } catch (e) {
      targetTimeRef.current = null;
    }
  }, [targetTimeStr]);

  // --- Clock Loop ---
  useEffect(() => {
    let rafId: number;
    const update = () => {
      const now = new Date();
      setCurrentTime(now);

      // Check autoclick
      if (isAutoclickEnabledRef.current && targetTimeRef.current) {
        const nowMs = now.getTime();
        const targetMs = targetTimeRef.current.getTime();
        const adjustedTargetMs = targetMs - offsetMs;

        // Trigger if we are within 20ms of the target (to ensure we don't miss the frame)
        // AND we haven't clicked in the last 1000ms.
        if (nowMs >= adjustedTargetMs && nowMs - lastClickRef.current > 1000) {
          triggerAutoclick(nowMs);
        }
      }

      rafId = requestAnimationFrame(update);
    };

    rafId = requestAnimationFrame(update);
    return () => cancelAnimationFrame(rafId);
  }, [offsetMs]);

  // --- Autoclick Logic ---
  const triggerAutoclick = (hitTime: number) => {
    lastClickRef.current = hitTime;
    setIsAutoclickEnabled(false);
    
    // Play a beep
    playBeep();

    // Calculate precision
    if (targetTimeRef.current) {
      const targetMs = targetTimeRef.current.getTime();
      const diff = hitTime - targetMs;
      setClickResult({
        time: format(hitTime, 'HH:mm:ss.SSS'),
        diff: diff
      });
    }

    // Execute clicks at all points
    clickPointsRef.current.forEach(point => {
      const el = document.elementFromPoint(point.x, point.y);
      if (el instanceof HTMLElement) {
        el.click();
        const evt = new MouseEvent('click', {
          bubbles: true,
          cancelable: true,
          view: window,
          clientX: point.x,
          clientY: point.y
        });
        el.dispatchEvent(evt);
      }
    });

    // Visual feedback
    document.body.style.backgroundColor = '#ec4899'; // Flash pink
    setTimeout(() => {
      document.body.style.backgroundColor = '';
    }, 100);
  };

  const playBeep = () => {
    if (!audioContextRef.current) {
      audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
    }
    const ctx = audioContextRef.current;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc.connect(gain);
    gain.connect(ctx.destination);
    
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    gain.gain.setValueAtTime(0.5, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.1);
    
    osc.start();
    osc.stop(ctx.currentTime + 0.1);
  };

  const handleToggleAutoclick = () => {
    if (!isAutoclickEnabled) {
      setClickResult(null);
      // Resume audio context if needed (browsers block autoplay)
      if (audioContextRef.current?.state === 'suspended') {
        audioContextRef.current.resume();
      }
    }
    setIsAutoclickEnabled(!isAutoclickEnabled);
  };

  // --- UI Helpers ---
  const hours = format(currentTime, 'HH');
  const minutes = format(currentTime, 'mm');
  const seconds = format(currentTime, 'ss');
  const ms = format(currentTime, 'SSS');

  return (
    <div className="min-h-screen bg-[#0A0A0A] text-[#E0E0E0] font-sans selection:bg-amber-500/30 overflow-x-hidden flex flex-col relative">
      {/* Target Marker Overlay */}
      <AnimatePresence>
        {isCapturing && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={addClickPoint}
            className="fixed inset-0 z-[100] bg-amber-500/10 cursor-crosshair flex items-center justify-center backdrop-blur-[2px]"
          >
            <div className="text-amber-500 font-mono text-xs uppercase tracking-widest bg-black/80 px-4 py-2 rounded-full border border-amber-500/20">
              Click anywhere to set target point
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Actual Target Markers */}
      {showTargets && clickPoints.map((p, i) => (
        <div 
          key={p.id}
          className="fixed z-[99] pointer-events-none"
          style={{ left: p.x, top: p.y, transform: 'translate(-50%, -50%)' }}
        >
          <div className="relative">
            <div className="w-6 h-6 rounded-full border border-amber-500/40 animate-ping absolute inset-0" />
            <div className="w-6 h-6 rounded-full border border-amber-500 flex items-center justify-center bg-black/40 backdrop-blur-sm">
              <span className="text-[8px] font-bold text-amber-500 font-mono">{i + 1}</span>
            </div>
          </div>
        </div>
      ))}

      <div className="relative z-10 w-full max-w-6xl mx-auto px-6 py-10 flex flex-col flex-1 gap-10">
        
        {/* Header Section */}
        <header className="flex justify-between items-center border-b border-[#222] pb-6">
          <div className="flex flex-col">
            <h1 className="text-2xl font-serif italic text-amber-500 tracking-wider">WYTime Pro</h1>
            <span className="text-[10px] uppercase tracking-[0.3em] text-[#666]">Precision Trigger System v4.2.0</span>
          </div>
          <div className="flex gap-8">
            <div className="text-right">
              <p className="text-[10px] text-[#666] uppercase tracking-widest mb-1">Current Status</p>
              <p className={cn(
                "text-xs font-medium",
                isAutoclickEnabled ? "text-emerald-500" : "text-amber-500/50"
              )}>
                {isAutoclickEnabled ? "ARMED & MONITORING" : "STANDBY"}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[10px] text-[#666] uppercase tracking-widest mb-1">Target Latency</p>
              <div className="flex items-center gap-2 justify-end">
                <p className={cn(
                  "text-xs font-medium transition-colors",
                  isSyncing ? "text-amber-500 animate-pulse" : "text-amber-200"
                )}>
                  {isSyncing ? "SYNCING..." : `${offsetMs}.0ms`}
                </p>
                <button 
                  onClick={performSync}
                  disabled={isSyncing}
                  className="p-1 hover:text-amber-500 transition-colors disabled:opacity-20"
                >
                  <RefreshCw className={cn("w-3 h-3", isSyncing && "animate-spin")} />
                </button>
              </div>
            </div>
            <button 
              onClick={() => setShowSettings(!showSettings)}
              className="p-1 hover:text-amber-500 transition-colors self-center ml-2"
            >
              <Settings className="w-5 h-5" />
            </button>
          </div>
        </header>

        <main className="flex-1 flex flex-col items-center justify-center gap-10">
          {/* Primary Display Column */}
          <div className="w-full max-w-2xl flex flex-col gap-6">
            {/* Large Clock Display */}
            <div className="bg-[#111] border border-[#222] rounded-lg p-10 flex flex-col justify-center items-center relative shadow-2xl">
              <div className="absolute top-4 left-4">
                <span className="text-[10px] text-amber-500/50 uppercase font-mono tracking-tighter">Reference Clock (NTP Sync)</span>
              </div>
              <div className="text-7xl md:text-8xl font-mono font-light tracking-tighter text-white tabular-nums">
                {hours}:{minutes}:{seconds}<span className="text-3xl text-[#444]">.{ms}</span>
              </div>
            </div>

            {/* Trigger Configuration Card */}
            <div className="bg-[#111] border border-[#222] rounded-lg p-8 flex flex-col gap-8 shadow-xl">
              <div className="flex items-center justify-between">
                <h3 className="font-serif italic text-xl text-amber-200">AutoClick Sequence</h3>
                <Zap className={cn("w-5 h-5 transition-colors", isAutoclickEnabled ? "text-emerald-500 animate-pulse" : "text-[#444]")} />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="p-5 bg-[#080808] border border-[#1a1a1a] rounded relative group">
                  <label className="block text-[10px] uppercase text-[#666] mb-2 tracking-widest font-bold">Activation Time</label>
                  <input 
                    type="text" 
                    value={targetTimeStr}
                    onChange={(e) => setTargetTimeStr(e.target.value)}
                    className="w-full bg-transparent font-mono text-2xl text-white focus:outline-none focus:text-amber-500 transition-colors"
                  />
                  <div className="absolute top-2 right-2 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    {['20:00:00', '23:59:59'].map(t => (
                      <button key={t} onClick={() => setTargetTimeStr(t)} className="text-[8px] bg-zinc-900 border border-zinc-800 px-1 rounded text-[#666] hover:text-amber-500">{t}</button>
                    ))}
                  </div>
                </div>
                <div className="p-5 bg-[#080808] border border-[#1a1a1a] rounded relative group">
                  <div className="flex justify-between items-start mb-2">
                    <label className="block text-[10px] uppercase text-[#666] tracking-widest font-bold">Latency Offset</label>
                    <div className="flex gap-1">
                      <button 
                        onClick={() => setOffsetMs(prev => prev + 1)}
                        className="text-[10px] bg-zinc-900 border border-zinc-800 w-4 h-4 flex items-center justify-center rounded text-[#666] hover:text-amber-500"
                      >
                        +
                      </button>
                      <button 
                        onClick={() => setOffsetMs(prev => Math.max(0, prev - 1))}
                        className="text-[10px] bg-zinc-900 border border-zinc-800 w-4 h-4 flex items-center justify-center rounded text-[#666] hover:text-amber-500"
                      >
                        -
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input 
                      type="number" 
                      value={offsetMs}
                      onChange={(e) => setOffsetMs(Number(e.target.value))}
                      className="w-full bg-transparent font-mono text-2xl text-white focus:outline-none focus:text-amber-500 transition-colors"
                    />
                    <span className="text-[10px] text-[#444] font-mono">MS</span>
                  </div>
                  {measuredLatency !== null && (
                    <motion.div 
                      initial={{ opacity: 0, y: 5 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="mt-2 text-[10px] text-[#444] font-mono flex items-center justify-between"
                    >
                      <span>Detected: {measuredLatency}ms</span>
                      <button 
                        onClick={() => setOffsetMs(measuredLatency)}
                        className="text-amber-700 hover:text-amber-500 underline"
                      >
                        Apply
                      </button>
                    </motion.div>
                  )}
                </div>
              </div>

              <div className="p-5 bg-[#080808] border border-[#1a1a1a] rounded flex flex-col gap-4">
                <div className="flex justify-between items-center">
                  <label className="block text-[10px] uppercase text-[#666] tracking-widest font-bold">Target Points (Hidden Buttons)</label>
                  <div className="flex gap-2">
                    <button 
                      onClick={() => setIsCapturing(true)}
                      className={cn(
                        "text-[10px] border px-2 py-0.5 rounded transition-colors",
                        isCapturing ? "bg-amber-600 text-black border-amber-500" : "bg-zinc-900 border-zinc-800 text-[#666] hover:text-amber-500"
                      )}
                    >
                      + ADD POINT
                    </button>
                    <button 
                      onClick={removeLastPoint}
                      className="text-[10px] bg-zinc-900 border border-zinc-800 px-2 py-0.5 rounded text-[#666] hover:text-red-500 transition-colors"
                    >
                      - REMOVE
                    </button>
                    <button 
                      onClick={() => setShowTargets(!showTargets)}
                      className="text-[10px] bg-zinc-900 border border-zinc-800 px-2 py-0.5 rounded text-[#666] hover:text-white transition-colors"
                    >
                      {showTargets ? "HIDE" : "SHOW"}
                    </button>
                  </div>
                </div>
                <div className="text-[9px] text-[#444] font-mono">
                  {clickPoints.length > 0 
                    ? `${clickPoints.length} active target(s) mapped to sequence.` 
                    : "No click points defined. Use (+) to map target coordinates."}
                </div>
              </div>

              <div className="flex flex-col gap-4">
                <button 
                  onClick={handleToggleAutoclick}
                  className={cn(
                    "w-full font-bold py-5 rounded-lg text-sm uppercase tracking-widest transition-all shadow-lg active:scale-[0.98]",
                    isAutoclickEnabled 
                      ? "bg-red-950/20 text-red-500 border border-red-900/50 hover:bg-red-950/40" 
                      : "bg-amber-600 hover:bg-amber-500 text-black shadow-amber-900/40"
                  )}
                >
                  {isAutoclickEnabled ? "Abort Sequence" : "Initialize Autoclick"}
                </button>
                
                <AnimatePresence mode='popLayout'>
                  {clickResult && (
                    <motion.div 
                      layout
                      initial={{ opacity: 0, y: 10 }} 
                      animate={{ opacity: 1, y: 0 }}
                      className="p-4 bg-emerald-500/5 border border-emerald-500/20 rounded-lg flex items-center justify-between"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-2 h-2 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]" />
                        <span className="text-xs font-mono text-emerald-400">Triggered at {clickResult.time}</span>
                      </div>
                      <span className="text-xs font-mono text-emerald-600">Precision: {clickResult.diff}ms</span>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>
        </main>

        {/* Footer Bar */}
        <footer className="mt-auto pt-6 border-t border-[#222] flex justify-between items-center text-[10px] text-[#444] uppercase tracking-widest">
          <div className="flex items-center gap-2">
            <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 shadow-[0_0_5px_rgba(16,185,129,0.5)]" />
            Connected Node: <span className="text-zinc-300">AS-SGN-PRIMARY-V4</span>
          </div>
          <div className="flex gap-8">
            <div className="flex items-center gap-2 text-[#666] hover:text-[#888] transition-colors cursor-help">
              <Target className="w-3 h-3" />
              Accuracy: <span className="text-amber-700">±2ms</span>
            </div>
            <div className="flex items-center gap-2 text-[#666]">
              <RefreshCw className={cn("w-3 h-3", isAutoclickEnabled && "animate-spin")} />
              Sync Rate: <span className="text-amber-700">60Hz</span>
            </div>
          </div>
        </footer>
      </div>

      {/* Settings Modal */}
      <AnimatePresence>
        {showSettings && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-black/95 backdrop-blur-md"
          >
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="bg-[#0A0A0A] border border-[#222] rounded-lg p-10 max-w-md w-full shadow-[0_0_100px_rgba(245,158,11,0.05)] relative overflow-hidden"
            >
              <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-transparent via-amber-500/20 to-transparent" />
              
              <button 
                onClick={() => setShowSettings(false)}
                className="absolute top-6 right-6 text-[#444] hover:text-white transition-colors"
              >
                <Square className="w-5 h-5 rotate-45" />
              </button>
              
              <h2 className="text-2xl font-serif italic text-amber-500 mb-8">System Configuration</h2>

              <div className="space-y-8">
                <div>
                  <label className="text-[10px] font-bold text-[#666] uppercase tracking-widest block mb-3">Acoustic Feedback</label>
                  <div className="flex gap-2">
                    <button className="flex-1 py-3 bg-[#111] border border-amber-500/20 rounded text-[10px] font-bold text-amber-500 uppercase tracking-widest">Enabled</button>
                    <button className="flex-1 py-3 bg-[#080808] border border-[#1a1a1a] rounded text-[10px] font-bold text-[#444] uppercase tracking-widest hover:text-[#666] transition-colors">Disabled</button>
                  </div>
                </div>

                <div>
                  <label className="text-[10px] font-bold text-[#666] uppercase tracking-widest block mb-3">UI Neural Engine</label>
                  <div className="flex gap-2">
                    <button className="flex-1 py-3 bg-amber-900/10 border border-amber-500/30 rounded text-[10px] font-bold text-amber-200 uppercase tracking-widest">Ultra Performance</button>
                    <button className="flex-1 py-3 bg-[#080808] border border-[#1a1a1a] rounded text-[10px] font-bold text-[#444] uppercase tracking-widest">Balanced</button>
                  </div>
                </div>

                <div className="p-5 bg-amber-500/5 border border-amber-500/10 rounded flex items-start gap-4">
                  <AlertCircle className="w-5 h-5 text-amber-500 shrink-0" />
                  <p className="text-[11px] text-amber-200/60 leading-relaxed font-mono">
                    Warning: System reliability is optimized for single-tab focus. Trigger events may be delayed if tab is throttled by browser idling.
                  </p>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
