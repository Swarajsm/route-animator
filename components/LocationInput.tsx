"use client";

import { useState, useRef } from "react";

interface Props {
  label: string;
  placeholder: string;
  value: string;
  onChange: (val: string) => void;
  onEnter?: () => void;
  dot?: "green" | "orange";
  disabled?: boolean;
}

export default function LocationInput({
  label,
  placeholder,
  value,
  onChange,
  onEnter,
  dot = "green",
  disabled,
}: Props) {
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const dotColor = dot === "green" ? "#1D9E75" : "#D85A30";

  return (
    <div className="flex flex-col gap-1.5">
      <label
        className="text-xs font-mono uppercase tracking-widest"
        style={{ color: "rgba(240,240,232,0.45)", letterSpacing: "0.12em" }}
      >
        {label}
      </label>
      <div
        className="flex items-center gap-3 rounded-xl px-4 py-3 transition-all duration-200"
        style={{
          background: "rgba(240,240,232,0.04)",
          border: focused
            ? `1px solid rgba(240,240,232,0.35)`
            : `1px solid rgba(240,240,232,0.1)`,
          boxShadow: focused ? "0 0 0 3px rgba(240,240,232,0.05)" : "none",
        }}
        onClick={() => inputRef.current?.focus()}
      >
        <div
          className="w-2.5 h-2.5 rounded-full flex-shrink-0"
          style={{ background: dotColor, boxShadow: `0 0 6px ${dotColor}80` }}
        />
        <input
          ref={inputRef}
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(e) => e.key === "Enter" && onEnter?.()}
          placeholder={placeholder}
          disabled={disabled}
          className="flex-1 bg-transparent outline-none text-sm font-medium placeholder:font-normal"
          style={{
            color: "#f0f0e8",
            fontFamily: "var(--font-syne)",
            caretColor: dotColor,
          }}
        />
      </div>
    </div>
  );
}
