import { useRef, useState } from "react";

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
    <div className="app" onPointerMove={handlePointerMove} onPointerUp={() => { setDragState(null); setPanStart(null); }}>
      <header className="topbar">
        <h1>Baylabtech Draft — 3D STEP to 2D Manufacturing Drawing</h1>
        <div className="actions">
          <div className="zoom-controls">
            <button onClick={() => setZoom((z) => Number(Math.max(0.25, z - 0.25).toFixed(2)))} title="Zoom out">−</button>
            <span className="zoom-readout">{Math.round(zoom * 100)}%</span>
            <button onClick={() => setZoom((z) => Number(Math.min(4, z + 0.25).toFixed(2)))} title="Zoom in">+</button>
            <button onClick={resetView} title="Reset zoom and pan">Fit</button>
          </div>
          <button className="btn" disabled={!ir} onClick={() => exportFile("dxf")}>
            Export .DXF
          </button>
          <button className="btn btn-primary" disabled={!ir} onClick={() => exportFile("pdf")}>
            Export .PDF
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
          className={`canvas-wrap ${panStart ? "panning" : ""}`}
          onWheel={handleWheel}
          onPointerDown={handleCanvasPointerDown}
        >
          {ir ? (
            <div
              className="sheet-stage"
              style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
            >
            <svg ref={svgRef} className="sheet-svg" viewBox={`0 0 ${sw} ${sh}`}>
              {/* Border */}
              <rect x={m} y={m} width={sw - 2 * m} height={sh - 2 * m} fill="#fff" stroke="#111" strokeWidth="0.6" />

              {/* Draggable Views */}
              {Object.entries(ir.views).map(([vname, view]) => {
                const [ox, oy] = ir.offsets[vname];
                return (
                  <g
                    key={vname}
                    className="view-group"
                    onPointerDown={(e) => {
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
                      y={flipY(oy + view.height + 2)}
                      width={view.width + 4}
                      height={view.height + 4}
                    />
                    {view.hidden.map((pl, idx) => (
                      <polyline
                        key={`h-${idx}`}
                        points={pl.map(([x, y]) => `${ox + x},${flipY(oy + y)}`).join(" ")}
                        fill="none"
                        stroke="#9ca3af"
                        strokeWidth="0.3"
                        strokeDasharray="2.2,1.4"
                      />
                    ))}
                    {view.visible.map((pl, idx) => (
                      <polyline
                        key={`v-${idx}`}
                        points={pl.map(([x, y]) => `${ox + x},${flipY(oy + y)}`).join(" ")}
                        fill="none"
                        stroke="#111827"
                        strokeWidth="0.45"
                      />
                    ))}
                    <text
                      x={ox + view.width / 2}
                      y={flipY(oy - 6.5)}
                      fontSize="3.4"
                      fontWeight="700"
                      textAnchor="middle"
                      fill="#111827"
                    >
                      {vname.toUpperCase()}
                    </text>
                  </g>
                );
              })}

              {/* Hole Callout Tags on Top View */}
              {showHoleTags && ir.views.top && ir.offsets.top && ir.hole_table.map((row) => {
                const [tx, ty] = ir.offsets.top;
                const hx = tx + row.x;
                const hy = ty + row.y;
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
                    const ax = tx + d.anchor;
                    const lx = tx + d.label_pos;
                    return (
                      <g
                        key={`ord-x-${idx}`}
                        className="ord-label"
                        onPointerDown={(e) => {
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
                    const ay = ty + d.anchor;
                    const ly = ty + d.label_pos;
                    return (
                      <g
                        key={`ord-y-${idx}`}
                        className="ord-label"
                        onPointerDown={(e) => {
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
            <div className="hint">No drawing loaded yet.</div>
          )}
        </main>
      </div>
    </div>
  );
}
