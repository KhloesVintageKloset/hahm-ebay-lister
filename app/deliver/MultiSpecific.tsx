"use client";

import { useState } from "react";
import { addValue, MAX_VALUES, removeValue, specificNote, valueList, type SpecificRow } from "@/lib/deliver";

// A specific that takes several values (Theme: Animals and Abstract).
export function MultiSpecific({ row, id, style, onChange }: { row: SpecificRow; id: string; style: React.CSSProperties; onChange: (v: string) => void }) {
  const [text, setText] = useState("");
  const chosen = valueList(row.value);
  const add = (v: string) => { onChange(addValue(row.value, v)); setText(""); };
  return (
    <div>
      <div style={{ fontWeight: 600, margin: "10px 0 4px" }}>{row.name}{specificNote(row.name)} <span style={{ fontWeight: 400, color: "#666" }}>(you can add more than one)</span></div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: chosen.length ? 6 : 0 }}>
        {chosen.map((v) => (
          <span key={v} style={{ background: "#e6f4ef", border: "1px solid #8cc7b3", borderRadius: 99, padding: "4px 10px" }}>
            {v} <button type="button" aria-label={`Remove ${v} from ${row.name}`} onClick={() => onChange(removeValue(row.value, v))} style={{ border: 0, background: "none", cursor: "pointer", fontWeight: 700 }}>×</button>
          </span>
        ))}
      </div>
      {chosen.length < MAX_VALUES && (row.pickOnly ? (
        <select aria-label={`Add to ${row.name}`} style={style} value="" onChange={(e) => add(e.target.value)}>
          <option value="">{chosen.length ? "Add another" : "Blank"}</option>
          {row.values.filter((v) => !chosen.includes(v)).map((v) => <option key={v} value={v}>{v}</option>)}
        </select>
      ) : (
        <div style={{ display: "flex", gap: 6 }}>
          <input aria-label={`Add to ${row.name}`} style={style} list={row.values.length ? id : undefined} value={text} placeholder={chosen.length ? "Add another" : "Blank"}
            onChange={(e) => { if (row.values.includes(e.target.value)) add(e.target.value); else setText(e.target.value); }}
            onBlur={() => { if (text.trim()) add(text); }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(text); } }} />
          {row.values.length > 0 && <datalist id={id}>{row.values.slice(0, 200).map((v) => <option key={v} value={v} />)}</datalist>}
        </div>
      ))}
    </div>
  );
}
