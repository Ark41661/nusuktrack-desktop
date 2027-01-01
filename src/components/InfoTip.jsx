import React from 'react';
import { Info } from 'lucide-react';

/**
 * Ikon bulat (i) profesional — saat kursor diarahkan (hover/focus),
 * muncul tooltip penjelasan singkat tanpa memenuhi layar.
 */
export default function InfoTip({ text, align = 'center' }) {
  if (!text) return null;
  const alignClass =
    align === 'right'
      ? 'right-0'
      : align === 'left'
      ? 'left-0'
      : 'left-1/2 -translate-x-1/2';

  return (
    <span className="relative inline-flex items-center group align-middle ml-1">
      <button
        type="button"
        tabIndex={0}
        aria-label={text}
        className="w-4 h-4 rounded-full text-slate-400 hover:text-emerald-600 focus:text-emerald-600 inline-flex items-center justify-center transition outline-none"
      >
        <Info className="w-3.5 h-3.5" />
      </button>
      <span
        role="tooltip"
        className={`pointer-events-none opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-150 absolute bottom-full mb-2 ${alignClass} z-50 w-64 px-3 py-2 rounded-lg bg-slate-800 text-white text-[11px] font-normal leading-relaxed shadow-lg text-left whitespace-normal`}
      >
        {text}
      </span>
    </span>
  );
}
