import React, { useState, useEffect, useRef } from 'react';
import { Play, Pause, RotateCcw } from 'lucide-react';
import * as THREE from 'three';

const AirfoilSimulator = () => {
  const canvasRef = useRef(null);
  const canvas3DRef = useRef(null);
  const [isAnimating, setIsAnimating] = useState(false);
  const [params, setParams] = useState({
    angleOfAttack: 5,
    headwind: 50,
    tailwind: 0,
    flapDeflection: 0,
    slatDeflection: 0
  });
  const [lift, setLift] = useState(0);
  const animationRef = useRef(null);
  const particlesRef = useRef([]);
  
  // 3D scene refs
  const sceneRef = useRef(null);
  const cameraRef = useRef(null);
  const rendererRef = useRef(null);
  const airfoilGroupRef = useRef(null);
  const particles3DRef = useRef([]);
  const particleSystem3DRef = useRef(null);
  const animation3DRef = useRef(null);
  const mouseRef = useRef({ x: 0, y: 0, isDown: false, button: 0 });
  const rotationRef = useRef({ x: 0.3, y: 0.5 });
  const zoomRef = useRef(8);

  // NACA 4412 airfoil coordinates (simplified)
  const generateAirfoil = (angle, flapAngle, slatAngle) => {
    const points = [];
    const chordLength = 300;
    const centerX = 400;
    const centerY = 250;
    
    for (let i = 0; i <= 100; i++) {
      const x = (i / 100) * chordLength;
      const xNorm = x / chordLength;
      
      // NACA 4412 profile
      const t = 0.12; // thickness
      const yt = 5 * t * chordLength * (0.2969 * Math.sqrt(xNorm) - 
                                         0.1260 * xNorm - 
                                         0.3516 * xNorm * xNorm + 
                                         0.2843 * xNorm * xNorm * xNorm - 
                                         0.1015 * xNorm * xNorm * xNorm * xNorm);
      
      // Camber line (4% at 40% chord)
      let yc = 0;
      if (xNorm < 0.4) {
        yc = (0.04 / 0.16) * (2 * 0.4 * xNorm - xNorm * xNorm) * chordLength;
      } else {
        yc = (0.04 / 0.36) * ((1 - 2 * 0.4) + 2 * 0.4 * xNorm - xNorm * xNorm) * chordLength;
      }
      
      // Apply slat deflection to leading edge
      let slatMod = 0;
      if (xNorm < 0.15) {
        slatMod = (slatAngle / 30) * 15 * (1 - xNorm / 0.15);
      }
      
      // Apply flap deflection to trailing edge
      let flapMod = 0;
      if (xNorm > 0.7) {
        flapMod = (flapAngle / 30) * 20 * ((xNorm - 0.7) / 0.3);
      }
      
      const upperY = yc + yt + flapMod - slatMod;
      const lowerY = yc - yt + flapMod + slatMod;
      
      points.push({ x, yu: upperY, yl: lowerY });
    }
    
    return points;
  };

  const rotatePoint = (x, y, cx, cy, angle) => {
    const rad = (angle * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const nx = cos * (x - cx) - sin * (y - cy) + cx;
    const ny = sin * (x - cx) + cos * (y - cy) + cy;
    return { x: nx, y: ny };
  };

  const calculateLift = () => {
    const { angleOfAttack, headwind, tailwind, flapDeflection, slatDeflection } = params;
    
    // Effective velocity (headwind positive, tailwind subtracts)
    const velocity = headwind - tailwind;
    
    // Effective angle of attack (modified by flaps and slats)
    const effectiveAoA = angleOfAttack + (flapDeflection * 0.3) + (slatDeflection * 0.2);
    
    // Lift coefficient calculation (simplified)
    const Cl0 = 0.4; // Base lift coefficient for NACA 4412
    const ClAlpha = 0.11; // Lift curve slope (per degree)
    const Cl = Cl0 + ClAlpha * effectiveAoA;
    
    // Lift force (simplified, assuming standard conditions)
    const rho = 1.225; // Air density (kg/m³)
    const S = 1.0; // Reference area (m²)
    const V = velocity; // Velocity (m/s)
    
    const liftForce = 0.5 * rho * V * V * Cl * S;
    
    setLift(liftForce);
    return liftForce;
  };

  const initParticles = () => {
    const particles = [];
    for (let i = 0; i < 150; i++) {
      particles.push({
        x: Math.random() * 100,
        y: Math.random() * 500,
        baseY: 100 + Math.random() * 300,
        speed: 1 + Math.random() * 2,
        offset: Math.random() * Math.PI * 2
      });
    }
    particlesRef.current = particles;
  };

  // Initialize 3D scene
  const init3DScene = () => {
    if (!canvas3DRef.current) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf0f4f8);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(50, 800 / 500, 0.1, 1000);
    camera.position.set(0, 3, 8);
    camera.lookAt(0, 0, 0);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ canvas: canvas3DRef.current, antialias: true });
    renderer.setSize(800, 500);
    rendererRef.current = renderer;

    // Lighting
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
    scene.add(ambientLight);
    const directionalLight = new THREE.DirectionalLight(0xffffff, 0.8);
    directionalLight.position.set(5, 10, 7);
    scene.add(directionalLight);

    // Grid helper
    const gridHelper = new THREE.GridHelper(10, 10, 0x888888, 0xcccccc);
    scene.add(gridHelper);

    // Axes helper
    const axesHelper = new THREE.AxesHelper(3);
    scene.add(axesHelper);

    // Create airfoil group
    const airfoilGroup = new THREE.Group();
    scene.add(airfoilGroup);
    airfoilGroupRef.current = airfoilGroup;

    create3DAirfoil();
    init3DParticles();
  };

  const init3DParticles = () => {
    if (!sceneRef.current) return;

    // Create particle system
    const particleCount = 300;
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(particleCount * 3);
    const colors = new Float32Array(particleCount * 3);
    
    particles3DRef.current = [];
    
    for (let i = 0; i < particleCount; i++) {
      const particle = {
        x: (Math.random() - 0.5) * 8 - 4,
        y: (Math.random() - 0.5) * 4,
        z: (Math.random() - 0.5) * 5,
        speed: 0.5 + Math.random() * 0.5,
        baseY: (Math.random() - 0.5) * 4
      };
      
      particles3DRef.current.push(particle);
      
      positions[i * 3] = particle.x;
      positions[i * 3 + 1] = particle.y;
      positions[i * 3 + 2] = particle.z;
      
      // Blue color with some variation
      colors[i * 3] = 0.4 + Math.random() * 0.2;
      colors[i * 3 + 1] = 0.6 + Math.random() * 0.2;
      colors[i * 3 + 2] = 1.0;
    }
    
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    
    const material = new THREE.PointsMaterial({
      size: 0.08,
      vertexColors: true,
      transparent: true,
      opacity: 0.7,
      sizeAttenuation: true
    });
    
    const particleSystem = new THREE.Points(geometry, material);
    sceneRef.current.add(particleSystem);
    particleSystem3DRef.current = particleSystem;
  };

  const update3DParticles = () => {
    if (!particleSystem3DRef.current || !airfoilGroupRef.current) return;

    const { angleOfAttack, flapDeflection, headwind, tailwind } = params;
    const velocity = (headwind - tailwind) / 50;
    const positions = particleSystem3DRef.current.geometry.attributes.position.array;
    
    particles3DRef.current.forEach((particle, i) => {
      // Move particle forward
      particle.x += velocity * particle.speed;
      
      // Reset particle if it goes too far
      if (particle.x > 4) {
        particle.x = -8;
        particle.y = particle.baseY;
      }
      
      // Calculate deflection around airfoil
      const distToAirfoil = Math.sqrt(
        Math.pow(particle.x + 1.5, 2) + 
        Math.pow(particle.y, 2)
      );
      
      if (distToAirfoil < 3 && particle.x > -4 && particle.x < 2) {
        const influence = Math.max(0, 1 - distToAirfoil / 3);
        const angleRad = (angleOfAttack * Math.PI) / 180;
        
        // Vertical deflection based on position relative to airfoil
        const relX = (particle.x + 4) / 6;
        let deflection = 0;
        
        if (particle.y > 0) {
          // Above airfoil - flow goes up and over
          deflection = influence * 0.5 * Math.sin(relX * Math.PI) * (1 + angleRad * 2 + flapDeflection * 0.02);
        } else {
          // Below airfoil - flow goes down
          deflection = -influence * 0.3 * Math.sin(relX * Math.PI) * (1 + angleRad * 2);
        }
        
        particle.y = particle.baseY + deflection;
      }
      
      positions[i * 3] = particle.x;
      positions[i * 3 + 1] = particle.y;
      positions[i * 3 + 2] = particle.z;
    });
    
    particleSystem3DRef.current.geometry.attributes.position.needsUpdate = true;
  };

  const create3DAirfoil = () => {
    if (!airfoilGroupRef.current) return;
    
    // Clear previous geometry
    while (airfoilGroupRef.current.children.length > 0) {
      airfoilGroupRef.current.remove(airfoilGroupRef.current.children[0]);
    }

    const { angleOfAttack, flapDeflection, slatDeflection } = params;
    const airfoilPoints = generateAirfoil(angleOfAttack, 0, 0);
    const wingspan = 4;
    
    // Create extrusion shape for main body
    const slatEnd = Math.floor(airfoilPoints.length * 0.15);
    const flapStart = Math.floor(airfoilPoints.length * 0.70);

    // SLAT
    const slatShape = new THREE.Shape();
    const slatPivot = airfoilPoints[slatEnd];
    const slatPivotY = (slatPivot.yu + slatPivot.yl) / 2;
    
    for (let i = 0; i <= slatEnd; i++) {
      const p = airfoilPoints[i];
      const rotated = rotatePoint2D(p.x, p.yu, slatPivot.x, slatPivotY, -slatDeflection);
      if (i === 0) slatShape.moveTo(rotated.x / 100, rotated.y / 100);
      else slatShape.lineTo(rotated.x / 100, rotated.y / 100);
    }
    for (let i = slatEnd; i >= 0; i--) {
      const p = airfoilPoints[i];
      const rotated = rotatePoint2D(p.x, p.yl, slatPivot.x, slatPivotY, -slatDeflection);
      slatShape.lineTo(rotated.x / 100, rotated.y / 100);
    }

    const slatGeometry = new THREE.ExtrudeGeometry(slatShape, {
      depth: wingspan,
      bevelEnabled: false
    });
    const slatMaterial = new THREE.MeshPhongMaterial({ 
      color: slatDeflection > 0 ? 0xe74c3c : 0x34495e,
      side: THREE.DoubleSide
    });
    const slatMesh = new THREE.Mesh(slatGeometry, slatMaterial);
    slatMesh.position.z = -wingspan / 2;
    airfoilGroupRef.current.add(slatMesh);

    // MAIN BODY
    const mainShape = new THREE.Shape();
    for (let i = slatEnd; i <= flapStart; i++) {
      const p = airfoilPoints[i];
      if (i === slatEnd) mainShape.moveTo(p.x / 100, p.yu / 100);
      else mainShape.lineTo(p.x / 100, p.yu / 100);
    }
    for (let i = flapStart; i >= slatEnd; i--) {
      const p = airfoilPoints[i];
      mainShape.lineTo(p.x / 100, p.yl / 100);
    }

    const mainGeometry = new THREE.ExtrudeGeometry(mainShape, {
      depth: wingspan,
      bevelEnabled: false
    });
    const mainMaterial = new THREE.MeshPhongMaterial({ 
      color: 0x2c3e50,
      side: THREE.DoubleSide
    });
    const mainMesh = new THREE.Mesh(mainGeometry, mainMaterial);
    mainMesh.position.z = -wingspan / 2;
    airfoilGroupRef.current.add(mainMesh);

    // FLAP
    const flapShape = new THREE.Shape();
    const flapPivot = airfoilPoints[flapStart];
    const flapPivotY = (flapPivot.yu + flapPivot.yl) / 2;
    
    for (let i = flapStart; i < airfoilPoints.length; i++) {
      const p = airfoilPoints[i];
      const rotated = rotatePoint2D(p.x, p.yu, flapPivot.x, flapPivotY, flapDeflection);
      if (i === flapStart) flapShape.moveTo(rotated.x / 100, rotated.y / 100);
      else flapShape.lineTo(rotated.x / 100, rotated.y / 100);
    }
    for (let i = airfoilPoints.length - 1; i >= flapStart; i--) {
      const p = airfoilPoints[i];
      const rotated = rotatePoint2D(p.x, p.yl, flapPivot.x, flapPivotY, flapDeflection);
      flapShape.lineTo(rotated.x / 100, rotated.y / 100);
    }

    const flapGeometry = new THREE.ExtrudeGeometry(flapShape, {
      depth: wingspan,
      bevelEnabled: false
    });
    const flapMaterial = new THREE.MeshPhongMaterial({ 
      color: flapDeflection > 0 ? 0x3498db : 0x34495e,
      side: THREE.DoubleSide
    });
    const flapMesh = new THREE.Mesh(flapGeometry, flapMaterial);
    flapMesh.position.z = -wingspan / 2;
    airfoilGroupRef.current.add(flapMesh);

    // Rotate entire airfoil for angle of attack
    airfoilGroupRef.current.rotation.z = (angleOfAttack * Math.PI) / 180;
    airfoilGroupRef.current.position.x = -1.5;
  };

  const rotatePoint2D = (x, y, cx, cy, angle) => {
    const rad = (angle * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    return {
      x: cos * (x - cx) - sin * (y - cy) + cx,
      y: sin * (x - cx) + cos * (y - cy) + cy
    };
  };

  const animate3D = () => {
    if (!rendererRef.current || !sceneRef.current || !cameraRef.current) return;

    // Update camera position based on rotation
    const radius = zoomRef.current;
    cameraRef.current.position.x = radius * Math.sin(rotationRef.current.y) * Math.cos(rotationRef.current.x);
    cameraRef.current.position.y = radius * Math.sin(rotationRef.current.x);
    cameraRef.current.position.z = radius * Math.cos(rotationRef.current.y) * Math.cos(rotationRef.current.x);
    cameraRef.current.lookAt(0, 0, 0);

    // Update particle positions
    update3DParticles();

    rendererRef.current.render(sceneRef.current, cameraRef.current);
    animation3DRef.current = requestAnimationFrame(animate3D);
  };

  const handle3DMouseDown = (e) => {
    mouseRef.current.isDown = true;
    mouseRef.current.button = e.button;
    mouseRef.current.x = e.clientX;
    mouseRef.current.y = e.clientY;
  };

  const handle3DMouseMove = (e) => {
    if (!mouseRef.current.isDown) return;

    const deltaX = e.clientX - mouseRef.current.x;
    const deltaY = e.clientY - mouseRef.current.y;

    if (mouseRef.current.button === 0) {
      // Left click - rotate
      rotationRef.current.x += deltaY * 0.01;
      rotationRef.current.y += deltaX * 0.01;
      
      // Clamp vertical rotation
      rotationRef.current.x = Math.max(-Math.PI / 2 + 0.1, Math.min(Math.PI / 2 - 0.1, rotationRef.current.x));
    } else if (mouseRef.current.button === 1 || (mouseRef.current.button === 0 && e.shiftKey)) {
      // Middle click or Shift+Left - pan (not implemented for simplicity)
    }

    mouseRef.current.x = e.clientX;
    mouseRef.current.y = e.clientY;
  };

  const handle3DMouseUp = () => {
    mouseRef.current.isDown = false;
  };

  const handle3DWheel = (e) => {
    e.preventDefault();
    const delta = e.deltaY * 0.01;
    zoomRef.current = Math.max(3, Math.min(20, zoomRef.current + delta));
  };

  const drawAirfoil = (ctx) => {
    const { angleOfAttack, flapDeflection, slatDeflection } = params;
    const airfoilPoints = generateAirfoil(angleOfAttack, 0, 0);
    const centerX = 400;
    const centerY = 250;
    const chordLength = 300;

    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);

    // Draw streamlines/particles
    const velocity = params.headwind - params.tailwind;
    particlesRef.current.forEach((p, idx) => {
      // Update particle position
      p.x += (velocity / 20) * p.speed;
      
      // Reset if off screen
      if (p.x > 850) {
        p.x = -50;
        p.baseY = 100 + Math.random() * 300;
      }
      
      // Calculate flow deflection around airfoil
      const distToCenter = Math.abs(p.y - centerY);
      const influence = Math.max(0, 1 - distToCenter / 150);
      const angleRad = (angleOfAttack * Math.PI) / 180;
      
      let deflection = 0;
      if (p.x > centerX - 200 && p.x < centerX + 150) {
        const relX = (p.x - (centerX - 200)) / 350;
        if (p.y < centerY) {
          deflection = -influence * 30 * Math.sin(relX * Math.PI) * (1 + angleRad * 3 + flapDeflection * 0.05);
        } else {
          deflection = influence * 30 * Math.sin(relX * Math.PI) * (1 + angleRad * 3 + flapDeflection * 0.05);
        }
      }
      
      p.y = p.baseY + deflection;
      
      // Draw particle
      ctx.fillStyle = `rgba(100, 150, 255, ${0.4 + influence * 0.4})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2, 0, Math.PI * 2);
      ctx.fill();
      
      // Draw trail
      ctx.strokeStyle = `rgba(100, 150, 255, ${0.2 + influence * 0.2})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(p.x - 10, p.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    });

    // Draw airfoil
    ctx.save();
    ctx.translate(centerX, centerY);
    
    // Separate airfoil into main body, slat, and flap sections
    const slatEnd = Math.floor(airfoilPoints.length * 0.15);
    const flapStart = Math.floor(airfoilPoints.length * 0.70);
    
    // Get pivot points BEFORE rotation
    const slatPivot = airfoilPoints[slatEnd];
    const slatPivotY = -(slatPivot.yu + slatPivot.yl) / 2;
    const flapPivot = airfoilPoints[flapStart];
    const flapPivotY = -(flapPivot.yu + flapPivot.yl) / 2;
    
    // Draw SLAT (leading edge device) - drawn first
    ctx.beginPath();
    ctx.fillStyle = slatDeflection > 0 ? '#e74c3c' : '#34495e';
    ctx.strokeStyle = slatDeflection > 0 ? '#c0392b' : '#34495e';
    ctx.lineWidth = 2;
    
    // Upper surface - slat (rotated around its pivot, then around origin)
    for (let i = 0; i <= slatEnd; i++) {
      const p = airfoilPoints[i];
      // First rotate around slat pivot
      const slatRotated = rotatePoint(p.x, -p.yu, slatPivot.x, slatPivotY, -slatDeflection);
      // Then rotate around main pivot for AoA
      const finalRotated = rotatePoint(slatRotated.x, slatRotated.y, 0, 0, angleOfAttack);
      if (i === 0) ctx.moveTo(finalRotated.x, finalRotated.y);
      else ctx.lineTo(finalRotated.x, finalRotated.y);
    }
    
    // Lower surface - slat
    for (let i = slatEnd; i >= 0; i--) {
      const p = airfoilPoints[i];
      const slatRotated = rotatePoint(p.x, -p.yl, slatPivot.x, slatPivotY, -slatDeflection);
      const finalRotated = rotatePoint(slatRotated.x, slatRotated.y, 0, 0, angleOfAttack);
      ctx.lineTo(finalRotated.x, finalRotated.y);
    }
    
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    
    // Draw MAIN BODY (middle section)
    ctx.beginPath();
    ctx.fillStyle = '#2c3e50';
    ctx.strokeStyle = '#34495e';
    ctx.lineWidth = 2;
    
    // Upper surface - main body (simple rotation for AoA)
    for (let i = slatEnd; i <= flapStart; i++) {
      const p = airfoilPoints[i];
      const rotated = rotatePoint(p.x, -p.yu, 0, 0, angleOfAttack);
      if (i === slatEnd) ctx.moveTo(rotated.x, rotated.y);
      else ctx.lineTo(rotated.x, rotated.y);
    }
    
    // Lower surface - main body
    for (let i = flapStart; i >= slatEnd; i--) {
      const p = airfoilPoints[i];
      const rotated = rotatePoint(p.x, -p.yl, 0, 0, angleOfAttack);
      ctx.lineTo(rotated.x, rotated.y);
    }
    
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    
    // Draw FLAP (trailing edge device)
    ctx.beginPath();
    ctx.fillStyle = flapDeflection > 0 ? '#3498db' : '#34495e';
    ctx.strokeStyle = flapDeflection > 0 ? '#2980b9' : '#34495e';
    ctx.lineWidth = 2;
    
    // Upper surface - flap (rotated around its pivot, then around origin)
    for (let i = flapStart; i < airfoilPoints.length; i++) {
      const p = airfoilPoints[i];
      // First rotate around flap pivot
      const flapRotated = rotatePoint(p.x, -p.yu, flapPivot.x, flapPivotY, flapDeflection);
      // Then rotate around main pivot for AoA
      const finalRotated = rotatePoint(flapRotated.x, flapRotated.y, 0, 0, angleOfAttack);
      if (i === flapStart) ctx.moveTo(finalRotated.x, finalRotated.y);
      else ctx.lineTo(finalRotated.x, finalRotated.y);
    }
    
    // Lower surface - flap
    for (let i = airfoilPoints.length - 1; i >= flapStart; i--) {
      const p = airfoilPoints[i];
      const flapRotated = rotatePoint(p.x, -p.yl, flapPivot.x, flapPivotY, flapDeflection);
      const finalRotated = rotatePoint(flapRotated.x, flapRotated.y, 0, 0, angleOfAttack);
      ctx.lineTo(finalRotated.x, finalRotated.y);
    }
    
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    
    // Draw hinge lines
    if (slatDeflection > 0) {
      const pivotRotated = rotatePoint(slatPivot.x, slatPivotY, 0, 0, angleOfAttack);
      ctx.strokeStyle = '#95a5a6';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(pivotRotated.x, pivotRotated.y - 20);
      ctx.lineTo(pivotRotated.x, pivotRotated.y + 20);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    
    if (flapDeflection > 0) {
      const pivotRotated = rotatePoint(flapPivot.x, flapPivotY, 0, 0, angleOfAttack);
      ctx.strokeStyle = '#95a5a6';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(pivotRotated.x, pivotRotated.y - 20);
      ctx.lineTo(pivotRotated.x, pivotRotated.y + 20);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    
    // Draw lift vector
    const liftScale = Math.min(lift / 2, 150);
    ctx.strokeStyle = '#27ae60';
    ctx.fillStyle = '#27ae60';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -liftScale);
    ctx.stroke();
    
    // Arrow head
    ctx.beginPath();
    ctx.moveTo(0, -liftScale);
    ctx.lineTo(-8, -liftScale + 15);
    ctx.lineTo(8, -liftScale + 15);
    ctx.closePath();
    ctx.fill();
    
    ctx.restore();

    // Draw labels
    ctx.fillStyle = '#2c3e50';
    ctx.font = '14px Arial';
    ctx.fillText(`Lift: ${lift.toFixed(2)} N`, 20, 30);
    ctx.fillText(`AoA: ${angleOfAttack