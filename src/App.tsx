import React, { useRef, useState, useEffect, useMemo, Suspense } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import {
    OrbitControls,
    Sparkles,
    useTexture,
    Float,
    Environment,
    PerspectiveCamera,
    Text,
    Stars
} from '@react-three/drei';
import * as THREE from 'three';
import { FilesetResolver, GestureRecognizer, DrawingUtils } from '@mediapipe/tasks-vision';

// --- 配置区域 (保持您的62张照片配置) ---
const CONFIG = {
    colors: {
        background: '#020205', 
        treeParticles: '#ff0044', // 红色树
        star: '#ffaa00',
        ribbon: '#ffdd55',
    },
    counts: {
        foliage: 35000, 
        photos: 62, // 62 张照片
    },
    tree: {
        height: 38,
        radiusBase: 16,
    },
    // 🎵 音乐播放列表配置 (本地模式)
    // 请确保您的 public/mp3 文件夹下有对应的文件名，或者修改这里的 url 匹配您的文件名
    playlist: [
        { 
            title: "ChristmasList 🎄", 
            url: "/mp3/ChristmasList.mp3" // 对应 public/mp3/song2.mp3
        },
        { 
            title: "Golden Hour 🌆", 
            url: "/mp3/GoldenHour.mp3" // 对应 public/mp3/song1.mp3
        },
        { 
            title: "Letter To My 13 Year Old Self ✉️", 
            url: "/mp3/Laufey.mp3" // 对应 public/mp3/song3.mp3
        }
    ]
};

// =============================
// 1. AI 逻辑 & 状态管理 & Debug UI
// =============================
const GestureContext = React.createContext<{
    gesture: string;
    handPos: { x: number, y: number };
    scaleGesture: string;
    cursor: React.MutableRefObject<{ x: number, y: number, visible: boolean }>;
    isGrabbing: boolean;
    status: string;
    showDebug: boolean;
    setShowDebug: (show: boolean) => void;
}>({ 
    gesture: 'None', 
    handPos: { x: 0, y: 0 }, 
    scaleGesture: 'None', 
    cursor: { current: { x: 0, y: 0, visible: false } } as any, 
    isGrabbing: false, 
    status: 'Init', 
    showDebug: true, 
    setShowDebug: () => {}
});

const GestureProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [gesture, setGesture] = useState('None');
    const [handPos, setHandPos] = useState({ x: 0, y: 0 });
    const [scaleGesture, setScaleGesture] = useState('None');
    
    const cursorRef = useRef({ x: 0, y: 0, visible: false });
    
    const [isGrabbing, setIsGrabbing] = useState(false);
    const [status, setStatus] = useState('🔍 初始化 AI 引擎...');
    const [showDebug, setShowDebug] = useState(true);
    
    const recognizerRef = useRef<GestureRecognizer | null>(null);
    const videoRef = useRef<HTMLVideoElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const lastVideoTimeRef = useRef(-1);
    const requestRef = useRef<number>();

    useEffect(() => {
        let mounted = true;

        const setupAI = async () => {
            try {
                setStatus('⬇️ 正在下载模型 (约10MB)...');
                const vision = await FilesetResolver.forVisionTasks(
                    "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.0/wasm"
                );
                
                if (!mounted) return;

                setStatus('⚙️ 配置 GPU 加速...');
                recognizerRef.current = await GestureRecognizer.createFromOptions(vision, {
                    baseOptions: {
                        modelAssetPath: "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task",
                        delegate: "GPU"
                    },
                    runningMode: "VIDEO",
                    numHands: 2
                });

                setStatus('📸 请求摄像头权限...');
                const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
                
                if (videoRef.current) {
                    videoRef.current.srcObject = stream;
                    videoRef.current.onloadeddata = () => {
                        setStatus('✨ AI 就绪! 请展示双手 🖐️🖐️');
                        predict();
                    };
                }

            } catch (err: any) {
                console.error(err);
                setStatus(`❌ 错误: ${err.message || '请检查网络或摄像头'}`);
            }
        };

        setupAI();

        const predict = () => {
            if (!mounted) return;
            if (recognizerRef.current && videoRef.current && videoRef.current.readyState >= 2 && canvasRef.current) {
                const now = Date.now();
                if (videoRef.current.currentTime !== lastVideoTimeRef.current) {
                    lastVideoTimeRef.current = videoRef.current.currentTime;
                    
                    const result = recognizerRef.current.recognizeForVideo(videoRef.current, now);

                    const ctx = canvasRef.current.getContext('2d');
                    if (ctx) {
                        ctx.save();
                        ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
                        canvasRef.current.width = videoRef.current.videoWidth;
                        canvasRef.current.height = videoRef.current.videoHeight;
                        
                        if (result.landmarks) {
                            const drawingUtils = new DrawingUtils(ctx);
                            result.landmarks.forEach((landmarks, index) => {
                                const color = index === 0 ? "#00FF00" : "#00FFFF";
                                drawingUtils.drawConnectors(landmarks, GestureRecognizer.HAND_CONNECTIONS, { color: color, lineWidth: 3 });
                                drawingUtils.drawLandmarks(landmarks, { color: "#FF0000", lineWidth: 1 });
                            });
                        }
                        ctx.restore();
                    }

                    let g1 = 'None';
                    let pos1 = { x: 0, y: 0 };
                    let g2 = 'None';
                    let grabbing = false;

                    if (result.landmarks && result.landmarks.length > 0) {
                        cursorRef.current.visible = true;
                        const centerPalm = result.landmarks[0][9]; 
                        const targetX = (0.5 - centerPalm.x) * 3.0;
                        const targetY = (0.5 - centerPalm.y) * 3.0;
                        
                        cursorRef.current.x = THREE.MathUtils.lerp(cursorRef.current.x, targetX, 0.1);
                        cursorRef.current.y = THREE.MathUtils.lerp(cursorRef.current.y, targetY, 0.1);
                    } else {
                        cursorRef.current.visible = false;
                    }

                    if (result.gestures.length > 0) {
                        const top1 = result.gestures[0][0];
                        const finger1 = result.landmarks[0][9];
                        const indexTip = result.landmarks[0][8]; 
                        const thumbTip = result.landmarks[0][4];

                        if (top1.score > 0.5) {
                            g1 = top1.categoryName;
                            pos1 = { x: (finger1.x - 0.5) * -3, y: (finger1.y - 0.5) * -3 };
                        }

                        // 计算捏合
                        const dist = Math.hypot(indexTip.x - thumbTip.x, indexTip.y - thumbTip.y);
                        const pinch = dist < 0.05;

                        // ✅ 修改：移除 Pointing_Up 抓取，只允许 Pinch (捏合) 或 Closed_Fist (握拳)
                        if (pinch || g1 === 'Closed_Fist') {
                            grabbing = true;
                        }

                        if (result.gestures.length > 1) {
                            const top2 = result.gestures[1][0];
                            if (top2.score > 0.5) {
                                g2 = top2.categoryName;
                            }
                        }
                    }

                    setGesture(g1);
                    setHandPos(pos1);
                    setScaleGesture(g2);
                    setIsGrabbing(grabbing);
                }
            }
            requestRef.current = requestAnimationFrame(predict);
        };

        return () => {
            mounted = false;
            if (requestRef.current) cancelAnimationFrame(requestRef.current);
            if (videoRef.current && videoRef.current.srcObject) {
                const stream = videoRef.current.srcObject as MediaStream;
                stream.getTracks().forEach(t => t.stop());
            }
        };
    }, []);

    return (
        <GestureContext.Provider value={{ gesture, handPos, scaleGesture, cursor: cursorRef, isGrabbing, status, showDebug, setShowDebug }}>
            {children}
            <div style={
                showDebug ? {
                    position: 'absolute', bottom: 20, right: 20, width: '240px', height: '180px',
                    borderRadius: '12px', overflow: 'hidden', border: '2px solid rgba(255, 255, 255, 0.3)',
                    background: '#000', zIndex: 100, boxShadow: '0 0 20px rgba(0,0,0,0.5)',
                    opacity: 1, pointerEvents: 'auto', transition: 'all 0.3s ease'
                } : {
                    position: 'absolute', bottom: 5, right: 5, width: '1px', height: '1px',
                    overflow: 'hidden', border: 'none', background: 'transparent', zIndex: -1,
                    opacity: 0, pointerEvents: 'none'
                }
            }>
                <div style={{
                    position: 'absolute', top: 0, left: 0, width: '100%', 
                    background: 'rgba(0,0,0,0.6)', color: '#0f0', fontSize: '11px', fontWeight: 'bold',
                    padding: '4px 8px', zIndex: 102
                }}>
                    ● AI ACTIVE | Hand 1: Green | Hand 2: Cyan
                </div>
                <video ref={videoRef} autoPlay playsInline muted style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' }} />
                <canvas ref={canvasRef} style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)', zIndex: 101 }} />
            </div>
        </GestureContext.Provider>
    );
};

// =============================
// 2. 视觉组件
// =============================

// 🖐 手部光标
const HandCursor = () => {
    const { cursor, isGrabbing } = React.useContext(GestureContext);
    const { viewport } = useThree();
    const ref = useRef<THREE.Group>(null);

    useFrame((state, delta) => {
        if (ref.current) {
            const x = (cursor.current.x * viewport.width) / 2;
            const y = (cursor.current.y * viewport.height) / 2;
            
            ref.current.position.lerp(new THREE.Vector3(x, y, 25), delta * 25);
            ref.current.visible = cursor.current.visible;

            const targetScale = isGrabbing ? 0.5 : 1.0;
            ref.current.scale.setScalar(THREE.MathUtils.lerp(ref.current.scale.x, targetScale, delta * 15));
        }
    });

    return (
        <group ref={ref}>
            <mesh>
                <ringGeometry args={[0.5, 0.7, 32]} />
                <meshBasicMaterial color={isGrabbing ? "#ffff00" : "#00ff88"} transparent opacity={0.8} />
            </mesh>
            <pointLight intensity={2} distance={3} color={isGrabbing ? "#ffff00" : "#00ff88"} />
        </group>
    );
};

// 🧠 交互上下文
const InteractionContext = React.createContext<{
    interactionRef: React.MutableRefObject<{
        hoveredId: number | null;
        lockedId: number | null;
        cursorPos: THREE.Vector3;
    }>
} | null>(null);

const InteractionManager: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { cursor, isGrabbing } = React.useContext(GestureContext);
    const { camera, raycaster, viewport } = useThree();
    
    const interactionRef = useRef({
        hoveredId: null as number | null,
        lockedId: null as number | null,
        cursorPos: new THREE.Vector3()
    });

    const vec = useMemo(() => new THREE.Vector2(), []);

    useFrame(() => {
        const x = (cursor.current.x * viewport.width) / 2;
        const y = (cursor.current.y * viewport.height) / 2;
        interactionRef.current.cursorPos.set(x, y, 25);

        if (interactionRef.current.lockedId === null) {
            vec.set(cursor.current.x, cursor.current.y);
            raycaster.setFromCamera(vec, camera);
            
            const intersects = raycaster.intersectObjects(camera.parent?.children || [], true);
            const hit = intersects.find(i => i.object.name === 'photo-hitbox');
            
            interactionRef.current.hoveredId = hit ? hit.object.userData.id : null;

            if (isGrabbing && interactionRef.current.hoveredId !== null) {
                interactionRef.current.lockedId = interactionRef.current.hoveredId;
            }
        } else {
            if (!isGrabbing) {
                interactionRef.current.lockedId = null;
            }
        }
    });

    return (
        <InteractionContext.Provider value={{ interactionRef }}>
            {children}
        </InteractionContext.Provider>
    );
};

// 核心：树粒子
const TreeParticles: React.FC = () => {
    const { gesture } = React.useContext(GestureContext);
    const meshRef = useRef<THREE.InstancedMesh>(null);
    const count = CONFIG.counts.foliage;
    
    const { treePos, dispersedPos, treeColors, scales } = useMemo(() => {
        const tPos = new Float32Array(count * 3);
        const dPos = new Float32Array(count * 3);
        const tCols = new Float32Array(count * 3);
        const scs = new Float32Array(count);
        
        const baseColor = new THREE.Color(CONFIG.colors.treeParticles);
        const tempColor = new THREE.Color();

        for(let i=0; i<count; i++) {
            const i3 = i*3;
            const yNorm = Math.pow(Math.random(), 1.5);
            const y = yNorm * CONFIG.tree.height - CONFIG.tree.height/2;
            const r = (1 - yNorm) * CONFIG.tree.radiusBase * Math.sqrt(Math.random());
            const theta = Math.random() * Math.PI * 2;
            tPos[i3] = r * Math.cos(theta);
            tPos[i3+1] = y;
            tPos[i3+2] = r * Math.sin(theta);

            let hx, hy, hz;
            while(true) {
                hx = (Math.random() - 0.5) * 2.5; 
                hy = (Math.random() - 0.5) * 2.5;
                hz = (Math.random() - 0.5) * 2.5;
                const a = hx*hx + 2.25*hz*hz + hy*hy - 1;
                if (a*a*a - hx*hx*hy*hy*hy - 0.1125*hz*hz*hy*hy*hy <= 0) break;
            }
            dPos[i3] = hx * 28; 
            dPos[i3+1] = hy * 26 - 2; 
            dPos[i3+2] = hz * 28;

            tempColor.copy(baseColor);
            const noise = (Math.random() - 0.5) * 0.4;
            tempColor.r += noise * 0.1; tempColor.g += noise; tempColor.b += noise * 0.1;
            tCols[i3] = tempColor.r; tCols[i3+1] = tempColor.g; tCols[i3+2] = tempColor.b;
            scs[i] = Math.random() * 0.15 + 0.05;
        }
        return { treePos: tPos, dispersedPos: dPos, treeColors: tCols, scales: scs };
    }, [count]);

    const dummy = useMemo(() => new THREE.Object3D(), []);
    const currentPos = useMemo(() => new Float32Array(treePos), [treePos]);

    useFrame((state, delta) => {
        if (!meshRef.current) return;

        const isDispersed = gesture === 'Open_Palm';
        const targetPos = isDispersed ? dispersedPos : treePos;
        const speed = isDispersed ? 3 : 4;

        const geometry = meshRef.current.geometry;
        if (geometry && geometry.attributes.instanceColor) {
             geometry.attributes.instanceColor.needsUpdate = true;
        }

        for(let i=0; i<count; i++) {
            const i3 = i*3;
            currentPos[i3] = THREE.MathUtils.lerp(currentPos[i3], targetPos[i3], delta * speed);
            currentPos[i3+1] = THREE.MathUtils.lerp(currentPos[i3+1], targetPos[i3+1], delta * speed);
            currentPos[i3+2] = THREE.MathUtils.lerp(currentPos[i3+2], targetPos[i3+2], delta * speed);

            dummy.position.set(currentPos[i3], currentPos[i3+1], currentPos[i3+2]);
            if (isDispersed) { 
                dummy.rotation.x += delta * 0.5; 
                dummy.rotation.y += delta * 0.5; 
            } else { 
                dummy.rotation.set(0,0,0); 
            }
            dummy.scale.setScalar(scales[i]);
            dummy.updateMatrix();
            meshRef.current.setMatrixAt(i, dummy.matrix);
        }
        
        meshRef.current.instanceMatrix.needsUpdate = true;
    });

    return (
        <instancedMesh ref={meshRef} args={[undefined, undefined, count]}>
            <instancedBufferAttribute attach="instanceColor" args={[treeColors, 3]} />
            <dodecahedronGeometry args={[0.8, 0]} /> 
            <meshStandardMaterial toneMapped={false} roughness={0.4} vertexColors={true} color="#ffffff" emissive={CONFIG.colors.treeParticles} emissiveIntensity={0.3} />
        </instancedMesh>
    );
};

// BlingParticles
const BlingParticles: React.FC = () => {
    const { gesture } = React.useContext(GestureContext);
    const isExploded = gesture === 'Open_Palm';
    const burstColor = '#ffffff';
    const ambientColor = CONFIG.colors.ribbon;

    return (
        <group>
            <Sparkles count={150} scale={[25, 38, 25]} size={15} speed={0.4} opacity={1} color="#ffffff" />
            {isExploded && (
                <>
                    <Sparkles count={800} scale={[45, 45, 45]} size={30} speed={1.5} opacity={1} color={burstColor} />
                    <Sparkles count={500} scale={[50, 50, 50]} size={15} speed={2} opacity={0.8} color={ambientColor} noise={50} />
                </>
            )}
            <Sparkles count={300} scale={[30, 30, 30]} size={5} speed={2} opacity={0.5} color={ambientColor} noise={20} />
        </group>
    );
};

// RibbonBling
const RibbonBling: React.FC = () => {
    const { gesture } = React.useContext(GestureContext);
    const isExploded = gesture === 'Open_Palm'; 
    const count = 20000; 
    
    const { positions, randoms } = useMemo(() => {
        const pos = new Float32Array(count * 3);
        const rnd = new Float32Array(count);
        const turns = 8; 
        const height = CONFIG.tree.height;
        const radiusBase = CONFIG.tree.radiusBase + 3;
        for(let i=0; i<count; i++) {
            const t = Math.random(); 
            const yBase = t * height - height / 2;
            const rBase = (1 - t) * radiusBase;
            const theta = t * Math.PI * 2 * turns;
            const x0 = rBase * Math.cos(theta);
            const z0 = rBase * Math.sin(theta);
            const spread = 2.5; 
            pos[i*3] = x0 + (Math.random() - 0.5) * spread;
            pos[i*3+1] = yBase + (Math.random() - 0.5) * spread;
            pos[i*3+2] = z0 + (Math.random() - 0.5) * spread;
            rnd[i] = Math.random();
        }
        return { positions: pos, randoms: rnd };
    }, []);

    const matRef = useRef<THREE.ShaderMaterial>(null);
    
    const uniforms = useMemo(() => ({
        uTime: { value: 0 },
        uColor: { value: new THREE.Color('#FFD700') },
        uAlpha: { value: 0 }
    }), []);

    useFrame((state, delta) => {
        if (matRef.current) {
            matRef.current.uniforms.uTime.value = state.clock.elapsedTime;
            const targetAlpha = isExploded ? 1.0 : 0.0;
            matRef.current.uniforms.uAlpha.value = THREE.MathUtils.lerp(matRef.current.uniforms.uAlpha.value, targetAlpha, delta * 3);
        }
    });

    return (
        <points>
            <bufferGeometry>
                <bufferAttribute attach="attributes-position" args={[positions, 3]} />
                <bufferAttribute attach="attributes-aRandom" args={[randoms, 1]} />
            </bufferGeometry>
            <shaderMaterial
                ref={matRef}
                transparent depthWrite={false} blending={THREE.AdditiveBlending}
                uniforms={uniforms}
                vertexShader={`uniform float uTime; attribute float aRandom; varying float vAlpha; void main() { vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition; float twinkle = sin(uTime * 50.0 + aRandom * 100.0); float size = 300.0 * (0.6 + 0.4 * twinkle); gl_PointSize = size * (1.0 / -mvPosition.z); vAlpha = 0.6 + 0.4 * sin(uTime * 25.0 + aRandom * 50.0); }`}
                fragmentShader={`uniform vec3 uColor; uniform float uAlpha; varying float vAlpha; void main() { if (uAlpha < 0.01) discard; vec2 uv = gl_PointCoord - 0.5; float dist = length(uv); float star = 0.1 / (abs(uv.x * uv.y) + 0.05); float core = 1.0 - smoothstep(0.0, 0.5, dist); float strength = (star + core * 3.0) * uAlpha * vAlpha; if (dist > 0.5) discard; gl_FragColor = vec4(uColor * 12.0, strength); }`}
            />
        </points>
    );
};

// LightRibbon
const LightRibbon: React.FC = () => {
    const { gesture } = React.useContext(GestureContext);
    const isExploded = gesture === 'Open_Palm'; 

    const curve = useMemo(() => {
        const points = [];
        const turns = 8;
        const height = CONFIG.tree.height;
        const radiusBase = CONFIG.tree.radiusBase + 3; 
        for (let i = 0; i <= 100; i++) {
            const t = i / 100;
            const y = t * height - height / 2;
            const r = (1 - t) * radiusBase;
            const theta = t * Math.PI * 2 * turns;
            points.push(new THREE.Vector3(r * Math.cos(theta), y, r * Math.sin(theta)));
        }
        return new THREE.CatmullRomCurve3(points);
    }, []);

    const materialRef = useRef<THREE.ShaderMaterial>(null);
    
    const uniforms = useMemo(() => ({
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(CONFIG.colors.ribbon) },
        uBoost: { value: 1.0 }
    }), []);

    useFrame((state, delta) => {
        if (materialRef.current) {
            materialRef.current.uniforms.uTime.value = state.clock.elapsedTime;
            const targetColor = new THREE.Color(CONFIG.colors.ribbon);
            materialRef.current.uniforms.uColor.value.lerp(targetColor, delta * 2);
            const targetBoost = isExploded ? 6.0 : 1.5;
            materialRef.current.uniforms.uBoost.value = THREE.MathUtils.lerp(materialRef.current.uniforms.uBoost.value, targetBoost, delta * 4);
        }
    });

    return (
        <mesh>
            <tubeGeometry args={[curve, 150, 0.08, 8, false]} />
            <shaderMaterial
                ref={materialRef}
                transparent={true} depthWrite={false} blending={THREE.AdditiveBlending}
                uniforms={uniforms}
                vertexShader={`varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`}
                fragmentShader={`uniform float uTime; uniform vec3 uColor; uniform float uBoost; varying vec2 vUv; void main() { float flow = sin(vUv.x * 12.0 - uTime * 3.0); float blink = sin(uTime * 10.0 + vUv.x * 20.0); blink = smoothstep(0.0, 1.0, blink); float intensity = (smoothstep(0.0, 0.8, flow) + 0.2) * (0.6 + blink * 0.8); float fade = smoothstep(0.0, 0.1, vUv.x) * (1.0 - smoothstep(0.9, 1.0, vUv.x)); gl_FragColor = vec4(uColor * intensity * uBoost, 0.8 * fade); }`}
            />
        </mesh>
    );
};

// 单张拍立得 (抓取飞向中心)
const Polaroid: React.FC<{ url: string; pos: THREE.Vector3; rot: THREE.Euler; index: number }> = ({ url, pos, rot, index }) => {
    const { gesture, cursor } = React.useContext(GestureContext);
    const context = React.useContext(InteractionContext);
    const ref = useRef<THREE.Group>(null);
    const texture = useTexture(url);
    const aspect = index % 2 === 0 ? 0.8 : 1.2;
    
    const { camera, viewport } = useThree();

    const state = useRef({
        isGrabbed: false,
        targetPos: new THREE.Vector3()
    });

    useFrame((_, delta) => {
        if (!ref.current || !context) return;

        const { lockedId } = context.interactionRef.current;
        state.current.isGrabbed = (lockedId === index);
        const isDispersed = gesture === 'Open_Palm';
        
        let targetPos = pos;

        if (state.current.isGrabbed) {
            // 抓取时
            const worldCursorPos = new THREE.Vector3(
                (cursor.current.x * viewport.width) / 2,
                (cursor.current.y * viewport.height) / 2,
                40 
            );
            
            if (ref.current.parent) {
                ref.current.parent.worldToLocal(worldCursorPos);
                targetPos = worldCursorPos;
            }
            
            ref.current.scale.lerp(new THREE.Vector3(4, 4, 4), delta * 10);
            
            const targetQuaternion = new THREE.Quaternion();
            const currentQuaternion = ref.current.quaternion.clone();
            ref.current.lookAt(camera.position);
            targetQuaternion.copy(ref.current.quaternion);
            ref.current.quaternion.copy(currentQuaternion);
            ref.current.quaternion.slerp(targetQuaternion, delta * 15);
            
        } else {
            // 正常状态
            ref.current.scale.lerp(new THREE.Vector3(1, 1, 1), delta * 5);
            
            ref.current.rotation.x = THREE.MathUtils.lerp(ref.current.rotation.x, rot.x, delta * 5);
            ref.current.rotation.y = THREE.MathUtils.lerp(ref.current.rotation.y, rot.y, delta * 5);
            ref.current.rotation.z = THREE.MathUtils.lerp(ref.current.rotation.z, rot.z, delta * 5);
        }

        const speed = state.current.isGrabbed ? 10 : 3;
        ref.current.position.lerp(targetPos, delta * speed);
        
        if (isDispersed && !state.current.isGrabbed) {
             ref.current.position.y += Math.sin(_.clock.elapsedTime + index) * 0.02;
             ref.current.rotation.z += delta * 0.5;
        }
    });

    return (
        <group ref={ref} position={pos} rotation={rot}>
            <mesh name="photo-hitbox" userData={{ id: index }} visible={false}>
                <planeGeometry args={[3.5, 4.0]} /> 
                <meshBasicMaterial />
            </mesh>
            <mesh position={[0,0,-0.02]}>
                <planeGeometry args={[1.2 * aspect + 0.2, 1.4 + 0.4]} />
                <meshStandardMaterial color="#fff" roughness={0.5} />
            </mesh>
            <mesh>
                <planeGeometry args={[1.2 * aspect, 1.4]} />
                <meshBasicMaterial map={texture} toneMapped={false} side={THREE.DoubleSide} />
            </mesh>
        </group>
    );
};

const PhotoGallery: React.FC = () => {
    const photos = useMemo(() => {
        const arr = [];
        for(let i=1; i<=CONFIG.counts.photos; i++) {
            const t = i / CONFIG.counts.photos;
            const yNorm = t * 0.95; 
            const r = (1 - yNorm) * (CONFIG.tree.radiusBase + 2);
            const theta = t * Math.PI * 30; 
            const x = r * Math.cos(theta);
            const y = yNorm * CONFIG.tree.height - CONFIG.tree.height/2;
            const z = r * Math.sin(theta);
            arr.push({
                id: i,
                url: `/photos/${i}.jpg`, 
                pos: new THREE.Vector3(x, y, z),
                rot: new THREE.Euler(0, -theta + Math.PI/2, (Math.random()-0.5)*0.3)
            });
        }
        return arr;
    }, []);
    return <group>{photos.map((p, i) => <Polaroid key={p.id} index={i} {...p} />)}</group>;
};

// Scene
const Scene: React.FC = () => {
    const { handPos, gesture, scaleGesture, cursor, isGrabbing } = React.useContext(GestureContext);
    const groupRef = useRef<THREE.Group>(null);
    const starTex = useTexture('/photos/top.jpg');
    const targetScale = useRef(1);
    
    const { camera, raycaster, viewport } = useThree();
    
    const interactionRef = useRef({
        hoveredId: null as number | null,
        lockedId: null as number | null,
    });
    
    const vec = useMemo(() => new THREE.Vector2(), []);

    useFrame((state, delta) => {
        // 交互检测
        if (interactionRef.current.lockedId === null) {
            vec.set(cursor.current.x, cursor.current.y);
            raycaster.setFromCamera(vec, camera);
            
            const intersects = raycaster.intersectObjects(groupRef.current?.children || [], true);
            const hit = intersects.find(i => i.object.name === 'photo-hitbox');
            
            interactionRef.current.hoveredId = hit ? hit.object.userData.id : null;

            if (isGrabbing && interactionRef.current.hoveredId !== null) {
                interactionRef.current.lockedId = interactionRef.current.hoveredId;
            }
        } else {
            if (!isGrabbing) {
                interactionRef.current.lockedId = null;
            }
        }

        const isDragging = interactionRef.current.lockedId !== null;

        if(groupRef.current) {
            // 如果抓取中，停止树的旋转
            if (!isDragging) {
                if (gesture !== 'None') {
                    const rotationSpeed = handPos.x * 2.0; 
                    groupRef.current.rotation.y -= rotationSpeed * delta;
                    const tiltX = handPos.y * 0.3;
                    groupRef.current.rotation.x = THREE.MathUtils.lerp(groupRef.current.rotation.x, tiltX, delta * 2);
                } else {
                    groupRef.current.rotation.y += delta * 0.1;
                    groupRef.current.rotation.x = THREE.MathUtils.lerp(groupRef.current.rotation.x, 0, delta * 2);
                }
            }

            if (scaleGesture === 'Open_Palm') targetScale.current += delta * 0.5;
            else if (scaleGesture === 'Closed_Fist') targetScale.current -= delta * 0.5;
            targetScale.current = THREE.MathUtils.clamp(targetScale.current, 0.5, 2.5);
            
            const s = groupRef.current.scale.x;
            const newScale = THREE.MathUtils.lerp(s, targetScale.current, delta * 5);
            groupRef.current.scale.set(newScale, newScale, newScale);
        }
    });

    return (
        <InteractionContext.Provider value={{ interactionRef }}>
            <PerspectiveCamera makeDefault position={[0, 0, 60]} />
            <OrbitControls enableZoom={true} enableRotate={false} />
            <color attach="background" args={[CONFIG.colors.background]} />
            <Environment preset="city" />
            <ambientLight intensity={1.5} />
            <directionalLight position={[10, 10, 5]} intensity={3} />
            <Stars radius={100} depth={50} count={5000} factor={4} saturation={0} fade speed={1} />
            <Sparkles count={300} scale={40} size={6} speed={0.4} opacity={0.6} color={CONFIG.colors.star} />

            <HandCursor />

            <group ref={groupRef}>
                <TreeParticles />
                <LightRibbon />
                <RibbonBling />
                <BlingParticles />
                <Suspense fallback={null}>
                    <PhotoGallery />
                </Suspense>
                
                <Float position={[0, CONFIG.tree.height/2 + 1, 0]} speed={4}>
                    <mesh>
                        <octahedronGeometry args={[2.5, 0]} />
                        <meshStandardMaterial color={CONFIG.colors.star} emissive={CONFIG.colors.star} emissiveIntensity={4} toneMapped={false} />
                    </mesh>
                    <mesh position={[0,0,0.5]}>
                        <circleGeometry args={[1.5, 32]} />
                        <meshBasicMaterial map={starTex} toneMapped={false} />
                    </mesh>
                    <pointLight color={CONFIG.colors.star} intensity={8} distance={30} />
                </Float>
            </group>
        </InteractionContext.Provider>
    );
};

// =============================
// App 入口
// =============================
function App() {
    return (
        <GestureProvider>
            <div style={{ width: '100vw', height: '100vh', position: 'relative' }}>
                <div style={{
                    position: 'absolute', 
                    top: 40, 
                    left: 0, 
                    width: '100%', 
                    textAlign: 'center', 
                    color: CONFIG.colors.ribbon, 
                    fontFamily: 'serif', 
                    fontSize: '2.5rem', 
                    fontWeight: 'bold', 
                    zIndex: 200, 
                    textShadow: '0 0 20px rgba(255,221,85,0.8)',
                    pointerEvents: 'none',
                    letterSpacing: '2px'
                }}>
                    Our Third Anniversary Memory 🌲
                </div>

                {/* 🎵 音乐播放器 (右上角) */}
                <MusicPlayer />

                <Canvas gl={{ antialias: false, toneMapping: THREE.ACESFilmicToneMapping }}>
                    <Suspense fallback={<Text position={[0,0,0]} fontSize={2} color="white">Loading Magic...</Text>}>
                        <Scene />
                    </Suspense>
                </Canvas>
                <StatusOverlay />
            </div>
        </GestureProvider>
    );
}

// 🎵 音乐播放器组件 (悬浮右上角 + 进度条 + 切换歌曲 + 拖动同步 + 520显示)
const MusicPlayer = () => {
    const audioRef = useRef<HTMLAudioElement>(null);
    const isSeeking = useRef(false); // ✅ 新增：标记用户是否正在拖动
    const [isPlaying, setIsPlaying] = useState(false);
    const [currentIndex, setCurrentIndex] = useState(0);
    const [progress, setProgress] = useState(0);
    const [duration, setDuration] = useState(0);

    const toggleMusic = () => {
        if (audioRef.current) {
            if (isPlaying) {
                audioRef.current.pause();
            } else {
                audioRef.current.play().catch(e => console.error("播放失败:", e));
            }
            setIsPlaying(!isPlaying);
        }
    };

    const handleNext = (e: React.MouseEvent) => {
        e.stopPropagation();
        setCurrentIndex((prev) => (prev + 1) % CONFIG.playlist.length);
        setIsPlaying(true);
    };

    const handlePrev = (e: React.MouseEvent) => {
        e.stopPropagation();
        setCurrentIndex((prev) => (prev - 1 + CONFIG.playlist.length) % CONFIG.playlist.length);
        setIsPlaying(true);
    };

    // 🕒 自动更新：只在非拖动状态下更新进度条
    const handleTimeUpdate = () => {
        if (audioRef.current && !isSeeking.current) {
            setProgress(audioRef.current.currentTime);
        }
    };

    const handleLoadedMetadata = () => {
        if (audioRef.current) {
            setDuration(audioRef.current.duration);
            if (isPlaying) audioRef.current.play();
        }
    };

    // 🔄 拖动逻辑：拖动时立即更新UI和音频位置
    const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
        const time = Number(e.target.value);
        setProgress(time); // 立即更新 UI
        if (audioRef.current) {
            audioRef.current.currentTime = time; // 立即同步音乐进度
        }
    };

    const formatTime = (time: number) => {
        if (isNaN(time)) return "0:00";
        const minutes = Math.floor(time / 60);
        const seconds = Math.floor(time % 60);
        return `${minutes}:${seconds.toString().padStart(2, '0')}`;
    };

    const handleEnded = () => {
        setCurrentIndex((prev) => (prev + 1) % CONFIG.playlist.length);
    };

    return (
        <>
            <style>
                {`
                    @keyframes spin {
                        from { transform: rotate(0deg); }
                        to { transform: rotate(360deg); }
                    }
                    .vinyl-spin {
                        animation: spin 3s linear infinite;
                    }
                    .vinyl-paused {
                        animation-play-state: paused;
                    }
                    /* 自定义 range input 样式 */
                    .music-range {
                        -webkit-appearance: none;
                        width: 100%;
                        height: 4px;
                        background: rgba(255,255,255,0.3);
                        border-radius: 2px;
                        outline: none;
                        cursor: pointer;
                        margin-top: 8px;
                    }
                    .music-range::-webkit-slider-thumb {
                        -webkit-appearance: none;
                        width: 10px;
                        height: 10px;
                        border-radius: 50%;
                        background: #00ff88;
                        cursor: pointer;
                    }
                `}
            </style>
            <div 
                style={{ 
                    position: 'absolute', 
                    top: 20, 
                    right: 20, 
                    display: 'flex', 
                    flexDirection: 'column',
                    background: 'rgba(0, 0, 0, 0.6)',
                    padding: '12px 20px',
                    borderRadius: '20px',
                    border: '1px solid rgba(255, 255, 255, 0.2)',
                    backdropFilter: 'blur(5px)',
                    zIndex: 1000,
                    boxShadow: '0 4px 15px rgba(0,0,0,0.4)',
                    minWidth: '220px'
                }}
            >
                {/* 上半部分：黑胶 + 标题 + 控制按钮 */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '15px', marginBottom: '5px' }}>
                    {/* Vinyl Record Icon */}
                    <div 
                        className={`vinyl-spin ${isPlaying ? '' : 'vinyl-paused'}`}
                        onClick={toggleMusic}
                        style={{
                            width: '40px',
                            height: '40px',
                            borderRadius: '50%',
                            background: 'radial-gradient(circle, #222 30%, #111 31%, #111 50%, #222 51%, #111 52%)',
                            border: '2px solid #333',
                            boxShadow: '0 0 10px rgba(0,0,0,0.5)',
                            position: 'relative',
                            display: 'flex',
                            justifyContent: 'center',
                            alignItems: 'center',
                            cursor: 'pointer',
                            flexShrink: 0
                        }}
                    >
                        <div style={{ width: '14px', height: '14px', borderRadius: '50%', background: '#ff0044', border: '2px solid #000' }} />
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden' }}>
                        <span style={{ color: isPlaying ? '#00ff88' : '#aaa', fontSize: '9px', fontWeight: 'bold', letterSpacing: '1px' }}>
                            {isPlaying ? 'NOW PLAYING' : 'PAUSED'}
                        </span>
                        <span style={{ color: 'white', fontSize: '12px', fontWeight: 'bold', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {CONFIG.playlist[currentIndex].title}
                        </span>
                        
                        {/* Control Buttons */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '4px' }}>
                            <button onClick={handlePrev} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer', fontSize: '14px', padding: 0 }}>⏮</button>
                            <button onClick={toggleMusic} style={{ background: 'none', border: 'none', color: '#00ff88', cursor: 'pointer', fontSize: '16px', padding: 0 }}>
                                {isPlaying ? '⏸' : '▶'}
                            </button>
                            <button onClick={handleNext} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer', fontSize: '14px', padding: 0 }}>⏭</button>
                        </div>
                    </div>
                </div>

                {/* 进度条：增加按下/松开事件以控制 seeking 状态 */}
                <input 
                    type="range" 
                    min={0} 
                    max={duration || 100} 
                    value={progress} 
                    onChange={handleSeek}
                    onMouseDown={() => isSeeking.current = true}
                    onMouseUp={() => isSeeking.current = false}
                    onTouchStart={() => isSeeking.current = true}
                    onTouchEnd={() => isSeeking.current = false}
                    className="music-range"
                />
                
                {/* 时间显示 - 映射到 5:20 (320秒) */}
                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '4px', fontSize: '9px', color: '#888', fontFamily: 'monospace' }}>
                    <span>{formatTime(duration > 0 ? (progress / duration) * 320 : 0)}</span>
                    <span>5:20</span>
                </div>

                <audio 
                    ref={audioRef} 
                    src={CONFIG.playlist[currentIndex].url}
                    onTimeUpdate={handleTimeUpdate}
                    onLoadedMetadata={handleLoadedMetadata}
                    onEnded={handleEnded}
                />
            </div>
        </>
    );
};

const StatusOverlay = () => {
    const { status, gesture, scaleGesture, showDebug, setShowDebug, isGrabbing } = React.useContext(GestureContext);
    return (
        <div style={{
            position: 'absolute', bottom: 20, left: 20, 
            background: 'rgba(0,0,0,0.7)', padding: '15px', borderRadius: '10px',
            color: '#0f0', fontFamily: 'monospace', fontSize: '13px',
            border: '1px solid #333', pointerEvents: 'auto',
            backdropFilter: 'blur(5px)'
        }}>
            <div>STATUS: <span style={{color: '#fff'}}>{status}</span></div>
            <div style={{marginTop: '5px', borderTop: '1px solid #444', paddingTop: '5px'}}>
                <div>HAND 1 (Rotate/Grab): <span style={{color: 'cyan', fontWeight: 'bold'}}>{gesture}</span></div>
                <div style={{fontSize: '10px', color: isGrabbing ? '#ffff00' : '#888'}}>
                    {isGrabbing ? '🔒 GRABBING' : '🖐 Hover Aim -> 👌/✊ Grab'}
                </div>
            </div>
            <div style={{marginTop: '5px', borderTop: '1px solid #444', paddingTop: '5px'}}>
                <div>HAND 2 (Scale): <span style={{color: 'yellow', fontWeight: 'bold'}}>{scaleGesture}</span></div>
                <div style={{fontSize: '10px', color: '#888'}}>🖐 Open = Grow | ✊ Fist = Shrink</div>
            </div>
            <div style={{marginTop: '5px', borderTop: '1px solid #444', paddingTop: '5px'}}>
                <div style={{color: '#ff0044', fontSize: '11px', fontWeight: 'bold'}}>Hand 1 Open = HEART Shape ❤️</div>
            </div>
            
            <div style={{marginTop: '10px', borderTop: '1px solid #444', paddingTop: '5px', textAlign: 'center'}}>
                <button 
                    onClick={() => setShowDebug(!showDebug)}
                    style={{
                        background: 'rgba(255,255,255,0.2)', border: 'none', color: 'white', 
                        padding: '6px 12px', borderRadius: '4px', cursor: 'pointer',
                        fontSize: '11px', fontWeight: 'bold', transition: 'background 0.2s'
                    }}
                >
                    {showDebug ? '👁️ Hide Camera' : '📷 Show Camera'}
                </button>
            </div>
        </div>
    )
}

export default App;