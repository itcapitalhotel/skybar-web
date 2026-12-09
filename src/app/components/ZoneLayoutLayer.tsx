'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Circle, Disc, Minus, MousePointer2, Spline, Square, Trash2, Type, Wine } from 'lucide-react';
import type { LayoutKind, ZoneLayoutObject } from './floorData';

export type LayoutTool = 'select' | LayoutKind | 'arc' | 'erase';

const TOOLS: { id: LayoutTool; label: string; icon: React.ReactNode }[] = [
  { id: 'select', label: 'Select', icon: <MousePointer2 size={13} /> },
  { id: 'wall', label: 'Wall', icon: <Minus size={13} /> },
  { id: 'arc', label: 'Curve', icon: <Spline size={13} /> },
  { id: 'room', label: 'Room', icon: <Square size={13} /> },
  { id: 'bar', label: 'Bar', icon: <Wine size={13} /> },
  { id: 'stage', label: 'Stage', icon: <Disc size={13} /> },
  { id: 'dance', label: 'Dance', icon: <Circle size={13} /> },
  { id: 'label', label: 'Label', icon: <Type size={13} /> },
  { id: 'circle', label: 'Circle', icon: <Circle size={13} /> },
  { id: 'erase', label: 'Delete', icon: <Trash2 size={13} /> },
];

const WALL_THICKNESS = 12;

function snap(n: number): number {
  return Math.round(n / 10) * 10;
}

function defaultLabel(kind: LayoutKind): string | undefined {
  if (kind === 'bar') return 'BAR';
  if (kind === 'stage') return 'STAGE';
  if (kind === 'dance') return 'DANCE';
  if (kind === 'label') return 'Label';
  return undefined;
}

function customColor(color: string | undefined): string | null {
  const value = color?.trim() ?? '';
  if (!value) return null;
  if (/^#([0-9a-fA-F]{3,8})$/.test(value)) return value;
  if (/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(\s*,\s*(0|1|0?\.\d+))?\s*\)$/.test(value)) return value;
  return null;
}

function fillFor(kind: LayoutKind, zoneColor: string): string {
  switch (kind) {
    case 'wall': return '#cbd5e1';
    case 'room': return `${zoneColor}22`;
    case 'bar': return 'rgba(120, 53, 15, 0.72)';
    case 'stage': return 'rgba(124, 58, 237, 0.45)';
    case 'dance': return 'rgba(6, 182, 212, 0.28)';
    case 'circle': return 'transparent';
    default: return 'transparent';
  }
}

function strokeFor(kind: LayoutKind, zoneColor: string): string {
  switch (kind) {
    case 'wall': return 'var(--floor-ink)';
    case 'room': return `${zoneColor}99`;
    case 'bar': return 'var(--tone-amber)';
    case 'stage': return 'var(--tone-violet)';
    case 'dance': return 'var(--tone-cyan)';
    case 'circle': return 'var(--floor-ink)';
    default: return 'transparent';
  }
}

function isHollow(kind: LayoutKind): boolean {
  return kind === 'circle';
}

function normalizeRect(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  kind: LayoutKind,
  curved = false,
) {
  let x = Math.min(x0, x1);
  let y = Math.min(y0, y1);
  let w = Math.abs(x1 - x0);
  let h = Math.abs(y1 - y0);
  if (kind === 'wall' && !curved) {
    if (w >= h) {
      h = WALL_THICKNESS;
      y = snap(y0) - WALL_THICKNESS / 2;
    } else {
      w = WALL_THICKNESS;
      x = snap(x0) - WALL_THICKNESS / 2;
    }
  }
  if (kind === 'label') {
    w = Math.max(w, 90);
    h = Math.max(h, 28);
  }
  if (kind === 'circle') {
    const size = Math.max(32, snap(Math.max(w, h)) || 32);
    return { x: snap(x), y: snap(y), w: size, h: size };
  }
  return { x: snap(x), y: snap(y), w: Math.max(16, snap(w) || 16), h: Math.max(16, snap(h) || 16) };
}

function curveForArc(w: number, h: number): number {
  return Math.round((w >= h ? h : w) * 0.7);
}

function wallPaint(shape: ZoneLayoutObject) {
  const curve = shape.curve ?? 0;
  const horizontal = shape.w >= shape.h;
  const x1 = horizontal ? 0 : shape.w / 2;
  const y1 = horizontal ? shape.h / 2 : 0;
  const x2 = horizontal ? shape.w : shape.w / 2;
  const y2 = horizontal ? shape.h / 2 : shape.h;
  const mx = shape.w / 2;
  const my = shape.h / 2;
  const hx = horizontal ? mx : mx + curve;
  const hy = horizontal ? my - curve : my;
  const cx = horizontal ? mx : mx + curve * 2;
  const cy = horizontal ? my - curve * 2 : my;
  const straight = curve === 0;
  const minX = Math.min(x1, x2, straight ? x1 : cx) - WALL_THICKNESS;
  const minY = Math.min(y1, y2, straight ? y1 : cy) - WALL_THICKNESS;
  const maxX = Math.max(x1, x2, straight ? x2 : cx) + WALL_THICKNESS;
  const maxY = Math.max(y1, y2, straight ? y2 : cy) + WALL_THICKNESS;
  return {
    horizontal,
    d: straight
      ? `M ${x1} ${y1} L ${x2} ${y2}`
      : `M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`,
    hx,
    hy,
    minX,
    minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}

export function LayoutToolBar({
  tool,
  onTool,
  selectedId,
  onDelete,
}: {
  tool: LayoutTool;
  onTool: (tool: LayoutTool) => void;
  selectedId: string | null;
  onDelete: () => void;
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
      <span style={{ fontSize: 10, color: 'var(--floor-muted)', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', marginRight: 4 }}>
        Draw
      </span>
      {TOOLS.filter((item) => item.id !== 'erase').map((item) => (
        <button
          key={item.id}
          type="button"
          title={item.label}
          onClick={() => onTool(item.id)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            height: 28,
            padding: '0 8px',
            borderRadius: 8,
            background: tool === item.id ? 'rgba(6,182,212,0.18)' : 'rgba(100,116,139,0.12)',
            border: `1px solid ${tool === item.id ? 'rgba(6,182,212,0.5)' : 'rgba(100,116,139,0.28)'}`,
            color: tool === item.id ? 'var(--primary)' : 'var(--floor-ink)',
            cursor: 'pointer',
            fontSize: 10,
            fontWeight: 700,
          }}
        >
          {item.icon}
          {item.label}
        </button>
      ))}
      <button
        type="button"
        title="Delete selected shape"
        onClick={onDelete}
        disabled={!selectedId}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          height: 28,
          padding: '0 8px',
          borderRadius: 8,
          background: 'rgba(244,63,94,0.12)',
          border: '1px solid rgba(244,63,94,0.35)',
          color: selectedId ? '#fb7185' : '#64748b',
          cursor: selectedId ? 'pointer' : 'not-allowed',
          fontSize: 10,
          fontWeight: 700,
          opacity: selectedId ? 1 : 0.45,
        }}
      >
        <Trash2 size={13} />
        Delete
      </button>
    </div>
  );
}

export function ZoneLayoutLayer({
  objects,
  zoneColor,
  editMode,
  tool,
  selectedId,
  onSelect,
  onChange,
  canvasRef,
  zoom,
}: {
  objects: ZoneLayoutObject[];
  zoneColor: string;
  editMode: boolean;
  tool: LayoutTool;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onChange: (next: ZoneLayoutObject[]) => void;
  canvasRef: React.RefObject<HTMLDivElement | null>;
  zoom: number;
}) {
  const [draft, setDraft] = useState<ZoneLayoutObject | null>(null);
  const [gesture, setGesture] = useState(0);
  const drawingRef = useRef<{ kind: LayoutKind; x: number; y: number; arc?: boolean } | null>(null);
  const movingRef = useRef<{ id: string; ox: number; oy: number; sx: number; sy: number } | null>(null);
  const resizingRef = useRef<{ id: string; ox: number; oy: number; ow: number; oh: number; sx: number; sy: number } | null>(null);
  const curvingRef = useRef<{ id: string; start: number; sx: number; sy: number; horizontal: boolean } | null>(null);
  const objectsRef = useRef(objects);
  objectsRef.current = objects;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  const toCanvas = (clientX: number, clientY: number) => {
    const el = canvasRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    const scale = zoom > 0 ? zoom : 1;
    return {
      x: (clientX - rect.left) / scale,
      y: (clientY - rect.top) / scale,
    };
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!editMode) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        const target = e.target as HTMLElement | null;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
        onChange(objects.filter((o) => o.id !== selectedId));
        onSelect(null);
      }
      if (e.key === 'Escape') {
        onSelect(null);
        drawingRef.current = null;
        setDraft(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editMode, selectedId, objects, onChange, onSelect]);

  const startDraw = (e: React.PointerEvent) => {
    if (!editMode) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const pt = toCanvas(e.clientX, e.clientY);
    if (tool === 'select' || tool === 'erase') {
      onSelect(null);
      return;
    }
    e.stopPropagation();
    const arc = tool === 'arc';
    const kind: LayoutKind = arc ? 'wall' : tool;
    drawingRef.current = { kind, x: pt.x, y: pt.y, arc };
    const seed = normalizeRect(pt.x, pt.y, pt.x + 16, pt.y + 16, kind, arc);
    setDraft({
      id: `shape-${Date.now()}`,
      kind,
      ...seed,
      label: defaultLabel(kind),
      curve: arc ? curveForArc(seed.w, seed.h) : kind === 'wall' ? 0 : undefined,
    });
    setGesture((n) => n + 1);
  };

  useEffect(() => {
    if (!gesture) return;

    const onMove = (e: PointerEvent) => {
      const drawing = drawingRef.current;
      if (drawing) {
        const pt = toCanvas(e.clientX, e.clientY);
        const rect = normalizeRect(drawing.x, drawing.y, pt.x, pt.y, drawing.kind, drawing.arc);
        setDraft((prev) => (prev
          ? {
              ...prev,
              ...rect,
              curve: drawing.arc ? curveForArc(rect.w, rect.h) : prev.curve,
            }
          : prev));
        return;
      }
      const curving = curvingRef.current;
      if (curving) {
        const dx = (e.clientX - curving.sx) / (zoom || 1);
        const dy = (e.clientY - curving.sy) / (zoom || 1);
        const next = Math.round(curving.start + (curving.horizontal ? -dy : dx));
        onChangeRef.current(objectsRef.current.map((o) => (
          o.id === curving.id ? { ...o, curve: next } : o
        )));
        return;
      }
      const moving = movingRef.current;
      if (moving) {
        const dx = (e.clientX - moving.sx) / (zoom || 1);
        const dy = (e.clientY - moving.sy) / (zoom || 1);
        onChangeRef.current(objectsRef.current.map((o) => (
          o.id === moving.id
            ? { ...o, x: snap(moving.ox + dx), y: snap(moving.oy + dy) }
            : o
        )));
        return;
      }
      const resizing = resizingRef.current;
      if (resizing) {
        const dx = (e.clientX - resizing.sx) / (zoom || 1);
        const dy = (e.clientY - resizing.sy) / (zoom || 1);
        onChangeRef.current(objectsRef.current.map((o) => {
          if (o.id !== resizing.id) return o;
          const w = Math.max(16, snap(resizing.ow + dx));
          const h = o.kind === 'circle' ? w : Math.max(16, snap(resizing.oh + dy));
          return { ...o, w, h };
        }));
      }
    };

    const onUp = () => {
      const finished = draftRef.current;
      if (drawingRef.current && finished) {
        onChangeRef.current([...objectsRef.current, finished]);
        onSelectRef.current(finished.id);
      }
      drawingRef.current = null;
      movingRef.current = null;
      resizingRef.current = null;
      curvingRef.current = null;
      setDraft(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [gesture, zoom, canvasRef]);

  const shown = draft ? [...objects, draft] : objects;

  return (
    <>
      {editMode ? (
        <div
          onPointerDown={startDraw}
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 1,
            pointerEvents: tool === 'select' || tool === 'erase' ? 'none' : 'auto',
            cursor: tool === 'select' ? 'default' : 'crosshair',
          }}
        />
      ) : null}
      {shown.map((shape) => {
        const selected = shape.id === selectedId;
        const hollow = isHollow(shape.kind);
        const round = shape.kind === 'circle' || shape.kind === 'dance' ? '50%' : shape.kind === 'label' ? 6 : 4;
        const savedColor = customColor(shape.color);
        const wall = shape.kind === 'wall' ? wallPaint(shape) : null;
        const labelText = shape.kind === 'label' && savedColor
          ? savedColor
          : shape.kind === 'bar' ? '#fde68a' : '#e2e8f0';
        return (
          <div
            key={shape.id}
            onPointerDown={(e) => {
              if (!editMode) return;
              e.stopPropagation();
              e.preventDefault();
              if (tool === 'erase') {
                onChange(objects.filter((o) => o.id !== shape.id));
                onSelect(null);
                return;
              }
              onSelect(shape.id);
              movingRef.current = {
                id: shape.id,
                ox: shape.x,
                oy: shape.y,
                sx: e.clientX,
                sy: e.clientY,
              };
              setGesture((n) => n + 1);
            }}
            onDoubleClick={() => {
              if (!editMode) return;
              const next = window.prompt('Name', shape.label ?? '') ?? null;
              if (next == null) return;
              onChange(objects.map((o) => (o.id === shape.id ? { ...o, label: next.trim() } : o)));
            }}
            style={{
              position: 'absolute',
              left: shape.x,
              top: shape.y,
              width: shape.w,
              height: shape.h,
              borderRadius: shape.kind === 'wall' ? 0 : round,
              background: hollow || shape.kind === 'wall' || shape.kind === 'label'
                ? 'transparent'
                : (savedColor ?? fillFor(shape.kind, zoneColor)),
              border: hollow
                ? `3px solid ${savedColor ?? strokeFor(shape.kind, zoneColor)}`
                : shape.kind === 'wall' || shape.kind === 'label'
                  ? 'none'
                  : `1.5px solid ${selected ? '#fbbf24' : strokeFor(shape.kind, zoneColor)}`,
              boxSizing: 'border-box',
              boxShadow: selected && !shape.kind.includes('wall') ? '0 0 0 2px rgba(251,191,36,0.35)' : 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 0,
              pointerEvents: !editMode || shape.kind === 'wall' ? 'none' : 'auto',
              cursor: editMode ? 'move' : 'default',
              userSelect: 'none',
              overflow: 'visible',
            }}
          >
            {shape.kind === 'wall' && wall ? (
              <svg
                width={wall.width}
                height={wall.height}
                viewBox={`${wall.minX} ${wall.minY} ${wall.width} ${wall.height}`}
                style={{
                  position: 'absolute',
                  left: wall.minX,
                  top: wall.minY,
                  overflow: 'visible',
                  pointerEvents: 'none',
                }}
              >
                <path
                  d={wall.d}
                  fill="none"
                  stroke={selected ? '#fbbf24' : (savedColor ?? '#cbd5e1')}
                  strokeWidth={WALL_THICKNESS}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ pointerEvents: editMode ? 'stroke' : 'none' }}
                />
              </svg>
            ) : null}
            {shape.label && shape.kind !== 'wall' ? (
              <span style={{
                fontSize: shape.kind === 'label' ? 13 : 10,
                fontWeight: 800,
                letterSpacing: '0.12em',
                color: labelText,
                textTransform: shape.kind === 'label' ? 'none' : 'uppercase',
                pointerEvents: 'none',
                textAlign: 'center',
                padding: '0 6px',
              }}>
                {shape.label}
              </span>
            ) : null}
            {editMode && selected && shape.kind === 'wall' ? (
              <div
                title="Drag to curve the wall"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  curvingRef.current = {
                    id: shape.id,
                    start: shape.curve ?? 0,
                    sx: e.clientX,
                    sy: e.clientY,
                    horizontal: wall?.horizontal ?? true,
                  };
                  setGesture((n) => n + 1);
                }}
                style={{
                  position: 'absolute',
                  left: wall ? wall.hx - 7 : '50%',
                  top: wall ? wall.hy - 7 : '50%',
                  width: 14,
                  height: 14,
                  borderRadius: '50%',
                  background: '#38bdf8',
                  border: '2px solid #e0f2fe',
                  cursor: 'grab',
                  zIndex: 4,
                }}
              />
            ) : null}
            {editMode && selected ? (
              <div
                onPointerDown={(e) => {
                  e.stopPropagation();
                  resizingRef.current = {
                    id: shape.id,
                    ox: shape.x,
                    oy: shape.y,
                    ow: shape.w,
                    oh: shape.h,
                    sx: e.clientX,
                    sy: e.clientY,
                  };
                  setGesture((n) => n + 1);
                }}
                style={{
                  position: 'absolute',
                  right: -6,
                  bottom: -6,
                  width: 12,
                  height: 12,
                  borderRadius: 2,
                  background: '#fbbf24',
                  cursor: 'nwse-resize',
                }}
              />
            ) : null}
          </div>
        );
      })}
    </>
  );
}
