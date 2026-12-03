import React, { useMemo, useRef, useState, useEffect, Component } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, Float, Stars, Html, Line } from '@react-three/drei';
import * as THREE from 'three';
import { Shield, Cpu, AlertTriangle, CheckCircle2, Lock } from 'lucide-react';

const STATUS_COLORS = {
  healthy: '#3b82f6',
  active: '#22d3ee',
  warning: '#f59e0b',
  critical: '#f43f5e',
  protected: '#a78bfa',
};

function detectWebGL() {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(window.WebGLRenderingContext && (canvas.getContext('webgl') || canvas.getContext('experimental-webgl')));
  } catch {
    return false;
  }
}

class SceneErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

/**
 * Animated CSS orbital fallback when WebGL is unavailable.
 */
function CloudCommandCssFallback({ projects = [], selectedProjectId, onSelectProject }) {
  return (
    <div className="relative w-full h-full min-h-[380px] flex items-center justify-center overflow-hidden rounded-2xl hud-grid-bg bg-[#050b1b]">
      <div className="absolute w-72 h-72 rounded-full border border-cyan-500/20 animate-spin" style={{ animationDuration: '28s' }} />
      <div className="absolute w-52 h-52 rounded-full border border-violet-500/25 animate-spin" style={{ animationDuration: '18s', animationDirection: 'reverse' }} />

      <div className="css-cloud-float relative z-10 flex flex-col items-center justify-center w-32 h-32 rounded-full bg-gradient-to-br from-cyan-500/25 via-blue-600/20 to-violet-600/25 border border-cyan-400/50 neon-glow-cyan">
        <Shield className="w-10 h-10 text-cyan-300" />
        <span className="text-[10px] font-mono uppercase tracking-widest text-cyan-200 mt-1">Cloud Core</span>
      </div>

      <div className="absolute inset-4 flex flex-wrap items-center justify-around pointer-events-none">
        {projects.map((p) => {
          const isSelected = p.id === selectedProjectId;
          const color = isSelected ? STATUS_COLORS.active : STATUS_COLORS[p.status] || STATUS_COLORS.healthy;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => onSelectProject?.(p.id)}
              className="pointer-events-auto glass-panel px-3.5 py-2.5 rounded-xl text-left transition hover:scale-105"
              style={{ borderColor: color, boxShadow: isSelected ? `0 0 20px ${color}55` : undefined }}
            >
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: color }} />
                <span className="text-xs font-semibold text-white">{p.name}</span>
              </div>
              <div className="text-[11px] font-mono text-slate-300 mt-1">
                ${p.telemetry?.actualSpend ?? 0} / ${p.monthly_budget ?? 0}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function CentralCloudCore({ totalSpend, totalBudget }) {
  const outerRef = useRef();
  const innerRef = useRef();
  const ringRef = useRef();

  const particlePositions = useMemo(() => {
    const count = 160;
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      const radius = 2.0 + (i % 5) * 0.22;
      arr[i * 3] = Math.cos(angle) * radius;
      arr[i * 3 + 1] = Math.sin(i * 0.45) * 0.35;
      arr[i * 3 + 2] = Math.sin(angle) * radius;
    }
    return arr;
  }, []);

  useFrame((_, delta) => {
    if (outerRef.current) outerRef.current.rotation.y += delta * 0.22;
    if (innerRef.current) {
      innerRef.current.rotation.y -= delta * 0.35;
      innerRef.current.rotation.x += delta * 0.12;
    }
    if (ringRef.current) ringRef.current.rotation.z += delta * 0.18;
  });

  const utilizationRatio = totalBudget > 0 ? totalSpend / totalBudget : 0;
  const coreColor = utilizationRatio > 1 ? '#f43f5e' : utilizationRatio > 0.75 ? '#f59e0b' : '#22d3ee';

  return (
    <group position={[0, 0.3, 0]}>
      <Float speed={1.8} rotationIntensity={0.2} floatIntensity={0.35}>
        <mesh ref={outerRef}>
          <icosahedronGeometry args={[1.35, 1]} />
          <meshStandardMaterial color={coreColor} wireframe emissive={coreColor} emissiveIntensity={0.8} transparent opacity={0.65} />
        </mesh>

        <mesh ref={innerRef}>
          <octahedronGeometry args={[0.78, 0]} />
          <meshStandardMaterial color="#3b82f6" emissive={coreColor} emissiveIntensity={1.1} roughness={0.2} metalness={0.8} />
        </mesh>

        <mesh ref={ringRef} rotation={[Math.PI / 2.2, 0.2, 0]}>
          <torusGeometry args={[1.85, 0.025, 12, 64]} />
          <meshBasicMaterial color="#38bdf8" transparent opacity={0.55} />
        </mesh>

        {/* Floating Cloud Cluster Satellite Spheres */}
        {[
          [-0.75, 0.55, 0.4],
          [0.82, 0.48, -0.35],
          [0.15, 0.85, 0.5],
        ].map((pos, idx) => (
          <mesh key={idx} position={pos}>
            <sphereGeometry args={[0.24, 16, 16]} />
            <meshStandardMaterial color="#38bdf8" emissive="#22d3ee" emissiveIntensity={0.45} transparent opacity={0.75} />
          </mesh>
        ))}
      </Float>

      {/* Orbiting Data Particles */}
      <points>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" count={particlePositions.length / 3} array={particlePositions} itemSize={3} />
        </bufferGeometry>
        <pointsMaterial size={0.055} color="#67e8f9" transparent opacity={0.85} />
      </points>
    </group>
  );
}

function DataPulse({ start, end, color }) {
  const pulseRef = useRef();
  const progressRef = useRef(Math.random());

  useFrame((_, delta) => {
    progressRef.current = (progressRef.current + delta * 0.45) % 1;
    if (pulseRef.current) {
      const t = progressRef.current;
      pulseRef.current.position.set(
        THREE.MathUtils.lerp(start[0], end[0], t),
        THREE.MathUtils.lerp(start[1], end[1], t) + Math.sin(t * Math.PI) * 0.35,
        THREE.MathUtils.lerp(start[2], end[2], t)
      );
    }
  });

  return (
    <mesh ref={pulseRef}>
      <sphereGeometry args={[0.07, 10, 10]} />
      <meshBasicMaterial color={color} />
    </mesh>
  );
}

function ProjectNode({ project, position, isSelected, onSelect }) {
  const [hovered, setHovered] = useState(false);
  const meshRef = useRef();
  const ringRef = useRef();

  const statusColor = isSelected ? STATUS_COLORS.active : STATUS_COLORS[project.status] || STATUS_COLORS.healthy;

  useFrame((_, delta) => {
    if (meshRef.current) {
      meshRef.current.rotation.y += delta * (isSelected ? 1.1 : 0.45);
    }
    if (ringRef.current) {
      ringRef.current.rotation.z -= delta * 0.5;
    }
  });

  const spend = project.telemetry?.actualSpend ?? 0;
  const budget = project.monthly_budget ?? 0;
  const pct = project.telemetry?.percentageConsumed ?? 0;

  return (
    <group position={position}>
      {/* Connection beam to Central Cloud Core */}
      <Line points={[[0, 0, 0], [-position[0], 0.3 - position[1], -position[2]]]} color={statusColor} lineWidth={isSelected ? 2.4 : 1.2} transparent opacity={isSelected ? 0.85 : 0.35} />
      <DataPulse start={[0, 0, 0]} end={[-position[0], 0.3 - position[1], -position[2]]} color={statusColor} />

      <Float speed={2.2} rotationIntensity={0.15} floatIntensity={0.25}>
        <mesh
          ref={meshRef}
          scale={hovered || isSelected ? 1.24 : 1}
          onClick={(e) => {
            e.stopPropagation();
            onSelect?.(project.id);
          }}
          onPointerOver={(e) => {
            e.stopPropagation();
            setHovered(true);
            document.body.style.cursor = 'pointer';
          }}
          onPointerOut={() => {
            setHovered(false);
            document.body.style.cursor = 'auto';
          }}
        >
          <dodecahedronGeometry args={[0.48, 0]} />
          <meshStandardMaterial
            color={statusColor}
            emissive={statusColor}
            emissiveIntensity={isSelected || hovered ? 1.25 : 0.65}
            metalness={0.65}
            roughness={0.22}
          />
        </mesh>

        {/* Base Holo Platform Ring */}
        <mesh ref={ringRef} rotation={[Math.PI / 2, 0, 0]} position={[0, -0.58, 0]}>
          <ringGeometry args={[0.62, 0.76, 32]} />
          <meshBasicMaterial color={statusColor} side={THREE.DoubleSide} transparent opacity={isSelected ? 0.9 : 0.45} />
        </mesh>

        {/* Satellite resource orbs */}
        {Array.from({ length: Math.min(4, Math.max(1, project.telemetry?.resourceCount || 2)) }).map((_, idx) => {
          const ang = (idx / Math.min(4, Math.max(1, project.telemetry?.resourceCount || 2))) * Math.PI * 2;
          return (
            <mesh key={idx} position={[Math.cos(ang) * 0.85, 0.1, Math.sin(ang) * 0.85]}>
              <sphereGeometry args={[0.08, 12, 12]} />
              <meshStandardMaterial color="#e0f2fe" emissive={statusColor} emissiveIntensity={0.8} />
            </mesh>
          );
        })}

        {/* Floating HUD Label */}
        <Html position={[0, 0.92, 0]} center distanceFactor={9} zIndexRange={[10, 0]}>
          <button
            type="button"
            onClick={() => onSelect?.(project.id)}
            className={`px-2.5 py-1.5 rounded-lg border text-left transition whitespace-nowrap backdrop-blur-md ${
              isSelected
                ? 'bg-slate-950/90 border-cyan-400 shadow-[0_0_16px_rgba(34,211,238,0.45)]'
                : 'bg-slate-950/75 border-slate-700/80 hover:border-cyan-400/60'
            }`}
          >
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: statusColor }} />
              <span className="text-[11px] font-semibold text-white">{project.name}</span>
              <span className="text-[10px] font-mono text-slate-300">{pct}%</span>
            </div>
            <div className="text-[10px] font-mono text-cyan-300">
              ${spend} / ${budget}
            </div>
          </button>
        </Html>
      </Float>
    </group>
  );
}

function CameraController({ targetPosition }) {
  const { camera } = useThree();
  const controlsRef = useRef();
  const desiredLookAt = useMemo(() => new THREE.Vector3(...targetPosition), [targetPosition]);

  useFrame((_, delta) => {
    if (controlsRef.current) {
      controlsRef.current.target.lerp(desiredLookAt, Math.min(1, delta * 3.5));
      controlsRef.current.update();
    }
    const desiredCamPos = new THREE.Vector3(targetPosition[0] * 0.6, targetPosition[1] + 3.4, targetPosition[2] + 7.2);
    if (targetPosition[0] !== 0 || targetPosition[2] !== 0) {
      camera.position.lerp(desiredCamPos, Math.min(1, delta * 2.2));
    }
  });

  return <OrbitControls ref={controlsRef} enablePan={false} minDistance={4.5} maxDistance={15} maxPolarAngle={Math.PI / 1.9} />;
}

export function CloudCommandScene({
  projects = [],
  selectedProjectId = null,
  onSelectProject,
  totalSpend = 0,
  totalBudget = 100,
  compact = false,
}) {
  const [webglReady, setWebglReady] = useState(true);

  useEffect(() => {
    setWebglReady(detectWebGL());
  }, []);

  const nodePositions = useMemo(() => {
    const count = Math.max(1, projects.length);
    const radius = compact ? 3.5 : 4.2;
    return projects.map((p, idx) => {
      const angle = (idx / count) * Math.PI * 2 - Math.PI / 4;
      return {
        project: p,
        position: [Math.cos(angle) * radius, (idx % 2 === 0 ? 0.25 : -0.2), Math.sin(angle) * radius],
      };
    });
  }, [projects, compact]);

  const selectedNode = nodePositions.find((n) => n.project.id === selectedProjectId);
  const cameraTarget = selectedNode ? selectedNode.position : [0, 0.2, 0];

  const fallback = (
    <CloudCommandCssFallback projects={projects} selectedProjectId={selectedProjectId} onSelectProject={onSelectProject} />
  );

  if (!webglReady) return fallback;

  return (
    <div className="relative w-full h-full min-h-[380px] rounded-2xl overflow-hidden bg-[#030712]">
      <SceneErrorBoundary fallback={fallback}>
        <Canvas
          camera={{ position: [0, 3.8, compact ? 8.2 : 9.4], fov: 46 }}
          dpr={[1, 1.75]}
          onPointerMissed={() => onSelectProject?.(null)}
        >
          <color attach="background" args={['#030712']} />
          <fog attach="fog" args={['#030712', 11, 24]} />

          <ambientLight intensity={0.45} />
          <pointLight position={[0, 4, 2]} intensity={2.2} color="#22d3ee" />
          <pointLight position={[-6, -2, -4]} intensity={1.2} color="#8b5cf6" />

          <Stars radius={35} depth={25} count={900} factor={2.5} saturation={0.4} fade speed={0.5} />

          <CentralCloudCore totalSpend={totalSpend} totalBudget={totalBudget} />

          {nodePositions.map(({ project, position }) => (
            <ProjectNode
              key={project.id}
              project={project}
              position={position}
              isSelected={project.id === selectedProjectId}
              onSelect={onSelectProject}
            />
          ))}

          <CameraController targetPosition={cameraTarget} />
        </Canvas>
      </SceneErrorBoundary>

      {/* Subtle Bottom Legend */}
      <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-300">
        <div className="flex flex-wrap items-center gap-3 px-3 py-1.5 rounded-full bg-slate-950/75 border border-slate-800/90 backdrop-blur-md">
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-blue-500" />Healthy</span>
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-cyan-400" />Selected</span>
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-amber-500" />Warning</span>
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-rose-500" />Critical</span>
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-violet-400" />Protected</span>
        </div>
        <div className="hidden sm:block px-3 py-1 rounded-full bg-slate-950/75 border border-slate-800/90 text-slate-400">
          Drag to orbit · Scroll to zoom · Click a node to focus
        </div>
      </div>
    </div>
  );
}
