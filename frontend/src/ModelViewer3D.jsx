import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

const MATERIALS = {
  "Anodized Blue": { color: 0x3b82f6, metalness: 0.35, roughness: 0.35, clearcoat: 0.2 },
  "Machined Aluminum": { color: 0xd1d5db, metalness: 0.9, roughness: 0.24, clearcoat: 0.1 },
  "Brushed Steel": { color: 0x9ca3af, metalness: 0.95, roughness: 0.38, clearcoat: 0.05 },
  Brass: { color: 0xd4af37, metalness: 0.92, roughness: 0.26, clearcoat: 0.1 },
  "Matte Black": { color: 0x1f2937, metalness: 0.15, roughness: 0.72, clearcoat: 0.0 },
  "Glossy Mirror": { color: 0xf8fafc, metalness: 1.0, roughness: 0.04, clearcoat: 1.0 },
};

export default function ModelViewer3D({ stlUrl }) {
  const containerRef = useRef(null);
  const gridRef = useRef(null);
  const meshRef = useRef(null);
  const transformRef = useRef(null);
  const orbitRef = useRef(null);

  const [showGrid, setShowGrid] = useState(true);
  const [matName, setMatName] = useState("Machined Aluminum");
  const [selected, setSelected] = useState(false);
  const [mode, setMode] = useState("translate"); // "translate" | "rotate" | "scale"

  // Toggle grid visibility
  useEffect(() => {
    if (gridRef.current) gridRef.current.visible = showGrid;
  }, [showGrid]);

  // Swap material live
  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const preset = MATERIALS[matName] || MATERIALS["Machined Aluminum"];
    mesh.material.color.setHex(preset.color);
    mesh.material.metalness = preset.metalness;
    mesh.material.roughness = preset.roughness;
    mesh.material.clearcoat = preset.clearcoat;
    mesh.material.needsUpdate = true;
  }, [matName]);

  // Sync TransformControls mode & attachment
  useEffect(() => {
    const tc = transformRef.current;
    const mesh = meshRef.current;
    if (!tc) return;
    tc.setMode(mode);
    if (selected && mesh) {
      tc.attach(mesh);
      mesh.material.emissive.setHex(0x1d4ed8);
      mesh.material.emissiveIntensity = 0.18;
    } else {
      tc.detach();
      if (mesh) {
        mesh.material.emissive.setHex(0x000000);
        mesh.material.emissiveIntensity = 0;
      }
    }
  }, [selected, mode]);

  // Blender-style keyboard shortcuts: G (Grab), R (Rotate), S (Scale), X/Y/Z (Axis), Esc (Deselect)
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT" || e.target.tagName === "TEXTAREA") return;
      const key = e.key.toLowerCase();
      const tc = transformRef.current;

      if (key === "g") {
        setSelected(true);
        setMode("translate");
      } else if (key === "r") {
        setSelected(true);
        setMode("rotate");
      } else if (key === "s") {
        setSelected(true);
        setMode("scale");
      } else if (key === "escape") {
        setSelected(false);
        if (tc) {
          tc.showX = true;
          tc.showY = true;
          tc.showZ = true;
        }
      } else if (tc && selected && (key === "x" || key === "y" || key === "z")) {
        tc.showX = key === "x";
        tc.showY = key === "y";
        tc.showZ = key === "z";
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selected]);

  // Initialize Three.js scene
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !stlUrl) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#e8edf3");

    const camera = new THREE.PerspectiveCamera(45, el.clientWidth / el.clientHeight, 0.1, 5000);
    camera.position.set(160, 140, 180);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    el.innerHTML = "";
    el.appendChild(renderer.domElement);

    // Built-in studio reflections (zero external HDRI needed)
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

    // Three-point studio lighting
    scene.add(new THREE.AmbientLight(0xffffff, 0.35));
    const key = new THREE.DirectionalLight(0xffffff, 1.4);
    key.position.set(200, 260, 180);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xc7d2fe, 0.7);
    fill.position.set(-200, 120, -140);
    scene.add(fill);
    const rim = new THREE.DirectionalLight(0xffffff, 0.8);
    rim.position.set(0, 180, -240);
    scene.add(rim);

    // Ground grid
    const grid = new THREE.GridHelper(320, 32, 0x94a3b8, 0xcbd5e1);
    grid.visible = showGrid;
    gridRef.current = grid;
    scene.add(grid);

    const orbit = new OrbitControls(camera, renderer.domElement);
    orbit.enableDamping = true;
    orbitRef.current = orbit;

    const transform = new TransformControls(camera, renderer.domElement);
    transform.setSize(0.85);
    transform.addEventListener("dragging-changed", (event) => {
      orbit.enabled = !event.value;
    });
    transformRef.current = transform;
    scene.add(transform.getHelper ? transform.getHelper() : transform);

    // Raycaster for click-to-select
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const onPointerDown = (e) => {
      if (e.button !== 0 || transform.dragging) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      if (meshRef.current) {
        const hits = raycaster.intersectObject(meshRef.current, false);
        if (hits.length > 0) setSelected(true);
      }
    };
    renderer.domElement.addEventListener("pointerdown", onPointerDown);

    // Load STL
    const loader = new STLLoader();
    loader.load(stlUrl, (geometry) => {
      geometry.computeVertexNormals();
      geometry.center();

      const preset = MATERIALS[matName] || MATERIALS["Machined Aluminum"];
      const material = new THREE.MeshPhysicalMaterial({
        color: preset.color,
        metalness: preset.metalness,
        roughness: preset.roughness,
        clearcoat: preset.clearcoat,
        clearcoatRoughness: 0.08,
        envMapIntensity: 1.2,
      });

      const mesh = new THREE.Mesh(geometry, material);
      mesh.rotation.x = -Math.PI / 2;
      meshRef.current = mesh;
      scene.add(mesh);

      const box = new THREE.Box3().setFromObject(mesh);
      const size = box.getSize(new THREE.Vector3()).length();
      const dist = Math.max(size * 1.4, 80);
      camera.position.set(dist * 0.85, dist * 0.65, dist * 0.9);
      orbit.target.set(0, 0, 0);
      orbit.update();
    });

    const onResize = () => {
      if (!el) return;
      camera.aspect = el.clientWidth / el.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(el.clientWidth, el.clientHeight);
    };
    window.addEventListener("resize", onResize);

    let raf = 0;
    const animate = () => {
      raf = requestAnimationFrame(animate);
      orbit.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      orbit.dispose();
      transform.dispose();
      pmrem.dispose();
      renderer.dispose();
    };
  }, [stlUrl]);

  return (
    <div style={{ width: "100%", height: "100%", position: "relative" }}>
      <div ref={containerRef} style={{ width: "100%", height: "100%" }} />

      {/* Floating 3D Controls HUD */}
      <div
        style={{
          position: "absolute",
          bottom: 18,
          left: "50%",
          transform: "translateX(-50%)",
          display: "flex",
          alignItems: "center",
          gap: 8,
          background: "rgba(255,255,255,0.95)",
          backdropFilter: "blur(8px)",
          border: "1px solid #e2e8f0",
          borderRadius: 999,
          padding: "6px 12px",
          boxShadow: "0 6px 20px rgba(15,23,42,0.12)",
          fontSize: 12,
        }}
      >
        <button
          className={`btn btn-sm ${showGrid ? "btn-primary" : ""}`}
          onClick={() => setShowGrid((v) => !v)}
        >
          Grid: {showGrid ? "On" : "Off"}
        </button>

        <select
          value={matName}
          onChange={(e) => setMatName(e.target.value)}
          style={{
            padding: "5px 8px",
            borderRadius: 6,
            border: "1px solid #cbd5e1",
            fontSize: 12,
            background: "#fff",
          }}
        >
          {Object.keys(MATERIALS).map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>

        <div style={{ width: 1, height: 18, background: "#e2e8f0" }} />

        <button
          className={`btn btn-sm ${selected && mode === "translate" ? "btn-primary" : ""}`}
          onClick={() => { setSelected(true); setMode("translate"); }}
          title="Grab / Move (Shortcut: G)"
        >
          Move (G)
        </button>
        <button
          className={`btn btn-sm ${selected && mode === "rotate" ? "btn-primary" : ""}`}
          onClick={() => { setSelected(true); setMode("rotate"); }}
          title="Rotate (Shortcut: R)"
        >
          Rotate (R)
        </button>
        <button
          className={`btn btn-sm ${selected && mode === "scale" ? "btn-primary" : ""}`}
          onClick={() => { setSelected(true); setMode("scale"); }}
          title="Scale (Shortcut: S)"
        >
          Scale (S)
        </button>
      </div>

      {/* Shortcut hint pill */}
      <div
        style={{
          position: "absolute",
          top: 14,
          left: 14,
          background: "rgba(255,255,255,0.88)",
          border: "1px solid #e2e8f0",
          borderRadius: 8,
          padding: "5px 10px",
          fontSize: 11,
          color: "#475569",
          fontFamily: "var(--font-mono)",
        }}
      >
        Click part · G Move · R Rotate · S Scale · X/Y/Z Axis · Esc Deselect
      </div>
    </div>
  );
}
