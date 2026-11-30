import { useEffect, useRef, memo } from "react";

interface EllipticalOrbit {
  rx: number;
  ry: number;
  rotation: number;
  rotationSpeed: number;
  color: string;
  lineWidth: number;
  dashed: boolean;
  dashPattern?: number[];
  hasGraduations?: boolean;
  graduationCount?: number;
  graduationColor?: string;
  hasScanArc?: boolean;
  scanArcAngle?: number;
  scanArcSpeed?: number;
  scanArcLength?: number;
  scanArcColor?: string;
}

interface CelestialNode {
  orbitIndex: number;
  angle: number; // 0..2*PI
  speed: number;
  size: number;
  color: string;
  glowColor: string;
  label?: string;
  subLabel?: string;
  connectToCenter: boolean;
  pulsePhase: number;
  hasRings?: boolean;
  ringColor?: string;
  hasBeaconPing?: boolean;
  beaconPingRadius?: number;
  isBinaryLeader?: boolean;
  binaryPartnerIndex?: number;
}

interface MiniSatellite {
  nodeIndex: number;
  angle: number;
  dist: number;
  speed: number;
  size: number;
  color: string;
}

interface StardustParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  baseAlpha: number;
  phase: number;
  color: string;
}

interface ShootingStar {
  x: number;
  y: number;
  vx: number;
  vy: number;
  len: number;
  size: number;
  alpha: number;
  active: boolean;
  timer: number;
  color: string;
}

interface SonarWave {
  radius: number;
  maxRadius: number;
  speed: number;
  alpha: number;
  color: string;
  dashed: boolean;
}

interface CoreSparkle {
  angle: number;
  dist: number;
  speed: number;
  baseDist: number;
  size: number;
  color: string;
  alpha: number;
}

interface EnergyPulse {
  nodeIndex: number;
  progress: number; // 0..1 (from node to center)
  speed: number;
  color: string;
}

interface NetworkPacket {
  fromNode: number;
  toNode: number;
  progress: number;
  speed: number;
  color: string;
}

interface TelemetryStream {
  axis: "x" | "y";
  x: number;
  y: number;
  length: number;
  speed: number;
  alpha: number;
  phase: number;
  color: string;
}

export const OmniQuantumCanvas = memo(function OmniQuantumCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    let animId = 0;
    let isVisible = !document.hidden;
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reducedMotion = motionQuery.matches;

    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);
    let isMobile = width <= 768;
    // Keep mobile canvas at 1x; full-DPR animation is expensive on small GPUs.
    let dpr = isMobile ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);

    // Mouse parallax target & smoothed lerp
    let mouseTargetX = 0;
    let mouseTargetY = 0;
    let mouseOffsetX = 0;
    let mouseOffsetY = 0;

    // Entities
    let orbits: EllipticalOrbit[] = [];
    let nodes: CelestialNode[] = [];
    let coreSparks: CoreSparkle[] = [];
    let pulses: EnergyPulse[] = [];
    let networkPackets: NetworkPacket[] = [];
    let telemetryStreams: TelemetryStream[] = [];
    let stardust: StardustParticle[] = [];
    let shootingStars: ShootingStar[] = [];
    let sonarWaves: SonarWave[] = [];
    let satellites: MiniSatellite[] = [];

    // Pre-allocated node coordinates for 60fps rendering without GC pauses
    let nodeCoords: Array<{ x: number; y: number }> = [];

    // Reuse large, mostly static atmosphere/glow paints between frames.
    let atmosphereCanvas: HTMLCanvasElement | null = null;
    let atmosphereCtx: CanvasRenderingContext2D | null = null;
    let auraSprite: HTMLCanvasElement | null = null;
    let auraSpriteRadius = 0;
    let cyanGlowSprite: HTMLCanvasElement | null = null;
    let cyanGlowRadius = 0;
    let starGlowSprite: HTMLCanvasElement | null = null;
    let starGlowRadius = 0;

    let lastW = width;
    let lastH = height;
    let renderFrame: ((timeMs: number) => void) | null = null;

    const createGlowSprite = (
      radius: number,
      stops: Array<[number, string]>,
    ): HTMLCanvasElement | null => {
      const size = Math.max(2, Math.ceil(radius * 2));
      const sprite = document.createElement("canvas");
      sprite.width = Math.ceil(size * dpr);
      sprite.height = Math.ceil(size * dpr);
      const spriteCtx = sprite.getContext("2d");
      if (!spriteCtx) return null;
      spriteCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const gradient = spriteCtx.createRadialGradient(radius, radius, 0, radius, radius, radius);
      for (const [offset, color] of stops) gradient.addColorStop(offset, color);
      spriteCtx.fillStyle = gradient;
      spriteCtx.fillRect(0, 0, size, size);
      return sprite;
    };

    const rebuildAtmosphere = (w: number, h: number, mobile: boolean) => {
      atmosphereCanvas = document.createElement("canvas");
      atmosphereCanvas.width = Math.ceil(w * dpr);
      atmosphereCanvas.height = Math.ceil(h * dpr);
      atmosphereCtx = atmosphereCanvas.getContext("2d");

      if (atmosphereCtx) {
        atmosphereCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (!mobile) {
          const horizonY = h * 0.52;
          const horizonGradient = atmosphereCtx.createLinearGradient(0, horizonY - h * 0.16, 0, horizonY + h * 0.16);
          horizonGradient.addColorStop(0, "transparent");
          horizonGradient.addColorStop(0.5, "rgba(32, 215, 255, 0.018)");
          horizonGradient.addColorStop(1, "transparent");
          atmosphereCtx.fillStyle = horizonGradient;
          atmosphereCtx.fillRect(0, 0, w, h);

          const anchors = [
            { x: w * 0.18, y: h * 0.24, radius: Math.min(w, h) * 0.52, color: "rgba(32, 215, 255, 0.055)", fade: "rgba(32, 215, 255, 0.016)" },
            { x: w * 0.82, y: h * 0.72, radius: Math.min(w, h) * 0.46, color: "rgba(157, 104, 255, 0.042)", fade: "rgba(157, 104, 255, 0.012)" },
          ];
          for (const anchor of anchors) {
            const gradient = atmosphereCtx.createRadialGradient(anchor.x, anchor.y, 0, anchor.x, anchor.y, anchor.radius);
            gradient.addColorStop(0, anchor.color);
            gradient.addColorStop(0.58, anchor.fade);
            gradient.addColorStop(1, "transparent");
            atmosphereCtx.fillStyle = gradient;
            atmosphereCtx.fillRect(0, 0, w, h);
          }
        }
      }

      const auraRadius = Math.min(w, h) * (mobile ? 0.50 : 0.58);
      auraSpriteRadius = auraRadius;
      auraSprite = createGlowSprite(auraRadius, [
        [0, "rgba(255, 195, 60, 0.085)"],
        [0.30, "rgba(56, 189, 248, 0.035)"],
        [0.68, "rgba(147, 51, 234, 0.015)"],
        [1, "transparent"],
      ]);

      cyanGlowRadius = auraRadius * 0.65;
      cyanGlowSprite = createGlowSprite(cyanGlowRadius, [
        [0, "rgba(0, 240, 255, 0.024)"],
        [0.5, "rgba(192, 132, 252, 0.012)"],
        [1, "transparent"],
      ]);
    };

    const initEntities = (mobile: boolean, w: number, h: number) => {
      isMobile = mobile;
      dpr = mobile ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
      // Canvas is fixed to viewport. Do not allocate hidden screen-height pixels.
      const effectiveH = h;
      canvas.width = w * dpr;
      canvas.height = effectiveH * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      rebuildAtmosphere(w, effectiveH, mobile);

      starGlowRadius = (mobile ? 13 : 20) * 2.5;
      starGlowSprite = createGlowSprite(starGlowRadius, [
        [0, "rgba(255, 252, 235, 0.92)"],
        [0.20, "rgba(255, 210, 80, 0.55)"],
        [0.52, "rgba(245, 158, 11, 0.20)"],
        [0.82, "rgba(56, 189, 248, 0.06)"],
        [1, "transparent"],
      ]);

      // Balanced scale across monitors and zoom ratios
      const baseScale = mobile ? Math.max(w / 400, h * 0.48 / 460) : Math.min(w, h) / 880;

      // ======================================================================
      // 0. DEEP FIELD QUANTUM STARDUST & NEBULA EMBERS
      // ======================================================================
      const dustCount = mobile ? 18 : 72;
      stardust = Array.from({ length: dustCount }, () => ({
        x: Math.random() * w,
        y: Math.random() * effectiveH,
        vx: (Math.random() - 0.5) * 0.09,
        vy: (Math.random() - 0.5) * 0.09,
        size: 0.6 + Math.random() * 1.3,
        baseAlpha: 0.16 + Math.random() * 0.42,
        phase: Math.random() * Math.PI * 2,
        color: Math.random() > 0.45 ? "#ffd166" : Math.random() > 0.5 ? "#38bdf8" : "#ffffff",
      }));

      // Low-contrast data lanes add motion to empty field without competing
      // with dashboard content.
      const streamCount = mobile ? 3 : 14;
      telemetryStreams = Array.from({ length: streamCount }, (_, i) => {
        const axis = i % 4 === 0 ? "y" : "x";
        return {
          axis,
          x: Math.random() * w,
          y: Math.random() * effectiveH,
          length: (mobile ? 42 : 90) + Math.random() * (mobile ? 50 : 150),
          speed: (mobile ? 0.35 : 0.55) + Math.random() * (mobile ? 0.45 : 0.95),
          alpha: 0.045 + Math.random() * 0.07,
          phase: Math.random() * Math.PI * 2,
          color: i % 5 === 0 ? "#ffd166" : i % 3 === 0 ? "#c084fc" : "#38bdf8",
        };
      });

      // ======================================================================
      // 1. HYPERDRIVE SHOOTING STARS / QUANTUM COMETS
      // ======================================================================
      const cometCount = mobile ? 0 : 4;
      shootingStars = Array.from({ length: cometCount }, (_, i) => ({
        x: Math.random() * w,
        y: Math.random() * effectiveH * 0.5,
        vx: (mobile ? 10 : 14) + Math.random() * 6,
        vy: (mobile ? 6 : 8) + Math.random() * 4,
        len: (mobile ? 70 : 110) + Math.random() * 50,
        size: 1.4 + Math.random() * 0.8,
        alpha: 0,
        active: false,
        timer: (i + 1) * (mobile ? 180 : 120) + Math.random() * 150,
        color: i % 2 === 0 ? "#ffd166" : "#00f0ff",
      }));

      // ======================================================================
      // 2. EXPANDING SONAR RADAR SWEEPS (Acoustic Solana Mempool Depth Waves)
      // ======================================================================
      const waveCount = mobile ? 1 : 4;
      sonarWaves = Array.from({ length: waveCount }, (_, i) => ({
        radius: (i * (mobile ? 110 : 140)) * baseScale,
        maxRadius: (mobile ? 320 : 540) * baseScale,
        speed: (0.45 + i * 0.15) * (mobile ? 0.75 : 1.0),
        alpha: 0.30,
        color: i % 2 === 0 ? "rgba(255, 209, 102, 0.28)" : "rgba(56, 189, 248, 0.22)",
        dashed: i % 2 === 1,
      }));

      // ======================================================================
      // 3. 3D ASTROLABE HOROLOGICAL ELLIPTICAL ORBITS
      // ======================================================================
      const orbitTemplates = [
        { r: 80, ecc: 0.56, rot: 0.25, rotSpd: 0.0014, color: "rgba(255, 205, 85, 0.24)", w: 0.9, dash: false },
        {
          r: 150,
          ecc: 0.45,
          rot: -0.65,
          rotSpd: -0.0010,
          color: "rgba(255, 220, 125, 0.32)",
          w: 1.0,
          dash: false,
          hasGraduations: !mobile,
          graduationCount: 56,
          graduationColor: "rgba(255, 215, 120, 0.36)",
        },
        {
          r: 235,
          ecc: 0.68,
          rot: 0.85,
          rotSpd: 0.0012,
          color: "rgba(56, 189, 248, 0.26)",
          w: 0.85,
          dash: true,
          dashPattern: [5, 9],
          hasScanArc: !mobile,
          scanArcAngle: 0.5,
          scanArcSpeed: 0.012,
          scanArcLength: 0.55,
          scanArcColor: "rgba(56, 189, 248, 0.65)",
        },
        {
          r: 320,
          ecc: 0.48,
          rot: -1.15,
          rotSpd: -0.0009,
          color: "rgba(255, 185, 50, 0.24)",
          w: 0.95,
          dash: false,
          hasGraduations: !mobile,
          graduationCount: 36,
          graduationColor: "rgba(255, 185, 50, 0.25)",
        },
        { r: 410, ecc: 0.62, rot: 0.42, rotSpd: 0.0010, color: "rgba(0, 240, 255, 0.22)", w: 0.85, dash: false },
        {
          r: 510,
          ecc: 0.46,
          rot: 1.28,
          rotSpd: -0.0008,
          color: "rgba(56, 189, 248, 0.20)",
          w: 0.85,
          dash: true,
          dashPattern: [8, 12],
          hasScanArc: !mobile,
          scanArcAngle: 2.1,
          scanArcSpeed: -0.009,
          scanArcLength: 0.42,
          scanArcColor: "rgba(255, 209, 102, 0.60)",
        },
        { r: 620, ecc: 0.70, rot: -0.92, rotSpd: 0.0007, color: "rgba(255, 255, 255, 0.16)", w: 0.75, dash: true, dashPattern: [4, 8] },
        { r: 740, ecc: 0.52, rot: 0.68, rotSpd: -0.0006, color: "rgba(0, 240, 255, 0.17)", w: 0.85, dash: false },
        { r: 860, ecc: 0.64, rot: -1.45, rotSpd: 0.0005, color: "rgba(255, 195, 65, 0.16)", w: 0.85, dash: false },
        { r: 990, ecc: 0.58, rot: 1.05, rotSpd: -0.0004, color: "rgba(56, 189, 248, 0.14)", w: 0.8, dash: true, dashPattern: [6, 12] },
      ];

      const activeOrbitCount = mobile ? 4 : 10;
      orbits = orbitTemplates.slice(0, activeOrbitCount).map((tmpl) => ({
        rx: tmpl.r * baseScale,
        ry: tmpl.r * tmpl.ecc * baseScale,
        rotation: tmpl.rot,
        rotationSpeed: tmpl.rotSpd * (mobile ? 0.75 : 1.0),
        color: tmpl.color,
        lineWidth: tmpl.w * (mobile ? 0.85 : 1.0),
        dashed: tmpl.dash,
        dashPattern: tmpl.dashPattern,
        hasGraduations: tmpl.hasGraduations,
        graduationCount: tmpl.graduationCount,
        graduationColor: tmpl.graduationColor,
        hasScanArc: tmpl.hasScanArc,
        scanArcAngle: tmpl.scanArcAngle || 0,
        scanArcSpeed: tmpl.scanArcSpeed || 0.01,
        scanArcLength: tmpl.scanArcLength || 0.45,
        scanArcColor: tmpl.scanArcColor || tmpl.color,
      }));

      // ======================================================================
      // 4. CELESTIAL BEACONS, BINARY STARS & PLANETARY NODES
      // ======================================================================
      const LABELS = [
        { main: "// SOL 15m · UP", sub: "VOL $1.4M" },
        { main: "[ FULL LOCK ]", sub: "MEV ACTIVE" },
        { main: "RPC 18ms · SYNC", sub: "LATENCY OPTIMAL" },
        { main: "BLOCK 294M", sub: "SLOT 842" },
        { main: "SPREAD 3.2¢", sub: "LIQ 42.5K" },
        { main: "MCAP $1.4M", sub: "ORGANIC 94" },
        { main: "MATRIX // v2.4", sub: "NEURAL PUMP" },
        { main: "JITO // BUNDLE OK", sub: "TIP 0.001 SOL" },
        { main: "TPS 3,420", sub: "CONSENSUS 99%" },
        { main: "RAY // CLMM", sub: "TICKS ACTIVE" },
      ];

      const nodeCount = mobile ? 7 : 24;
      nodes = [];
      nodeCoords = Array.from({ length: nodeCount }, () => ({ x: 0, y: 0 }));

      const PALETTES = [
        { color: "#ffd166", glow: "rgba(255, 209, 102, 0.42)" }, // Golden Amber
        { color: "#00f0ff", glow: "rgba(0, 240, 255, 0.42)" },   // Cyan
        { color: "#ffffff", glow: "rgba(255, 255, 255, 0.38)" }, // White Starlight
        { color: "#38bdf8", glow: "rgba(56, 189, 248, 0.38)" }, // Azure Sky
        { color: "#ff9f1c", glow: "rgba(255, 159, 28, 0.42)" }, // Solar Fire
        { color: "#c084fc", glow: "rgba(192, 132, 252, 0.38)" }, // Quantum Violet
      ];

      for (let i = 0; i < nodeCount; i++) {
        const orbitIdx = i % orbits.length;
        const palette = PALETTES[i % PALETTES.length];

        // Sizing tiers
        let size = 2.0;
        let hasRings = false;
        let ringColor = "rgba(255, 215, 120, 0.45)";
        let hasBeaconPing = false;

        if (mobile) {
          if (i === 0) {
            size = 4.2;
            hasRings = true;
            hasBeaconPing = true;
          } else if (i === 2) {
            size = 3.2;
            hasRings = true;
            ringColor = "rgba(56, 189, 248, 0.45)";
          } else if (i % 3 === 0) {
            size = 2.7;
          } else {
            size = 1.8;
          }
        } else {
          if (i === 0 || i === 3) {
            size = 6.4;
            hasRings = true;
            hasBeaconPing = true;
            ringColor = i === 0 ? "rgba(255, 215, 120, 0.50)" : "rgba(56, 189, 248, 0.48)";
          } else if (i === 5 || i === 8) {
            size = 4.8;
            hasRings = i === 5;
            ringColor = "rgba(192, 132, 252, 0.45)";
          } else if (i % 2 === 0) {
            size = 3.2;
          } else {
            size = 2.2;
          }
        }

        const labelEntry = !mobile && i < LABELS.length && size >= 4.0 ? LABELS[i] : undefined;

        // Dynamic Keplerian orbital velocity
        const speedMult = mobile ? 0.65 : 0.95;
        const baseSpeed = (0.0022 + (1 / (orbitIdx + 2)) * 0.0058) * (i % 2 === 0 ? 1 : -1) * speedMult;

        // Binary pair setup (Nodes 6 and 7 form a binary orbit pair)
        const isBinary = !mobile && i === 6;

        nodes.push({
          orbitIndex: orbitIdx,
          angle: (i / nodeCount) * Math.PI * 2 + Math.random() * 0.5,
          speed: baseSpeed * (0.9 + Math.random() * 0.2),
          size,
          color: palette.color,
          glowColor: palette.glow,
          label: labelEntry?.main,
          subLabel: labelEntry?.sub,
          connectToCenter: mobile ? (i === 0 || i === 3) : (size >= 4.0 || i % 4 === 0),
          pulsePhase: Math.random() * Math.PI * 2,
          hasRings,
          ringColor,
          hasBeaconPing,
          beaconPingRadius: 0,
          isBinaryLeader: isBinary,
          binaryPartnerIndex: isBinary ? 7 : undefined,
        });
      }

      // Micro Sub-Satellites orbiting primary beacons
      satellites = [
        { nodeIndex: 0, angle: 0.8, dist: mobile ? 12 : 16, speed: 0.024, size: 1.2, color: "#ffffff" },
        ...(!mobile ? [
          { nodeIndex: 3, angle: 2.4, dist: 18, speed: -0.019, size: 1.3, color: "#ffd166" },
          { nodeIndex: 5, angle: 1.2, dist: 14, speed: 0.028, size: 1.1, color: "#38bdf8" },
        ] : []),
      ];

      // ======================================================================
      // 5. CENTRAL SOLAR CORE RADIANT FIREFLIES
      // ======================================================================
      const sparkCount = mobile ? 8 : 26;
      coreSparks = Array.from({ length: sparkCount }, () => {
        const baseDist = (4 + Math.random() * (mobile ? 14 : 26)) * baseScale;
        return {
          angle: Math.random() * Math.PI * 2,
          dist: baseDist,
          baseDist,
          speed: (0.006 + Math.random() * 0.009) * (Math.random() > 0.5 ? 1 : -1),
          size: mobile ? (0.8 + Math.random() * 0.9) : (0.9 + Math.random() * 1.35),
          color: Math.random() > 0.32 ? "#ffd166" : Math.random() > 0.5 ? "#38bdf8" : "#ffffff",
          alpha: 0.20 + Math.random() * 0.40,
        };
      });

      // ======================================================================
      // 6. ENERGY PULSES (Laser packets traveling from nodes into center)
      // ======================================================================
      const pulseCount = mobile ? 1 : 6;
      pulses = Array.from({ length: pulseCount }, (_, i) => ({
        nodeIndex: Math.floor(Math.random() * nodes.length),
        progress: Math.random(),
        speed: 0.004 + Math.random() * 0.006,
        color: i % 3 === 0 ? "#ffd166" : i % 3 === 1 ? "#00f0ff" : "#c084fc",
      }));

      // ======================================================================
      // 7. INTER-NODE NETWORK DATA PACKETS
      // ======================================================================
      const packetCount = mobile ? 1 : 5;
      networkPackets = Array.from({ length: packetCount }, (_, i) => ({
        fromNode: i * 2,
        toNode: (i * 2 + 1) % nodes.length,
        progress: Math.random(),
        speed: 0.006 + Math.random() * 0.008,
        color: i % 2 === 0 ? "#38bdf8" : "#ffd166",
      }));
    };

    initEntities(isMobile, width, height);

    // Mobile scroll-stabilized resize handler:
    // Prevents canvas wipe, coordinate jitter, and entity re-randomization when mobile address bar toggles
    const resize = () => {
      const newW = window.innerWidth;
      const newH = window.innerHeight;
      const newMobile = newW <= 768;

      // Filter out mobile address bar scroll expansions (height delta <= 180px, width unchanged)
      if (!reducedMotion && newMobile && Math.abs(newW - lastW) < 2 && Math.abs(newH - lastH) < 180) {
        return;
      }

      const isMobileChanged = newMobile !== isMobile;
      const isWidthChanged = Math.abs(newW - lastW) > 8;

      lastW = width = newW;
      lastH = height = newH;

      if (isMobileChanged || isWidthChanged) {
        initEntities(newMobile, width, height);
      } else {
        dpr = newMobile ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
        const effectiveH = height;
        canvas.width = width * dpr;
        canvas.height = effectiveH * dpr;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        rebuildAtmosphere(width, effectiveH, newMobile);
        starGlowRadius = (newMobile ? 13 : 20) * 2.5;
        starGlowSprite = createGlowSprite(starGlowRadius, [
          [0, "rgba(255, 252, 235, 0.92)"],
          [0.20, "rgba(255, 210, 80, 0.55)"],
          [0.52, "rgba(245, 158, 11, 0.20)"],
          [0.82, "rgba(56, 189, 248, 0.06)"],
          [1, "transparent"],
        ]);
      }

    };

    const onPointerMove = (e: MouseEvent) => {
      const halfW = width * 0.5;
      const halfH = height * 0.5;
      mouseTargetX = ((e.clientX - halfW) / halfW) * (isMobile ? 4 : 12);
      mouseTargetY = ((e.clientY - halfH) / halfH) * (isMobile ? 3 : 8);
    };

    const onPointerLeave = () => {
      mouseTargetX = 0;
      mouseTargetY = 0;
    };

    const onVisibility = () => {
      isVisible = !document.hidden;
      if (!isVisible) {
        cancelAnimationFrame(animId);
        animId = 0;
        return;
      }
      lastTime = performance.now();
      smoothedDt = 1;
      if (renderFrame) {
        if (reducedMotion) renderFrame(lastTime);
        else if (!animId) animId = requestAnimationFrame(renderFrame);
      }
    };

    window.addEventListener("resize", resize, { passive: true });
    window.addEventListener("mousemove", onPointerMove, { passive: true });
    window.addEventListener("mouseleave", onPointerLeave, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);

    let lastTime = performance.now();
    let smoothedDt = 1.0;
    let currentBaseX = width * 0.5;
    let frameCount = 0;
    let cachedSidebarWidth = 240;

    let shellElement: HTMLElement | null = null;
    let sidebarElement: HTMLElement | null = null;
    let sidebarResizeObserver: ResizeObserver | null = null;
    let sidebarClassObserver: MutationObserver | null = null;
    const redrawStaticCenter = () => {
      if (!reducedMotion || !isVisible || !renderFrame) return;
      const targetCenterBaseX = isMobile
        ? width * 0.5
        : cachedSidebarWidth + (width - cachedSidebarWidth) * 0.5;
      currentBaseX = targetCenterBaseX;
      renderFrame(performance.now());
    };
    const updateSidebarWidth = () => {
      if (isMobile) {
        cachedSidebarWidth = 0;
      } else {
        cachedSidebarWidth = sidebarElement?.getBoundingClientRect().width || (window.innerWidth <= 1080 ? 79 : 240);
      }
      redrawStaticCenter();
    };
    const attachShellObservers = () => {
      const nextShell = document.querySelector<HTMLElement>(".app-shell");
      const nextSidebar = nextShell?.querySelector<HTMLElement>(".sidebar") || null;
      if (nextShell === shellElement && nextSidebar === sidebarElement) return;

      sidebarResizeObserver?.disconnect();
      sidebarClassObserver?.disconnect();
      shellElement = nextShell || null;
      sidebarElement = nextSidebar;
      updateSidebarWidth();

      if (sidebarElement && typeof ResizeObserver !== "undefined") {
        sidebarResizeObserver = new ResizeObserver(updateSidebarWidth);
        sidebarResizeObserver.observe(sidebarElement);
      }
      if (shellElement) {
        sidebarClassObserver = new MutationObserver(updateSidebarWidth);
        sidebarClassObserver.observe(shellElement, { attributes: true, attributeFilter: ["class"] });
      }
    };
    attachShellObservers();
    const shellDiscoveryObserver = new MutationObserver(attachShellObservers);
    const appRoot = document.getElementById("root") || document.body;
    shellDiscoveryObserver.observe(appRoot, { childList: true });
    window.addEventListener("resize", updateSidebarWidth, { passive: true });

    const render = (timeMs: number) => {
      if (!isVisible) {
        return;
      }

      frameCount++;

      // Normalize motion to elapsed time while bounding long wakeups after tab switches.
      const rawDt = Math.min(Math.max((timeMs - lastTime) / 16.67, 0.25), 3);
      lastTime = timeMs;
      smoothedDt = smoothedDt * 0.78 + rawDt * 0.22;
      const dt = smoothedDt;

      // Smooth mouse parallax lerp
      mouseOffsetX += (mouseTargetX - mouseOffsetX) * 0.06 * dt;
      mouseOffsetY += (mouseTargetY - mouseOffsetY) * 0.06 * dt;

      // Dynamic center tracking: align celestial core directly with active .main content
      let targetCenterBaseX = width * 0.5;
      if (!isMobile) {
        targetCenterBaseX = cachedSidebarWidth + (width - cachedSidebarWidth) * 0.5;
      }
      currentBaseX += (targetCenterBaseX - currentBaseX) * 0.08 * dt;

      // Central Solar Focus with gentle organic drift
      const t = timeMs * 0.001;
      const driftX = Math.sin(t * 0.24) * 4;
      const driftY = Math.cos(t * 0.20) * 3;
      const cx = currentBaseX + driftX + mouseOffsetX;
      const cy = height * (isMobile ? 0.38 : 0.42) + driftY + mouseOffsetY;

      ctx.clearRect(0, 0, width, height);
      ctx.save();

      // Cached atmosphere keeps large gradient allocation off hot render path.
      if (atmosphereCanvas) ctx.drawImage(atmosphereCanvas, 0, 0, width, height);

      // Narrow animated bands preserve depth without repainting full-screen gradients.
      if (!isMobile) {
        ctx.save();
        ctx.globalAlpha = 0.72;
        ctx.lineCap = "round";
        const auroraBands = [
          { base: height * 0.18, amplitude: 28, length: 0.0045, speed: 0.42, color: "rgba(56, 189, 248, 0.055)" },
          { base: height * 0.78, amplitude: 24, length: 0.0038, speed: -0.32, color: "rgba(192, 132, 252, 0.042)" },
        ];
        for (const band of auroraBands) {
          ctx.beginPath();
          for (let x = -40; x <= width + 40; x += 40) {
            const y = band.base
              + Math.sin(x * band.length + t * band.speed) * band.amplitude
              + Math.sin(x * band.length * 0.41 - t * band.speed * 0.63) * band.amplitude * 0.38;
            if (x === -40) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = band.color;
          ctx.lineWidth = 18;
          ctx.stroke();
        }
        ctx.restore();
      }

      for (const stream of telemetryStreams) {
        const drift = Math.sin(t * 0.32 + stream.phase) * (isMobile ? 2 : 5);
        if (stream.axis === "x") {
          stream.x += stream.speed * dt;
          if (stream.x - stream.length > width) stream.x = -stream.length;
          const y = stream.y + drift;
          ctx.beginPath();
          ctx.moveTo(stream.x - stream.length, y);
          ctx.lineTo(stream.x, y);
          ctx.strokeStyle = stream.color;
          ctx.globalAlpha = stream.alpha;
          ctx.lineWidth = 0.7;
          ctx.stroke();
        } else {
          stream.y += stream.speed * dt;
          if (stream.y - stream.length > height) stream.y = -stream.length;
          const x = stream.x + drift;
          ctx.beginPath();
          ctx.moveTo(x, stream.y - stream.length);
          ctx.lineTo(x, stream.y);
          ctx.strokeStyle = stream.color;
          ctx.globalAlpha = stream.alpha * 0.8;
          ctx.lineWidth = 0.65;
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1.0;

      // ======================================================================
      // 1. DEEP PARALLAX QUANTUM STARDUST & COSMIC EMBERS
      // ======================================================================
      for (let i = 0; i < stardust.length; i++) {
        const p = stardust[i];
        p.x = (p.x + p.vx * dt + width) % width;
        p.y = (p.y + p.vy * dt + height) % height;
        const curAlpha = p.baseAlpha * (0.6 + 0.4 * Math.sin(t * 1.5 + p.phase));

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.globalAlpha = curAlpha;
        ctx.fill();
      }
      ctx.globalAlpha = 1.0;

      // ======================================================================
      // 2. SOFT STELLAR BACKDROP AURA & COUNTER-NEBULA (Dual Spectral Aura)
      // ======================================================================
      if (auraSprite) {
        ctx.drawImage(auraSprite, cx - auraSpriteRadius, cy - auraSpriteRadius, auraSpriteRadius * 2, auraSpriteRadius * 2);
      }

      if (!isMobile) {
        const secX = cx + Math.cos(t * 0.14) * 160;
        const secY = cy + Math.sin(t * 0.11) * 110;
        if (cyanGlowSprite) {
          ctx.drawImage(cyanGlowSprite, secX - cyanGlowRadius, secY - cyanGlowRadius, cyanGlowRadius * 2, cyanGlowRadius * 2);
        }
      }

      // ======================================================================
      // 3. EXPANDING SONAR RADAR SWEEPS (Solana Mempool Acoustic Wavefronts)
      // ======================================================================
      for (let i = 0; i < sonarWaves.length; i++) {
        const wave = sonarWaves[i];
        wave.radius += wave.speed * dt;
        if (wave.radius > wave.maxRadius) {
          wave.radius = 0;
        }
        const waveRatio = wave.radius / wave.maxRadius;
        const waveAlpha = wave.alpha * Math.sin(waveRatio * Math.PI);
        if (waveAlpha <= 0.005) continue;

        ctx.beginPath();
        ctx.arc(cx, cy, wave.radius, 0, Math.PI * 2);
        ctx.strokeStyle = wave.color;
        ctx.globalAlpha = waveAlpha;
        ctx.lineWidth = wave.dashed ? 0.75 : 0.95;
        if (wave.dashed) {
          ctx.setLineDash([5, 10]);
        } else {
          ctx.setLineDash([]);
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.globalAlpha = 1.0;

      // Narrow rotating sweep makes orbit field read like live radar telemetry.
      const sweepRadius = Math.max(width, height) * 0.72;
      const sweepAngle = t * 0.16;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(sweepAngle);
      if (!isMobile) {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, sweepRadius, -0.035, 0.035);
        ctx.closePath();
        ctx.fillStyle = "rgba(56, 189, 248, 0.035)";
        ctx.globalAlpha = 0.58;
        ctx.fill();
      }
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(sweepRadius, 0);
      ctx.strokeStyle = "rgba(56, 189, 248, 0.22)";
      ctx.globalAlpha = isMobile ? 0.35 : 1;
      ctx.lineWidth = isMobile ? 0.5 : 0.7;
      ctx.stroke();
      ctx.restore();
      ctx.globalAlpha = 1.0;

      // ======================================================================
      // 5. HYPERDRIVE SHOOTING STARS / QUANTUM COMETS
      // ======================================================================
      for (let i = 0; i < shootingStars.length; i++) {
        const comet = shootingStars[i];
        if (!comet.active) {
          comet.timer -= dt;
          if (comet.timer <= 0) {
            comet.active = true;
            comet.x = Math.random() * width * 0.8;
            comet.y = Math.random() * height * 0.35;
            comet.alpha = 0.9;
          }
          continue;
        }

        comet.x += comet.vx * dt;
        comet.y += comet.vy * dt;
        comet.alpha -= 0.012 * dt;

        if (comet.alpha <= 0 || comet.x > width + 100 || comet.y > height + 100) {
          comet.active = false;
          comet.timer = (i + 1) * (isMobile ? 160 : 110) + Math.random() * 180;
          continue;
        }

        const tailFactor = comet.len / 18;
        const tailX = comet.x - comet.vx * tailFactor;
        const tailY = comet.y - comet.vy * tailFactor;

        const cometGrad = ctx.createLinearGradient(tailX, tailY, comet.x, comet.y);
        cometGrad.addColorStop(0, "transparent");
        cometGrad.addColorStop(0.7, comet.color);
        cometGrad.addColorStop(1, "#ffffff");

        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(comet.x, comet.y);
        ctx.strokeStyle = cometGrad;
        ctx.globalAlpha = comet.alpha;
        ctx.lineWidth = comet.size;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(comet.x, comet.y, comet.size * 1.2, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.globalAlpha = 1.0;
      }

      // ======================================================================
      // 6. 3D ASTROLABE ELLIPTICAL ORBITS, SCAN ARCS & HOROLOGICAL TICKS
      // ======================================================================
      for (let i = 0; i < orbits.length; i++) {
        const orb = orbits[i];
        orb.rotation += orb.rotationSpeed * dt;

        // Elliptical Orbit Track
        ctx.beginPath();
        ctx.ellipse(cx, cy, orb.rx, orb.ry, orb.rotation, 0, Math.PI * 2);
        ctx.strokeStyle = orb.color;
        ctx.lineWidth = orb.lineWidth;

        if (orb.dashed) {
          ctx.setLineDash(orb.dashPattern || [4, 10]);
        } else {
          ctx.setLineDash([]);
        }
        ctx.stroke();

        // Rotating Scan Arc
        if (orb.hasScanArc && orb.scanArcAngle !== undefined) {
          orb.scanArcAngle += (orb.scanArcSpeed || 0.01) * dt;
          const arcLen = orb.scanArcLength || 0.45;
          ctx.beginPath();
          ctx.ellipse(cx, cy, orb.rx, orb.ry, orb.rotation, orb.scanArcAngle, orb.scanArcAngle + arcLen);
          ctx.strokeStyle = orb.scanArcColor || orb.color;
          ctx.lineWidth = orb.lineWidth * 2.2;
          ctx.setLineDash([]);
          ctx.stroke();
        }

        // Astrolabe Precision Horological Graduation Ticks
        if (orb.hasGraduations && orb.graduationCount) {
          const cosRot = Math.cos(orb.rotation);
          const sinRot = Math.sin(orb.rotation);
          ctx.beginPath();
          for (let k = 0; k < orb.graduationCount; k++) {
            const ang = (k / orb.graduationCount) * Math.PI * 2;
            const cosA = Math.cos(ang);
            const sinA = Math.sin(ang);
            const ux = orb.rx * cosA;
            const uy = orb.ry * sinA;
            const px = cx + ux * cosRot - uy * sinRot;
            const py = cy + ux * sinRot + uy * cosRot;

            const isMajor = k % 4 === 0;
            const tickLen = isMajor ? 5.5 : 2.8;
            const radX = cosA * cosRot - sinA * sinRot;
            const radY = cosA * sinRot + sinA * cosRot;

            ctx.moveTo(px, py);
            ctx.lineTo(px + radX * tickLen, py + radY * tickLen);
          }
          ctx.strokeStyle = orb.graduationColor || "rgba(255, 215, 120, 0.32)";
          ctx.lineWidth = 0.75;
          ctx.setLineDash([]);
          ctx.stroke();
        }
      }
      ctx.setLineDash([]);

      // ======================================================================
      // 7. CALCULATE NODE COORDINATES & ADVANCE BEACONS
      // ======================================================================
      for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i];
        node.angle += node.speed * dt;
        const orb = orbits[node.orbitIndex];

        const cosAngle = Math.cos(node.angle);
        const sinAngle = Math.sin(node.angle);
        const cosRot = Math.cos(orb.rotation);
        const sinRot = Math.sin(orb.rotation);

        const unrotatedX = orb.rx * cosAngle;
        const unrotatedY = orb.ry * sinAngle;

        nodeCoords[i].x = cx + unrotatedX * cosRot - unrotatedY * sinRot;
        nodeCoords[i].y = cy + unrotatedX * sinRot + unrotatedY * cosRot;

        if (node.hasBeaconPing) {
          node.beaconPingRadius = (node.beaconPingRadius ?? 0) + 0.35 * dt;
          if (node.beaconPingRadius > 26) {
            node.beaconPingRadius = 0;
          }
        }
      }

      // ======================================================================
      // 8. CRYSTALLINE CONSTELLATION FACETS (Subtle Geometric Shading)
      // ======================================================================
      if (!isMobile) {
        ctx.beginPath();
        let facetCount = 0;
        for (let i = 0; i < nodes.length && facetCount < 8; i++) {
          const p1 = nodeCoords[i];
          for (let j = i + 1; j < nodes.length && facetCount < 8; j++) {
            const p2 = nodeCoords[j];
            const dx12 = p1.x - p2.x;
            const dy12 = p1.y - p2.y;
            if (dx12 * dx12 + dy12 * dy12 > 16900) continue; // > 130px

            for (let k = j + 1; k < nodes.length && facetCount < 8; k++) {
              const p3 = nodeCoords[k];
              const dx23 = p2.x - p3.x;
              const dy23 = p2.y - p3.y;
              const dx31 = p3.x - p1.x;
              const dy31 = p3.y - p1.y;
              if (dx23 * dx23 + dy23 * dy23 < 16900 && dx31 * dx31 + dy31 * dy31 < 16900) {
                ctx.moveTo(p1.x, p1.y);
                ctx.lineTo(p2.x, p2.y);
                ctx.lineTo(p3.x, p3.y);
                ctx.closePath();
                facetCount++;
              }
            }
          }
        }
        ctx.fillStyle = "rgba(56, 189, 248, 0.018)";
        ctx.fill();
      }

      // ======================================================================
      // 9. CONSTELLATION RAYS, BINARY STAR LINK & TRIANGULATION CHORDS
      // ======================================================================
      // A. Radial rays from center to nodes
      ctx.beginPath();
      for (let i = 0; i < nodes.length; i++) {
        if (nodes[i].connectToCenter) {
          ctx.moveTo(cx, cy);
          ctx.lineTo(nodeCoords[i].x, nodeCoords[i].y);
        }
      }
      ctx.strokeStyle = "rgba(255, 200, 80, 0.08)";
      ctx.lineWidth = 0.8;
      ctx.stroke();

      // B. Binary Star Energy Bridge (Luminous oscillating bond)
      for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i];
        if (node.isBinaryLeader && node.binaryPartnerIndex !== undefined) {
          const p1 = nodeCoords[i];
          const p2 = nodeCoords[node.binaryPartnerIndex];
          if (p1 && p2) {
            ctx.beginPath();
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
            ctx.strokeStyle = "rgba(192, 132, 252, 0.40)";
            ctx.lineWidth = 1.2;
            ctx.setLineDash([3, 5]);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        }
      }

      // C. Inter-node triangulation chords (3-tier distance batching without GC)
      if (!isMobile) {
        ctx.beginPath();
        for (let i = 0; i < nodes.length; i++) {
          const p1 = nodeCoords[i];
          for (let j = i + 1; j < nodes.length; j++) {
            const p2 = nodeCoords[j];
            const dx = p1.x - p2.x;
            const dy = p1.y - p2.y;
            const distSq = dx * dx + dy * dy;
            if (distSq < 7225) { // < 85px
              ctx.moveTo(p1.x, p1.y);
              ctx.lineTo(p2.x, p2.y);
            }
          }
        }
        ctx.lineWidth = 0.85;
        ctx.strokeStyle = "rgba(56, 189, 248, 0.13)";
        ctx.stroke();

        ctx.beginPath();
        for (let i = 0; i < nodes.length; i++) {
          const p1 = nodeCoords[i];
          for (let j = i + 1; j < nodes.length; j++) {
            const p2 = nodeCoords[j];
            const dx = p1.x - p2.x;
            const dy = p1.y - p2.y;
            const distSq = dx * dx + dy * dy;
            if (distSq >= 7225 && distSq < 18225) { // 85px - 135px
              ctx.moveTo(p1.x, p1.y);
              ctx.lineTo(p2.x, p2.y);
            }
          }
        }
        ctx.lineWidth = 0.6;
        ctx.strokeStyle = "rgba(56, 189, 248, 0.065)";
        ctx.stroke();

        ctx.beginPath();
        for (let i = 0; i < nodes.length; i++) {
          const p1 = nodeCoords[i];
          for (let j = i + 1; j < nodes.length; j++) {
            const p2 = nodeCoords[j];
            const dx = p1.x - p2.x;
            const dy = p1.y - p2.y;
            const distSq = dx * dx + dy * dy;
            if (distSq >= 18225 && distSq < 30625) { // 135px - 175px
              ctx.moveTo(p1.x, p1.y);
              ctx.lineTo(p2.x, p2.y);
            }
          }
        }
        ctx.lineWidth = 0.45;
        ctx.strokeStyle = "rgba(56, 189, 248, 0.025)";
        ctx.stroke();
      }

      // D. Laser Pulses streaming along center rays
      for (const pulse of pulses) {
        pulse.progress += pulse.speed * dt;
        if (pulse.progress >= 1) {
          pulse.progress = 0;
          pulse.nodeIndex = Math.floor(Math.random() * nodes.length);
          pulse.speed = 0.005 + Math.random() * 0.007;
        }

        const targetNode = nodeCoords[pulse.nodeIndex];
        if (!targetNode) continue;

        const p = pulse.progress;
        const px = targetNode.x + (cx - targetNode.x) * p;
        const py = targetNode.y + (cy - targetNode.y) * p;

        const tailP = Math.max(0, p - 0.10);
        const tx = targetNode.x + (cx - targetNode.x) * tailP;
        const ty = targetNode.y + (cy - targetNode.y) * tailP;

        const alpha = Math.sin(p * Math.PI);
        if (alpha <= 0.01) continue;

        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(px, py);
        ctx.strokeStyle = pulse.color;
        ctx.globalAlpha = alpha * 0.8;
        ctx.lineWidth = 1.6;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(px, py, 1.8, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.globalAlpha = alpha;
        ctx.fill();
        ctx.globalAlpha = 1.0;
      }

      // E. Inter-Node Network Data Packets (Photon packets gliding between nodes)
      for (let i = 0; i < networkPackets.length; i++) {
        const pkt = networkPackets[i];
        pkt.progress += pkt.speed * dt;
        if (pkt.progress >= 1) {
          pkt.progress = 0;
          pkt.fromNode = Math.floor(Math.random() * nodes.length);
          pkt.toNode = (pkt.fromNode + 1 + Math.floor(Math.random() * (nodes.length - 2))) % nodes.length;
        }

        const pA = nodeCoords[pkt.fromNode];
        const pB = nodeCoords[pkt.toNode];
        if (!pA || !pB) continue;

        const pr = pkt.progress;
        const pktX = pA.x + (pB.x - pA.x) * pr;
        const pktY = pA.y + (pB.y - pA.y) * pr;

        const tailPr = Math.max(0, pr - 0.08);
        const tailX = pA.x + (pB.x - pA.x) * tailPr;
        const tailY = pA.y + (pB.y - pA.y) * tailPr;

        const pktAlpha = Math.sin(pr * Math.PI);
        if (pktAlpha <= 0.01) continue;

        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(pktX, pktY);
        ctx.strokeStyle = pkt.color;
        ctx.globalAlpha = pktAlpha * 0.75;
        ctx.lineWidth = 1.4;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(pktX, pktY, 1.6, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.globalAlpha = pktAlpha;
        ctx.fill();
        ctx.globalAlpha = 1.0;
      }

      // ======================================================================
      // 10. CELESTIAL NODES, SATURN RINGS, BEACON PINGS, SATELLITES & BADGES
      // ======================================================================
      ctx.font = '7.5px "JetBrains Mono", monospace';
      ctx.textBaseline = "middle";

      for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i];
        const pt = nodeCoords[i];

        // Expanding Beacon Sonar Ping Ripple
        if (node.hasBeaconPing && node.beaconPingRadius !== undefined && node.beaconPingRadius > 0) {
          const pingAlpha = Math.max(0, 0.45 * (1 - node.beaconPingRadius / 26));
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, node.beaconPingRadius, 0, Math.PI * 2);
          ctx.strokeStyle = node.glowColor;
          ctx.globalAlpha = pingAlpha;
          ctx.lineWidth = 0.85;
          ctx.stroke();
          ctx.globalAlpha = 1.0;
        }

        // Glowing Outer Halo for prominent nodes
        const minHaloSize = isMobile ? 3.2 : 3.8;
        if (node.size >= minHaloSize) {
          const haloR = node.size * (1.7 + Math.sin(t * 1.8 + node.pulsePhase) * 0.25);
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, haloR, 0, Math.PI * 2);
          ctx.fillStyle = node.glowColor;
          ctx.fill();
        }

        // Saturn-like Celestial Gem Rings (Double layered)
        if (node.hasRings) {
          ctx.beginPath();
          ctx.ellipse(pt.x, pt.y, node.size * 2.3, node.size * 0.75, 0.42, 0, Math.PI * 2);
          ctx.strokeStyle = node.ringColor || "rgba(255, 215, 120, 0.48)";
          ctx.lineWidth = 0.9;
          ctx.stroke();

          ctx.beginPath();
          ctx.ellipse(pt.x, pt.y, node.size * 3.0, node.size * 0.95, 0.42, 0, Math.PI * 2);
          ctx.strokeStyle = "rgba(255, 255, 255, 0.18)";
          ctx.lineWidth = 0.5;
          ctx.stroke();
        }

        // Main Node Sphere
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, node.size, 0, Math.PI * 2);
        ctx.fillStyle = node.color;
        ctx.fill();

        // White Core Spark
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(1, node.size * 0.42), 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
        ctx.fill();

        // Micro Sub-Satellites
        for (let s = 0; s < satellites.length; s++) {
          const sat = satellites[s];
          if (sat.nodeIndex === i) {
            sat.angle += sat.speed * dt;
            const satX = pt.x + Math.cos(sat.angle) * sat.dist;
            const satY = pt.y + Math.sin(sat.angle) * (sat.dist * 0.55);

            ctx.beginPath();
            ctx.ellipse(pt.x, pt.y, sat.dist, sat.dist * 0.55, 0.2, 0, Math.PI * 2);
            ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
            ctx.lineWidth = 0.5;
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(satX, satY, sat.size, 0, Math.PI * 2);
            ctx.fillStyle = sat.color;
            ctx.fill();
          }
        }

        // Telemetry Micro-Badge with Main + Sub Monospace Badges
        if (node.label && !isMobile) {
          const labelX = pt.x + node.size + 8;
          const labelY = pt.y - (node.subLabel ? 4 : 0);

          // Tick leader line
          ctx.beginPath();
          ctx.moveTo(pt.x + node.size + 1, pt.y);
          ctx.lineTo(labelX - 3, pt.y);
          ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
          ctx.lineWidth = 0.75;
          ctx.stroke();

          // Main Text Label
          ctx.fillStyle = "rgba(235, 245, 255, 0.75)";
          ctx.fillText(node.label, labelX, labelY);

          // Sub-label (Tactical telemetry)
          if (node.subLabel) {
            ctx.fillStyle = "rgba(56, 189, 248, 0.55)";
            ctx.fillText(node.subLabel, labelX, labelY + 9);
          }
        }
      }

      // ======================================================================
      // 11. CENTRAL SOLAR STAR NUCLEUS (Prestigious 24K Gold Cyber Astrolabe)
      // ======================================================================
      const starRadius = isMobile ? 13 : 20;
      const starPulse = 1 + Math.sin(t * 1.8) * 0.05;
      const effectiveStarR = starRadius * starPulse;

      // A. Rotating Multi-Spectral Radial Sunbeams (12 beams)
      const beamCount = 12;
      const beamAngleBase = t * 0.04;
      ctx.beginPath();
      for (let b = 0; b < beamCount; b++) {
        const bang = beamAngleBase + (b / beamCount) * Math.PI * 2;
        const isLong = b % 2 === 0;
        const reach = effectiveStarR * (isLong ? 4.2 : 2.8);
        const bx = cx + Math.cos(bang) * reach;
        const by = cy + Math.sin(bang) * reach;
        ctx.moveTo(cx, cy);
        ctx.lineTo(bx, by);
      }
      ctx.strokeStyle = "rgba(255, 215, 120, 0.09)";
      ctx.lineWidth = 0.8;
      ctx.stroke();

      // B. Horological Gear Teeth & Chronometer Graduations around Inner Core
      const teethCount = isMobile ? 16 : 28;
      const toothR1 = effectiveStarR * 1.45;
      const toothR2 = effectiveStarR * 1.62;
      const gearRot = -t * 0.03;
      ctx.beginPath();
      for (let g = 0; g < teethCount; g++) {
        const gang = gearRot + (g / teethCount) * Math.PI * 2;
        const cosG = Math.cos(gang);
        const sinG = Math.sin(gang);
        ctx.moveTo(cx + cosG * toothR1, cy + sinG * toothR1);
        ctx.lineTo(cx + cosG * toothR2, cy + sinG * toothR2);
      }
      ctx.strokeStyle = "rgba(255, 215, 120, 0.28)";
      ctx.lineWidth = 0.85;
      ctx.stroke();

      // C. Concentric Accretion Rings
      ctx.beginPath();
      ctx.arc(cx, cy, effectiveStarR * 1.35, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255, 200, 80, 0.42)";
      ctx.lineWidth = 1.0;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, effectiveStarR * 1.95, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(56, 189, 248, 0.28)";
      ctx.lineWidth = 0.8;
      ctx.setLineDash([3, 7]);
      ctx.stroke();
      ctx.setLineDash([]);

      // D. Multi-Spectral Deep Amber Solar Corona (cached glow sprite)
      if (starGlowSprite) {
        ctx.drawImage(starGlowSprite, cx - starGlowRadius, cy - starGlowRadius, starGlowRadius * 2, starGlowRadius * 2);
      }

      // E. Stellar Firefly Resonance (Sparks)
      for (const sp of coreSparks) {
        sp.angle += sp.speed * dt;
        const distOffset = Math.sin(t * 2.2 + sp.angle) * 2.5;
        const currentDist = sp.baseDist + distOffset;
        const sx = cx + Math.cos(sp.angle) * currentDist;
        const sy = cy + Math.sin(sp.angle) * currentDist;

        ctx.beginPath();
        ctx.arc(sx, sy, sp.size, 0, Math.PI * 2);
        ctx.fillStyle = sp.color;
        ctx.globalAlpha = sp.alpha;
        ctx.fill();
        ctx.globalAlpha = 1.0;
      }

      // F. Anamorphic Lens Flare & Diamond Starburst
      const flareLen = effectiveStarR * (isMobile ? 2.4 : 3.4);
      const flareAngle = t * 0.06;
      const cosF = Math.cos(flareAngle);
      const sinF = Math.sin(flareAngle);

      // Primary Diamond Cross
      ctx.beginPath();
      ctx.moveTo(cx - flareLen * cosF, cy - flareLen * sinF);
      ctx.lineTo(cx + flareLen * cosF, cy + flareLen * sinF);
      ctx.moveTo(cx + flareLen * sinF, cy - flareLen * cosF);
      ctx.lineTo(cx - flareLen * sinF, cy + flareLen * cosF);
      ctx.strokeStyle = "rgba(255, 235, 160, 0.35)";
      ctx.lineWidth = 0.95;
      ctx.stroke();

      // Horizontal Anamorphic Golden Streak
      const streakLen = effectiveStarR * (isMobile ? 3.4 : 5.0);
      ctx.beginPath();
      ctx.moveTo(cx - streakLen, cy);
      ctx.lineTo(cx + streakLen, cy);
      ctx.strokeStyle = "rgba(255, 215, 100, 0.24)";
      ctx.lineWidth = 0.8;
      ctx.stroke();

      // G. Soft White Photon Nucleus
      ctx.beginPath();
      ctx.arc(cx, cy, effectiveStarR * 0.28, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255, 255, 255, 0.95)";
      ctx.fill();

      ctx.restore();

      if (!reducedMotion && isVisible) {
        animId = requestAnimationFrame(render);
      }
    };

    renderFrame = render;
    const onMotionPreferenceChange = (event: MediaQueryListEvent) => {
      reducedMotion = event.matches;
      cancelAnimationFrame(animId);
      animId = 0;
      lastTime = performance.now();
      smoothedDt = 1;
      if (reducedMotion) {
        render(lastTime);
      } else if (isVisible) {
        animId = requestAnimationFrame(render);
      }
    };
    motionQuery.addEventListener("change", onMotionPreferenceChange);

    if (reducedMotion) {
      render(performance.now());
    } else if (isVisible) {
      animId = requestAnimationFrame(render);
    }

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener("resize", resize);
      window.removeEventListener("resize", updateSidebarWidth);
      window.removeEventListener("mousemove", onPointerMove);
      window.removeEventListener("mouseleave", onPointerLeave);
      document.removeEventListener("visibilitychange", onVisibility);
      motionQuery.removeEventListener("change", onMotionPreferenceChange);
      shellDiscoveryObserver.disconnect();
      sidebarResizeObserver?.disconnect();
      sidebarClassObserver?.disconnect();
    };
  }, []);

  return (
    <div className="omni-quantum-backdrop" aria-hidden="true">
      {/* Subtle Tactical Matrix Grid */}
      <div className="oqb-cyber-grid" />

      {/* HTML5 High-Performance Armillary Celestial Canvas */}
      <canvas ref={canvasRef} className="oqb-canvas" />
    </div>
  );
});
