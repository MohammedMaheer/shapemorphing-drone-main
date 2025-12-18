import { useRef, useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import { Box, Sphere, Cylinder, Torus, RoundedBox } from '@react-three/drei';
import * as THREE from 'three';

export default function Drone3D({ 
  position = [0, 0, 0], 
  rotation = [0, 0, 0],
  flying = false,
  armed = false,
  throttle = 0,
  shapeMode = 'standard',
  graspMode = false
}) {
  const droneRef = useRef();
  const propellerRefs = [useRef(), useRef(), useRef(), useRef()];
  const morphingArmRefs = [useRef(), useRef(), useRef(), useRef()];
  const initializedRef = useRef(false);
  
  // Morphing frame positions based on mode
  // Standard: Square configuration [x, z] positions
  // Grasp: Circular/contracted configuration to wrap around objects
  const getMorphPositions = () => {
    const baseDistance = 0.45; // Distance from center in standard mode
    
    if (graspMode) {
      // Circular contracted configuration - arms move inward to grasp
      return [
        { x: 0.25, z: 0.25, angle: Math.PI / 4 },     // Front-right
        { x: -0.25, z: 0.25, angle: 3 * Math.PI / 4 }, // Front-left
        { x: -0.25, z: -0.25, angle: 5 * Math.PI / 4 }, // Back-left
        { x: 0.25, z: -0.25, angle: 7 * Math.PI / 4 }  // Back-right
      ];
    } else if (shapeMode === 'compact') {
      // Compact X configuration
      return [
        { x: baseDistance * 0.7, z: baseDistance * 0.7, angle: Math.PI / 4 },
        { x: -baseDistance * 0.7, z: baseDistance * 0.7, angle: 3 * Math.PI / 4 },
        { x: -baseDistance * 0.7, z: -baseDistance * 0.7, angle: 5 * Math.PI / 4 },
        { x: baseDistance * 0.7, z: -baseDistance * 0.7, angle: 7 * Math.PI / 4 }
      ];
    } else {
      // Standard square configuration
      return [
        { x: baseDistance, z: 0, angle: 0 },           // Right
        { x: 0, z: baseDistance, angle: Math.PI / 2 },  // Front
        { x: -baseDistance, z: 0, angle: Math.PI },     // Left
        { x: 0, z: -baseDistance, angle: 3 * Math.PI / 2 } // Back
      ];
    }
  };
  
  // Initialize arm positions on first render
  useEffect(() => {
    if (!initializedRef.current) {
      const initialPositions = getMorphPositions();
      morphingArmRefs.forEach((ref, index) => {
        if (ref.current) {
          const pos = initialPositions[index];
          ref.current.position.set(pos.x, 0, pos.z);
          ref.current.rotation.y = pos.angle;
        }
      });
      initializedRef.current = true;
    }
  }, []);
  
  // Animate propellers and morphing mechanism with realistic physics
  useFrame((state, delta) => {
    const time = state.clock.elapsedTime;
    
    // Apply realistic rotation from parent component (pitch, roll, yaw)
    if (droneRef.current) {
      // Convert rotation array [pitch, roll, yaw] to radians
      const [pitch, roll, yaw] = rotation.map(r => (r * Math.PI) / 180);
      
      // Apply rotations with smooth interpolation for realistic movement
      const smoothing = 0.15;
      const currentRotation = droneRef.current.rotation;
      
      // Pitch (X-axis) - nose up/down
      const targetPitch = pitch;
      currentRotation.x += (targetPitch - currentRotation.x) * smoothing;
      
      // Roll (Z-axis) - tilt left/right
      const targetRoll = roll;
      currentRotation.z += (targetRoll - currentRotation.z) * smoothing;
      
      // Yaw (Y-axis) - rotate left/right
      const targetYaw = yaw;
      // Handle wrap-around for yaw (0-360 degrees)
      let yawDiff = targetYaw - currentRotation.y;
      if (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      if (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      currentRotation.y += yawDiff * smoothing;
    }
    
    // Propeller animation - spins when armed or flying
    if (armed || flying) {
      // Base rotation speed depends on throttle and flight state
      const baseSpeed = flying ? (throttle / 100) * 25 + 10 : 5;
      
      propellerRefs.forEach((ref, i) => {
        if (ref.current) {
          // CW vs CCW rotation for realism (0,2 are CW, 1,3 are CCW)
          const direction = i % 2 === 0 ? 1 : -1;
          // Add variation based on maneuvering
          const maneuverFactor = 1 + (Math.random() * 0.1); 
          ref.current.rotation.y += baseSpeed * delta * direction * maneuverFactor;
        }
      });
    }
  });

  // LED Color based on status
  const getStatusColor = () => {
    if (!armed) return '#ef4444'; // Red - Disarmed
    if (flying) return '#22c55e'; // Green - Flying
    return '#eab308'; // Yellow - Armed/Standby
  };

  return (
    <group 
      ref={droneRef} 
      position={position} 
      dispose={null}
      castShadow
      receiveShadow
    >
      {/* Central Body - Sleek Aerodynamic Design */}
      <group>
        {/* Main Fuselage */}
        <mesh castShadow receiveShadow scale={[1, 0.6, 1.4]}>
          <sphereGeometry args={[0.15, 32, 32]} />
          <meshStandardMaterial 
            color="#1e293b" 
            roughness={0.3} 
            metalness={0.8}
            envMapIntensity={1}
          />
        </mesh>
        
        {/* Top Cover */}
        <mesh position={[0, 0.08, 0]} castShadow receiveShadow scale={[0.8, 0.4, 1.2]}>
          <sphereGeometry args={[0.15, 32, 32]} />
          <meshStandardMaterial 
            color="#334155" 
            roughness={0.5} 
            metalness={0.5}
          />
        </mesh>

        {/* Camera Gimbal */}
        <group position={[0, -0.05, 0.18]}>
          <mesh castShadow>
            <sphereGeometry args={[0.06, 32, 32]} />
            <meshStandardMaterial color="#0f172a" roughness={0.2} metalness={0.9} />
          </mesh>
          {/* Lens */}
          <mesh position={[0, 0, 0.05]} rotation={[Math.PI/2, 0, 0]}>
            <cylinderGeometry args={[0.03, 0.03, 0.02, 32]} />
            <meshStandardMaterial color="#000000" roughness={0} metalness={1} />
          </mesh>
          <mesh position={[0, 0, 0.061]} rotation={[Math.PI/2, 0, 0]}>
            <circleGeometry args={[0.025, 32]} />
            <meshStandardMaterial color="#10b981" emissive="#10b981" emissiveIntensity={0.5} />
          </mesh>
        </group>

        {/* Status LED Ring */}
        <mesh position={[0, 0.05, -0.18]} rotation={[Math.PI/2, 0, 0]}>
          <torusGeometry args={[0.03, 0.01, 16, 32]} />
          <meshStandardMaterial 
            color={getStatusColor()} 
            emissive={getStatusColor()}
            emissiveIntensity={2}
            toneMapped={false}
          />
        </mesh>
      </group>

      {/* Morphing Arms */}
      {morphingArmRefs.map((ref, index) => (
        <group key={index} ref={ref}>
          {/* Arm Structure */}
          <group rotation={[0, -Math.PI / 2, 0]}> {/* Align arm along local X axis */}
            {/* Main Arm Bar */}
            <mesh position={[0.2, 0, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.4, 0.04, 0.06]} />
              <meshStandardMaterial color="#475569" roughness={0.6} metalness={0.6} />
            </mesh>
            
            {/* Motor Mount */}
            <group position={[0.42, 0.02, 0]}>
              {/* Motor Housing */}
              <mesh castShadow receiveShadow>
                <cylinderGeometry args={[0.05, 0.05, 0.06, 32]} />
                <meshStandardMaterial color="#0f172a" roughness={0.4} metalness={0.8} />
              </mesh>
              
              {/* Motor Coils (Copper look) */}
              <mesh position={[0, 0.01, 0]}>
                <cylinderGeometry args={[0.046, 0.046, 0.03, 32]} />
                <meshStandardMaterial color="#b45309" roughness={0.3} metalness={0.9} />
              </mesh>

              {/* Propeller Shaft */}
              <mesh position={[0, 0.04, 0]}>
                <cylinderGeometry args={[0.005, 0.005, 0.04, 16]} />
                <meshStandardMaterial color="#94a3b8" metalness={1} roughness={0.2} />
              </mesh>

              {/* Propeller Assembly */}
              <group ref={propellerRefs[index]} position={[0, 0.05, 0]}>
                {/* Hub */}
                <mesh castShadow>
                  <cylinderGeometry args={[0.015, 0.015, 0.02, 16]} />
                  <meshStandardMaterial color="#cbd5e1" />
                </mesh>
                
                {/* Blades */}
                <mesh castShadow scale={[1, 0.1, 1]}>
                  <boxGeometry args={[0.5, 0.02, 0.06]} />
                  <meshStandardMaterial 
                    color={index < 2 ? "#3b82f6" : "#ef4444"} // Front blue, Rear red
                    transparent 
                    opacity={armed || flying ? 0.6 : 1} // Motion blur effect
                  />
                </mesh>
              </group>
              
              {/* Navigation LED under motor */}
              <mesh position={[0, -0.04, 0]}>
                <sphereGeometry args={[0.015, 16, 16]} />
                <meshStandardMaterial 
                  color={index < 2 ? "#00ff00" : "#ff0000"} // Front Green, Rear Red
                  emissive={index < 2 ? "#00ff00" : "#ff0000"}
                  emissiveIntensity={3}
                  toneMapped={false}
                />
              </mesh>
            </group>
          </group>
        </group>
      ))}
    </group>
  );
}
