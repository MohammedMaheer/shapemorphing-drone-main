/**
 * useDroneConnection - React hook for drone communication
 * 
 * Provides seamless integration between React components and drone hardware.
 * Handles connection state, telemetry updates, and command execution.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import DroneConnectionService, { 
  getDroneService, 
  ConnectionState, 
  DroneProtocol 
} from '../services/DroneConnectionService';
import AutonomousNavigation, { NavState } from '../services/AutonomousNavigation';

/**
 * Hook for managing drone connection and control
 * @param {Object} options - Configuration options
 * @param {boolean} options.autoConnect - Auto-connect on mount
 * @param {string} options.url - WebSocket URL
 * @param {string} options.protocol - DroneProtocol type
 */
export function useDroneConnection(options = {}) {
  const {
    autoConnect = false,
    url = 'ws://localhost:8765',
    protocol = DroneProtocol.MAVLINK
  } = options;

  // Connection state
  const [connectionState, setConnectionState] = useState(ConnectionState.DISCONNECTED);
  const [isConnected, setIsConnected] = useState(false);
  const [isSimulation, setIsSimulation] = useState(true);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  // Telemetry state
  const [telemetry, setTelemetry] = useState({
    position: { lat: 0, lon: 0 },
    altitude: 0,
    relativeAltitude: 0,
    velocity: { x: 0, y: 0, z: 0 },
    attitude: { pitch: 0, roll: 0, yaw: 0 },
    heading: 0,
    battery: { voltage: 0, current: 0, remaining: 100 },
    gps: { satellites: 0, fix: 0, hdop: 0 },
    armed: false,
    mode: 'UNKNOWN',
    systemStatus: 'UNKNOWN'
  });

  // Navigation state
  const [navState, setNavState] = useState(NavState.IDLE);
  const [missionProgress, setMissionProgress] = useState(0);
  const [currentWaypoint, setCurrentWaypoint] = useState(0);

  // Services
  const droneServiceRef = useRef(null);
  const navServiceRef = useRef(null);

  // Initialize services
  useEffect(() => {
    droneServiceRef.current = getDroneService();
    navServiceRef.current = new AutonomousNavigation(droneServiceRef.current);

    // Set up callbacks
    const unsubTelemetry = droneServiceRef.current.onTelemetry((data) => {
      setTelemetry(data);
      setConnectionState(droneServiceRef.current.getConnectionState());
    });

    const unsubStatus = droneServiceRef.current.onStatus((message) => {
      setStatusMessage(message);
      console.log('📢 Drone Status:', message);
    });

    const unsubError = droneServiceRef.current.onError((message) => {
      setErrorMessage(message);
      console.error('❌ Drone Error:', message);
    });

    const unsubNavState = navServiceRef.current.onStateChange((state, message) => {
      setNavState(state);
      setStatusMessage(message);
    });

    const unsubNavProgress = navServiceRef.current.onProgress((progress) => {
      setMissionProgress(progress.progress);
      setCurrentWaypoint(progress.waypointIndex);
    });

    // Auto-connect if enabled
    if (autoConnect && !isSimulation) {
      connect(url, protocol);
    }

    return () => {
      unsubTelemetry();
      unsubStatus();
      unsubError();
      unsubNavState();
      unsubNavProgress();
    };
  }, []);

  // Update connection status
  useEffect(() => {
    setIsConnected(
      connectionState === ConnectionState.CONNECTED ||
      connectionState === ConnectionState.ARMED ||
      connectionState === ConnectionState.FLYING
    );
  }, [connectionState]);

  /**
   * Connect to drone
   */
  const connect = useCallback(async (wsUrl = url, droneProtocol = protocol) => {
    if (!droneServiceRef.current) return false;
    
    setIsSimulation(false);
    setErrorMessage('');
    
    try {
      await droneServiceRef.current.connect(wsUrl, droneProtocol);
      setConnectionState(ConnectionState.CONNECTED);
      return true;
    } catch (error) {
      setErrorMessage(`Connection failed: ${error.message}`);
      setConnectionState(ConnectionState.ERROR);
      return false;
    }
  }, [url, protocol]);

  /**
   * Disconnect from drone
   */
  const disconnect = useCallback(() => {
    if (!droneServiceRef.current) return;
    
    droneServiceRef.current.disconnect();
    setConnectionState(ConnectionState.DISCONNECTED);
    setIsConnected(false);
  }, []);

  /**
   * Switch to simulation mode
   */
  const enableSimulation = useCallback(() => {
    disconnect();
    setIsSimulation(true);
    setStatusMessage('Simulation mode enabled');
  }, [disconnect]);

  /**
   * Arm the drone
   */
  const arm = useCallback(async () => {
    if (isSimulation) {
      setTelemetry(prev => ({ ...prev, armed: true }));
      setStatusMessage('Armed (simulation)');
      return true;
    }
    
    if (!droneServiceRef.current) return false;
    return await droneServiceRef.current.arm();
  }, [isSimulation]);

  /**
   * Disarm the drone
   */
  const disarm = useCallback(async () => {
    if (isSimulation) {
      setTelemetry(prev => ({ ...prev, armed: false }));
      setStatusMessage('Disarmed (simulation)');
      return true;
    }
    
    if (!droneServiceRef.current) return false;
    return await droneServiceRef.current.disarm();
  }, [isSimulation]);

  /**
   * Take off to altitude
   */
  const takeoff = useCallback(async (altitude = 10) => {
    if (isSimulation) {
      setTelemetry(prev => ({ 
        ...prev, 
        relativeAltitude: altitude,
        mode: 'GUIDED'
      }));
      setStatusMessage(`Taking off to ${altitude}m (simulation)`);
      return true;
    }
    
    if (!droneServiceRef.current) return false;
    return await droneServiceRef.current.takeoff(altitude);
  }, [isSimulation]);

  /**
   * Land the drone
   */
  const land = useCallback(async () => {
    if (isSimulation) {
      setTelemetry(prev => ({ 
        ...prev, 
        relativeAltitude: 0,
        mode: 'LAND'
      }));
      setStatusMessage('Landing (simulation)');
      return true;
    }
    
    if (!droneServiceRef.current) return false;
    return await droneServiceRef.current.land();
  }, [isSimulation]);

  /**
   * Return to launch
   */
  const returnToLaunch = useCallback(async () => {
    if (isSimulation) {
      setTelemetry(prev => ({ ...prev, mode: 'RTL' }));
      setStatusMessage('Returning to launch (simulation)');
      return true;
    }
    
    if (!droneServiceRef.current) return false;
    return await droneServiceRef.current.returnToLaunch();
  }, [isSimulation]);

  /**
   * Go to position
   */
  const goToPosition = useCallback(async (lat, lon, alt) => {
    if (isSimulation) {
      setTelemetry(prev => ({ 
        ...prev, 
        position: { lat, lon },
        relativeAltitude: alt
      }));
      setStatusMessage(`Flying to ${lat.toFixed(6)}, ${lon.toFixed(6)} (simulation)`);
      return true;
    }
    
    if (!droneServiceRef.current) return false;
    return await droneServiceRef.current.goToPosition(lat, lon, alt);
  }, [isSimulation]);

  /**
   * Set velocity
   */
  const setVelocity = useCallback(async (vx, vy, vz, yawRate = 0) => {
    if (isSimulation) {
      setTelemetry(prev => ({ 
        ...prev, 
        velocity: { x: vx, y: vy, z: vz, yawRate }
      }));
      return true;
    }
    
    if (!droneServiceRef.current) return false;
    return await droneServiceRef.current.setVelocity(vx, vy, vz, yawRate);
  }, [isSimulation]);

  /**
   * Control gripper
   */
  const controlGripper = useCallback(async (close) => {
    if (isSimulation) {
      setStatusMessage(close ? 'Gripper closed (simulation)' : 'Gripper opened (simulation)');
      return true;
    }
    
    if (!droneServiceRef.current) return false;
    return await droneServiceRef.current.controlGripper(close);
  }, [isSimulation]);

  // ==================== Autonomous Navigation ====================

  /**
   * Set home position for navigation
   */
  const setHomePosition = useCallback((lat, lon, alt = 0) => {
    if (!navServiceRef.current) return;
    navServiceRef.current.setHomePosition(lat, lon, alt);
  }, []);

  /**
   * Create and execute delivery mission
   */
  const startDeliveryMission = useCallback(async (pickup, dropoff, cruiseAlt = 15) => {
    if (!navServiceRef.current) return false;
    
    const mission = navServiceRef.current.createDeliveryMission(pickup, dropoff, cruiseAlt);
    
    if (isSimulation) {
      setStatusMessage('Running delivery mission (simulation)');
      setNavState(NavState.EXECUTING);
      // Simulate mission progress
      let progress = 0;
      const interval = setInterval(() => {
        progress += 5;
        setMissionProgress(progress);
        setCurrentWaypoint(Math.floor(progress / (100 / mission.waypoints.length)));
        
        if (progress >= 100) {
          clearInterval(interval);
          setNavState(NavState.COMPLETE);
          setStatusMessage('Delivery complete (simulation)');
        }
      }, 1000);
      return true;
    }
    
    return await navServiceRef.current.executeMission();
  }, [isSimulation]);

  /**
   * Create and execute survey mission
   */
  const startSurveyMission = useCallback(async (points, defaultAlt = 20) => {
    if (!navServiceRef.current) return false;
    
    navServiceRef.current.createSurveyMission(points, defaultAlt);
    
    if (isSimulation) {
      setStatusMessage('Running survey mission (simulation)');
      setNavState(NavState.EXECUTING);
      return true;
    }
    
    return await navServiceRef.current.executeMission();
  }, [isSimulation]);

  /**
   * Pause mission
   */
  const pauseMission = useCallback(async () => {
    if (!navServiceRef.current) return false;
    
    if (isSimulation) {
      setNavState(NavState.PAUSED);
      setStatusMessage('Mission paused (simulation)');
      return true;
    }
    
    return await navServiceRef.current.pauseMission();
  }, [isSimulation]);

  /**
   * Resume mission
   */
  const resumeMission = useCallback(async () => {
    if (!navServiceRef.current) return false;
    
    if (isSimulation) {
      setNavState(NavState.EXECUTING);
      setStatusMessage('Mission resumed (simulation)');
      return true;
    }
    
    return await navServiceRef.current.resumeMission();
  }, [isSimulation]);

  /**
   * Abort mission
   */
  const abortMission = useCallback(async () => {
    if (!navServiceRef.current) return false;
    
    if (isSimulation) {
      setNavState(NavState.IDLE);
      setMissionProgress(0);
      setStatusMessage('Mission aborted (simulation)');
      return true;
    }
    
    return await navServiceRef.current.abortMission();
  }, [isSimulation]);

  /**
   * Emergency stop
   */
  const emergencyStop = useCallback(async () => {
    if (!navServiceRef.current) return false;
    
    setStatusMessage('🚨 EMERGENCY STOP');
    
    if (isSimulation) {
      setNavState(NavState.IDLE);
      setTelemetry(prev => ({ 
        ...prev, 
        mode: 'LAND',
        relativeAltitude: 0
      }));
      return true;
    }
    
    return await navServiceRef.current.emergencyStop();
  }, [isSimulation]);

  /**
   * Set geofence
   */
  const setGeofence = useCallback((points) => {
    if (!navServiceRef.current) return;
    navServiceRef.current.setGeofence(points);
  }, []);

  /**
   * Add no-fly zone
   */
  const addNoFlyZone = useCallback((zone) => {
    if (!navServiceRef.current) return;
    navServiceRef.current.addNoFlyZone(zone);
  }, []);

  /**
   * Upload mission from waypoints
   */
  const uploadMission = useCallback((waypoints) => {
    if (!navServiceRef.current) return;
    navServiceRef.current.createMissionFromWaypoints(waypoints);
  }, []);

  /**
   * Start current mission
   */
  const startMission = useCallback(() => {
    if (!navServiceRef.current) return;
    navServiceRef.current.executeMission();
  }, []);

  /**
   * Start Orbit Mission
   */
  const startOrbitMission = useCallback((center, radius, altitude, turns) => {
    if (!navServiceRef.current) return;
    navServiceRef.current.createOrbitMission(center, radius, altitude, turns);
    navServiceRef.current.executeMission();
  }, []);

  /**
   * Start Follow Me
   */
  const startFollowMe = useCallback((targetSource) => {
    if (!navServiceRef.current) return;
    navServiceRef.current.startFollowMe(targetSource);
  }, []);

  /**
   * Stop Follow Me
   */
  const stopFollowMe = useCallback(() => {
    if (!navServiceRef.current) return;
    navServiceRef.current.stopFollowMe();
  }, []);

  // Simulation Physics Loop
  useEffect(() => {
    if (!isSimulation) return;

    let lastTime = Date.now();
    const loop = setInterval(() => {
      const now = Date.now();
      const dt = (now - lastTime) / 1000;
      lastTime = now;

      setTelemetry(prev => {
        // Skip if not armed or not flying (unless taking off)
        if (!prev.armed && prev.mode !== 'GUIDED') return prev;

        const { velocity, position, altitude, relativeAltitude, attitude } = prev;
        
        // Update position (approximate meters to degrees)
        // 1 deg lat ~ 111km, 1 deg lon ~ 111km * cos(lat)
        // velocity.x is North/South (Latitude), velocity.y is East/West (Longitude)
        // BUT in standard drone frames: x is forward, y is right.
        // We need to rotate velocity by yaw to get global frame.
        
        const yawRad = (attitude.yaw * Math.PI) / 180;
        const vNorth = velocity.x * Math.cos(yawRad) - velocity.y * Math.sin(yawRad);
        const vEast = velocity.x * Math.sin(yawRad) + velocity.y * Math.cos(yawRad);

        const latChange = (vNorth * dt) / 111139; 
        const lonChange = (vEast * dt) / (111139 * Math.cos(position.lat * Math.PI / 180));
        const altChange = velocity.z * dt;

        // Update attitude (banking simulation)
        // Simple model: tilt proportional to velocity (drag) or acceleration
        // Here we just tilt to show movement
        const targetPitch = velocity.x * -2; // Tilt forward (negative pitch) to go forward
        const targetRoll = velocity.y * 2;   // Tilt right (positive roll) to go right
        
        // Yaw update (we need to store yawRate somewhere, for now assume it's in velocity.yawRate if we add it)
        const yawChange = (velocity.yawRate || 0) * dt;

        return {
          ...prev,
          position: {
            lat: position.lat + latChange,
            lon: position.lon + lonChange
          },
          altitude: Math.max(0, altitude + altChange),
          relativeAltitude: Math.max(0, relativeAltitude + altChange),
          attitude: {
            pitch: prev.attitude.pitch * 0.9 + targetPitch * 0.1,
            roll: prev.attitude.roll * 0.9 + targetRoll * 0.1,
            yaw: (prev.attitude.yaw + yawChange) % 360
          }
        };
      });
    }, 16); // ~60Hz

    return () => clearInterval(loop);
  }, [isSimulation]);

  return {
    // Connection
    connectionState,
    isConnected,
    isSimulation,
    statusMessage,
    errorMessage,
    connect,
    disconnect,
    enableSimulation,

    // Telemetry
    telemetry,

    // Basic controls
    arm,
    disarm,
    takeoff,
    land,
    returnToLaunch,
    goToPosition,
    setVelocity,
    controlGripper,

    // Navigation
    navState,
    missionProgress,
    currentWaypoint,
    setHomePosition,
    startDeliveryMission,
    startSurveyMission,
    uploadMission,
    startMission,
    startOrbitMission,
    startFollowMe,
    stopFollowMe,
    pauseMission,
    resumeMission,
    abortMission,
    emergencyStop,
    setGeofence,
    addNoFlyZone,
    uploadMission,
    startMission,
    startOrbitMission,
    startFollowMe,
    stopFollowMe
  };
}

export default useDroneConnection;
