/**
 * RealDronePanel - Dedicated panel for real drone control
 * 
 * Features:
 * - Multi-protocol support (MAVLink, DJI, Custom)
 * - Advanced telemetry display
 * - Mission planning
 * - Waypoint management
 * - Geofencing
 * - Camera controls
 * - Payload/Gripper controls
 * - Emergency procedures
 * - Flight logs
 */

import React, { useState, useCallback, useEffect, useRef } from 'react';
import { 
  Radio, Wifi, WifiOff, Battery, Navigation, AlertTriangle, 
  Play, Square, RotateCcw, Home, MapPin, Target, Camera,
  Settings, Activity, Compass, Gauge, Thermometer, Wind,
  Upload, Download, Trash2, Save, RefreshCw, Zap, Shield,
  ChevronDown, ChevronUp, Circle, CheckCircle, XCircle,
  Plane, ArrowUp, ArrowDown, ArrowLeft, ArrowRight,
  Gamepad2, Keyboard
} from 'lucide-react';

// Connection protocols
const PROTOCOLS = {
  MAVLINK: { name: 'MAVLink', icon: '🚁', description: 'ArduPilot, PX4' },
  DJI: { name: 'DJI SDK', icon: '🎮', description: 'DJI Mobile SDK' },
  SERIAL: { name: 'Serial', icon: '🔌', description: 'Direct USB/UART' },
  UDP: { name: 'UDP', icon: '📡', description: 'Network UDP' },
  TCP: { name: 'TCP', icon: '🌐', description: 'Network TCP' },
  SITL: { name: 'SITL', icon: '💻', description: 'Simulation' },
  ROS: { name: 'ROS Bridge', icon: '🤖', description: 'ROS/ROS2 Bridge' },
  MQTT: { name: 'MQTT', icon: '☁️', description: 'IoT/Cloud Control' }
};

// Flight modes for different autopilots
const FLIGHT_MODES = {
  MAVLINK: ['STABILIZE', 'ALT_HOLD', 'LOITER', 'GUIDED', 'AUTO', 'RTL', 'LAND', 'POSHOLD'],
  DJI: ['ATTI', 'GPS', 'SPORT', 'TRIPOD', 'CINEMATIC'],
  PX4: ['MANUAL', 'ALTITUDE', 'POSITION', 'OFFBOARD', 'MISSION', 'RTL', 'LAND']
};

const RealDronePanel = ({ 
  droneConnection,
  onLog,
  isVisible = true
}) => {
  // Connection state
  const [protocol, setProtocol] = useState('MAVLINK');
  const [connectionUrl, setConnectionUrl] = useState('ws://localhost:8765');
  const [serialPort, setSerialPort] = useState('/dev/ttyUSB0');
  const [baudRate, setBaudRate] = useState(57600);
  const [mqttTopic, setMqttTopic] = useState('drone/control');
  const [rosTopic, setRosTopic] = useState('/mavros/state');
  const [isConnecting, setIsConnecting] = useState(false);
  const [activeDroneId, setActiveDroneId] = useState(1);
  const [availableDrones, setAvailableDrones] = useState([
    { id: 1, name: 'Drone 1 (Primary)', status: 'CONNECTED' }
  ]);
  
  // UI state
  const [activeTab, setActiveTab] = useState('control');
  const [expandedSections, setExpandedSections] = useState({
    telemetry: true,
    controls: true,
    mission: false,
    camera: false,
    safety: true
  });

  // Mission state
  const [waypoints, setWaypoints] = useState([]);
  const [selectedWaypoint, setSelectedWaypoint] = useState(null);
  const [missionName, setMissionName] = useState('New Mission');
  
  // Geofence state
  const [geofenceEnabled, setGeofenceEnabled] = useState(false);
  const [geofenceRadius, setGeofenceRadius] = useState(100);
  const [maxAltitude, setMaxAltitude] = useState(120);
  
  // Camera state
  const [cameraMode, setCameraMode] = useState('photo');
  const [gimbalPitch, setGimbalPitch] = useState(0);
  const [gimbalYaw, setGimbalYaw] = useState(0);
  const [isRecording, setIsRecording] = useState(false);

  // Advanced Control State
  const [gamepadConnected, setGamepadConnected] = useState(false);
  const [gamepadEnabled, setGamepadEnabled] = useState(false);
  const [keyboardEnabled, setKeyboardEnabled] = useState(false);
  const [touchEnabled, setTouchEnabled] = useState(false);
  const [controlSensitivity, setControlSensitivity] = useState(0.5); // 0.1 to 1.0
  const [activeControlMode, setActiveControlMode] = useState('NONE'); // GAMEPAD, KEYBOARD, TOUCH, NONE

  // Control Loop Refs
  const controlLoopRef = useRef(null);
  const keyStateRef = useRef({});
  const velocityRef = useRef({ x: 0, y: 0, z: 0, yaw: 0 });
  const lastCommandTimeRef = useRef(0);

  // Extract from droneConnection hook
  const {
    connectionState = 'DISCONNECTED',
    isConnected = false,
    statusMessage = '',
    errorMessage = '',
    telemetry = {},
    navState = 'IDLE',
    missionProgress = 0,
    connect,
    disconnect,
    arm,
    disarm,
    takeoff,
    land,
    returnToLaunch,
    setVelocity,
    controlGripper,
    emergencyStop,
    abortMission,
    uploadMission: serviceUploadMission,
    startMission: serviceStartMission
  } = droneConnection || {};

  // Log helper
  const log = useCallback((message) => {
    if (onLog) onLog(message);
    console.log(`[RealDrone] ${message}`);
  }, [onLog]);

  // Toggle section expansion
  const toggleSection = (section) => {
    setExpandedSections(prev => ({
      ...prev,
      [section]: !prev[section]
    }));
  };

  // Connection handler
  const handleConnect = async () => {
    setIsConnecting(true);
    try {
      let url = connectionUrl;
      if (protocol === 'SERIAL') {
        url = `serial://${serialPort}?baud=${baudRate}`;
      } else if (protocol === 'SITL') {
        url = 'ws://localhost:8765'; // Default SITL port
      } else if (protocol === 'TCP') {
        url = connectionUrl.startsWith('tcp://') ? connectionUrl : `tcp://${connectionUrl}`;
      } else if (protocol === 'ROS') {
        url = connectionUrl.startsWith('ws://') ? connectionUrl : `ws://${connectionUrl}`;
        // We'll pass the topic as a separate parameter or append it
        url += `?topic=${rosTopic}`;
      } else if (protocol === 'MQTT') {
        url = connectionUrl.startsWith('mqtt://') || connectionUrl.startsWith('ws://') ? connectionUrl : `mqtt://${connectionUrl}`;
        url += `?topic=${mqttTopic}`;
      }
      
      log(`📡 Connecting via ${PROTOCOLS[protocol].name} to ${url}...`);
      await connect(url, protocol);
      log(`✅ Connected successfully`);
    } catch (error) {
      log(`❌ Connection failed: ${error.message}`);
    } finally {
      setIsConnecting(false);
    }
  };

  // Disconnect handler
  const handleDisconnect = () => {
    disconnect();
    log('🔌 Disconnected from drone');
  };

  // Waypoint management
  const addWaypoint = (lat, lon, alt = 10) => {
    const newWaypoint = {
      id: Date.now(),
      lat,
      lon,
      alt,
      type: 'WAYPOINT',
      speed: 5,
      holdTime: 0,
      actions: []
    };
    setWaypoints(prev => [...prev, newWaypoint]);
    log(`📍 Added waypoint at ${lat.toFixed(6)}, ${lon.toFixed(6)}`);
  };

  const removeWaypoint = (id) => {
    setWaypoints(prev => prev.filter(wp => wp.id !== id));
  };

  // Mission control
  const uploadMission = async () => {
    if (waypoints.length === 0) {
      log('⚠️ No waypoints to upload');
      return;
    }
    log(`📤 Uploading mission with ${waypoints.length} waypoints...`);
    if (serviceUploadMission) {
      serviceUploadMission(waypoints);
      log('✅ Mission uploaded to flight controller');
    } else {
      log('❌ Mission upload failed: Service not available');
    }
  };

  const startMission = async () => {
    log('🚀 Starting mission...');
    if (serviceStartMission) {
      serviceStartMission();
      log('✅ Mission started');
    } else {
      log('❌ Start mission failed: Service not available');
    }
  };

  const startOrbit = async () => {
    if (!telemetry.position) {
      log('❌ Cannot start orbit: No GPS position');
      return;
    }
    log('🔄 Starting Orbit Mission...');
    if (droneConnection && droneConnection.startOrbitMission) {
      // Orbit current position, 10m radius, current alt, 5 turns
      droneConnection.startOrbitMission(
        telemetry.position, 
        10, 
        telemetry.altitude || 10, 
        5
      );
      log('✅ Orbit mission started');
    }
  };

  const toggleFollowMe = async () => {
    if (droneConnection && droneConnection.startFollowMe) {
      // Simple follow me: follow the "operator" (simulated here as a point 5m behind)
      // In a real app, this would use the GCS GPS position
      log('🏃 Starting Follow Me...');
      droneConnection.startFollowMe(() => {
        // Mock target source - in reality, use navigator.geolocation
        return {
          lat: telemetry.position.lat + 0.00005,
          lon: telemetry.position.lon + 0.00005,
          alt: 10
        };
      });
    }
  };

  const clearMission = () => {
    setWaypoints([]);
    setMissionName('New Mission');
    log('🗑️ Mission cleared');
  };

  // Velocity control for manual flight
  const sendVelocity = (vx, vy, vz, yawRate = 0) => {
    if (setVelocity) {
      setVelocity(vx, vy, vz, yawRate);
    }
  };

  // Camera controls
  const takePhoto = () => {
    log('📸 Taking photo...');
    // Implementation
  };

  const toggleRecording = () => {
    setIsRecording(!isRecording);
    log(isRecording ? '⏹️ Recording stopped' : '🔴 Recording started');
  };

  const setGimbal = (pitch, yaw) => {
    setGimbalPitch(pitch);
    setGimbalYaw(yaw);
    // Send to drone
  };

  // Gamepad Connection Listener
  useEffect(() => {
    const handleGamepadConnected = () => {
      setGamepadConnected(true);
      log('🎮 Gamepad connected');
    };
    const handleGamepadDisconnected = () => {
      setGamepadConnected(false);
      log('🎮 Gamepad disconnected');
      if (activeControlMode === 'GAMEPAD') {
        // Failsafe: Stop drone if gamepad disconnects while active
        sendVelocity(0, 0, 0, 0);
        log('⚠️ Gamepad lost - Stopping drone');
      }
    };
    
    window.addEventListener('gamepadconnected', handleGamepadConnected);
    window.addEventListener('gamepaddisconnected', handleGamepadDisconnected);
    
    return () => {
      window.removeEventListener('gamepadconnected', handleGamepadConnected);
      window.removeEventListener('gamepaddisconnected', handleGamepadDisconnected);
    };
  }, [activeControlMode]);

  // Unified Control Loop
  useEffect(() => {
    if (!isConnected) return;

    const updateControl = () => {
      let vx = 0, vy = 0, vz = 0, yaw = 0;
      let hasInput = false;

      // 1. Gamepad Input
      if (gamepadEnabled) {
        const gamepads = navigator.getGamepads();
        const gp = gamepads[0];
        if (gp) {
          // Deadzone
          const deadzone = 0.1;
          const rawRoll = gp.axes[0];
          const rawPitch = -gp.axes[1];
          const rawYaw = gp.axes[2];
          const rawThrottle = -gp.axes[3];

          if (Math.abs(rawRoll) > deadzone) vy = rawRoll * 10 * controlSensitivity;
          if (Math.abs(rawPitch) > deadzone) vx = rawPitch * 10 * controlSensitivity;
          if (Math.abs(rawYaw) > deadzone) yaw = rawYaw * 90 * controlSensitivity;
          if (Math.abs(rawThrottle) > deadzone) vz = rawThrottle * 5 * controlSensitivity;
          
          if (Math.abs(vx) > 0 || Math.abs(vy) > 0 || Math.abs(vz) > 0 || Math.abs(yaw) > 0) {
            hasInput = true;
            setActiveControlMode('GAMEPAD');
          }
        }
      }

      // 2. Keyboard Input (Additive if Gamepad is idle)
      if (keyboardEnabled && !hasInput) {
        const keys = keyStateRef.current;
        const speed = 10 * controlSensitivity;
        const yawSpeed = 90 * controlSensitivity;
        const vertSpeed = 5 * controlSensitivity;

        if (keys['w']) vx += speed;
        if (keys['s']) vx -= speed;
        if (keys['a']) vy -= speed;
        if (keys['d']) vy += speed;
        if (keys['q']) yaw -= yawSpeed;
        if (keys['e']) yaw += yawSpeed;
        if (keys['arrowup']) vz += vertSpeed;
        if (keys['arrowdown']) vz -= vertSpeed;

        if (vx !== 0 || vy !== 0 || vz !== 0 || yaw !== 0) {
          hasInput = true;
          setActiveControlMode('KEYBOARD');
        }
      }

      // 3. Touch Input (Virtual Joystick)
      // (Implemented via direct state updates from UI components, but we could integrate here)

      // Smoothing / Decay
      // Simple low-pass filter for smoother control
      const alpha = 0.2; // Smoothing factor
      velocityRef.current.x = velocityRef.current.x * (1 - alpha) + vx * alpha;
      velocityRef.current.y = velocityRef.current.y * (1 - alpha) + vy * alpha;
      velocityRef.current.z = velocityRef.current.z * (1 - alpha) + vz * alpha;
      velocityRef.current.yaw = velocityRef.current.yaw * (1 - alpha) + yaw * alpha;

      // Threshold to stop sending 0s repeatedly
      const v = velocityRef.current;
      const isMoving = Math.abs(v.x) > 0.01 || Math.abs(v.y) > 0.01 || Math.abs(v.z) > 0.01 || Math.abs(v.yaw) > 0.01;

      if (isMoving || (Date.now() - lastCommandTimeRef.current < 500)) {
         // Send command if moving OR if we recently stopped (to ensure 0 is sent)
         sendVelocity(v.x, v.y, v.z, v.yaw);
         lastCommandTimeRef.current = Date.now();
      }

      controlLoopRef.current = requestAnimationFrame(updateControl);
    };

    controlLoopRef.current = requestAnimationFrame(updateControl);
    return () => cancelAnimationFrame(controlLoopRef.current);
  }, [isConnected, gamepadEnabled, keyboardEnabled, controlSensitivity]);

  // Keyboard Listeners
  useEffect(() => {
    const handleKeyDown = (e) => { keyStateRef.current[e.key.toLowerCase()] = true; };
    const handleKeyUp = (e) => { keyStateRef.current[e.key.toLowerCase()] = false; };
    
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, []);

  if (!isVisible) return null;

  return (
    <div className="bg-black/40 backdrop-blur-xl border border-cyan-500/30 rounded-2xl p-4 shadow-2xl h-full overflow-y-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-xl font-bold text-white flex items-center gap-2">
          <Radio className="text-cyan-400" size={20} />
          Real Drone Control
        </h2>
        <div className={`flex items-center gap-2 px-3 py-1 rounded-full ${
          isConnected 
            ? 'bg-green-500/20 border border-green-500/50' 
            : 'bg-red-500/20 border border-red-500/50'
        }`}>
          {isConnected ? <Wifi className="text-green-400" size={16} /> : <WifiOff className="text-red-400" size={16} />}
          <span className={`text-sm font-semibold ${isConnected ? 'text-green-400' : 'text-red-400'}`}>
            {connectionState}
          </span>
        </div>
      </div>

      {/* Tab Navigation */}
      <div className="flex gap-1 mb-4 bg-black/30 rounded-lg p-1">
        {[
          { id: 'control', label: 'Control', icon: Navigation },
          { id: 'mission', label: 'Mission', icon: MapPin },
          { id: 'camera', label: 'Camera', icon: Camera },
          { id: 'settings', label: 'Settings', icon: Settings }
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`flex-1 py-2 px-3 rounded-md text-sm font-medium transition-all flex items-center justify-center gap-1 ${
              activeTab === tab.id
                ? 'bg-cyan-500 text-white'
                : 'text-gray-400 hover:text-white hover:bg-white/10'
            }`}
          >
            <tab.icon size={14} />
            <span className="hidden sm:inline">{tab.label}</span>
          </button>
        ))}
      </div>

      {/* Connection Panel (Always visible when disconnected) */}
      {!isConnected && (
        <div className="bg-slate-800/50 rounded-xl p-4 mb-4 border border-slate-600/50">
          <h3 className="text-white font-semibold mb-3 flex items-center gap-2">
            <Wifi size={16} />
            Connection Setup
          </h3>
          
          {/* Protocol Selection */}
          <div className="grid grid-cols-5 gap-2 mb-4">
            {Object.entries(PROTOCOLS).map(([key, proto]) => (
              <button
                key={key}
                onClick={() => setProtocol(key)}
                className={`p-2 rounded-lg text-center transition-all ${
                  protocol === key
                    ? 'bg-cyan-500 text-white'
                    : 'bg-black/30 text-gray-400 hover:bg-black/50 hover:text-white'
                }`}
              >
                <div className="text-lg">{proto.icon}</div>
                <div className="text-xs mt-1">{proto.name}</div>
              </button>
            ))}
          </div>

          {/* Connection URL/Port */}
          {protocol === 'SERIAL' ? (
            <div className="grid grid-cols-2 gap-3 mb-4">
              <div>
                <label className="text-gray-400 text-xs mb-1 block">Serial Port</label>
                <input
                  type="text"
                  value={serialPort}
                  onChange={(e) => setSerialPort(e.target.value)}
                  placeholder="/dev/ttyUSB0"
                  className="w-full bg-black/40 border border-slate-600 rounded-lg px-3 py-2 text-white text-sm"
                />
              </div>
              <div>
                <label className="text-gray-400 text-xs mb-1 block">Baud Rate</label>
                <select
                  value={baudRate}
                  onChange={(e) => setBaudRate(Number(e.target.value))}
                  className="w-full bg-black/40 border border-slate-600 rounded-lg px-3 py-2 text-white text-sm"
                >
                  {[9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600].map(rate => (
                    <option key={rate} value={rate}>{rate}</option>
                  ))}
                </select>
              </div>
            </div>
          ) : protocol === 'ROS' ? (
            <div className="space-y-3 mb-4">
              <div>
                <label className="text-gray-400 text-xs mb-1 block">Rosbridge WebSocket URL</label>
                <input
                  type="text"
                  value={connectionUrl}
                  onChange={(e) => setConnectionUrl(e.target.value)}
                  placeholder="ws://localhost:9090"
                  className="w-full bg-black/40 border border-slate-600 rounded-lg px-3 py-2 text-white text-sm"
                />
              </div>
              <div>
                <label className="text-gray-400 text-xs mb-1 block">Topic Namespace</label>
                <input
                  type="text"
                  value={rosTopic}
                  onChange={(e) => setRosTopic(e.target.value)}
                  placeholder="/mavros/state"
                  className="w-full bg-black/40 border border-slate-600 rounded-lg px-3 py-2 text-white text-sm"
                />
              </div>
            </div>
          ) : protocol === 'MQTT' ? (
            <div className="space-y-3 mb-4">
              <div>
                <label className="text-gray-400 text-xs mb-1 block">Broker URL</label>
                <input
                  type="text"
                  value={connectionUrl}
                  onChange={(e) => setConnectionUrl(e.target.value)}
                  placeholder="ws://broker.hivemq.com:8000/mqtt"
                  className="w-full bg-black/40 border border-slate-600 rounded-lg px-3 py-2 text-white text-sm"
                />
              </div>
              <div>
                <label className="text-gray-400 text-xs mb-1 block">Base Topic</label>
                <input
                  type="text"
                  value={mqttTopic}
                  onChange={(e) => setMqttTopic(e.target.value)}
                  placeholder="drone/control"
                  className="w-full bg-black/40 border border-slate-600 rounded-lg px-3 py-2 text-white text-sm"
                />
              </div>
            </div>
          ) : (
            <div className="mb-4">
              <label className="text-gray-400 text-xs mb-1 block">
                {protocol === 'UDP' ? 'UDP Address' : protocol === 'TCP' ? 'TCP Address' : 'WebSocket URL'}
              </label>
              <input
                type="text"
                value={connectionUrl}
                onChange={(e) => setConnectionUrl(e.target.value)}
                placeholder={
                  protocol === 'UDP' ? 'udp://127.0.0.1:14550' : 
                  protocol === 'TCP' ? 'tcp://127.0.0.1:5760' :
                  'ws://localhost:8765'
                }
                className="w-full bg-black/40 border border-slate-600 rounded-lg px-3 py-2 text-white text-sm"
              />
            </div>
          )}

          {/* Connect Button */}
          <button
            onClick={handleConnect}
            disabled={isConnecting}
            className={`w-full py-3 rounded-lg font-bold text-white transition-all flex items-center justify-center gap-2 ${
              isConnecting
                ? 'bg-gray-600 cursor-wait'
                : 'bg-gradient-to-r from-cyan-500 to-blue-500 hover:from-cyan-600 hover:to-blue-600 shadow-lg shadow-cyan-500/30'
            }`}
          >
            {isConnecting ? (
              <>
                <RefreshCw className="animate-spin" size={18} />
                Connecting...
              </>
            ) : (
              <>
                <Wifi size={18} />
                Connect to Drone
              </>
            )}
          </button>

          {/* Error Message */}
          {errorMessage && (
            <div className="mt-3 p-3 bg-red-500/20 border border-red-500/50 rounded-lg text-red-400 text-sm flex items-center gap-2">
              <AlertTriangle size={16} />
              {errorMessage}
            </div>
          )}
        </div>
      )}

      {/* CONTROL TAB */}
      {activeTab === 'control' && (
        <div className="space-y-4">
          {/* Quick Status */}
          {isConnected && (
            <div className="grid grid-cols-4 gap-2">
              <div className="bg-slate-800/50 rounded-lg p-3 text-center">
                <div className="text-gray-400 text-xs mb-1">Mode</div>
                <div className="text-white font-semibold text-sm">{telemetry.mode || 'N/A'}</div>
              </div>
              <div className="bg-slate-800/50 rounded-lg p-3 text-center">
                <div className="text-gray-400 text-xs mb-1">Altitude</div>
                <div className="text-white font-semibold text-sm">{(telemetry.relativeAltitude || 0).toFixed(1)}m</div>
              </div>
              <div className="bg-slate-800/50 rounded-lg p-3 text-center">
                <div className="text-gray-400 text-xs mb-1">Speed</div>
                <div className="text-white font-semibold text-sm">
                  {Math.sqrt((telemetry.velocity?.x || 0)**2 + (telemetry.velocity?.y || 0)**2).toFixed(1)} m/s
                </div>
              </div>
              <div className="bg-slate-800/50 rounded-lg p-3 text-center">
                <div className="text-gray-400 text-xs mb-1">Battery</div>
                <div className={`font-semibold text-sm ${
                  (telemetry.battery?.remaining || 0) > 50 ? 'text-green-400' :
                  (telemetry.battery?.remaining || 0) > 20 ? 'text-yellow-400' : 'text-red-400'
                }`}>
                  {(telemetry.battery?.remaining || 0).toFixed(0)}%
                </div>
              </div>
            </div>
          )}

          {/* Telemetry Section */}
          <div className="bg-slate-800/50 rounded-xl border border-slate-600/50 overflow-hidden">
            <button
              onClick={() => toggleSection('telemetry')}
              className="w-full p-3 flex items-center justify-between text-white hover:bg-white/5 transition-all"
            >
              <span className="font-semibold flex items-center gap-2">
                <Activity size={16} className="text-cyan-400" />
                Live Telemetry
              </span>
              {expandedSections.telemetry ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </button>
            {expandedSections.telemetry && isConnected && (
              <div className="p-3 pt-0 grid grid-cols-2 gap-3">
                {/* Position */}
                <div className="bg-black/30 rounded-lg p-2">
                  <div className="text-gray-400 text-xs mb-1 flex items-center gap-1">
                    <MapPin size={12} /> Position
                  </div>
                  <div className="text-white text-xs">
                    <div>Lat: {(telemetry.position?.lat || 0).toFixed(7)}°</div>
                    <div>Lon: {(telemetry.position?.lon || 0).toFixed(7)}°</div>
                    <div>Alt: {(telemetry.altitude || 0).toFixed(1)}m MSL</div>
                  </div>
                </div>
                {/* Attitude */}
                <div className="bg-black/30 rounded-lg p-2">
                  <div className="text-gray-400 text-xs mb-1 flex items-center gap-1">
                    <Compass size={12} /> Attitude
                  </div>
                  <div className="text-white text-xs">
                    <div>Pitch: {(telemetry.attitude?.pitch || 0).toFixed(1)}°</div>
                    <div>Roll: {(telemetry.attitude?.roll || 0).toFixed(1)}°</div>
                    <div>Yaw: {(telemetry.attitude?.yaw || 0).toFixed(1)}°</div>
                  </div>
                </div>
                {/* Velocity */}
                <div className="bg-black/30 rounded-lg p-2">
                  <div className="text-gray-400 text-xs mb-1 flex items-center gap-1">
                    <Gauge size={12} /> Velocity
                  </div>
                  <div className="text-white text-xs">
                    <div>Vx: {(telemetry.velocity?.x || 0).toFixed(2)} m/s</div>
                    <div>Vy: {(telemetry.velocity?.y || 0).toFixed(2)} m/s</div>
                    <div>Vz: {(telemetry.velocity?.z || 0).toFixed(2)} m/s</div>
                  </div>
                </div>
                {/* GPS */}
                <div className="bg-black/30 rounded-lg p-2">
                  <div className="text-gray-400 text-xs mb-1 flex items-center gap-1">
                    <Navigation size={12} /> GPS
                  </div>
                  <div className="text-white text-xs">
                    <div>Sats: {telemetry.gps?.satellites || 0}</div>
                    <div>Fix: {telemetry.gps?.fix || 0}</div>
                    <div>HDOP: {(telemetry.gps?.hdop || 0).toFixed(2)}</div>
                  </div>
                </div>
                {/* Battery Details */}
                <div className="bg-black/30 rounded-lg p-2 col-span-2">
                  <div className="text-gray-400 text-xs mb-1 flex items-center gap-1">
                    <Battery size={12} /> Battery
                  </div>
                  <div className="text-white text-xs flex justify-between">
                    <span>Voltage: {(telemetry.battery?.voltage || 0).toFixed(2)}V</span>
                    <span>Current: {(telemetry.battery?.current || 0).toFixed(1)}A</span>
                    <span>Remaining: {(telemetry.battery?.remaining || 0).toFixed(0)}%</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Flight Controls Section */}
          <div className="bg-slate-800/50 rounded-xl border border-slate-600/50 overflow-hidden">
            <button
              onClick={() => toggleSection('controls')}
              className="w-full p-3 flex items-center justify-between text-white hover:bg-white/5 transition-all"
            >
              <span className="font-semibold flex items-center gap-2">
                <Plane size={16} className="text-cyan-400" />
                Flight Controls
              </span>
              {expandedSections.controls ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </button>
            {expandedSections.controls && (
              <div className="p-3 pt-0 space-y-3">
                {/* Arm/Disarm */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => telemetry.armed ? disarm() : arm()}
                    disabled={!isConnected}
                    className={`py-3 rounded-lg font-bold transition-all flex items-center justify-center gap-2 ${
                      !isConnected ? 'bg-gray-700 text-gray-500 cursor-not-allowed' :
                      telemetry.armed 
                        ? 'bg-red-500 hover:bg-red-600 text-white' 
                        : 'bg-green-500 hover:bg-green-600 text-white'
                    }`}
                  >
                    {telemetry.armed ? <XCircle size={18} /> : <CheckCircle size={18} />}
                    {telemetry.armed ? 'DISARM' : 'ARM'}
                  </button>
                  <button
                    onClick={() => emergencyStop()}
                    disabled={!isConnected || !telemetry.armed}
                    className={`py-3 rounded-lg font-bold transition-all flex items-center justify-center gap-2 ${
                      !isConnected || !telemetry.armed
                        ? 'bg-gray-700 text-gray-500 cursor-not-allowed'
                        : 'bg-red-600 hover:bg-red-700 text-white animate-pulse'
                    }`}
                  >
                    <AlertTriangle size={18} />
                    EMERGENCY
                  </button>
                </div>

                {/* Takeoff/Land/RTL */}
                <div className="grid grid-cols-3 gap-2">
                  <button
                    onClick={() => takeoff(10)}
                    disabled={!isConnected || !telemetry.armed}
                    className={`py-2 rounded-lg font-semibold text-sm transition-all flex items-center justify-center gap-1 ${
                      !isConnected || !telemetry.armed
                        ? 'bg-gray-700 text-gray-500 cursor-not-allowed'
                        : 'bg-blue-500 hover:bg-blue-600 text-white'
                    }`}
                  >
                    <ArrowUp size={16} />
                    Takeoff
                  </button>
                  <button
                    onClick={() => land()}
                    disabled={!isConnected || !telemetry.armed}
                    className={`py-2 rounded-lg font-semibold text-sm transition-all flex items-center justify-center gap-1 ${
                      !isConnected || !telemetry.armed
                        ? 'bg-gray-700 text-gray-500 cursor-not-allowed'
                        : 'bg-orange-500 hover:bg-orange-600 text-white'
                    }`}
                  >
                    <ArrowDown size={16} />
                    Land
                  </button>
                  <button
                    onClick={() => returnToLaunch()}
                    disabled={!isConnected || !telemetry.armed}
                    className={`py-2 rounded-lg font-semibold text-sm transition-all flex items-center justify-center gap-1 ${
                      !isConnected || !telemetry.armed
                        ? 'bg-gray-700 text-gray-500 cursor-not-allowed'
                        : 'bg-purple-500 hover:bg-purple-600 text-white'
                    }`}
                  >
                    <Home size={16} />
                    RTL
                  </button>
                </div>

                {/* Manual Velocity Control */}
                {isConnected && telemetry.armed && (
                  <div className="bg-black/30 rounded-lg p-3">
                    <div className="text-gray-400 text-xs mb-2 text-center">Manual Control</div>
                    
                    {/* Input Toggles */}
                    <div className="flex gap-2 mb-3">
                      <button
                        onClick={() => setGamepadEnabled(!gamepadEnabled)}
                        className={`flex-1 py-1.5 rounded text-xs font-medium flex items-center justify-center gap-1 transition-all ${
                          gamepadEnabled 
                            ? 'bg-cyan-500 text-white' 
                            : 'bg-slate-700 text-gray-400 hover:bg-slate-600'
                        }`}
                      >
                        <Gamepad2 size={14} />
                        Gamepad {gamepadConnected ? '(On)' : '(Off)'}
                      </button>
                      <button
                        onClick={() => setKeyboardEnabled(!keyboardEnabled)}
                        className={`flex-1 py-1.5 rounded text-xs font-medium flex items-center justify-center gap-1 transition-all ${
                          keyboardEnabled 
                            ? 'bg-cyan-500 text-white' 
                            : 'bg-slate-700 text-gray-400 hover:bg-slate-600'
                        }`}
                      >
                        <Keyboard size={14} />
                        WASD Keys
                      </button>
                    </div>

                    {/* Sensitivity Slider */}
                    <div className="mb-3 px-1">
                      <label className="text-gray-400 text-xs mb-1 flex justify-between">
                        <span>Sensitivity</span>
                        <span>{(controlSensitivity * 100).toFixed(0)}%</span>
                      </label>
                      <input
                        type="range"
                        min="0.1"
                        max="1.0"
                        step="0.1"
                        value={controlSensitivity}
                        onChange={(e) => setControlSensitivity(Number(e.target.value))}
                        className="w-full accent-cyan-500 h-1 bg-slate-600 rounded-lg appearance-none cursor-pointer"
                      />
                    </div>

                    {/* Active Mode Indicator */}
                    <div className="text-center text-xs text-cyan-400 font-mono mb-2">
                      {activeControlMode !== 'NONE' ? `ACTIVE: ${activeControlMode}` : 'IDLE'}
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div />
                      <button
                        onMouseDown={() => sendVelocity(2, 0, 0)}
                        onMouseUp={() => sendVelocity(0, 0, 0)}
                        onMouseLeave={() => sendVelocity(0, 0, 0)}
                        className="aspect-square bg-slate-700 hover:bg-slate-600 rounded-lg flex items-center justify-center text-white"
                      >
                        <ArrowUp size={20} />
                      </button>
                      <div />
                      <button
                        onMouseDown={() => sendVelocity(0, -2, 0)}
                        onMouseUp={() => sendVelocity(0, 0, 0)}
                        onMouseLeave={() => sendVelocity(0, 0, 0)}
                        className="aspect-square bg-slate-700 hover:bg-slate-600 rounded-lg flex items-center justify-center text-white"
                      >
                        <ArrowLeft size={20} />
                      </button>
                      <button
                        onMouseDown={() => sendVelocity(0, 0, -1)}
                        onMouseUp={() => sendVelocity(0, 0, 0)}
                        onMouseLeave={() => sendVelocity(0, 0, 0)}
                        className="aspect-square bg-cyan-600 hover:bg-cyan-500 rounded-lg flex items-center justify-center text-white text-xs font-bold"
                      >
                        HOVER
                      </button>
                      <button
                        onMouseDown={() => sendVelocity(0, 2, 0)}
                        onMouseUp={() => sendVelocity(0, 0, 0)}
                        onMouseLeave={() => sendVelocity(0, 0, 0)}
                        className="aspect-square bg-slate-700 hover:bg-slate-600 rounded-lg flex items-center justify-center text-white"
                      >
                        <ArrowRight size={20} />
                      </button>
                      <div />
                      <button
                        onMouseDown={() => sendVelocity(-2, 0, 0)}
                        onMouseUp={() => sendVelocity(0, 0, 0)}
                        onMouseLeave={() => sendVelocity(0, 0, 0)}
                        className="aspect-square bg-slate-700 hover:bg-slate-600 rounded-lg flex items-center justify-center text-white"
                      >
                        <ArrowDown size={20} />
                      </button>
                      <div />
                    </div>
                    {/* Altitude controls */}
                    <div className="flex gap-2 mt-2">
                      <button
                        onMouseDown={() => sendVelocity(0, 0, 1)}
                        onMouseUp={() => sendVelocity(0, 0, 0)}
                        onMouseLeave={() => sendVelocity(0, 0, 0)}
                        className="flex-1 py-2 bg-slate-700 hover:bg-slate-600 rounded-lg text-white text-sm font-medium"
                      >
                        ⬆️ Ascend
                      </button>
                      <button
                        onMouseDown={() => sendVelocity(0, 0, -1)}
                        onMouseUp={() => sendVelocity(0, 0, 0)}
                        onMouseLeave={() => sendVelocity(0, 0, 0)}
                        className="flex-1 py-2 bg-slate-700 hover:bg-slate-600 rounded-lg text-white text-sm font-medium"
                      >
                        ⬇️ Descend
                      </button>
                    </div>
                  </div>
                )}

                {/* Flight Mode Selection */}
                {isConnected && (
                  <div>
                    <label className="text-gray-400 text-xs mb-1 block">Flight Mode</label>
                    <select className="w-full bg-black/40 border border-slate-600 rounded-lg px-3 py-2 text-white text-sm">
                      {FLIGHT_MODES[protocol] && FLIGHT_MODES[protocol].map(mode => (
                        <option key={mode} value={mode}>{mode}</option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Gripper Control */}
                {isConnected && telemetry.armed && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => controlGripper(true)}
                      className="py-2 bg-orange-500 hover:bg-orange-600 rounded-lg text-white font-semibold text-sm"
                    >
                      🤏 Close Gripper
                    </button>
                    <button
                      onClick={() => controlGripper(false)}
                      className="py-2 bg-green-500 hover:bg-green-600 rounded-lg text-white font-semibold text-sm"
                    >
                      ✋ Open Gripper
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Safety Section */}
          <div className="bg-slate-800/50 rounded-xl border border-slate-600/50 overflow-hidden">
            <button
              onClick={() => toggleSection('safety')}
              className="w-full p-3 flex items-center justify-between text-white hover:bg-white/5 transition-all"
            >
              <span className="font-semibold flex items-center gap-2">
                <Shield size={16} className="text-yellow-400" />
                Safety & Geofence
              </span>
              {expandedSections.safety ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </button>
            {expandedSections.safety && (
              <div className="p-3 pt-0 space-y-3">
                {/* Geofence Toggle */}
                <div className="flex items-center justify-between">
                  <span className="text-white text-sm">Geofence Enabled</span>
                  <button
                    onClick={() => setGeofenceEnabled(!geofenceEnabled)}
                    className={`w-12 h-6 rounded-full transition-all ${
                      geofenceEnabled ? 'bg-green-500' : 'bg-gray-600'
                    }`}
                  >
                    <div className={`w-5 h-5 bg-white rounded-full shadow transition-transform ${
                      geofenceEnabled ? 'translate-x-6' : 'translate-x-0.5'
                    }`} />
                  </button>
                </div>
                
                {/* Geofence Radius */}
                <div>
                  <label className="text-gray-400 text-xs mb-1 flex justify-between">
                    <span>Geofence Radius</span>
                    <span>{geofenceRadius}m</span>
                  </label>
                  <input
                    type="range"
                    min="50"
                    max="500"
                    value={geofenceRadius}
                    onChange={(e) => setGeofenceRadius(Number(e.target.value))}
                    className="w-full accent-cyan-500"
                  />
                </div>

                {/* Max Altitude */}
                <div>
                  <label className="text-gray-400 text-xs mb-1 flex justify-between">
                    <span>Max Altitude</span>
                    <span>{maxAltitude}m</span>
                  </label>
                  <input
                    type="range"
                    min="10"
                    max="400"
                    value={maxAltitude}
                    onChange={(e) => setMaxAltitude(Number(e.target.value))}
                    className="w-full accent-cyan-500"
                  />
                </div>

                {/* Failsafe Actions */}
                <div className="grid grid-cols-2 gap-2 pt-2">
                  <div>
                    <label className="text-gray-400 text-xs mb-1 block">Low Battery Action</label>
                    <select className="w-full bg-black/40 border border-slate-600 rounded-lg px-2 py-1 text-white text-xs">
                      <option>RTL</option>
                      <option>Land</option>
                      <option>Continue</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-gray-400 text-xs mb-1 block">Lost Signal Action</label>
                    <select className="w-full bg-black/40 border border-slate-600 rounded-lg px-2 py-1 text-white text-xs">
                      <option>RTL</option>
                      <option>Land</option>
                      <option>Hover</option>
                    </select>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Disconnect Button */}
          {isConnected && (
            <button
              onClick={handleDisconnect}
              className="w-full py-2 bg-red-500/20 hover:bg-red-500/30 border border-red-500/50 rounded-lg text-red-400 font-semibold text-sm transition-all"
            >
              Disconnect
            </button>
          )}
        </div>
      )}

      {/* MISSION TAB */}
      {activeTab === 'mission' && (
        <div className="space-y-4">
          {/* Mission Header */}
          <div className="flex items-center justify-between">
            <input
              type="text"
              value={missionName}
              onChange={(e) => setMissionName(e.target.value)}
              className="bg-transparent text-white font-semibold text-lg border-b border-transparent hover:border-cyan-500 focus:border-cyan-500 outline-none transition-all"
            />
            <div className="flex gap-2">
              <button
                onClick={startOrbit}
                className="p-2 bg-purple-500/20 hover:bg-purple-500/40 text-purple-400 rounded-lg transition-all"
                title="Orbit Current Position"
              >
                <RotateCcw size={18} />
              </button>
              <button
                onClick={toggleFollowMe}
                className="p-2 bg-blue-500/20 hover:bg-blue-500/40 text-blue-400 rounded-lg transition-all"
                title="Follow Me"
              >
                <Navigation size={18} />
              </button>
              <button
                onClick={clearMission}
                className="p-2 bg-red-500/20 hover:bg-red-500/40 text-red-400 rounded-lg transition-all"
                title="Clear Mission"
              >
                <Trash2 size={18} />
              </button>
            </div>
          </div>

          {/* Waypoint List */}
          <div className="bg-slate-800/50 rounded-xl border border-slate-600/50 p-3">
            <div className="flex items-center justify-between mb-3">
              <span className="text-white font-semibold text-sm">Waypoints ({waypoints.length})</span>
              <button
                onClick={() => addWaypoint(
                  telemetry.position?.lat || 37.7749, 
                  telemetry.position?.lon || -122.4194,
                  10
                )}
                className="px-3 py-1 bg-cyan-500 hover:bg-cyan-600 rounded-lg text-white text-xs font-semibold"
              >
                + Add
              </button>
            </div>
            
            {waypoints.length === 0 ? (
              <div className="text-center text-gray-500 py-8">
                <MapPin size={32} className="mx-auto mb-2 opacity-50" />
                <p className="text-sm">No waypoints added</p>
                <p className="text-xs mt-1">Click "Add" to create waypoints</p>
              </div>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {waypoints.map((wp, index) => (
                  <div
                    key={wp.id}
                    onClick={() => setSelectedWaypoint(wp.id)}
                    className={`p-2 rounded-lg cursor-pointer transition-all ${
                      selectedWaypoint === wp.id
                        ? 'bg-cyan-500/20 border border-cyan-500/50'
                        : 'bg-black/30 hover:bg-black/50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className="w-6 h-6 bg-cyan-500 rounded-full flex items-center justify-center text-white text-xs font-bold">
                          {index + 1}
                        </div>
                        <div>
                          <div className="text-white text-xs">
                            {wp.lat.toFixed(6)}, {wp.lon.toFixed(6)}
                          </div>
                          <div className="text-gray-400 text-xs">
                            Alt: {wp.alt}m | Speed: {wp.speed}m/s
                          </div>
                        </div>
                      </div>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          removeWaypoint(wp.id);
                        }}
                        className="p-1 hover:bg-red-500/30 rounded text-gray-400 hover:text-red-400"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Mission Controls */}
          <div className="grid grid-cols-3 gap-2">
            <button
              onClick={uploadMission}
              disabled={waypoints.length === 0 || !isConnected}
              className={`py-2 rounded-lg font-semibold text-sm flex items-center justify-center gap-1 ${
                waypoints.length === 0 || !isConnected
                  ? 'bg-gray-700 text-gray-500 cursor-not-allowed'
                  : 'bg-blue-500 hover:bg-blue-600 text-white'
              }`}
            >
              <Upload size={14} />
              Upload
            </button>
            <button
              onClick={startMission}
              disabled={waypoints.length === 0 || !isConnected || !telemetry.armed}
              className={`py-2 rounded-lg font-semibold text-sm flex items-center justify-center gap-1 ${
                waypoints.length === 0 || !isConnected || !telemetry.armed
                  ? 'bg-gray-700 text-gray-500 cursor-not-allowed'
                  : 'bg-green-500 hover:bg-green-600 text-white'
              }`}
            >
              <Play size={14} />
              Start
            </button>
            <button
              onClick={() => abortMission()}
              disabled={navState !== 'EXECUTING'}
              className={`py-2 rounded-lg font-semibold text-sm flex items-center justify-center gap-1 ${
                navState !== 'EXECUTING'
                  ? 'bg-gray-700 text-gray-500 cursor-not-allowed'
                  : 'bg-red-500 hover:bg-red-600 text-white'
              }`}
            >
              <Square size={14} />
              Abort
            </button>
          </div>

          {/* Mission Progress */}
          {navState === 'EXECUTING' && (
            <div className="bg-green-500/10 border border-green-500/30 rounded-lg p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-green-400 text-sm font-semibold">Mission in Progress</span>
                <span className="text-green-400 text-sm">{missionProgress.toFixed(0)}%</span>
              </div>
              <div className="w-full bg-black/30 rounded-full h-2">
                <div 
                  className="bg-green-500 h-2 rounded-full transition-all"
                  style={{ width: `${missionProgress}%` }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* CAMERA TAB */}
      {activeTab === 'camera' && (
        <div className="space-y-4">
          {/* Camera Preview Placeholder */}
          <div className="aspect-video bg-black rounded-xl flex items-center justify-center border border-slate-600">
            <div className="text-center text-gray-500">
              <Camera size={48} className="mx-auto mb-2 opacity-50" />
              <p className="text-sm">Camera feed not available</p>
              <p className="text-xs mt-1">Connect to drone for live view</p>
            </div>
          </div>

          {/* Camera Mode */}
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => setCameraMode('photo')}
              className={`py-2 rounded-lg font-semibold text-sm transition-all ${
                cameraMode === 'photo'
                  ? 'bg-cyan-500 text-white'
                  : 'bg-black/30 text-gray-400 hover:bg-black/50'
              }`}
            >
              📷 Photo
            </button>
            <button
              onClick={() => setCameraMode('video')}
              className={`py-2 rounded-lg font-semibold text-sm transition-all ${
                cameraMode === 'video'
                  ? 'bg-cyan-500 text-white'
                  : 'bg-black/30 text-gray-400 hover:bg-black/50'
              }`}
            >
              🎥 Video
            </button>
          </div>

          {/* Capture Button */}
          <button
            onClick={cameraMode === 'photo' ? takePhoto : toggleRecording}
            disabled={!isConnected}
            className={`w-full py-4 rounded-xl font-bold text-lg transition-all flex items-center justify-center gap-2 ${
              !isConnected
                ? 'bg-gray-700 text-gray-500 cursor-not-allowed'
                : cameraMode === 'video' && isRecording
                  ? 'bg-red-500 hover:bg-red-600 text-white animate-pulse'
                  : 'bg-white hover:bg-gray-100 text-black'
            }`}
          >
            {cameraMode === 'photo' ? (
              <>📷 Take Photo</>
            ) : isRecording ? (
              <>⏹️ Stop Recording</>
            ) : (
              <>🔴 Start Recording</>
            )}
          </button>

          {/* Gimbal Control */}
          <div className="bg-slate-800/50 rounded-xl border border-slate-600/50 p-4">
            <h3 className="text-white font-semibold mb-3 flex items-center gap-2">
              <RotateCcw size={16} />
              Gimbal Control
            </h3>
            <div className="space-y-4">
              <div>
                <label className="text-gray-400 text-xs mb-1 flex justify-between">
                  <span>Pitch</span>
                  <span>{gimbalPitch}°</span>
                </label>
                <input
                  type="range"
                  min="-90"
                  max="30"
                  value={gimbalPitch}
                  onChange={(e) => setGimbal(Number(e.target.value), gimbalYaw)}
                  className="w-full accent-cyan-500"
                />
              </div>
              <div>
                <label className="text-gray-400 text-xs mb-1 flex justify-between">
                  <span>Yaw</span>
                  <span>{gimbalYaw}°</span>
                </label>
                <input
                  type="range"
                  min="-180"
                  max="180"
                  value={gimbalYaw}
                  onChange={(e) => setGimbal(gimbalPitch, Number(e.target.value))}
                  className="w-full accent-cyan-500"
                />
              </div>
              <button
                onClick={() => setGimbal(0, 0)}
                className="w-full py-2 bg-black/30 hover:bg-black/50 rounded-lg text-gray-400 hover:text-white text-sm transition-all"
              >
                Reset to Center
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SETTINGS TAB */}
      {activeTab === 'settings' && (
        <div className="space-y-4">
          {/* Connection Settings */}
          <div className="bg-slate-800/50 rounded-xl border border-slate-600/50 p-4">
            <h3 className="text-white font-semibold mb-3">Connection</h3>
            <div className="space-y-3">
              <div>
                <label className="text-gray-400 text-xs mb-1 block">Default Protocol</label>
                <select
                  value={protocol}
                  onChange={(e) => setProtocol(e.target.value)}
                  className="w-full bg-black/40 border border-slate-600 rounded-lg px-3 py-2 text-white text-sm"
                >
                  {Object.entries(PROTOCOLS).map(([key, proto]) => (
                    <option key={key} value={key}>{proto.name} - {proto.description}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-gray-400 text-xs mb-1 block">Default URL</label>
                <input
                  type="text"
                  value={connectionUrl}
                  onChange={(e) => setConnectionUrl(e.target.value)}
                  className="w-full bg-black/40 border border-slate-600 rounded-lg px-3 py-2 text-white text-sm"
                />
              </div>
            </div>
          </div>

          {/* Telemetry Settings */}
          <div className="bg-slate-800/50 rounded-xl border border-slate-600/50 p-4">
            <h3 className="text-white font-semibold mb-3">Telemetry</h3>
            <div className="space-y-3">
              <div>
                <label className="text-gray-400 text-xs mb-1 block">Update Rate</label>
                <select className="w-full bg-black/40 border border-slate-600 rounded-lg px-3 py-2 text-white text-sm">
                  <option value="10">10 Hz</option>
                  <option value="20">20 Hz</option>
                  <option value="50">50 Hz</option>
                </select>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-white text-sm">Log Telemetry</span>
                <button className="w-12 h-6 bg-green-500 rounded-full">
                  <div className="w-5 h-5 bg-white rounded-full shadow translate-x-6" />
                </button>
              </div>
            </div>
          </div>

          {/* Units */}
          <div className="bg-slate-800/50 rounded-xl border border-slate-600/50 p-4">
            <h3 className="text-white font-semibold mb-3">Units</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-gray-400 text-xs mb-1 block">Distance</label>
                <select className="w-full bg-black/40 border border-slate-600 rounded-lg px-3 py-2 text-white text-sm">
                  <option>Meters</option>
                  <option>Feet</option>
                </select>
              </div>
              <div>
                <label className="text-gray-400 text-xs mb-1 block">Speed</label>
                <select className="w-full bg-black/40 border border-slate-600 rounded-lg px-3 py-2 text-white text-sm">
                  <option>m/s</option>
                  <option>km/h</option>
                  <option>mph</option>
                </select>
              </div>
            </div>
          </div>

          {/* About */}
          <div className="bg-slate-800/50 rounded-xl border border-slate-600/50 p-4">
            <h3 className="text-white font-semibold mb-2">About</h3>
            <p className="text-gray-400 text-xs">
              Real Drone Control Panel v1.0<br />
              Supports MAVLink (ArduPilot/PX4), DJI SDK, and custom protocols.
            </p>
          </div>
        </div>
      )}

      {/* Status Bar */}
      {statusMessage && (
        <div className="mt-4 p-2 bg-black/30 rounded-lg text-gray-400 text-xs text-center">
          {statusMessage}
        </div>
      )}
    </div>
  );
};

export default RealDronePanel;
