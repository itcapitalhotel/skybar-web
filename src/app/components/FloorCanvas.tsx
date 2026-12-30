'use client';

import React, { useRef, useState, useCallback, useEffect, useLayoutEffect } from 'react';
import { toast } from 'sonner';
import { TableData, TableShape, ZoneLayoutObject, ZoneMeta, clampTableScale, formatTimer } from './floorData';
import { LayoutToolBar, ZoneLayoutLayer, type LayoutTool } from './ZoneLayoutLayer';
import { Move, Save, RotateCcw, Users, Clock, DollarSign, Circle, Square, LayoutGrid, ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Maximize2 } from 'lucide-react';

type ZoneFilter = string; // 'all' | zone id from GET /zones

const MIN_ZOOM = 0.15;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.1;

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));
}

interface FloorCanvasProps {
  tables: TableData[];
  selectedTableId: string | null;
  onSelectTable: (table: TableData) => void;
  onOpenMenu: (table: TableData) => void;
  zoneFilter: ZoneFilter;
  /** Active zones from GET /zones — not a fixed VIP/Bar/Terrace/Cabana list */
  zones?: ZoneMeta[];
  editMode: boolean;
  onUpdatePositions: (positions: Record<string, { x: number; y: number }>) => Promise<void>;
  savedPositions: Record<string, { x: number; y: number }>;
  onChangeShape?: (tableId: string, shape: TableShape) => Promise<void>;
  onChangeScale?: (tableId: string, scale: number) => Promise<void>;
  /** Zone currently drawn on the canvas (so Add Table targets Lounge, not the first zone). */
  onActiveZoneChange?: (zoneId: string) => void;
  onSaveLayout?: (zoneId: string, objects: ZoneLayoutObject[]) => Promise<void>;
}

const STATUS_COLORS: Record<string, { ring: string; bg: string; label: string; text: string; glow: string }> = {
  available: { ring: 'var(--status-available)', bg: 'color-mix(in srgb, var(--status-available) 20%, transparent)', label: 'Free', text: 'var(--status-available)', glow: 'color-mix(in srgb, var(--status-available) 35%, transparent)' },
  occupied:  { ring: 'var(--status-occupied)', bg: 'color-mix(in srgb, var(--status-occupied) 18%, transparent)', label: 'Occupied', text: 'var(--status-occupied)', glow: 'color-mix(in srgb, var(--status-occupied) 30%, transparent)' },
  reserved:  { ring: 'var(--status-reserved)', bg: 'color-mix(in srgb, var(--status-reserved) 20%, transparent)', label: 'Reserved', text: 'var(--status-reserved)', glow: 'color-mix(in srgb, var(--status-reserved) 30%, transparent)' },
  bill:      { ring: 'var(--status-bill)', bg: 'color-mix(in srgb, var(--status-bill) 18%, transparent)', label: 'Bill Ready', text: 'var(--status-bill)', glow: 'color-mix(in srgb, var(--status-bill) 30%, transparent)' },
};

function getTableDimensions(shape: TableShape, scale?: number) {
  const s = clampTableScale(scale);
  if (shape === 'circle')  return { w: Math.round(84 * s),  h: Math.round(84 * s)  };
  if (shape === 'stool')   return { w: Math.round(54 * s),  h: Math.round(54 * s)  };
  if (shape === 'cabana')  return { w: Math.round(170 * s), h: Math.round(100 * s) };
  return { w: Math.round(120 * s), h: Math.round(80 * s) }; // rect
}

// ─── Blueprint grid background ────────────────────────────────────────────────
function BlueprintBg({ zoneColor }: { zoneColor: string }) {
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        backgroundImage: `
          linear-gradient(${zoneColor} 1px, transparent 1px),
          linear-gradient(90deg, ${zoneColor} 1px, transparent 1px),
          linear-gradient(var(--floor-line) 1px, transparent 1px),
          linear-gradient(90deg, var(--floor-line) 1px, transparent 1px),
          linear-gradient(135deg, var(--floor-canvas-2) 0%, var(--floor-canvas) 100%)
        `,
        backgroundSize: '80px 80px, 80px 80px, 20px 20px, 20px 20px, 100% 100%',
        pointerEvents: 'none',
      }}
    />
  );
}

// ─── Blueprint corner marks ───────────────────────────────────────────────────
function BlueprintCorners({ color }: { color: string }) {
  const size = 22;
  const corners = [
    { top: 10, left: 10, borderTopWidth: 2, borderLeftWidth: 2 },
    { top: 10, right: 10, borderTopWidth: 2, borderRightWidth: 2 },
    { bottom: 10, left: 10, borderBottomWidth: 2, borderLeftWidth: 2 },
    { bottom: 10, right: 10, borderBottomWidth: 2, borderRightWidth: 2 },
  ];
  return (
    <>
      {corners.map((pos, i) => (
        <div
          key={`corner-${i}`}
          style={{
            position: 'absolute',
            width: size,
            height: size,
            borderColor: color,
            borderStyle: 'solid',
            borderWidth: 0,
            opacity: 0.5,
            pointerEvents: 'none',
            ...pos,
          }}
        />
      ))}
    </>
  );
}

// ─── Shape Icon for table ─────────────────────────────────────────────────────
function TableShapeIcon({ shape, size = 16, color }: { shape: TableShape; size?: number; color: string }) {
  if (shape === 'circle' || shape === 'stool') {
    return <Circle size={size} style={{ color }} strokeWidth={2} />;
  }
  return <Square size={size} style={{ color }} strokeWidth={2} />;
}

// ─── Shape Picker Popover ─────────────────────────────────────────────────────
function ShapePicker({ tableId, currentShape, onChangeShape, onClose }: {
  tableId: string;
  currentShape: TableShape;
  onChangeShape: (id: string, shape: TableShape) => void | Promise<void>;
  onClose: () => void;
}) {
  const shapes: { value: TableShape; label: string }[] = [
    { value: 'circle',  label: 'Circle' },
    { value: 'rect',    label: 'Square' },
    { value: 'cabana',  label: 'Cabana' },
    { value: 'stool',   label: 'Stool'  },
  ];
  return (
    <div
      style={{
        position: 'absolute',
        top: -10,
        left: '110%',
        zIndex: 200,
        background: 'var(--card)',
        border: '1px solid var(--border)',
        borderRadius: 10,
        padding: '6px 4px',
        display: 'flex',
        flexDirection: 'column',
        gap: 2,
        minWidth: 100,
        boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
      }}
      onClick={e => e.stopPropagation()}
    >
      <span style={{ fontSize: 9, color: 'var(--floor-muted)', fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', padding: '2px 8px 4px' }}>Shape</span>
      {shapes.map(s => (
        <button
          key={s.value}
          onClick={() => { void onChangeShape(tableId, s.value); onClose(); }}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '5px 8px',
            borderRadius: 6,
            background: currentShape === s.value ? 'rgba(6,182,212,0.15)' : 'transparent',
            border: currentShape === s.value ? '1px solid rgba(6,182,212,0.4)' : '1px solid transparent',
            color: currentShape === s.value ? 'var(--primary)' : 'var(--floor-ink)',
            fontSize: 11,
            fontWeight: 600,
            cursor: 'pointer',
            width: '100%',
            textAlign: 'left',
          }}
        >
          <TableShapeIcon shape={s.value} size={12} color={currentShape === s.value ? 'var(--primary)' : 'var(--floor-muted)'} />
          {s.label}
        </button>
      ))}
    </div>
  );
}

// ─── Single Table Node ────────────────────────────────────────────────────────
interface TableNodeProps {
  table: TableData;
  x: number;
  y: number;
  isSelected: boolean;
  isDragging: boolean;
  editMode: boolean;
  showShapePicker: boolean;
  onPointerDown: (e: React.PointerEvent, id: string) => void;
  onClick: (e: React.MouseEvent, table: TableData) => void;
  onToggleShapePicker: (id: string) => void;
  onChangeShape?: (id: string, shape: TableShape) => void;
  onChangeScale?: (id: string, scale: number) => Promise<void>;
  zoom: number;
}

const TableNode = React.memo(function TableNode({
  table, x, y, isSelected, isDragging, editMode,
  showShapePicker, onPointerDown, onClick, onToggleShapePicker, onChangeShape, onChangeScale, zoom,
}: TableNodeProps) {
  const [liveScale, setLiveScale] = React.useState<number | null>(null);
  const resizeCleanup = React.useRef<(() => void) | null>(null);
  React.useEffect(() => () => resizeCleanup.current?.(), []);
  const { w, h } = getTableDimensions(table.shape, liveScale ?? table.scale);
  const colors = STATUS_COLORS[table.status];
  const isCircle = table.shape === 'circle' || table.shape === 'stool';
  const isCabana = table.shape === 'cabana';
  const isStool  = table.shape === 'stool';
  const borderRadius = isCircle ? '50%' : isCabana ? 18 : 10;

  return (
    <div
      onPointerDown={e => onPointerDown(e, table.id)}
      onClick={e => onClick(e, table)}
      style={{
        position: 'absolute',
        left: x,
        top: y,
        width: w,
        height: h,
        borderRadius,
        background: colors.bg,
        border: `2px solid ${isSelected ? '#06b6d4' : colors.ring}`,
        boxShadow: isSelected ? `0 0 0 3px rgba(6,182,212,0.4)` : 'none',
        contain: 'layout style',
        cursor: editMode ? (isDragging ? 'grabbing' : 'grab') : 'pointer',
        transition: isDragging ? 'none' : 'box-shadow 0.2s, border-color 0.2s',
        zIndex: isDragging ? 100 : isSelected ? 10 : 1,
        transform: isDragging ? 'scale(1.05)' : 'scale(1)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: isStool ? 4 : 8,
        userSelect: 'none',
        WebkitUserSelect: 'none',
        // Critical for iPad: prevent page scroll from stealing the drag gesture
        touchAction: editMode ? 'none' : 'manipulation',
      }}
    >
      {/* Shape icon top-left (non-stool) */}
      {!isStool && (
        <div style={{ position: 'absolute', top: 5, left: 6, opacity: 0.4 }}>
          <TableShapeIcon shape={table.shape} size={10} color={colors.ring} />
        </div>
      )}

      {/* Table label */}
      <span style={{ fontSize: isStool ? 9 : 13, fontWeight: 800, color: 'var(--table-label)', letterSpacing: '0.02em', lineHeight: 1 }}>
        {table.label}
      </span>

      {/* Status label */}
      {!isStool && (
        <span style={{ fontSize: 9, fontWeight: 700, color: colors.text, textTransform: 'uppercase', letterSpacing: '0.1em', marginTop: 3 }}>
          {colors.label}
        </span>
      )}

      {/* Guests / timer */}
      {!isStool && table.status !== 'available' && table.status !== 'reserved' && (
        <div style={{ display: 'flex', gap: 6, marginTop: 4, alignItems: 'center' }}>
          <span style={{ fontSize: 9, color: 'var(--table-meta)', display: 'flex', alignItems: 'center', gap: 2 }}>
            <Users size={8} />{table.guests}
          </span>
          {table.seatedMinutes > 0 && (
            <span style={{ fontSize: 9, color: 'var(--table-meta)', display: 'flex', alignItems: 'center', gap: 2 }}>
              <Clock size={8} />{formatTimer(table.seatedMinutes)}
            </span>
          )}
        </div>
      )}

      {!isStool && Number(table.depositAmount) > 0 && (
        <span
          style={{
            fontSize: 8,
            fontWeight: 700,
            color: 'var(--tone-amber)',
            marginTop: 3,
            textAlign: 'center',
            lineHeight: 1.2,
            maxWidth: '100%',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            padding: '0 2px',
          }}
          title={
            table.guestName
              ? `${table.guestName} · Deposit $${Number(table.depositAmount).toFixed(2)}`
              : `Deposit $${Number(table.depositAmount).toFixed(2)}`
          }
        >
          {table.guestName
            ? `${table.guestName} · Deposit $${Number(table.depositAmount).toFixed(2)}`
            : `Deposit $${Number(table.depositAmount).toFixed(2)}`}
        </span>
      )}

      {/* Order total */}
      {!isStool && table.orderTotal > 0 && (
        <span style={{ fontSize: 9, color: 'var(--table-label)', fontWeight: 700, marginTop: 2, display: 'flex', alignItems: 'center', gap: 1 }}>
          <DollarSign size={8} />{table.orderTotal.toFixed(2)}
        </span>
      )}

      {/* Min spend badge */}
      {table.minSpend && !isStool && (
        <span style={{
          position: 'absolute', top: -9, right: -4,
          fontSize: 8, fontWeight: 700, padding: '1px 5px', borderRadius: 8,
          background: 'color-mix(in srgb, var(--tone-amber) 16%, transparent)', border: '1px solid color-mix(in srgb, var(--tone-amber) 40%, transparent)', color: 'var(--tone-amber)', whiteSpace: 'nowrap',
        }}>
          ${table.minSpend} Min
        </span>
      )}

      {/* Edit mode: drag dots + shape picker toggle */}
      {editMode && (
        <>
          {onChangeScale && (
            <button
              type="button"
              aria-label="Resize table"
              title="Drag to make this table bigger or smaller"
              onPointerDown={(e) => {
                e.stopPropagation();
                e.preventDefault();
                resizeCleanup.current?.();
                const startX = e.clientX;
                const startY = e.clientY;
                const origin = clampTableScale(table.scale);
                const pointerId = e.pointerId;
                try { (e.currentTarget as HTMLElement).setPointerCapture(pointerId); } catch { /* ignore */ }
                let latest = origin;
                const onMove = (ev: PointerEvent) => {
                  if (ev.pointerId !== pointerId) return;
                  ev.preventDefault();
                  const scaleFactor = zoom > 0 ? zoom : 1;
                  const dx = (ev.clientX - startX) / scaleFactor;
                  const dy = (ev.clientY - startY) / scaleFactor;
                  latest = clampTableScale(origin + (dx + dy) / 140);
                  setLiveScale(latest);
                };
                const finish = (ev: PointerEvent) => {
                  if (ev.pointerId !== pointerId) return;
                  window.removeEventListener('pointermove', onMove);
                  window.removeEventListener('pointerup', finish);
                  window.removeEventListener('pointercancel', finish);
                  resizeCleanup.current = null;
                  setLiveScale(null);
                  if (latest !== origin) void onChangeScale(table.id, latest);
                };
                resizeCleanup.current = () => {
                  window.removeEventListener('pointermove', onMove);
                  window.removeEventListener('pointerup', finish);
                  window.removeEventListener('pointercancel', finish);
                };
                window.addEventListener('pointermove', onMove, { passive: false });
                window.addEventListener('pointerup', finish);
                window.addEventListener('pointercancel', finish);
              }}
              style={{
                position: 'absolute',
                right: -10,
                bottom: -10,
                width: 22,
                height: 22,
                borderRadius: 6,
                background: '#0f172a',
                border: '2px solid #06b6d4',
                cursor: 'nwse-resize',
                touchAction: 'none',
                zIndex: 6,
              }}
            />
          )}
          {onChangeShape && (
            <button
              onPointerDown={e => e.stopPropagation()}
              onClick={e => { e.stopPropagation(); onToggleShapePicker(table.id); }}
              style={{
                position: 'absolute',
                bottom: isStool ? -18 : -20,
                left: '50%',
                transform: 'translateX(-50%)',
                fontSize: 8,
                fontWeight: 700,
                padding: '2px 6px',
                borderRadius: 6,
                background: 'rgba(6,182,212,0.15)',
                border: '1px solid rgba(6,182,212,0.35)',
                color: '#06b6d4',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                letterSpacing: '0.05em',
                textTransform: 'uppercase',
                touchAction: 'manipulation',
              }}
            >
              Shape
            </button>
          )}
          {showShapePicker && onChangeShape && (
            <ShapePicker
              tableId={table.id}
              currentShape={table.shape}
              onChangeShape={onChangeShape}
              onClose={() => onToggleShapePicker('')}
            />
          )}
        </>
      )}

      {table.status === 'available' && !editMode && (
        <div style={{
          position: 'absolute',
          inset: -4,
          borderRadius: isCircle ? '50%' : isCabana ? 22 : 14,
          border: '1.5px solid rgba(16,185,129,0.35)',
          pointerEvents: 'none',
        }} />
      )}
    </div>
  );
});

// ─── Zone Blueprint Page ──────────────────────────────────────────────────────
interface ZonePageProps {
  zone: ZoneMeta;
  tables: TableData[];
  selectedTableId: string | null;
  editMode: boolean;
  positions: Record<string, { x: number; y: number }>;
  onPositionChange: (
    id: string,
    x: number,
    y: number,
    shift?: { x: number; y: number; ids: string[] },
  ) => void;
  onSelectTable: (table: TableData) => void;
  onOpenMenu: (table: TableData) => void;
  onChangeShape?: (id: string, shape: TableShape) => Promise<void>;
  onChangeScale?: (id: string, scale: number) => Promise<void>;
  hasUnsaved: boolean;
  onSave: () => Promise<void>;
  onReset: () => void;
  saving: boolean;
  zoom: number;
  onZoomChange: (zoom: number) => void;
  fitRef: React.MutableRefObject<(() => void) | null>;
  layoutObjects: ZoneLayoutObject[];
  layoutTool: LayoutTool;
  selectedLayoutId: string | null;
  onSelectLayout: (id: string | null) => void;
  onChangeLayout: (next: ZoneLayoutObject[]) => void;
}

function ZonePage({
  zone, tables, selectedTableId, editMode, positions,
  onPositionChange, onSelectTable, onOpenMenu, onChangeShape, onChangeScale,
  hasUnsaved, onSave, onReset, saving, zoom, onZoomChange, fitRef,
  layoutObjects, layoutTool, selectedLayoutId, onSelectLayout, onChangeLayout,
}: ZonePageProps) {
  const canvasRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollBoostRef = useRef({ x: 0, y: 0 });
  const zoomAnchorRef = useRef<{ x: number; y: number; left: number; top: number; from: number } | null>(null);
  // Extra canvas past the saved size so a left/up drag can scroll into new space.
  const [extra, setExtra] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState<{
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    pointerId: number;
  } | null>(null);
  const [shapePickerFor, setShapePickerFor] = useState<string>('');
  const dragMovedRef = useRef(false);
  const draggingRef = useRef(dragging);
  draggingRef.current = dragging;
  const tablesRef = useRef(tables);
  tablesRef.current = tables;
  const positionsRef = useRef(positions);
  positionsRef.current = positions;
  const editModeRef = useRef(editMode);
  editModeRef.current = editMode;
  const onSelectRef = useRef(onSelectTable);
  onSelectRef.current = onSelectTable;
  const onOpenRef = useRef(onOpenMenu);
  onOpenRef.current = onOpenMenu;

  const contentW = Math.max(zone.canvasWidth, ...tables.map(t => {
    const pos = positions[t.id] ?? { x: t.x, y: t.y };
    return pos.x + getTableDimensions(t.shape, t.scale).w + 200;
  }), ...layoutObjects.map((s) => s.x + s.w + 80), 0) + extra.x;
  const contentH = Math.max(zone.canvasHeight, ...tables.map(t => {
    const pos = positions[t.id] ?? { x: t.x, y: t.y };
    return pos.y + getTableDimensions(t.shape, t.scale).h + 200;
  }), ...layoutObjects.map((s) => s.y + s.h + 80), 0) + extra.y;
  const [viewport, setViewport] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => setViewport({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Cover the whole visible panel, even when the saved layout is smaller.
  const canvasW = Math.max(contentW, viewport.w > 0 ? viewport.w / Math.max(zoom, 0.01) : 0);
  const canvasH = Math.max(contentH, viewport.h > 0 ? viewport.h / Math.max(zoom, 0.01) : 0);

  const handlePointerDown = useCallback((e: React.PointerEvent, tableId: string) => {
    if (!editModeRef.current) return;
    // Ignore non-primary mouse buttons; allow touch/pen
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    dragMovedRef.current = false;
    const table = tablesRef.current.find(t => t.id === tableId);
    if (table) onSelectRef.current(table);
    const pos = positionsRef.current[tableId] ?? { x: 0, y: 0 };
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* older browsers */
    }
    setDragging({
      id: tableId,
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
      pointerId: e.pointerId,
    });
  }, []);

  const handleTableClick = useCallback((e: React.MouseEvent, table: TableData) => {
    e.stopPropagation();
    if (editModeRef.current) {
      if (dragMovedRef.current) {
        dragMovedRef.current = false;
        return;
      }
      onSelectRef.current(table);
      return;
    }
    onSelectRef.current(table);
    if (table.status === 'available') onOpenRef.current(table);
  }, []);

  const toggleShapePicker = useCallback((id: string) => {
    setShapePickerFor(prev => prev === id ? '' : id);
  }, []);

  // Window-level listeners so iPad drag keeps working when finger leaves the table
  useEffect(() => {
    if (!dragging) return;

    const onMove = (e: PointerEvent) => {
      const current = draggingRef.current;
      if (!current || e.pointerId !== current.pointerId) return;
      e.preventDefault();
      dragMovedRef.current = true;
      const scale = zoom > 0 ? zoom : 1;
      const dx = (e.clientX - current.startX) / scale;
      const dy = (e.clientY - current.startY) / scale;
      // Right and down already grow the canvas. Past the top or left edge,
      // shift the whole zone so this table can keep moving and blank space opens.
      const EDGE = 10;
      let shiftX = 0;
      let shiftY = 0;
      let newX = current.origX + dx;
      let newY = current.origY + dy;
      if (newX < EDGE) {
        shiftX = EDGE - newX;
        newX = EDGE;
        current.origX += shiftX;
      }
      if (newY < EDGE) {
        shiftY = EDGE - newY;
        newY = EDGE;
        current.origY += shiftY;
      }
      if (shiftX || shiftY) {
        scrollBoostRef.current.x += shiftX;
        scrollBoostRef.current.y += shiftY;
        setExtra((prev) => ({ x: prev.x + shiftX, y: prev.y + shiftY }));
      }
      onPositionChange(
        current.id,
        newX,
        newY,
        shiftX || shiftY
          ? { x: shiftX, y: shiftY, ids: tablesRef.current.map((t) => t.id) }
          : undefined,
      );
    };

    const onUp = (e: PointerEvent) => {
      const current = draggingRef.current;
      if (!current || e.pointerId !== current.pointerId) return;
      setDragging(null);
    };

    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [dragging, onPositionChange, zoom]);

  // Apply the left/top expansion after the canvas has grown, so the new
  // space stays under the pointer instead of jumping the other tables.
  useLayoutEffect(() => {
    const boost = scrollBoostRef.current;
    if (!boost.x && !boost.y) return;
    let el: HTMLElement | null = scrollRef.current;
    while (el) {
      const canX = el.scrollWidth > el.clientWidth + 1;
      const canY = el.scrollHeight > el.clientHeight + 1;
      if (canX || canY) {
        if (canX) el.scrollLeft += boost.x * zoom;
        if (canY) el.scrollTop += boost.y * zoom;
        break;
      }
      el = el.parentElement;
    }
    boost.x = 0;
    boost.y = 0;
  });

  const fitToView = useCallback(() => {
    const scroller = scrollRef.current;
    if (!scroller || canvasW <= 0 || canvasH <= 0) return;
    const next = clampZoom(Math.min(
      scroller.clientWidth / Math.max(contentW, 1),
      scroller.clientHeight / Math.max(contentH, 1),
      1,
    ));
    zoomAnchorRef.current = null;
    onZoomChange(next);
    scroller.scrollTo({ left: 0, top: 0 });
  }, [canvasW, canvasH, contentW, contentH, onZoomChange]);

  useEffect(() => {
    fitRef.current = fitToView;
    return () => {
      if (fitRef.current === fitToView) fitRef.current = null;
    };
  }, [fitRef, fitToView]);

  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const onZoomRef = useRef(onZoomChange);
  onZoomRef.current = onZoomChange;

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let gestureBase = zoomRef.current;

    const zoomAt = (clientX: number, clientY: number, next: number) => {
      const current = zoomRef.current;
      const clamped = clampZoom(next);
      if (clamped === current) return;
      const rect = el.getBoundingClientRect();
      zoomAnchorRef.current = {
        x: clientX - rect.left + el.scrollLeft,
        y: clientY - rect.top + el.scrollTop,
        left: clientX - rect.left,
        top: clientY - rect.top,
        from: current,
      };
      onZoomRef.current(clamped);
    };

    const onWheel = (e: WheelEvent) => {
      if (draggingRef.current) return;
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const direction = e.deltaY > 0 ? -1 : 1;
      zoomAt(e.clientX, e.clientY, zoomRef.current + direction * ZOOM_STEP);
    };

    const onGestureStart = (e: Event) => {
      e.preventDefault();
      gestureBase = zoomRef.current;
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      const scale = (e as unknown as { scale?: number }).scale;
      if (!scale) return;
      const rect = el.getBoundingClientRect();
      zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, gestureBase * scale);
    };

    let pinchStart = 0;
    let pinchZoom = 1;
    const touchDistance = (touches: TouchList) =>
      Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 2) return;
      pinchStart = touchDistance(e.touches);
      pinchZoom = zoomRef.current;
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 2 || pinchStart <= 0) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
      const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      zoomAt(midX || rect.left + rect.width / 2, midY || rect.top + rect.height / 2, pinchZoom * (touchDistance(e.touches) / pinchStart));
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('gesturestart', onGestureStart, { passive: false });
    el.addEventListener('gesturechange', onGestureChange, { passive: false });
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('gesturestart', onGestureStart);
      el.removeEventListener('gesturechange', onGestureChange);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
    };
  }, []);

  useLayoutEffect(() => {
    const anchor = zoomAnchorRef.current;
    const scroller = scrollRef.current;
    if (!anchor || !scroller || anchor.from <= 0) return;
    const ratio = zoom / anchor.from;
    scroller.scrollLeft = anchor.x * ratio - anchor.left;
    scroller.scrollTop = anchor.y * ratio - anchor.top;
    zoomAnchorRef.current = null;
  }, [zoom]);

  const gridColor = `rgba(${zone.id === 'vip' ? '245,158,11' : zone.id === 'bar' ? '6,182,212' : zone.id === 'terrace' ? '16,185,129' : '168,85,247'},0.05)`;

  return (
    <div className="flex h-full min-h-0 w-full flex-1 flex-col">
      {/* Zone header bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: '8px 16px',
          borderBottom: `1px solid ${zone.color}22`,
          background: zone.accentColor,
          flexShrink: 0,
        }}
      >
        <div style={{ width: 8, height: 8, borderRadius: '50%', background: zone.color, boxShadow: `0 0 8px ${zone.color}` }} />
        <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--floor-ink)', letterSpacing: '0.04em' }}>{zone.label}</span>
        <span className="hidden sm:inline" style={{ fontSize: 11, color: 'var(--floor-muted)', marginLeft: 4 }}>{zone.description}</span>
        <div style={{ flex: 1 }} />
        <span style={{ fontSize: 10, color: 'var(--floor-muted)', fontWeight: 600 }}>
          {tables.length} table{tables.length !== 1 ? 's' : ''}
          {' · '}
          {tables.filter(t => t.status === 'available').length} free
        </span>
        {editMode && hasUnsaved && (
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              onClick={onReset}
              disabled={saving}
              style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '4px 10px', borderRadius: 8, background: 'var(--muted)', border: '1px solid var(--border)', color: 'var(--floor-ink)', fontSize: 11, fontWeight: 600, cursor: saving ? 'not-allowed' : 'pointer', opacity: saving ? 0.6 : 1 }}
            >
              <RotateCcw size={10} /> Reset
            </button>
            <button
              onClick={() => { void onSave(); }}
              disabled={saving}
              style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '4px 10px', borderRadius: 8, background: 'color-mix(in srgb, var(--status-available) 14%, transparent)', border: '1px solid color-mix(in srgb, var(--status-available) 40%, transparent)', color: 'var(--status-available)', fontSize: 11, fontWeight: 700, cursor: saving ? 'not-allowed' : 'pointer', opacity: saving ? 0.6 : 1 }}
            >
              <Save size={10} /> {saving ? 'Saving…' : 'Save Layout'}
            </button>
          </div>
        )}
      </div>

      {/* Blueprint canvas */}
      <div
        className="min-h-0 flex-1 overflow-auto"
        style={{
          position: 'relative',
          // Lock scroll while a table is being dragged (iPad Safari otherwise pans the page)
          overflow: dragging ? 'hidden' : 'auto',
          touchAction: dragging ? 'none' : 'auto',
        }}
      >
        <div
          ref={scrollRef}
          style={{
            width: '100%',
            height: '100%',
            overflow: dragging ? 'hidden' : 'auto',
            position: 'relative',
            touchAction: dragging ? 'none' : 'auto',
          }}
        >
          <div
            style={{
              width: canvasW * zoom,
              height: canvasH * zoom,
              minWidth: '100%',
              minHeight: '100%',
              position: 'relative',
            }}
          >
          <div
            ref={canvasRef}
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: canvasW,
              height: canvasH,
              userSelect: 'none',
              WebkitUserSelect: 'none',
              // Allow panning empty canvas; tables use touch-action:none so drag isn't stolen
              touchAction: dragging ? 'none' : 'auto',
              transform: `scale(${zoom})`,
              transformOrigin: 'top left',
            }}
          >
            <BlueprintBg zoneColor={gridColor} />
            <BlueprintCorners color={zone.color} />
            <ZoneLayoutLayer
              objects={layoutObjects}
              zoneColor={zone.color}
              editMode={editMode}
              tool={layoutTool}
              selectedId={selectedLayoutId}
              onSelect={onSelectLayout}
              onChange={onChangeLayout}
              canvasRef={canvasRef}
              zoom={zoom}
            />

            {/* Zone label watermark */}
            <div style={{
              position: 'absolute',
              bottom: 16,
              right: 20,
              fontSize: 11,
              fontWeight: 700,
              letterSpacing: '0.15em',
              textTransform: 'uppercase',
              color: zone.color,
              opacity: 0.12,
              pointerEvents: 'none',
              userSelect: 'none',
            }}>
              {zone.label}
            </div>

            {/* Edit mode hint */}
            {editMode && (
              <div style={{
                position: 'absolute',
                top: 14,
                left: '50%',
                transform: 'translateX(-50%)',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '4px 12px',
                borderRadius: 20,
                background: 'rgba(245,158,11,0.1)',
                border: '1px solid rgba(245,158,11,0.25)',
                pointerEvents: 'none',
              }}>
                <Move size={10} style={{ color: 'var(--tone-amber)' }} />
                <span style={{ fontSize: 10, color: 'var(--tone-amber)', fontWeight: 600 }}>Draw the room, then drag tables onto it · Save Layout stores this zone</span>
              </div>
            )}

            {/* Tables */}
            {tables.map(table => {
              const pos = positions[table.id] ?? { x: table.x, y: table.y };
              return (
                <TableNode
                  key={table.id}
                  table={table}
                  x={pos.x}
                  y={pos.y}
                  isSelected={selectedTableId === table.id}
                  isDragging={dragging?.id === table.id}
                  editMode={editMode}
                  showShapePicker={shapePickerFor === table.id}
                  onPointerDown={handlePointerDown}
                  onClick={handleTableClick}
                  onToggleShapePicker={toggleShapePicker}
                  onChangeShape={onChangeShape}
                  onChangeScale={onChangeScale}
                  zoom={zoom}
                />
              );
            })}

            {tables.length === 0 && (
              <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%,-50%)', textAlign: 'center', color: '#475569' }}>
                <LayoutGrid size={32} style={{ margin: '0 auto 8px', opacity: 0.3 }} />
                <p style={{ fontSize: 13, fontWeight: 600 }}>No tables in this zone</p>
                <p style={{ fontSize: 11, marginTop: 4 }}>Add tables in Edit Mode</p>
              </div>
            )}
          </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Main FloorCanvas ─────────────────────────────────────────────────────────
export default function FloorCanvas({
  tables,
  selectedTableId,
  onSelectTable,
  onOpenMenu,
  zoneFilter,
  zones,
  editMode,
  onUpdatePositions,
  savedPositions,
  onChangeShape,
  onChangeScale,
  onActiveZoneChange,
  onSaveLayout,
}: FloorCanvasProps) {
  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>(() => {
    const init: Record<string, { x: number; y: number }> = {};
    tables.forEach(t => { init[t.id] = savedPositions[t.id] ?? { x: t.x, y: t.y }; });
    return init;
  });
  const [hasUnsaved, setHasUnsaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [activeZoneIdx, setActiveZoneIdx] = useState(0);
  const [zoom, setZoom] = useState(1);
  const fitRef = useRef<(() => void) | null>(null);
  const [layoutByZone, setLayoutByZone] = useState<Record<string, ZoneLayoutObject[]>>({});
  const [layoutTool, setLayoutTool] = useState<LayoutTool>('select');
  const [selectedLayoutId, setSelectedLayoutId] = useState<string | null>(null);

  useEffect(() => {
    if (!zones) return;
    setLayoutByZone((prev) => {
      if (!hasUnsaved) {
        return Object.fromEntries(zones.map((z) => [z.id, z.layout ?? []]));
      }
      const next = { ...prev };
      let changed = false;
      for (const z of zones) {
        if (next[z.id] == null) {
          next[z.id] = z.layout ?? [];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [zones, hasUnsaved]);

  const handleZoomIn = () => setZoom(z => clampZoom(z + ZOOM_STEP));
  const handleZoomOut = () => setZoom(z => clampZoom(z - ZOOM_STEP));
  const handleZoomReset = () => setZoom(1);
  const handleZoomChange = useCallback((value: number) => setZoom(clampZoom(value)), []);

  useEffect(() => {
    if (typeof window === 'undefined' || window.innerWidth >= 640) return;
    const timer = window.setTimeout(() => fitRef.current?.(), 80);
    return () => window.clearTimeout(timer);
  }, [tables.length, activeZoneIdx, zoneFilter]);

  useEffect(() => {
    setPositions(prev => {
      let changed = false;
      const next = { ...prev };
      tables.forEach(t => {
        if (!next[t.id]) {
          next[t.id] = savedPositions[t.id] ?? { x: t.x, y: t.y };
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [tables, savedPositions]);

  const handlePositionChange = useCallback((
    id: string,
    x: number,
    y: number,
    shift?: { x: number; y: number; ids: string[] },
  ) => {
    setPositions(prev => {
      const next = { ...prev };
      if (shift && (shift.x || shift.y)) {
        for (const tid of shift.ids) {
          const p = next[tid];
          if (!p || tid === id) continue;
          next[tid] = { x: p.x + shift.x, y: p.y + shift.y };
        }
      }
      next[id] = { x, y };
      return next;
    });
    setHasUnsaved(true);
  }, []);

  const handleChangeLayout = useCallback((zoneId: string, next: ZoneLayoutObject[]) => {
    if (next.length > 250) {
      toast.error('A zone can have at most 250 shapes');
      return;
    }
    setLayoutByZone((prev) => ({ ...prev, [zoneId]: next }));
    setHasUnsaved(true);
  }, []);

  // Determine which zones to show. Guard an empty catalog so the page
  // renders while GET /zones is still in flight.
  const zoneList = zones ?? [];
  const zonesToShow = zoneFilter === 'all' ? zoneList : zoneList.filter(z => z.id === zoneFilter);
  const safeZoneIdx = zoneFilter === 'all'
    ? Math.min(activeZoneIdx, Math.max(zoneList.length - 1, 0))
    : 0;
  const currentZone = zonesToShow[safeZoneIdx] ?? zonesToShow[0];

  useEffect(() => {
    if (currentZone?.id) onActiveZoneChange?.(currentZone.id);
  }, [currentZone?.id, onActiveZoneChange]);

  if (!currentZone) return null;

  const layoutObjects = layoutByZone[currentZone.id] ?? currentZone.layout ?? [];

  const handleSave = async () => {
    setSaving(true);
    try {
      await onUpdatePositions(positions);
      if (onSaveLayout) {
        const catalog = zones ?? [];
        const dirty = catalog.filter((zone) => {
          const local = layoutByZone[zone.id] ?? zone.layout ?? [];
          const saved = zone.layout ?? [];
          return zone.id === currentZone.id || JSON.stringify(local) !== JSON.stringify(saved);
        });
        for (const zone of dirty) {
          await onSaveLayout(zone.id, layoutByZone[zone.id] ?? zone.layout ?? []);
        }
      }
      setHasUnsaved(false);
      toast.success('Floor layout saved');
    } catch {
      /* error toast handled in FloorMapClient */
    } finally {
      setSaving(false);
    }
  };
  const handleReset = () => {
    const reset: Record<string, { x: number; y: number }> = {};
    tables.forEach(t => { reset[t.id] = { x: t.x, y: t.y }; });
    setPositions(reset);
    setLayoutByZone(Object.fromEntries((zones ?? []).map((z) => [z.id, z.layout ?? []])));
    setSelectedLayoutId(null);
    setHasUnsaved(false);
  };

  const zoneTables = tables.filter((t) => {
    if (t.zone === currentZone.id) return true;
    // Fallback: match by label when API stores slug/label instead of id
    const key = String(t.zone ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
    const idKey = currentZone.id.toLowerCase().replace(/[^a-z0-9]+/g, '');
    const labelKey = currentZone.label.toLowerCase().replace(/[^a-z0-9]+/g, '');
    return key.length > 0 && (key === idKey || key === labelKey);
  });

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      {/* Zone page tabs (only when "all" is selected) */}
      {zoneFilter === 'all' && (
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: 2,
          padding: '6px 12px',
          background: 'var(--floor-bar)',
          borderBottom: '1px solid var(--border)',
          flexShrink: 0,
          overflowX: 'auto',
        }}>
          <span style={{ fontSize: 10, color: 'var(--floor-muted)', fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', marginRight: 6, whiteSpace: 'nowrap' }}>Floor Plans:</span>
          {zoneList.map((z, idx) => (
            <button
              key={z.id}
              onClick={() => setActiveZoneIdx(idx)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                padding: '4px 12px',
                borderRadius: 8,
                background: activeZoneIdx === idx ? `${z.color}18` : 'transparent',
                border: `1px solid ${activeZoneIdx === idx ? z.color + '55' : 'transparent'}`,
                color: activeZoneIdx === idx ? 'var(--floor-ink)' : 'var(--floor-muted)',
                fontSize: 11,
                fontWeight: 700,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                transition: 'all 0.15s',
              }}
            >
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: z.color, opacity: activeZoneIdx === idx ? 1 : 0.4 }} />
              {z.label}
              <span style={{ fontSize: 9, opacity: 0.6, fontWeight: 600 }}>
                ({tables.filter(t => t.zone === z.id).length})
              </span>
            </button>
          ))}
          {/* Prev/Next arrows */}
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 4 }}>
            <button
              onClick={() => setActiveZoneIdx(i => Math.max(0, i - 1))}
              disabled={activeZoneIdx === 0}
              style={{ padding: '3px 6px', borderRadius: 6, background: 'var(--muted)', border: '1px solid var(--border)', color: activeZoneIdx === 0 ? 'var(--floor-faint)' : 'var(--floor-ink)', cursor: activeZoneIdx === 0 ? 'not-allowed' : 'pointer' }}
            >
              <ChevronLeft size={12} />
            </button>
            <button
              onClick={() => setActiveZoneIdx(i => Math.min(Math.max(zoneList.length - 1, 0), i + 1))}
              disabled={zoneList.length === 0 || activeZoneIdx >= zoneList.length - 1}
              style={{ padding: '3px 6px', borderRadius: 6, background: 'var(--muted)', border: '1px solid var(--border)', color: zoneList.length === 0 || activeZoneIdx >= zoneList.length - 1 ? 'var(--floor-faint)' : 'var(--floor-ink)', cursor: zoneList.length === 0 || activeZoneIdx >= zoneList.length - 1 ? 'not-allowed' : 'pointer' }}
            >
              <ChevronRight size={12} />
            </button>
          </div>
        </div>
      )}

      {/* Zoom Controls Bar */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        padding: '5px 12px',
        background: 'var(--floor-bar)',
        borderBottom: '1px solid var(--border)',
        flexShrink: 0,
      }}>
        <span style={{ fontSize: 10, color: 'var(--floor-muted)', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', marginRight: 2 }}>Zoom</span>
        <button
          onClick={handleZoomOut}
          disabled={zoom <= MIN_ZOOM}
          title="Zoom out"
          style={{
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            width: 32, height: 32, borderRadius: 8,
            background: zoom <= MIN_ZOOM ? 'rgba(100,116,139,0.05)' : 'rgba(100,116,139,0.18)',
            border: '1px solid rgba(100,116,139,0.35)',
            color: zoom <= MIN_ZOOM ? 'var(--floor-faint)' : 'var(--floor-ink)',
            cursor: zoom <= MIN_ZOOM ? 'not-allowed' : 'pointer',
          }}
        >
          <ZoomOut size={16} />
        </button>
        <input
          type="range"
          min={MIN_ZOOM}
          max={MAX_ZOOM}
          step={0.05}
          value={zoom}
          aria-label="Floor zoom"
          onChange={(e) => setZoom(clampZoom(parseFloat(e.target.value)))}
          className="hidden sm:block"
          style={{ width: 140, accentColor: '#06b6d4', cursor: 'pointer' }}
        />
        <button
          onClick={handleZoomIn}
          disabled={zoom >= MAX_ZOOM}
          title="Zoom in"
          style={{
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            width: 32, height: 32, borderRadius: 8,
            background: zoom >= MAX_ZOOM ? 'rgba(100,116,139,0.05)' : 'rgba(100,116,139,0.18)',
            border: '1px solid rgba(100,116,139,0.35)',
            color: zoom >= MAX_ZOOM ? 'var(--floor-faint)' : 'var(--floor-ink)',
            cursor: zoom >= MAX_ZOOM ? 'not-allowed' : 'pointer',
          }}
        >
          <ZoomIn size={16} />
        </button>
        <button
          onClick={handleZoomReset}
          title="Reset to 100%"
          style={{
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: '2px 8px', height: 32, borderRadius: 8,
            background: zoom === 1 ? 'rgba(6,182,212,0.16)' : 'rgba(100,116,139,0.18)',
            border: `1px solid ${zoom === 1 ? 'rgba(6,182,212,0.45)' : 'rgba(100,116,139,0.35)'}`,
            color: zoom === 1 ? 'var(--primary)' : 'var(--floor-ink)',
            cursor: 'pointer',
            fontSize: 12,
            fontWeight: 700,
            minWidth: 52,
          }}
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          onClick={() => fitRef.current?.()}
          title="Fit every table on screen"
          style={{
            display: 'flex', alignItems: 'center', gap: 4,
            height: 32, padding: '0 10px', borderRadius: 8,
            background: 'rgba(6,182,212,0.12)',
            border: '1px solid rgba(6,182,212,0.35)',
            color: 'var(--primary)',
            cursor: 'pointer',
            fontSize: 11,
            fontWeight: 700,
          }}
        >
          <Maximize2 size={13} />
          Fit
        </button>
        <span className="hidden md:inline" style={{ fontSize: 10, color: 'var(--floor-muted)', marginLeft: 4 }}>Ctrl + scroll to zoom</span>
        {editMode ? (
          <div style={{ marginLeft: 10 }}>
            <LayoutToolBar
              tool={layoutTool}
              onTool={setLayoutTool}
              selectedId={selectedLayoutId}
              onDelete={() => {
                if (!selectedLayoutId || !currentZone) return;
                handleChangeLayout(
                  currentZone.id,
                  (layoutByZone[currentZone.id] ?? currentZone.layout ?? []).filter((o) => o.id !== selectedLayoutId),
                );
                setSelectedLayoutId(null);
              }}
            />
          </div>
        ) : null}
      </div>

      {/* Zone blueprint page */}
      <div className="flex-1 overflow-hidden flex flex-col">
        <ZonePage
          zone={currentZone}
          tables={zoneTables}
          selectedTableId={selectedTableId}
          editMode={editMode}
          positions={positions}
          onPositionChange={handlePositionChange}
          onSelectTable={onSelectTable}
          onOpenMenu={onOpenMenu}
          onChangeShape={onChangeShape}
          onChangeScale={onChangeScale}
          hasUnsaved={hasUnsaved}
          onSave={handleSave}
          onReset={handleReset}
          saving={saving}
          zoom={zoom}
          onZoomChange={handleZoomChange}
          fitRef={fitRef}
          layoutObjects={layoutObjects}
          layoutTool={layoutTool}
          selectedLayoutId={selectedLayoutId}
          onSelectLayout={setSelectedLayoutId}
          onChangeLayout={(next) => handleChangeLayout(currentZone.id, next)}
        />
      </div>
    </div>
  );
}
