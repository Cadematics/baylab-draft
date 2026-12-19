import { useRef, useState } from "react";
import ModelViewer3D from "./ModelViewer3D";

const API_BASE = "http://localhost:8000";
const ALL_VIEWS = ["top", "bottom", "front", "back", "left", "right", "iso"];

export default function App() {
  const [jobId, setJobId] = useState(null);
  const [ir, setIr] = useState(null);
  const [loading, setLoading] = useState(false);
  const [addingView, setAddingView] = useState(false);
  const [selectedNewView, setSelectedNewView] = useState("");
  const [showHoleTags, setShowHoleTags] = useState(true);
  const [error, setError] = useState("");
  const [dragState, setDragState] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [panStart, setPanStart] = useState(null);
  // contextMenu: { x, y, kind: 'view'|'ord', name?, rail?, idx? } | null
  const [contextMenu, setContextMenu] = useState(null);
  const [viewMode, setViewMode] = useState("2d"); // "2d" | "3d"
  const [measureMode, setMeasureMode] = useState(false);
  const [measureStart, setMeasureStart] = useState(null);
  const svgRef = useRef(null);
  const fileInputRef = useRef(null);

  const activeViews = ir ? Object.keys(ir.views) : [];
  const availableToAdd = ALL_VIEWS.filter((v) => !activeViews.includes(v));
  const tb = ir?.title_block ?? {
    company: "BAYLABTECH LLC",
    part_name: ir?.file ?? "",
    material: "6061-T6 AL",
    finish: "AS MACHINED",
    revision: "A",
    author: "Baylabtech",
  };

  function getSvgPoint(clientX, clientY) {
    const svg = svgRef.current;
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    return pt.matrixTransform(svg.getScreenCTM().inverse());
  }

  function updateTitleBlock(field, value) {
    setIr((prev) => ({
      ...prev,
      title_block: { ...(prev.title_block || tb), [field]: value },
    }));
  }

  async function uploadStep(file) {
    if (!file) return;
    setError("");
    setLoading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch(`${API_BASE}/api/jobs`, { method: "POST", body: form });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.detail || `Upload failed (${res.status})`);
      }
      const data = await res.json();
      setJobId(data.job_id);
      setIr(data.drawing);
      setSelectedNewView("");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleAddView() {
    const vname = selectedNewView || availableToAdd[0];
    if (!jobId || !vname) return;
    setError("");
    setAddingView(true);
    try {
      const res = await fetch(`${API_BASE}/api/jobs/${jobId}/views/${vname}`, {
        method: "POST",
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.detail || `Could not add view (${res.status})`);
      }
      const data = await res.json();
      setIr((prev) => ({
        ...prev,
        views: { ...prev.views, [vname]: data.view },
        offsets: { ...prev.offsets, [vname]: [140, 140] },
      }));
      setSelectedNewView("");
    } catch (err) {
      setError(err.message);
    } finally {
      setAddingView(false);
    }
  }

  function removeView(vname) {
    setIr((prev) => {
      const nextViews = { ...prev.views };
      const nextOffsets = { ...prev.offsets };
      delete nextViews[vname];
      delete nextOffsets[vname];
      return { ...prev, views: nextViews, offsets: nextOffsets };
    });
  }

  function duplicateView(vname) {
    setIr((prev) => {
      const srcView = prev.views[vname];
      const srcOff = prev.offsets[vname] || [140, 140];
      if (!srcView) return prev;
      let n = 1;
      let newName = `${vname}_copy_${n}`;
      while (prev.views[newName]) {
        n += 1;
        newName = `${vname}_copy_${n}`;
      }
      return {
        ...prev,
        views: {
          ...prev.views,
          [newName]: { ...srcView, name: newName },
        },
        offsets: {
          ...prev.offsets,
          [newName]: [Number((srcOff[0] + 15).toFixed(2)), Number((srcOff[1] - 15).toFixed(2))],
        },
      };
    });
  }

  function setViewScale(vname, scale) {
    setIr((prev) => ({
      ...prev,
      views: {
        ...prev.views,
        [vname]: { ...prev.views[vname], scale },
      },
    }));
    setContextMenu(null);
  }

  function duplicateOrd(rail, idx) {
    setIr((prev) => {
      const list = [...prev.ordinates[rail]];
      const item = list[idx];
      if (!item) return prev;
      list.splice(idx + 1, 0, {
        ...item,
        label_pos: Number((item.label_pos + 8).toFixed(2)),
      });
      return {
        ...prev,
        ordinates: { ...prev.ordinates, [rail]: list },
      };
    });
  }

  function openContextMenu(e, payload) {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({ x: e.clientX, y: e.clientY, ...payload });
  }

  function classifyPolyline(pl) {
    if (!pl || pl.length < 2) return null;
    // Closed or multi-point curve -> check if circle
    if (pl.length >= 6) {
      const xs = pl.map((p) => p[0]);
      const ys = pl.map((p) => p[1]);
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
      const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
      const rs = pl.map(([x, y]) => Math.hypot(x - cx, y - cy));
      const rAvg = rs.reduce((a, b) => a + b, 0) / rs.length;
      const maxDev = Math.max(...rs.map((r) => Math.abs(r - rAvg)));
      if (rAvg > 0.5 && maxDev / rAvg < 0.08) {
        return { kind: "circle", cx, cy, r: rAvg };
      }
    }
    // Otherwise treat as line segment from first to last point
    const [x1, y1] = pl[0];
    const [x2, y2] = pl[pl.length - 1];
    const dx = Math.abs(x2 - x1);
    const dy = Math.abs(y2 - y1);
    if (Math.hypot(dx, dy) < 0.2) return null;
    return {
      kind: dx >= dy ? "horizontal" : "vertical",
      x1, y1, x2, y2,
      value: dx >= dy ? dx : dy,
    };
  }

  function handleEdgeMeasureClick(e, pl, ox, oy, sc) {
    if (!measureMode) return;
    e.stopPropagation();
    const feat = classifyPolyline(pl);
    if (!feat) return;

    let newDim;
    if (feat.kind === "circle") {
      const cx = ox + feat.cx * sc;
      const cy = oy + feat.cy * sc;
      const rSheet = feat.r * sc;
      // Leader exits at 45 degrees
      const ex = cx + rSheet * 0.707;
      const ey = cy + rSheet * 0.707;
      newDim = {
        kind: "radius",
        x1: Number(cx.toFixed(2)),
        y1: Number(cy.toFixed(2)),
        x2: Number((ex + 8).toFixed(2)),
        y2: Number((ey + 8).toFixed(2)),
        value: Number(feat.r.toFixed(2)),
        label: `R${feat.r.toFixed(1)}`,
      };
    } else if (feat.kind === "horizontal") {
      const sx1 = ox + feat.x1 * sc;
      const sx2 = ox + feat.x2 * sc;
      const sy = oy + Math.min(feat.y1, feat.y2) * sc - 10;
      newDim = {
        kind: "horizontal",
        x1: Number(sx1.toFixed(2)),
        y1: Number(sy.toFixed(2)),
        x2: Number(sx2.toFixed(2)),
        y2: Number(sy.toFixed(2)),
        value: Number(feat.value.toFixed(2)),
        label: `${feat.value.toFixed(1)}`,
      };
    } else {
      const sy1 = oy + feat.y1 * sc;
      const sy2 = oy + feat.y2 * sc;
      const sx = ox + Math.max(feat.x1, feat.x2) * sc + 10;
      newDim = {
        kind: "vertical",
        x1: Number(sx.toFixed(2)),
        y1: Number(sy1.toFixed(2)),
        x2: Number(sx.toFixed(2)),
        y2: Number(sy2.toFixed(2)),
        value: Number(feat.value.toFixed(2)),
        label: `${feat.value.toFixed(1)}`,
      };
    }

    setIr((prev) => ({
      ...prev,
      custom_dims: [...(prev.custom_dims || []), newDim],
    }));
  }

  function updateCustomDim(idx, patch) {
    setIr((prev) => {
      const next = [...(prev.custom_dims || [])];
      if (!next[idx]) return prev;
      next[idx] = { ...next[idx], ...patch };
      return { ...prev, custom_dims: next };
    });
  }

  function handlePointMeasureClick(e, xMm, yMm) {
    if (!measureMode) return;
    e.stopPropagation();
    const px = Number(xMm.toFixed(2));
    const py = Number(yMm.toFixed(2));
    if (!measureStart) {
      setMeasureStart({ x: px, y: py });
      return;
    }
    const dist = Math.hypot(px - measureStart.x, py - measureStart.y);
    if (dist < 0.05) return;
    const newDim = {
      kind: "aligned",
      x1: measureStart.x,
      y1: measureStart.y,
      x2: px,
      y2: py,
      value: Number(dist.toFixed(2)),
      label: `${dist.toFixed(1)}`,
    };
    setIr((prev) => ({
      ...prev,
      custom_dims: [...(prev.custom_dims || []), newDim],
    }));
    setMeasureStart(null);
  }

  function removeCustomDim(idx) {
    setIr((prev) => ({
      ...prev,
      custom_dims: (prev.custom_dims || []).filter((_, i) => i !== idx),
    }));
  }

  function handleSvgMeasureClick(e) {
    if (!measureMode || !svgRef.current || !ir) return;
    e.stopPropagation();
    const pt = getSvgPoint(e.clientX, e.clientY);
    const xMm = Number(pt.x.toFixed(2));
    const yMm = Number((sh - pt.y).toFixed(2));
    if (!measureStart) {
      setMeasureStart({ x: xMm, y: yMm });
      return;
    }
    const dist = Math.hypot(xMm - measureStart.x, yMm - measureStart.y);
    const newDim = {
      x1: measureStart.x,
      y1: measureStart.y,
      x2: xMm,
      y2: yMm,
      value: Number(dist.toFixed(2)),
    };
    setIr((prev) => ({
      ...prev,
      custom_dims: [...(prev.custom_dims || []), newDim],
    }));
    setMeasureStart(null);
  }

  function handleMenuAction(action) {
    if (!contextMenu) return;
    if (contextMenu.kind === "view") {
      if (action === "delete") removeView(contextMenu.name);
      if (action === "duplicate") duplicateView(contextMenu.name);
    } else if (contextMenu.kind === "ord") {
      if (action === "delete") removeOrd(contextMenu.rail, contextMenu.idx);
      if (action === "duplicate") duplicateOrd(contextMenu.rail, contextMenu.idx);
    }
    setContextMenu(null);
  }

  async function exportFile(fmt) {
    if (!jobId || !ir) return;
    setError("");
    try {
      const res = await fetch(`${API_BASE}/api/jobs/${jobId}/export?fmt=${fmt}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(ir),
      });
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${(tb.part_name || ir.file).replace(/\.(step|stp)$/i, "")}.${fmt}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message);
    }
  }

  function removeOrd(rail, idx) {
    setIr((prev) => ({
      ...prev,
      ordinates: {
        ...prev.ordinates,
        [rail]: prev.ordinates[rail].filter((_, i) => i !== idx),
      },
    }));
  }

  function resetView() {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }

  function handleWheel(e) {
    if (!ir) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    setZoom((z) => Number(Math.min(4, Math.max(0.25, z * factor)).toFixed(2)));
  }

  function handleCanvasPointerDown(e) {
    if (e.shiftKey || e.button === 1) {
      e.preventDefault();
      setPanStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
    }
  }

  function handlePointerMove(e) {
    if (panStart) {
      setPan({ x: e.clientX - panStart.x, y: e.clientY - panStart.y });
      return;
    }
    if (!dragState || !svgRef.current || !ir) return;
    const cursor = getSvgPoint(e.clientX, e.clientY);
    const sh = ir.sheet.height_mm;

    if (dragState.kind === "view") {
      const dx = cursor.x - dragState.startCursor.x;
      const dy = (sh - cursor.y) - dragState.startCursor.yMm;
      const newX = Number((dragState.startOffset[0] + dx).toFixed(2));
      const newY = Number((dragState.startOffset[1] + dy).toFixed(2));
      setIr((prev) => ({
        ...prev,
        offsets: { ...prev.offsets, [dragState.name]: [newX, newY] },
      }));
      return;
    }

    if (dragState.kind === "ord" && ir.offsets.top) {
      const [tx, ty] = ir.offsets.top;
      setIr((prev) => {
        const next = [...prev.ordinates[dragState.rail]];
        if (dragState.rail === "top_x") {
          next[dragState.idx] = { ...next[dragState.idx], label_pos: Number((cursor.x - tx).toFixed(2)) };
        } else {
          const yMm = sh - cursor.y;
          next[dragState.idx] = { ...next[dragState.idx], label_pos: Number((yMm - ty).toFixed(2)) };
        }
        return { ...prev, ordinates: { ...prev.ordinates, [dragState.rail]: next } };
      });
    }
  }

  const sw = ir?.sheet.width_mm ?? 420;
  const sh = ir?.sheet.height_mm ?? 297;
  const m = ir?.sheet.margin_mm ?? 12;
  const flipY = (y) => sh - y;

  return (
    <div
      className="app"
      tabIndex={0}
      onKeyDown={(e) => { if (e.key === "Escape") { setContextMenu(null); setMeasureMode(false); setMeasureStart(null); } }}
      onClick={() => contextMenu && setContextMenu(null)}
      onPointerMove={handlePointerMove}
      onPointerUp={() => { setDragState(null); setPanStart(null); }}
    >
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">B</div>
          <h1>Baylabtech Draft</h1>
          {ir && <span className="status-pill">A3 · MM · {activeViews.length} VIEWS</span>}
        </div>
        <div className="actions">
          {ir && (
            <>
              <div className="mode-tabs">
                <button className={viewMode === "2d" ? "active" : ""} onClick={() => setViewMode("2d")}>2D Sheet</button>
                <button className={viewMode === "3d" ? "active" : ""} onClick={() => { setViewMode("3d"); setMeasureMode(false); setMeasureStart(null); }}>3D View</button>
              </div>
              {viewMode === "2d" && (
                <button
                  className={`btn btn-measure ${measureMode ? "active" : ""}`}
                  onClick={() => { setMeasureMode((v) => !v); setMeasureStart(null); }}
                  title="Click a circle for Radius (R), a line for H/V dimension, or click two points"
                >
                  {measureMode ? (measureStart ? "Click 2nd point…" : "Measuring (Esc)") : "+ Measure"}
                </button>
              )}
            </>
          )}
          <button className="btn" disabled={!ir} onClick={() => exportFile("dxf")}>
            Export DXF
          </button>
          <button className="btn btn-primary" disabled={!ir} onClick={() => exportFile("pdf")}>
            Export PDF
          </button>
        </div>
      </header>

      <div className="workspace">
        <aside className="sidebar">
          <div
            className="dropzone"
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              uploadStep(e.dataTransfer.files[0]);
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".step,.stp"
              hidden
              onChange={(e) => uploadStep(e.target.files[0])}
            />
            {loading ? "Processing STEP geometry..." : "Drop a .STEP file here or click to browse"}
          </div>

          {error && <div className="error">{error}</div>}

          {ir ? (
            <>
              <div>
                <p className="section-title">Title Block</p>
                <div className="tb-grid">
                  <div className="tb-field">
                    <label>Company</label>
                    <input value={tb.company} onChange={(e) => updateTitleBlock("company", e.target.value)} />
                  </div>
                  <div className="tb-field">
                    <label>Part Name</label>
                    <input value={tb.part_name} onChange={(e) => updateTitleBlock("part_name", e.target.value)} />
                  </div>
                  <div className="tb-row">
                    <div className="tb-field">
                      <label>Material</label>
                      <input value={tb.material} onChange={(e) => updateTitleBlock("material", e.target.value)} />
                    </div>
                    <div className="tb-field">
                      <label>Finish</label>
                      <input value={tb.finish} onChange={(e) => updateTitleBlock("finish", e.target.value)} />
                    </div>
                  </div>
                  <div className="tb-row">
                    <div className="tb-field">
                      <label>Revision</label>
                      <input value={tb.revision} onChange={(e) => updateTitleBlock("revision", e.target.value)} />
                    </div>
                    <div className="tb-field">
                      <label>Author</label>
                      <input value={tb.author} onChange={(e) => updateTitleBlock("author", e.target.value)} />
                    </div>
                  </div>
                </div>
              </div>

              <div>
                <p className="section-title">Views (Drag on sheet)</p>
                <label className="hint" style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
                  <input
                    type="checkbox"
                    checked={showHoleTags}
                    onChange={(e) => setShowHoleTags(e.target.checked)}
                  />
                  Show Hole Callout Tags (A1, A2...) on Top
                </label>
                <div className="dim-list">
                  {activeViews.map((vname) => (
                    <div className="dim-item" key={vname}>
                      <span>{vname.toUpperCase()}</span>
                      <button onClick={() => removeView(vname)} title={`Delete ${vname} view`}>×</button>
                    </div>
                  ))}
                </div>
                {availableToAdd.length > 0 && (
                  <div className="add-view-row">
                    <select
                      value={selectedNewView || availableToAdd[0]}
                      onChange={(e) => setSelectedNewView(e.target.value)}
                    >
                      {availableToAdd.map((v) => (
                        <option key={v} value={v}>
                          {v.toUpperCase()}
                        </option>
                      ))}
                    </select>
                    <button className="btn btn-sm" disabled={addingView} onClick={handleAddView}>
                      {addingView ? "..." : "+ Add"}
                    </button>
                  </div>
                )}
              </div>

              {ir.views.top && (
                <>
                  <div>
                    <p className="section-title">Top View X Ordinates</p>
                    <div className="dim-list">
                      {ir.ordinates.top_x.map((d, i) => (
                        <div className="dim-item" key={`x-${i}`}>
                          <span>X = {d.text} mm</span>
                          <button onClick={() => removeOrd("top_x", i)} title="Delete dimension">×</button>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <p className="section-title">Top View Y Ordinates</p>
                    <div className="dim-list">
                      {ir.ordinates.top_y.map((d, i) => (
                        <div className="dim-item" key={`y-${i}`}>
                          <span>Y = {d.text} mm</span>
                          <button onClick={() => removeOrd("top_y", i)} title="Delete dimension">×</button>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </>
          ) : (
            <p className="hint">
              Upload a part from <code>fixtures/step/</code> to edit the title block, toggle hole callout tags, drag views, add/delete projections, and export DXF/PDF sheets.
            </p>
          )}
        </aside>

        <main
          className={`canvas-wrap ${panStart ? "panning" : ""} ${measureMode ? "measuring" : ""}`}
          onWheel={handleWheel}
          onPointerDown={handleCanvasPointerDown}
        >
          {ir && viewMode === "3d" ? (
            <ModelViewer3D stlUrl={`${API_BASE}/api/jobs/${jobId}/model.stl`} />
          ) : ir ? (
            <div
              className="sheet-stage"
              style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
            >
            <svg ref={svgRef} className="sheet-svg" viewBox={`0 0 ${sw} ${sh}`} onClick={handleSvgMeasureClick}>
              {/* Border */}
              <rect x={m} y={m} width={sw - 2 * m} height={sh - 2 * m} fill="#fff" stroke="#111" strokeWidth="0.6" />

              {/* Draggable Views */}
              {Object.entries(ir.views).map(([vname, view]) => {
                const [ox, oy] = ir.offsets[vname];
                const sc = view.scale ?? 1;
                return (
                  <g
                    key={vname}
                    className="view-group"
                    onContextMenu={(e) => openContextMenu(e, { kind: "view", name: vname })}
                    onPointerDown={(e) => {
                      if (e.button === 2 || measureMode) return;
                      e.stopPropagation();
                      const pt = getSvgPoint(e.clientX, e.clientY);
                      setDragState({
                        kind: "view",
                        name: vname,
                        startOffset: [ox, oy],
                        startCursor: { x: pt.x, yMm: sh - pt.y },
                      });
                    }}
                  >
                    <rect
                      className="view-hitbox"
                      x={ox - 2}
                      y={flipY(oy + view.height * sc + 2)}
                      width={view.width * sc + 4}
                      height={view.height * sc + 4}
                    />
                    {view.hidden.map((pl, idx) => (
                      <polyline
                        key={`h-${idx}`}
                        points={pl.map(([x, y]) => `${ox + x * sc},${flipY(oy + y * sc)}`).join(" ")}
                        fill="none"
                        stroke="#9ca3af"
                        strokeWidth="0.3"
                        strokeDasharray="2.2,1.4"
                      />
                    ))}
                    {view.visible.map((pl, idx) => (
                      <polyline
                        key={`v-${idx}`}
                        className="pickable-edge"
                        points={pl.map(([x, y]) => `${ox + x * sc},${flipY(oy + y * sc)}`).join(" ")}
                        fill="none"
                        stroke="#111827"
                        strokeWidth="0.45"
                        onClick={(e) => handleEdgeMeasureClick(e, pl, ox, oy, sc)}
                      />
                    ))}
                    {measureMode && view.visible.flatMap((pl, pIdx) => {
                      const pts = [pl[0], pl[pl.length - 1]];
                      return pts.map(([vx, vy], eIdx) => {
                        const sx = ox + vx * sc;
                        const sy = oy + vy * sc;
                        const isStart = measureStart && Math.hypot(sx - measureStart.x, sy - measureStart.y) < 0.5;
                        return (
                          <circle
                            key={`sp-${pIdx}-${eIdx}`}
                            className={`snap-point ${isStart ? "active" : ""}`}
                            cx={sx}
                            cy={flipY(sy)}
                            r={isStart ? 1.5 : 1.8}
                            onClick={(e) => handlePointMeasureClick(e, sx, sy)}
                          />
                        );
                      });
                    })}
                    <text
                      x={ox + (view.width * sc) / 2}
                      y={flipY(oy - 6.5)}
                      fontSize="3.4"
                      fontWeight="700"
                      textAnchor="middle"
                      fill="#111827"
                    >
                      {sc === 1 ? vname.toUpperCase() : `${vname.toUpperCase()} (${sc}:1)`}
                    </text>
                  </g>
                );
              })}

              {/* Hole Callout Tags on Top View */}
              {showHoleTags && ir.views.top && ir.offsets.top && ir.hole_table.map((row) => {
                const [tx, ty] = ir.offsets.top;
                const tsc = ir.views.top.scale ?? 1;
                const hx = tx + row.x * tsc;
                const hy = ty + row.y * tsc;
                return (
                  <g key={`tag-${row.tag}`} style={{ pointerEvents: "none" }}>
                    <line x1={hx} y1={flipY(hy)} x2={hx + 4.5} y2={flipY(hy + 4.5)} stroke="#047857" strokeWidth="0.25" />
                    <text x={hx + 5.0} y={flipY(hy + 4.5)} fontSize="2.7" fontWeight="700" fill="#047857">
                      {row.tag}
                    </text>
                  </g>
                );
              })}

              {/* Ordinate X & Y dimensions anchored to Top view */}
              {ir.views.top && ir.offsets.top && (
                <>
                  {ir.ordinates.top_x.map((d, idx) => {
                    const [tx, ty] = ir.offsets.top;
                    const tsc = ir.views.top.scale ?? 1;
                    const ax = tx + d.anchor * tsc;
                    const lx = tx + d.label_pos * tsc;
                    return (
                      <g
                        key={`ord-x-${idx}`}
                        className="ord-label"
                        onContextMenu={(e) => openContextMenu(e, { kind: "ord", rail: "top_x", idx })}
                        onPointerDown={(e) => {
                          if (e.button === 2) return;
                          e.stopPropagation();
                          setDragState({ kind: "ord", rail: "top_x", idx });
                        }}
                      >
                        <line x1={ax} y1={flipY(ty)} x2={ax} y2={flipY(ty - 9)} stroke="#047857" strokeWidth="0.25" />
                        <line x1={ax} y1={flipY(ty - 9)} x2={lx} y2={flipY(ty - 11.5)} stroke="#047857" strokeWidth="0.25" />
                        <text x={lx} y={flipY(ty - 14.8)} fontSize="2.7" textAnchor="middle" fill="#047857">
                          {d.text}
                        </text>
                      </g>
                    );
                  })}

                  {ir.ordinates.top_y.map((d, idx) => {
                    const [tx, ty] = ir.offsets.top;
                    const tsc = ir.views.top.scale ?? 1;
                    const ay = ty + d.anchor * tsc;
                    const ly = ty + d.label_pos * tsc;
                    return (
                      <g
                        key={`ord-y-${idx}`}
                        className="ord-label"
                        onContextMenu={(e) => openContextMenu(e, { kind: "ord", rail: "top_y", idx })}
                        onPointerDown={(e) => {
                          if (e.button === 2) return;
                          e.stopPropagation();
                          setDragState({ kind: "ord", rail: "top_y", idx });
                        }}
                      >
                        <line x1={tx} y1={flipY(ay)} x2={tx - 9} y2={flipY(ay)} stroke="#047857" strokeWidth="0.25" />
                        <line x1={tx - 9} y1={flipY(ay)} x2={tx - 11.5} y2={flipY(ly)} stroke="#047857" strokeWidth="0.25" />
                        <text x={tx - 12.8} y={flipY(ly - 1)} fontSize="2.7" textAnchor="end" fill="#047857">
                          {d.text}
                        </text>
                      </g>
                    );
                  })}
                </>
              )}

              {/* Hole Table */}
              <g>
                <text x={sw - m - 115} y={flipY(sh - m - 19)} fontSize="3.4" fontWeight="700" fill="#111">
                  HOLE TABLE
                </text>
                {ir.hole_table.map((row, idx) => (
                  <text key={row.tag} x={sw - m - 115} y={flipY(sh - m - 26 - idx * 6.5)} fontSize="2.6" fill="#111">
                    {`${row.tag}   X: ${row.x.toFixed(1)}   Y: ${row.y.toFixed(1)}   ${row.callout}`}
                  </text>
                ))}
              </g>

              {/* Custom Measurements (matched to original ordinate dimension style) */}
              {(ir.custom_dims || []).map((cd, idx) => {
                const mx = (cd.x1 + cd.x2) / 2;
                const my = (cd.y1 + cd.y2) / 2;
                const display = cd.overrideText ?? cd.label ?? `${cd.value.toFixed(1)}`;
                return (
                  <g
                    key={`cd-${idx}`}
                    className="ord-label"
                    onContextMenu={(e) => openContextMenu(e, { kind: "cdim", idx })}
                  >
                    <line x1={cd.x1} y1={flipY(cd.y1)} x2={cd.x2} y2={flipY(cd.y2)} stroke="#047857" strokeWidth="0.25" />
                    <circle cx={cd.x1} cy={flipY(cd.y1)} r="0.65" fill="#047857" />
                    <circle cx={cd.x2} cy={flipY(cd.y2)} r="0.65" fill="#047857" />
                    <text x={mx} y={flipY(my + 1.6)} fontSize="2.7" textAnchor="middle" fill="#047857">
                      {display}
                    </text>
                  </g>
                );
              })}
              {measureStart && (
                <circle cx={measureStart.x} cy={flipY(measureStart.y)} r="1.2" fill="#2563eb" />
              )}

              {/* Editable Title Block */}
              <g>
                <rect x={sw - m - 115} y={flipY(m + 32)} width="115" height="32" fill="none" stroke="#111" strokeWidth="0.45" />
                <text x={sw - m - 111} y={flipY(m + 23.5)} fontSize="3.8" fontWeight="700" fill="#111">
                  {tb.company}
                </text>
                <text x={sw - m - 111} y={flipY(m + 16.5)} fontSize="2.8" fill="#111">
                  {`PART: ${tb.part_name}`}
                </text>
                <text x={sw - m - 111} y={flipY(m + 10.5)} fontSize="2.4" fill="#374151">
                  {`MATL: ${tb.material}   |   FIN: ${tb.finish}`}
                </text>
                <text x={sw - m - 111} y={flipY(m + 4.8)} fontSize="2.2" fill="#374151">
                  {`REV: ${tb.revision}   |   BY: ${tb.author}   |   UNITS: MM   |   3RD ANGLE`}
                </text>
              </g>
            </svg>
            </div>
          ) : (
            <div className="hint">Drop a <strong>.STEP</strong> file on the left to generate a drawing.</div>
          )}
          {ir && viewMode === "2d" && (
            <div className="zoom-dock" onPointerDown={(e) => e.stopPropagation()}>
              <button onClick={() => setZoom((z) => Number(Math.max(0.25, z - 0.25).toFixed(2)))} title="Zoom out">−</button>
              <span className="zoom-readout">{Math.round(zoom * 100)}%</span>
              <button onClick={() => setZoom((z) => Number(Math.min(4, z + 0.25).toFixed(2)))} title="Zoom in">+</button>
              <button onClick={resetView} title="Reset zoom and pan">Fit</button>
            </div>
          )}
        </main>
      </div>

      {contextMenu && (
        <div
          className="ctx-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          {contextMenu.kind === "view" && (
            <>
              <div className="ctx-label">Scale</div>
              <div className="ctx-scale-row">
                {[0.5, 1, 1.5, 2].map((s) => {
                  const cur = ir?.views?.[contextMenu.name]?.scale ?? 1;
                  return (
                    <button
                      key={s}
                      className={cur === s ? "active" : ""}
                      onClick={() => setViewScale(contextMenu.name, s)}
                    >
                      {s}×
                    </button>
                  );
                })}
              </div>
              <div className="ctx-divider" />
            </>
          )}
          {contextMenu.kind === "cdim" && (() => {
            const cd = ir?.custom_dims?.[contextMenu.idx];
            if (!cd) return null;
            return (
              <>
                <div className="ctx-label">Edit Dimension</div>
                <input
                  className="ctx-input"
                  value={cd.overrideText ?? cd.label ?? `${cd.value.toFixed(1)}`}
                  onChange={(e) => updateCustomDim(contextMenu.idx, { overrideText: e.target.value })}
                  placeholder="Label text..."
                />
                {cd.kind === "radius" && (
                  <button
                    onClick={() => {
                      const isDia = (cd.label || "").startsWith("Ø");
                      const nextLabel = isDia
                        ? `R${cd.value.toFixed(1)}`
                        : `Ø${(cd.value * 2).toFixed(1)}`;
                      updateCustomDim(contextMenu.idx, { label: nextLabel, overrideText: nextLabel });
                      setContextMenu(null);
                    }}
                  >
                    Toggle R / Ø
                  </button>
                )}
                <button
                  className="danger"
                  onClick={() => { removeCustomDim(contextMenu.idx); setContextMenu(null); }}
                >
                  Delete
                </button>
              </>
            );
          })()}
          {contextMenu.kind !== "cdim" && (
            <>
              <button onClick={() => handleMenuAction("duplicate")}>Duplicate</button>
              <button className="danger" onClick={() => handleMenuAction("delete")}>Delete</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
