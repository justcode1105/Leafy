import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function getPlantColor(progress, health, isReady) {
  if (isReady) return 0xfbbf24;
  if (health < 40) return 0x9ca3af;
  if (progress > 70) return 0x22c55e;
  if (progress > 35) return 0x4ade80;
  return 0x86efac;
}

function Garden3DView({ plants = [], isVertical = false, weather = null }) {
  const mountRef = useRef(null);
  const [isSupported, setIsSupported] = useState(true);

  const stats = useMemo(() => {
    if (!plants.length) {
      return {
        sunlight: weather?.isDay ? 'Strong daylight' : 'Low light',
        moisture: 'Ready for planting',
        health: '0%',
      };
    }

    const avgProgress = plants.reduce((sum, plant) => sum + (plant.progress ?? 0), 0) / plants.length;
    const avgHealth = plants.reduce((sum, plant) => sum + (plant.health ?? 80), 0) / plants.length;

    return {
      sunlight: weather?.isDay ? 'Strong daylight' : 'Low light',
      moisture: weather?.rainProbToday >= 50 ? 'Moisture likely' : 'Check soil moisture',
      health: `${Math.round(avgHealth)}%`,
      growth: `${Math.round(avgProgress)}%`,
    };
  }, [plants, weather]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    let animationFrameId = null;
    let renderer;
    let scene;
    let camera;

    try {
      const width = mount.clientWidth || 420;
      const height = Math.max(260, width * 0.7);
      const gridRows = Math.max(2, Math.ceil(Math.sqrt(Math.max(1, plants.length || 4))));
      const gridCols = Math.max(2, Math.ceil((plants.length || 4) / gridRows));

      scene = new THREE.Scene();
      scene.background = new THREE.Color(weather?.isDay ? 0xdfeffc : 0x0f172a);
      scene.fog = new THREE.Fog(weather?.isDay ? 0xdfeffc : 0x0f172a, 6, 22);

      camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
      camera.position.set(isVertical ? 4.5 : 7, isVertical ? 5.5 : 5.2, isVertical ? 7 : 8.5);
      camera.lookAt(0, 0.8, 0);

      renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, powerPreference: 'low-power' });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setClearColor(0x000000, 0);
      renderer.setSize(width, height, false);
      renderer.domElement.setAttribute('aria-label', '3D garden preview');
      mount.innerHTML = '';
      mount.appendChild(renderer.domElement);

      const hemi = new THREE.HemisphereLight(weather?.isDay ? 0xf0f9ff : 0x93c5fd, 0x4b3828, weather?.isDay ? 1.2 : 0.7);
      scene.add(hemi);

      const sunLight = new THREE.DirectionalLight(weather?.isDay ? 0xfff7d6 : 0xc7d2fe, weather?.isDay ? 1.2 : 0.5);
      sunLight.position.set(5, 8, 4);
      scene.add(sunLight);

      const soil = new THREE.Mesh(
        new THREE.BoxGeometry((gridCols + 1) * 1.5, 0.45, (gridRows + 1) * 1.5),
        new THREE.MeshStandardMaterial({ color: 0x7a563d, roughness: 1, metalness: 0 })
      );
      soil.position.y = -0.25;
      scene.add(soil);

      const soilTop = new THREE.Mesh(
        new THREE.BoxGeometry((gridCols + 1) * 1.4, 0.16, (gridRows + 1) * 1.4),
        new THREE.MeshStandardMaterial({ color: 0x8d6e63, roughness: 0.95 })
      );
      soilTop.position.y = 0.02;
      scene.add(soilTop);

      const borderMaterial = new THREE.MeshStandardMaterial({ color: isVertical ? 0x334155 : 0x6b4f3c, roughness: 0.9 });
      const border = new THREE.Mesh(new THREE.BoxGeometry((gridCols + 1) * 1.5, 0.2, 0.16), borderMaterial);
      border.position.set(0, 0.15, -(gridRows + 1) * 0.75 / 2);
      scene.add(border);
      const borderBack = border.clone();
      borderBack.position.z = (gridRows + 1) * 0.75 / 2;
      scene.add(borderBack);

      const plantBaseMaterial = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.7 });
      const createPlant = (plant, x, z) => {
        const group = new THREE.Group();
        const stateProgress = clamp(Number(plant.progress ?? 50), 12, 100);
        const health = clamp(Number(plant.health ?? 80), 0, 100);
        const isReady = Boolean(plant.ready || stateProgress >= 90);
        const potHeight = isVertical ? 0.38 : 0.48;

        const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, potHeight, 10), plantBaseMaterial);
        pot.position.y = potHeight / 2;
        group.add(pot);

        const stemHeight = 0.8 + stateProgress / 35;
        const stem = new THREE.Mesh(
          new THREE.CylinderGeometry(0.08, 0.12, stemHeight, 8),
          new THREE.MeshStandardMaterial({ color: health < 40 ? 0x9ca3af : 0x4ade80, roughness: 0.8 })
        );
        stem.position.y = potHeight + stemHeight / 2;
        group.add(stem);

        const crownColor = getPlantColor(stateProgress, health, isReady);
        const crownMaterial = new THREE.MeshStandardMaterial({ color: crownColor, roughness: 0.85, metalness: 0.04 });
        const leafCount = 5 + Math.round(stateProgress / 20);

        for (let index = 0; index < leafCount; index += 1) {
          const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.22, 6, 6), crownMaterial);
          const angle = (index / leafCount) * Math.PI * 2;
          const radius = 0.24 + (index % 2) * 0.12;
          leaf.scale.set(1.4, 0.8, 0.9);
          leaf.position.set(Math.cos(angle) * radius, potHeight + stemHeight + 0.2 + (index % 3) * 0.12, Math.sin(angle) * radius);
          group.add(leaf);
        }

        const bloom = new THREE.Mesh(
          new THREE.ConeGeometry(0.18 + stateProgress / 220, 0.7 + stateProgress / 55, 7),
          new THREE.MeshStandardMaterial({ color: isReady ? 0xfbbf24 : 0x86efac, roughness: 0.65 })
        );
        bloom.position.y = potHeight + stemHeight + 0.5;
        group.add(bloom);

        group.position.set(x, 0, z);
        return group;
      };

      const positions = Array.from({ length: Math.max(1, plants.length || 1) }, (_, index) => {
        const row = Math.floor(index / gridCols);
        const col = index % gridCols;
        const x = (col - (gridCols - 1) / 2) * 1.35;
        const z = (row - (gridRows - 1) / 2) * 1.35;
        return { x, z };
      });

      const plantModels = [];

      plants.forEach((plant, index) => {
        const pos = positions[index] || { x: 0, z: 0 };
        const model = createPlant(plant, pos.x, pos.z);
        plantModels.push(model);
        scene.add(model);
      });

      if (!plants.length) {
        const placeholder = new THREE.Mesh(
          new THREE.CylinderGeometry(0.5, 0.7, 0.4, 10),
          new THREE.MeshStandardMaterial({ color: 0x8b5e3c, roughness: 1 })
        );
        placeholder.position.y = 0.25;
        scene.add(placeholder);
      }

      const animate = () => {
        const elapsed = performance.now() * 0.0004;
        camera.position.x = Math.sin(elapsed) * (isVertical ? 1.7 : 2.4) + (isVertical ? 3.8 : 6.7);
        camera.position.z = Math.cos(elapsed) * (isVertical ? 2.2 : 2.9) + (isVertical ? 6.2 : 8.1);
        camera.lookAt(0, 0.8, 0);

        plantModels.forEach((model, index) => {
          const plant = plants[index];
          if (!plant) return;
          const progress = clamp(Number(plant.progress ?? 50), 0, 100);
          const sway = Math.sin(elapsed * 2.4 + index) * 0.12;
          model.rotation.z = sway;
          model.position.y = Math.sin(elapsed * 1.8 + index) * 0.04;
          model.scale.setScalar(0.9 + progress / 180);
        });

        renderer.render(scene, camera);
        animationFrameId = requestAnimationFrame(animate);
      };

      animate();

      const handleResize = () => {
        if (!mount || !renderer || !camera) return;
        const nextWidth = mount.clientWidth || 420;
        const nextHeight = Math.max(260, nextWidth * 0.7);
        camera.aspect = nextWidth / nextHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(nextWidth, nextHeight, false);
      };

      window.addEventListener('resize', handleResize);

      return () => {
        window.removeEventListener('resize', handleResize);
        if (animationFrameId) cancelAnimationFrame(animationFrameId);
        if (renderer) {
          renderer.dispose();
          if (mount) mount.innerHTML = '';
        }
      };
    } catch (error) {
      console.warn('3D garden unavailable, falling back to the 2D layout.', error);
      setIsSupported(false);
      return () => {};
    }
  }, [isVertical, plants, weather]);

  if (!isSupported) {
    return (
      <div className="garden-3d-fallback" aria-live="polite">
        <strong>3D view unavailable in this browser.</strong>
        <span>Use the standard grid view for managing your plants offline.</span>
      </div>
    );
  }

  return (
    <div className={`garden-3d-shell ${isVertical ? 'vertical' : 'ground'}`}>
      <div className="garden-3d-topbar">
        <div>
          <span className="garden-3d-label">3D Garden</span>
          <h3>{isVertical ? 'Wall planter preview' : 'Ground bed preview'}</h3>
        </div>
        <div className="garden-3d-badges">
          <span className="garden-3d-badge">Offline-ready</span>
          <span className="garden-3d-badge">{stats.sunlight}</span>
        </div>
      </div>

      <div ref={mountRef} className="garden-3d-canvas" />

      <div className="garden-3d-stats">
        <div>
          <span>Plant health</span>
          <strong>{stats.health}</strong>
        </div>
        <div>
          <span>Growth</span>
          <strong>{stats.growth || '0%'}</strong>
        </div>
        <div>
          <span>Soil</span>
          <strong>{stats.moisture}</strong>
        </div>
      </div>
    </div>
  );
}

export default Garden3DView;
