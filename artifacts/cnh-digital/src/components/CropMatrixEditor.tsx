import { useState, useRef, useCallback } from "react";
import { CropCoordinates } from "@/lib/pdfProcessor";
import { ZoomIn, ZoomOut, RotateCcw, Move, Maximize2 } from "lucide-react";

interface CropMatrixEditorProps {
  page1Url: string | null;
  page2Url: string | null;
  coords: CropCoordinates;
  onChange: (coords: CropCoordinates) => void;
  onUploadPdf: (file: File) => void;
}

interface SectionDef {
  label: string;
  color: string;
  border: string;
  dotColor: string;
  xKey: keyof CropCoordinates;
  yKey: keyof CropCoordinates;
  wKey: keyof CropCoordinates;
  hKey: keyof CropCoordinates;
  page: 1 | 2;
}

const SECTIONS: SectionDef[] = [
  { label: "Frente", color: "rgba(255,0,0,0.22)", border: "#ff0000", dotColor: "#ff4444", xKey: "front_x", yKey: "front_y", wKey: "front_w", hKey: "front_h", page: 1 },
  { label: "Verso", color: "rgba(0,200,0,0.22)", border: "#00cc00", dotColor: "#22cc22", xKey: "back_x", yKey: "back_y", wKey: "back_w", hKey: "back_h", page: 1 },
  { label: "Detalhes", color: "rgba(80,80,255,0.22)", border: "#4444ff", dotColor: "#6666ff", xKey: "detail_x", yKey: "detail_y", wKey: "detail_w", hKey: "detail_h", page: 1 },
  { label: "QR Code", color: "rgba(255,165,0,0.15)", border: "#ff8800", dotColor: "#ffaa00", xKey: "qr_x", yKey: "qr_y", wKey: "qr_w", hKey: "qr_h", page: 1 },
];

type Edge = "top" | "bottom" | "left" | "right" | "body";

type DragAction = {
  sectionIndex: number;
  edge: Edge;
  startX: number;
  startY: number;
  startCoords: CropCoordinates;
};

const CropMatrixEditor = ({ page1Url, page2Url, coords, onChange, onUploadPdf }: CropMatrixEditorProps) => {
  const [zoom, setZoom] = useState(1);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [panStart, setPanStart] = useState({ x: 0, y: 0 });
  const [panStartOffset, setPanStartOffset] = useState({ x: 0, y: 0 });
  const [dragAction, setDragAction] = useState<DragAction | null>(null);
  const [selectedSection, setSelectedSection] = useState(0);
  const [tool, setTool] = useState<"select" | "pan">("select");
  const [viewPage, setViewPage] = useState<1 | 2>(1);

  const imageRef1 = useRef<HTMLImageElement>(null);
  const imageRef2 = useRef<HTMLImageElement>(null);

  const zoomIn = () => setZoom(z => Math.min(z + 0.25, 5));
  const zoomOut = () => setZoom(z => Math.max(z - 0.25, 0.5));
  const resetView = () => { setZoom(1); setPanOffset({ x: 0, y: 0 }); };

  const getImageRect = useCallback(() => {
    const ref = viewPage === 1 ? imageRef1 : imageRef2;
    if (!ref.current) return null;
    return ref.current.getBoundingClientRect();
  }, [viewPage]);

  const handlePointerDown = useCallback((e: React.PointerEvent, sectionIndex: number, edge: Edge) => {
    if (tool === "pan") return;
    e.preventDefault();
    e.stopPropagation();
    setDragAction({
      sectionIndex,
      edge,
      startX: e.clientX,
      startY: e.clientY,
      startCoords: { ...coords },
    });
    setSelectedSection(sectionIndex);
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  }, [tool, coords]);

  const handlePointerMove = useCallback((e: React.PointerEvent) => {
    if (!dragAction) return;
    e.preventDefault();
    const rect = getImageRect();
    if (!rect) return;

    const sec = SECTIONS[dragAction.sectionIndex];
    const dxPercent = ((e.clientX - dragAction.startX) / rect.width) * 100;
    const dyPercent = ((e.clientY - dragAction.startY) / rect.height) * 100;

    const sc = dragAction.startCoords;
    const sx = sc[sec.xKey], sy = sc[sec.yKey], sw = sc[sec.wKey], sh = sc[sec.hKey];
    const snap = (v: number) => Math.round(v * 2) / 2;

    let nx = sx, ny = sy, nw = sw, nh = sh;

    switch (dragAction.edge) {
      case "top": {
        const proposed = sy + dyPercent;
        ny = snap(Math.max(0, Math.min(proposed, sy + sh - 1)));
        nh = snap(sh - (ny - sy));
        nh = Math.max(1, nh);
        break;
      }
      case "bottom": {
        nh = snap(Math.max(1, Math.min(sh + dyPercent, 100 - sy)));
        break;
      }
      case "left": {
        const proposed = sx + dxPercent;
        nx = snap(Math.max(0, Math.min(proposed, sx + sw - 1)));
        nw = snap(sw - (nx - sx));
        nw = Math.max(1, nw);
        break;
      }
      case "right": {
        nw = snap(Math.max(1, Math.min(sw + dxPercent, 100 - sx)));
        break;
      }
      case "body": {
        nx = snap(Math.max(0, Math.min(sx + dxPercent, 100 - sw)));
        ny = snap(Math.max(0, Math.min(sy + dyPercent, 100 - sh)));
        break;
      }
    }

    onChange({
      ...coords,
      [sec.xKey]: nx,
      [sec.yKey]: ny,
      [sec.wKey]: nw,
      [sec.hKey]: nh,
    });
  }, [dragAction, getImageRect, coords, onChange]);

  const handlePointerUp = useCallback(() => {
    setDragAction(null);
  }, []);

  // Pan
  const handleContainerPointerDown = useCallback((e: React.PointerEvent) => {
    if (tool !== "pan") return;
    setIsPanning(true);
    setPanStart({ x: e.clientX, y: e.clientY });
    setPanStartOffset({ ...panOffset });
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  }, [tool, panOffset]);

  const handleContainerPointerMove = useCallback((e: React.PointerEvent) => {
    if (!isPanning) return;
    setPanOffset({
      x: panStartOffset.x + (e.clientX - panStart.x),
      y: panStartOffset.y + (e.clientY - panStart.y),
    });
  }, [isPanning, panStart, panStartOffset]);

  const handleContainerPointerUp = useCallback(() => { setIsPanning(false); }, []);

  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    setZoom(z => Math.max(0.5, Math.min(5, z + (e.deltaY > 0 ? -0.15 : 0.15))));
  }, []);

  const updateCoord = (key: keyof CropCoordinates, value: number) => {
    onChange({ ...coords, [key]: Math.max(0, Math.min(100, value)) });
  };

  const selectedSec = SECTIONS[selectedSection];
  const currentPageUrl = viewPage === 1 ? page1Url : page2Url;
  const sectionsForPage = SECTIONS.map((s, i) => ({ ...s, idx: i })).filter(s => s.page === viewPage);

  const renderSliderControl = (label: string, key: keyof CropCoordinates, min: number, max: number) => (
    <div>
      <div className="flex items-center justify-between mb-1">
        <label className="text-[11px] text-muted-foreground font-semibold">{label}</label>
        <span className="text-xs font-mono font-bold text-foreground">{coords[key].toFixed(1)}%</span>
      </div>
      <input type="range" min={min} max={max} step={0.5}
        value={coords[key]}
        onChange={(e) => updateCoord(key, Number(e.target.value))}
        className="w-full accent-primary h-2" />
      <div className="flex items-center gap-2 mt-1">
        <button onClick={() => updateCoord(key, coords[key] - 0.5)}
          className="text-xs bg-muted px-2 py-1 rounded hover:bg-muted/70 font-bold">-0.5</button>
        <input type="number" min={min} max={max} step={0.5}
          value={coords[key]}
          onChange={(e) => updateCoord(key, Number(e.target.value))}
          className="flex-1 bg-muted rounded px-3 py-1.5 text-xs text-center outline-none font-mono font-bold focus:ring-2 focus:ring-primary" />
        <button onClick={() => updateCoord(key, coords[key] + 0.5)}
          className="text-xs bg-muted px-2 py-1 rounded hover:bg-muted/70 font-bold">+0.5</button>
      </div>
    </div>
  );

  const hasSavedCoords = coords.front_x !== 0 || coords.front_y !== 0 || coords.front_w !== 100 || coords.front_h !== 36 ||
    coords.back_x !== 0 || coords.back_y !== 36 || coords.back_w !== 100 || coords.back_h !== 32 ||
    coords.qr_x !== 0 || coords.qr_y !== 0 || coords.qr_w !== 100 || coords.qr_h !== 100;

  return (
    <div className="space-y-4">
      {/* Saved coordinates summary - always visible */}
      {hasSavedCoords && (
        <div className="bg-green-500/10 border border-green-500/30 rounded-xl p-4">
          <div className="flex items-center gap-2 mb-2">
            <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
            <span className="text-sm font-bold text-green-400">✅ Coordenadas salvas e ativas</span>
          </div>
          <p className="text-xs text-muted-foreground mb-3">Estas coordenadas serão aplicadas a todos os PDFs processados.</p>
          <div className="grid grid-cols-4 gap-2">
            {SECTIONS.map((sec) => (
              <div key={sec.label} className="rounded-lg p-2 text-center" style={{ backgroundColor: sec.color, border: `1px solid ${sec.border}` }}>
                <p className="text-[10px] font-bold" style={{ color: sec.border }}>{sec.label}</p>
                <p className="text-[9px] font-mono text-foreground">X:{coords[sec.xKey].toFixed(1)} Y:{coords[sec.yKey].toFixed(1)}</p>
                <p className="text-[9px] font-mono text-foreground">W:{coords[sec.wKey].toFixed(1)} H:{coords[sec.hKey].toFixed(1)}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {!page1Url && (
        <label htmlFor="matrix-pdf-upload-adv"
          className="flex flex-col items-center justify-center gap-3 w-full bg-muted/50 border-2 border-dashed border-border rounded-xl px-4 py-10 cursor-pointer hover:bg-muted/80 hover:border-primary/40 transition-all">
          <Maximize2 size={28} className="text-muted-foreground" />
          <span className="text-sm text-muted-foreground font-semibold">{hasSavedCoords ? "Carregue um PDF para ajustar os recortes" : "Carregue um PDF para configurar os recortes"}</span>
          <span className="text-xs text-muted-foreground/60">Clique ou arraste o arquivo aqui</span>
        </label>
      )}
      <input id="matrix-pdf-upload-adv" type="file" accept=".pdf"
        onChange={(e) => { if (e.target.files?.[0]) onUploadPdf(e.target.files[0]); }}
        className="hidden" />

      {page1Url && (
        <>
          {/* Toolbar */}
          <div className="flex items-center justify-between bg-muted/60 rounded-xl px-3 py-2">
            <div className="flex items-center gap-1">
              <button onClick={() => setTool("select")}
                className={`p-2 rounded-lg transition-colors ${tool === "select" ? "bg-primary text-primary-foreground" : "hover:bg-muted text-muted-foreground"}`}
                title="Selecionar">
                <Maximize2 size={16} />
              </button>
              <button onClick={() => setTool("pan")}
                className={`p-2 rounded-lg transition-colors ${tool === "pan" ? "bg-primary text-primary-foreground" : "hover:bg-muted text-muted-foreground"}`}
                title="Pan">
                <Move size={16} />
              </button>
              <div className="w-px h-6 bg-border mx-1" />
              <button onClick={zoomOut} className="p-2 hover:bg-muted rounded-lg text-muted-foreground"><ZoomOut size={16} /></button>
              <span className="text-xs font-mono font-bold text-foreground min-w-[40px] text-center">{Math.round(zoom * 100)}%</span>
              <button onClick={zoomIn} className="p-2 hover:bg-muted rounded-lg text-muted-foreground"><ZoomIn size={16} /></button>
              <div className="w-px h-6 bg-border mx-1" />
              <button onClick={resetView} className="p-2 hover:bg-muted rounded-lg text-muted-foreground"><RotateCcw size={16} /></button>
            </div>
            <label htmlFor="matrix-pdf-upload-adv" className="text-xs text-primary font-semibold cursor-pointer hover:underline">
              Trocar PDF
            </label>
          </div>

          {/* All 4 sections on single page */}
          <div className="bg-muted/40 rounded-lg px-3 py-1.5 text-xs text-muted-foreground text-center font-semibold">
            Todas as 4 seções estão na mesma página do PDF
          </div>

          {/* Canvas */}
          <div
            className="relative overflow-hidden rounded-xl border-2 border-border bg-[#1a1a2e] select-none"
            style={{ height: 500, cursor: tool === "pan" ? (isPanning ? "grabbing" : "grab") : "crosshair" }}
            onPointerDown={handleContainerPointerDown}
            onPointerMove={(e) => { handleContainerPointerMove(e); handlePointerMove(e); }}
            onPointerUp={() => { handleContainerPointerUp(); handlePointerUp(); }}
            onWheel={handleWheel}
          >
            <div style={{
              transform: `translate(${panOffset.x}px, ${panOffset.y}px) scale(${zoom})`,
              transformOrigin: "top center",
              transition: dragAction || isPanning ? "none" : "transform 0.15s ease",
              position: "relative",
              width: "100%",
            }}>
              {page1Url && (
                <img ref={imageRef1} src={page1Url} alt="PDF"
                  className="w-full h-auto block pointer-events-none"
                  draggable={false} />
              )}

              {/* Crop overlays */}
              {sectionsForPage.map(({ idx, ...sec }) => {
                const x = coords[sec.xKey];
                const y = coords[sec.yKey];
                const w = coords[sec.wKey];
                const h = coords[sec.hKey];
                const isSelected = selectedSection === idx;
                const handleSize = 14;

                return (
                  <div key={sec.label} className="absolute" style={{
                    left: `${x}%`,
                    top: `${y}%`,
                    width: `${w}%`,
                    height: `${h}%`,
                    backgroundColor: isSelected ? sec.color.replace(/[\d.]+\)$/, "0.3)") : sec.color,
                    border: `2px solid ${sec.border}`,
                    zIndex: isSelected ? 10 : 5,
                    transition: dragAction ? "none" : "all 0.15s ease",
                  }}>
                    {/* Label */}
                    <span className="absolute top-1 left-1 text-[10px] font-bold px-1.5 py-0.5 rounded"
                      style={{ backgroundColor: sec.border, color: "#fff", zIndex: 25 }}>
                      {sec.label}
                    </span>

                    {/* Info */}
                    <div className="absolute right-1 top-1 text-[8px] font-mono font-bold px-1 rounded"
                      style={{ backgroundColor: "rgba(0,0,0,0.7)", color: "#fff", zIndex: 25 }}>
                      X:{x.toFixed(1)} Y:{y.toFixed(1)} W:{w.toFixed(1)} H:{h.toFixed(1)}
                    </div>

                    {/* Body drag */}
                    <div className="absolute inset-0" style={{ cursor: "move", zIndex: 15 }}
                      onPointerDown={(e) => handlePointerDown(e, idx, "body")} />

                    {/* Top edge */}
                    <div className="absolute left-0 w-full flex justify-center"
                      style={{ top: -handleSize / 2, height: handleSize, cursor: "ns-resize", zIndex: 20 }}
                      onPointerDown={(e) => handlePointerDown(e, idx, "top")}>
                      <div className="w-10 h-3 rounded-full" style={{ backgroundColor: sec.border, opacity: isSelected ? 1 : 0.6 }} />
                    </div>

                    {/* Bottom edge */}
                    <div className="absolute left-0 w-full flex justify-center"
                      style={{ bottom: -handleSize / 2, height: handleSize, cursor: "ns-resize", zIndex: 20 }}
                      onPointerDown={(e) => handlePointerDown(e, idx, "bottom")}>
                      <div className="w-10 h-3 rounded-full" style={{ backgroundColor: sec.border, opacity: isSelected ? 1 : 0.6 }} />
                    </div>

                    {/* Left edge */}
                    <div className="absolute top-0 h-full flex items-center"
                      style={{ left: -handleSize / 2, width: handleSize, cursor: "ew-resize", zIndex: 20 }}
                      onPointerDown={(e) => handlePointerDown(e, idx, "left")}>
                      <div className="h-10 w-3 rounded-full" style={{ backgroundColor: sec.border, opacity: isSelected ? 1 : 0.6 }} />
                    </div>

                    {/* Right edge */}
                    <div className="absolute top-0 h-full flex items-center"
                      style={{ right: -handleSize / 2, width: handleSize, cursor: "ew-resize", zIndex: 20 }}
                      onPointerDown={(e) => handlePointerDown(e, idx, "right")}>
                      <div className="h-10 w-3 rounded-full" style={{ backgroundColor: sec.border, opacity: isSelected ? 1 : 0.6 }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Section selector tabs */}
          <div className="grid grid-cols-4 gap-1">
            {SECTIONS.map((sec, i) => (
              <button key={sec.label} onClick={() => { setSelectedSection(i); resetView(); }}
                className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-[11px] font-bold transition-all ${
                  selectedSection === i ? "text-white shadow-lg" : "bg-muted/60 text-muted-foreground hover:bg-muted"
                }`}
                style={selectedSection === i ? { backgroundColor: sec.border } : {}}>
                <div className="w-2 h-2 rounded-full" style={{ backgroundColor: sec.dotColor }} />
                {sec.label}
              </button>
            ))}
          </div>

          {/* Precise controls */}
          <div className="bg-muted/40 rounded-xl p-4 space-y-3 border border-border">
            <div className="flex items-center gap-2 mb-1">
              <div className="w-3 h-3 rounded-full" style={{ backgroundColor: selectedSec.border }} />
              <span className="text-sm font-bold text-foreground">{selectedSec.label}</span>
              <span className="text-[10px] text-muted-foreground ml-auto">Pág. {selectedSec.page}</span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {renderSliderControl("X (esquerda)", selectedSec.xKey, 0, 99)}
              {renderSliderControl("Y (topo)", selectedSec.yKey, 0, 99)}
              {renderSliderControl("W (largura)", selectedSec.wKey, 1, 100)}
              {renderSliderControl("H (altura)", selectedSec.hKey, 1, 100)}
            </div>

            {/* Summary */}
            <div className="border-t border-border pt-3 mt-3">
              <p className="text-[10px] text-muted-foreground font-semibold mb-2 uppercase tracking-wider">Resumo</p>
              <div className="grid grid-cols-4 gap-1.5">
                {SECTIONS.map((sec, i) => (
                  <div key={sec.label}
                    className={`rounded-lg p-1.5 text-center cursor-pointer transition-all ${
                      selectedSection === i ? "ring-2 ring-primary" : "opacity-60 hover:opacity-100"
                    }`}
                    style={{ backgroundColor: sec.color }}
                    onClick={() => { setSelectedSection(i); }}>
                    <p className="text-[9px] font-bold" style={{ color: sec.border }}>{sec.label}</p>
                    <p className="text-[8px] font-mono text-foreground">{coords[sec.xKey]},{coords[sec.yKey]}</p>
                    <p className="text-[8px] font-mono text-foreground">{coords[sec.wKey]}x{coords[sec.hKey]}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default CropMatrixEditor;
