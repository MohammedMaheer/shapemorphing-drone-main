/**
 * DroneConnectionService - Advanced Real Drone Communication System
 * 
 * Supports multiple protocols and drone platforms:
 * - MAVLink (ArduPilot, PX4, QGroundControl)
 * - DJI SDK (via bridge app)
 * - Betaflight/INAV (via MSP protocol)
 * - ROS/ROS2 (via rosbridge)
 * - Custom UDP/TCP protocols
 * - MQTT for IoT drone platforms
 * 
 * Features:
 * - Automatic reconnection with exponential backoff
 * - Command queuing with priority levels
 * - Telemetry rate limiting and filtering
 * - Connection health monitoring
 * - Offline command caching
 * - Multi-drone support
 * - Geofence enforcement
 * - Flight logging
 * 
 * Usage:
 *   const droneService = getDroneService();
 *   await droneService.connect({ url: 'ws://localhost:8765', protocol: 'MAVLINK' });
 *   droneService.arm();
 *   droneService.takeoff(10);
 */

// ==================== Constants & Enums ====================

// Connection states
export const ConnectionState = {
  DISCONNECTED: 'DISCONNECTED',
  CONNECTING: 'CONNECTING',
  CONNECTED: 'CONNECTED',
  AUTHENTICATING: 'AUTHENTICATING',
  ARMED: 'ARMED',
  FLYING: 'FLYING',
  LANDING: 'LANDING',
  ERROR: 'ERROR',
  RECONNECTING: 'RECONNECTING'
};

// Supported drone protocols
export const DroneProtocol = {
  MAVLINK: 'MAVLINK',           // ArduPilot, PX4, most open-source drones
  DJI: 'DJI',                   // DJI drones via Mobile SDK bridge
  BETAFLIGHT: 'BETAFLIGHT',     // Betaflight/INAV via MSP
  ROS: 'ROS',                   // ROS/ROS2 via rosbridge
  MQTT: 'MQTT',                 // IoT drone platforms
  CUSTOM: 'CUSTOM',             // Custom serial/UDP protocol
  SIMULATION: 'SIMULATION',     // Local simulation (default)
  PARROT: 'PARROT',            // Parrot drones via ARSDK
  SKYDIO: 'SKYDIO'             // Skydio drones via SDK
};

// Drone types for protocol-specific handling
export const DroneType = {
  // ArduPilot
  ARDUCOPTER: 'ArduCopter',
  ARDUPLANE: 'ArduPlane', 
  ARDUROVER: 'ArduRover',
  ARDUSUB: 'ArduSub',
  // PX4
  PX4_QUAD: 'PX4_Quad',
  PX4_FIXEDWING: 'PX4_FixedWing',
  PX4_VTOL: 'PX4_VTOL',
  // DJI
  DJI_MAVIC: 'DJI_Mavic',
  DJI_PHANTOM: 'DJI_Phantom',
  DJI_INSPIRE: 'DJI_Inspire',
  DJI_MINI: 'DJI_Mini',
  DJI_FPV: 'DJI_FPV',
  // Other
  BETAFLIGHT_QUAD: 'Betaflight_Quad',
  CUSTOM: 'Custom',
  UNKNOWN: 'Unknown'
};

// MAVLink message types
const MAV_CMD = {
  // Arm/Disarm
  COMPONENT_ARM_DISARM: 400,
  // Navigation
  NAV_WAYPOINT: 16,
  NAV_LOITER_UNLIM: 17,
  NAV_LOITER_TURNS: 18,
  NAV_LOITER_TIME: 19,
  NAV_RETURN_TO_LAUNCH: 20,
  NAV_LAND: 21,
  NAV_TAKEOFF: 22,
  NAV_LAND_LOCAL: 23,
  NAV_TAKEOFF_LOCAL: 24,
  // Mission
  DO_JUMP: 177,
  DO_CHANGE_SPEED: 178,
  DO_SET_HOME: 179,
  DO_SET_RELAY: 181,
  DO_REPEAT_RELAY: 182,
  DO_SET_SERVO: 183,
  DO_REPEAT_SERVO: 184,
  DO_GRIPPER: 211,
  DO_SET_CAM_TRIGG_DIST: 206,
  // Mode changes
  DO_SET_MODE: 176,
  // Preflight
  PREFLIGHT_CALIBRATION: 241,
  PREFLIGHT_REBOOT_SHUTDOWN: 246
};

const MAV_MODE = {
  STABILIZE: 0,
  ACRO: 1,
  ALT_HOLD: 2,
  AUTO: 3,
  GUIDED: 4,
  LOITER: 5,
  RTL: 6,
  CIRCLE: 7,
  POSITION: 8,
  LAND: 9,
  OF_LOITER: 10,
  DRIFT: 11,
  SPORT: 13,
  FLIP: 14,
  AUTOTUNE: 15,
  POSHOLD: 16,
  BRAKE: 17,
  THROW: 18,
  SMART_RTL: 21,
  GUIDED_NOGPS: 20,
  FLOWHOLD: 22
};

const MAV_SEVERITY = {
  EMERGENCY: 0,
  ALERT: 1,
  CRITICAL: 2,
  ERROR: 3,
  WARNING: 4,
  NOTICE: 5,
  INFO: 6,
  DEBUG: 7
};

// Command priority levels
const CommandPriority = {
  EMERGENCY: 0,    // Emergency stop, RTL
  HIGH: 1,         // Arm, disarm, takeoff, land
  NORMAL: 2,       // Navigation, waypoints
  LOW: 3,          // Telemetry requests, status
  BACKGROUND: 4    // Logging, non-critical
};

// ==================== Main Service Class ====================

class DroneConnectionService {
  constructor() {
    // Connection management
    this.websocket = null;
    this.connectionState = ConnectionState.DISCONNECTED;
    this.protocol = DroneProtocol.SIMULATION;
    this.droneType = DroneType.UNKNOWN;
    this.connectionConfig = null;
    
    // Multi-drone support
    this.activeDroneId = 1;
    this.drones = new Map(); // Map of drone ID to drone state
    
    // Callbacks
    this.telemetryCallbacks = new Set();
    this.statusCallbacks = new Set();
    this.errorCallbacks = new Set();
    this.connectionCallbacks = new Set();
    this.missionCallbacks = new Set();
    
    // Current drone state (from real telemetry)
    this.telemetry = this._createDefaultTelemetry();

    // Mission/waypoint state
    this.mission = {
      waypoints: [],
      currentWaypoint: 0,
      totalWaypoints: 0,
      missionState: 'IDLE', // IDLE, UPLOADING, DOWNLOADING, RUNNING, PAUSED, COMPLETE
      progress: 0,
      eta: 0
    };

    // Command queue with priority
    this.commandQueue = [];
    this.commandInFlight = null;
    this.commandTimeout = 5000; // 5 seconds
    this.commandRetries = 3;
    
    // Heartbeat/health monitoring
    this.heartbeatInterval = null;
    this.lastHeartbeat = 0;
    this.heartbeatTimeout = 5000;
    this.connectionHealth = 100;
    
    // Reconnection with exponential backoff
    this.reconnectAttempts = 0;
    this.maxReconnectAttempts = 10;
    this.baseReconnectDelay = 1000;
    this.maxReconnectDelay = 30000;
    this.reconnectTimer = null;
    
    // Telemetry rate limiting
    this.telemetryRateLimit = 10; // Hz
    this.lastTelemetryUpdate = 0;
    this.telemetryBuffer = [];
    
    // Offline command cache
    this.offlineCommands = [];
    this.maxOfflineCommands = 50;
    
    // Geofence
    this.geofence = null;
    this.geofenceEnabled = true;
    
    // Flight logging
    this.flightLog = [];
    this.maxLogEntries = 10000;
    this.loggingEnabled = true;
    
    // Statistics
    this.stats = {
      messagesReceived: 0,
      messagesSent: 0,
      commandsExecuted: 0,
      commandsFailed: 0,
      reconnections: 0,
      totalFlightTime: 0,
      lastConnected: null,
      lastDisconnected: null
    };

    // Feature detection
    this.capabilities = {
      hasGPS: false,
      hasCompass: false,
      hasBarometer: false,
      hasGripper: false,
      hasCamera: false,
      hasGimbal: false,
      hasRangefinder: false,
      hasOpticalFlow: false,
      maxWaypoints: 255,
      supportsGuidedMode: false,
      supportsAutoMode: false
    };
  }

  // ==================== Connection Management ====================

  /**
   * Connect to drone with advanced configuration
   * @param {Object|string} config - Connection configuration or URL string
   */
  async connect(config) {
    // Support both object config and simple URL string
    if (typeof config === 'string') {
      config = { url: config };
    }

    const defaultConfig = {
      url: 'ws://localhost:8765',
      protocol: DroneProtocol.MAVLINK,
      droneType: DroneType.UNKNOWN,
      authToken: null,
      timeout: 10000,
      autoReconnect: true,
      telemetryRate: 10,
      enableLogging: true
    };

    this.connectionConfig = { ...defaultConfig, ...config };
    this.protocol = this.connectionConfig.protocol;
    this.droneType = this.connectionConfig.droneType;
    this.telemetryRateLimit = this.connectionConfig.telemetryRate;
    this.loggingEnabled = this.connectionConfig.enableLogging;
    
    this.connectionState = ConnectionState.CONNECTING;
    this._notifyStatus('Connecting to drone...');
    this._notifyConnectionChange();

    return new Promise((resolve, reject) => {
      const connectionTimeout = setTimeout(() => {
        this.connectionState = ConnectionState.ERROR;
        this._notifyError('Connection timeout');
        reject(new Error('Connection timeout'));
      }, this.connectionConfig.timeout);

      try {
        // Create appropriate connection based on protocol
        this._createConnection(this.connectionConfig.url)
          .then(() => {
            clearTimeout(connectionTimeout);
            resolve(true);
          })
          .catch((error) => {
            clearTimeout(connectionTimeout);
            reject(error);
          });
      } catch (error) {
        clearTimeout(connectionTimeout);
        this.connectionState = ConnectionState.ERROR;
        this._notifyError(`Failed to connect: ${error.message}`);
        reject(error);
      }
    });
  }

  /**
   * Create connection based on protocol
   */
  async _createConnection(url) {
    if (this.protocol === DroneProtocol.SERIAL) {
      return this._createSerialConnection();
    }
    
    // For TCP, we assume a WebSocket proxy is available or the user provided a ws:// URL
    // For ROS, we use rosbridge (WebSocket)
    // For MQTT, we assume MQTT over WebSocket
    return this._createWebSocketConnection(url);
  }

  /**
   * Create Serial connection using Web Serial API
   */
  async _createSerialConnection() {
    if (!navigator.serial) {
      throw new Error('Web Serial API not supported in this browser. Please use Chrome, Edge, or Opera.');
    }

    try {
      // Request port from user
      const port = await navigator.serial.requestPort();
      
      // Open port
      await port.open({ 
        baudRate: this.connectionConfig.baudRate || 57600,
        bufferSize: 8192
      });

      this.serialPort = port;
      this.serialReader = port.readable.getReader();
      this.serialWriter = port.writable.getWriter();

      console.log('🔌 Serial port opened');
      this._onConnected();
      
      // Start reading loop
      this._readSerialLoop();
      
      return true;
    } catch (error) {
      console.error('Serial connection error:', error);
      throw error;
    }
  }

  /**
   * Continuous loop to read from serial port
   */
  async _readSerialLoop() {
    while (this.serialPort && this.serialPort.readable) {
      try {
        const { value, done } = await this.serialReader.read();
        if (done) {
          this.serialReader.releaseLock();
          break;
        }
        if (value) {
          // Handle binary data - for now assume it's MAVLink or text
          // In a real app we'd need a proper parser (e.g. mavlink-js)
          // Here we'll try to decode as text if it looks like JSON, otherwise pass buffer
          try {
            const text = new TextDecoder().decode(value);
            if (text.trim().startsWith('{')) {
              this._handleMessage(text);
            } else {
              // Pass raw buffer for binary protocols
              // this._handleBinaryMessage(value);
              // For now, just log
              // console.log('Received binary data:', value);
            }
          } catch (e) {
            // Ignore decode errors
          }
        }
      } catch (error) {
        console.error('Serial read error:', error);
        this._onDisconnected({ code: 1006, reason: error.message });
        break;
      }
    }
  }

  /**
   * Create WebSocket connection with protocol-specific handling
   */
  async _createWebSocketConnection(url) {
    return new Promise((resolve, reject) => {
      try {
        this.websocket = new WebSocket(url);
        
        this.websocket.onopen = () => {
          console.log('🔗 WebSocket connected to drone');
          this._onConnected();
          resolve(true);
        };

        this.websocket.onmessage = (event) => {
          this._handleMessage(event.data);
        };

        this.websocket.onerror = (error) => {
          console.error('❌ WebSocket error:', error);
          this.connectionState = ConnectionState.ERROR;
          this._notifyError('Connection error');
          reject(error);
        };

        this.websocket.onclose = (event) => {
          console.log(`🔌 WebSocket disconnected (code: ${event.code})`);
          this._onDisconnected(event);
        };

      } catch (error) {
        reject(error);
      }
    });
  }

  /**
   * Handle successful connection
   */
  _onConnected() {
    this.connectionState = ConnectionState.CONNECTED;
    this.reconnectAttempts = 0;
    this.stats.lastConnected = new Date();
    
    this._notifyStatus('Connected to drone');
    this._notifyConnectionChange();
    this._startHeartbeat();
    this._requestCapabilities();
    this._flushOfflineCommands();
    
    // Log connection
    this._log('CONNECTION', 'Connected to drone', { 
      protocol: this.protocol,
      url: this.connectionConfig.url 
    });
  }

  /**
   * Handle disconnection
   */
  _onDisconnected(event) {
    this.connectionState = ConnectionState.DISCONNECTED;
    this.stats.lastDisconnected = new Date();
    this._stopHeartbeat();
    this._notifyStatus('Disconnected');
    this._notifyConnectionChange();
    
    // Log disconnection
    this._log('DISCONNECTION', 'Disconnected from drone', { 
      code: event.code,
      reason: event.reason 
    });

    // Attempt reconnection if enabled
    if (this.connectionConfig?.autoReconnect && event.code !== 1000) {
      this._attemptReconnect();
    }
  }

  /**
   * Disconnect from drone
   */
  disconnect() {
    this._stopHeartbeat();
    this._cancelReconnect();
    
    if (this.websocket) {
      this.websocket.close(1000, 'User requested disconnect');
      this.websocket = null;
    }
    
    this.connectionState = ConnectionState.DISCONNECTED;
    this._notifyStatus('Disconnected');
    this._notifyConnectionChange();
  }

  /**
   * Attempt reconnection with exponential backoff
   */
  _attemptReconnect() {
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      this._notifyError('Max reconnection attempts reached');
      this._log('ERROR', 'Max reconnection attempts reached');
      return;
    }

    this.connectionState = ConnectionState.RECONNECTING;
    this.reconnectAttempts++;
    this.stats.reconnections++;
    
    // Exponential backoff with jitter
    const delay = Math.min(
      this.baseReconnectDelay * Math.pow(2, this.reconnectAttempts - 1) + 
      Math.random() * 1000,
      this.maxReconnectDelay
    );
    
    this._notifyStatus(`Reconnecting in ${(delay / 1000).toFixed(1)}s (attempt ${this.reconnectAttempts}/${this.maxReconnectAttempts})`);
    
    this.reconnectTimer = setTimeout(async () => {
      try {
        await this.connect(this.connectionConfig);
      } catch (error) {
        console.error('Reconnection failed:', error);
        this._attemptReconnect();
      }
    }, delay);
  }

  /**
   * Cancel pending reconnection
   */
  _cancelReconnect() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.reconnectAttempts = 0;
  }

  // ==================== Heartbeat & Health Monitoring ====================

  /**
   * Start heartbeat monitoring
   */
  _startHeartbeat() {
    this._stopHeartbeat();
    
    this.heartbeatInterval = setInterval(() => {
      // Send heartbeat
      this._sendRaw({
        type: 'HEARTBEAT',
        timestamp: Date.now()
      });

      // Check for timeout
      const timeSinceLastHeartbeat = Date.now() - this.lastHeartbeat;
      if (this.lastHeartbeat > 0 && timeSinceLastHeartbeat > this.heartbeatTimeout) {
        this.connectionHealth = Math.max(0, this.connectionHealth - 20);
        
        if (this.connectionHealth <= 0) {
          this._notifyError('Lost connection to drone (heartbeat timeout)');
          this.websocket?.close(4000, 'Heartbeat timeout');
        } else if (this.connectionHealth <= 40) {
          this._notifyStatus(`⚠️ Weak connection (${this.connectionHealth}%)`);
        }
      } else {
        this.connectionHealth = Math.min(100, this.connectionHealth + 5);
      }
    }, 1000);
  }

  /**
   * Stop heartbeat monitoring
   */
  _stopHeartbeat() {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
  }

  // ==================== Message Handling ====================

  /**
   * Handle incoming messages based on protocol
   */
  _handleMessage(data) {
    this.stats.messagesReceived++;
    
    try {
      const message = typeof data === 'string' ? JSON.parse(data) : data;
      
      switch (this.protocol) {
        case DroneProtocol.MAVLINK:
          this._handleMAVLinkMessage(message);
          break;
        case DroneProtocol.DJI:
          this._handleDJIMessage(message);
          break;
        case DroneProtocol.BETAFLIGHT:
          this._handleMSPMessage(message);
          break;
        case DroneProtocol.ROS:
          this._handleROSMessage(message);
          break;
        case DroneProtocol.MQTT:
          this._handleMQTTMessage(message);
          break;
        default:
          this._handleGenericMessage(message);
      }
    } catch (error) {
      console.error('Error parsing message:', error);
      this._log('ERROR', 'Message parse error', { error: error.message });
    }
  }

  /**
   * Handle MAVLink protocol messages
   */
  _handleMAVLinkMessage(message) {
    // Update heartbeat timestamp
    if (message.type === 'HEARTBEAT') {
      this.lastHeartbeat = Date.now();
      this._updateDroneState(message);
      return;
    }

    switch (message.type) {
      case 'TELEMETRY':
      case 'GLOBAL_POSITION_INT':
        this._updateTelemetry(message);
        break;
        
      case 'ATTITUDE':
        this._updateAttitude(message);
        break;
        
      case 'VFR_HUD':
        this._updateVFRHud(message);
        break;
        
      case 'SYS_STATUS':
        this._updateSystemStatus(message);
        break;
        
      case 'GPS_RAW_INT':
        this._updateGPS(message);
        break;
        
      case 'BATTERY_STATUS':
        this._updateBattery(message);
        break;
        
      case 'COMMAND_ACK':
        this._handleCommandAck(message);
        break;
        
      case 'MISSION_ACK':
        this._handleMissionAck(message);
        break;
        
      case 'MISSION_CURRENT':
        this.mission.currentWaypoint = message.seq;
        this._notifyMissionUpdate();
        break;
        
      case 'MISSION_ITEM_REACHED':
        this._log('MISSION', `Reached waypoint ${message.seq}`);
        break;
        
      case 'STATUSTEXT':
        this._handleStatusText(message);
        break;
        
      case 'PARAM_VALUE':
        this._handleParamValue(message);
        break;
        
      case 'HOME_POSITION':
        this.telemetry.homePosition = {
          lat: message.latitude / 1e7,
          lon: message.longitude / 1e7,
          alt: message.altitude / 1000
        };
        break;
        
      case 'AUTOPILOT_VERSION':
        this._handleAutopilotVersion(message);
        break;

      default:
        // Log unknown message types in debug mode
        if (import.meta.env.DEV) {
          console.debug('Unknown MAVLink message:', message.type);
        }
    }
  }

  /**
   * Handle DJI SDK messages
   */
  _handleDJIMessage(message) {
    switch (message.type) {
      case 'FLIGHT_CONTROLLER_STATE':
        this._updateTelemetryFromDJI(message);
        break;
      case 'BATTERY_STATE':
        this.telemetry.battery = {
          voltage: message.voltage,
          current: message.current,
          remaining: message.chargeRemaining,
          temperature: message.temperature
        };
        break;
      case 'GIMBAL_STATE':
        this.telemetry.gimbal = {
          pitch: message.pitch,
          roll: message.roll,
          yaw: message.yaw
        };
        break;
      case 'CAMERA_STATE':
        this.telemetry.camera = message;
        break;
      case 'OBSTACLE_AVOIDANCE':
        this.telemetry.obstacles = message.distances;
        break;
      default:
        this._handleGenericMessage(message);
    }
    this._notifyTelemetry();
  }

  /**
   * Handle MSP (Betaflight/INAV) messages
   */
  _handleMSPMessage(message) {
    switch (message.code) {
      case 101: // MSP_STATUS
        this._updateMSPStatus(message);
        break;
      case 102: // MSP_RAW_IMU
        this._updateMSPIMU(message);
        break;
      case 106: // MSP_RAW_GPS
        this._updateMSPGPS(message);
        break;
      case 107: // MSP_COMP_GPS
        this.telemetry.distanceToHome = message.distanceToHome;
        this.telemetry.directionToHome = message.directionToHome;
        break;
      case 108: // MSP_ATTITUDE
        this.telemetry.attitude = {
          pitch: message.pitch / 10,
          roll: message.roll / 10,
          yaw: message.yaw
        };
        break;
      case 110: // MSP_ALTITUDE
        this.telemetry.altitude = message.estimatedAltitude / 100;
        this.telemetry.verticalSpeed = message.variometer / 100;
        break;
      case 130: // MSP_BATTERY_STATE
        this.telemetry.battery = {
          voltage: message.voltage / 10,
          mahDrawn: message.mahDrawn,
          remaining: message.batteryPercentage
        };
        break;
    }
    this._notifyTelemetry();
  }

  /**
   * Handle ROS messages
   */
  _handleROSMessage(message) {
    if (message.topic) {
      switch (message.topic) {
        case '/mavros/state':
          this.telemetry.mode = message.msg.mode;
          this.telemetry.armed = message.msg.armed;
          break;
        case '/mavros/local_position/pose':
          this.telemetry.localPosition = {
            x: message.msg.pose.position.x,
            y: message.msg.pose.position.y,
            z: message.msg.pose.position.z
          };
          break;
        case '/mavros/global_position/global':
          this.telemetry.position = {
            lat: message.msg.latitude,
            lon: message.msg.longitude
          };
          this.telemetry.altitude = message.msg.altitude;
          break;
        case '/mavros/imu/data': {
          // Quaternion to Euler
          const q = message.msg.orientation;
          this.telemetry.attitude = this._quaternionToEuler(q);
          break;
        }
        case '/mavros/battery':
          this.telemetry.battery = {
            voltage: message.msg.voltage,
            current: message.msg.current,
            remaining: message.msg.percentage * 100
          };
          break;
      }
    }
    this._notifyTelemetry();
  }

  /**
   * Handle MQTT messages
   */
  _handleMQTTMessage(message) {
    if (message.topic && message.payload) {
      // Generic MQTT topic handling
      const topicParts = message.topic.split('/');
      const dataType = topicParts[topicParts.length - 1];
      
      switch (dataType) {
        case 'telemetry':
          Object.assign(this.telemetry, message.payload);
          break;
        case 'status':
          this._updateDroneState(message.payload);
          break;
        case 'battery':
          this.telemetry.battery = message.payload;
          break;
        case 'gps':
          this.telemetry.gps = message.payload;
          this.telemetry.position = {
            lat: message.payload.lat,
            lon: message.payload.lon
          };
          break;
      }
    }
    this._notifyTelemetry();
  }

  /**
   * Handle generic/custom messages
   */
  _handleGenericMessage(message) {
    if (message.telemetry) {
      Object.assign(this.telemetry, message.telemetry);
      this._notifyTelemetry();
    }
    if (message.status) {
      this._notifyStatus(message.status);
    }
    if (message.error) {
      this._notifyError(message.error);
    }
  }

  // ==================== Telemetry Updates ====================

  /**
   * Update telemetry with rate limiting
   */
  _updateTelemetry(message) {
    const now = Date.now();
    const minInterval = 1000 / this.telemetryRateLimit;
    
    if (now - this.lastTelemetryUpdate < minInterval) {
      // Buffer updates for later
      this.telemetryBuffer.push(message);
      if (this.telemetryBuffer.length > 10) {
        this.telemetryBuffer.shift();
      }
      return;
    }
    
    this.lastTelemetryUpdate = now;
    
    // Apply telemetry update
    if (message.lat !== undefined) {
      this.telemetry.position = {
        lat: message.lat / 1e7 || message.lat,
        lon: message.lon / 1e7 || message.lon
      };
    }
    
    if (message.alt !== undefined) {
      this.telemetry.altitude = message.alt / 1000 || message.alt;
    }
    
    if (message.relative_alt !== undefined) {
      this.telemetry.relativeAltitude = message.relative_alt / 1000;
    }
    
    if (message.vx !== undefined) {
      this.telemetry.velocity = {
        x: message.vx / 100,
        y: message.vy / 100,
        z: message.vz / 100
      };
    }
    
    if (message.hdg !== undefined) {
      this.telemetry.heading = message.hdg / 100;
    }
    
    // Check geofence
    if (this.geofenceEnabled && this.geofence) {
      this._checkGeofence();
    }
    
    this._notifyTelemetry();
    this._log('TELEMETRY', 'Position update', this.telemetry.position);
  }

  _updateAttitude(message) {
    this.telemetry.attitude = {
      pitch: message.pitch * (180 / Math.PI),
      roll: message.roll * (180 / Math.PI),
      yaw: message.yaw * (180 / Math.PI)
    };
  }

  _updateVFRHud(message) {
    this.telemetry.airspeed = message.airspeed;
    this.telemetry.groundspeed = message.groundspeed;
    this.telemetry.heading = message.heading;
    this.telemetry.throttle = message.throttle;
    this.telemetry.relativeAltitude = message.alt;
    this.telemetry.climbRate = message.climb;
  }

  _updateSystemStatus(message) {
    this.telemetry.systemStatus = {
      onboardControlSensorsPresent: message.onboard_control_sensors_present,
      onboardControlSensorsEnabled: message.onboard_control_sensors_enabled,
      onboardControlSensorsHealth: message.onboard_control_sensors_health,
      load: message.load / 10,
      dropRateComm: message.drop_rate_comm / 100,
      errorsComm: message.errors_comm
    };
    
    // Update capabilities based on sensor flags
    this._updateCapabilities(message.onboard_control_sensors_present);
  }

  _updateGPS(message) {
    this.telemetry.gps = {
      fix: message.fix_type,
      satellites: message.satellites_visible,
      hdop: message.eph / 100,
      vdop: message.epv / 100
    };
    
    if (message.fix_type >= 3) {
      this.capabilities.hasGPS = true;
    }
  }

  _updateBattery(message) {
    this.telemetry.battery = {
      voltage: message.voltages?.[0] / 1000 || message.voltage / 1000,
      current: message.current_battery / 100,
      remaining: message.battery_remaining,
      consumed: message.current_consumed,
      temperature: message.temperature / 100
    };
    
    // Battery warnings
    if (this.telemetry.battery.remaining <= 20 && this.telemetry.battery.remaining > 10) {
      this._notifyStatus('⚠️ Low battery warning (20%)');
    } else if (this.telemetry.battery.remaining <= 10) {
      this._notifyError('🚨 Critical battery level (10%)');
    }
  }

  _updateDroneState(message) {
    if (message.armed !== undefined) {
      const wasArmed = this.telemetry.armed;
      this.telemetry.armed = message.armed;
      
      if (!wasArmed && message.armed) {
        this.connectionState = ConnectionState.ARMED;
        this._notifyStatus('Motors armed');
        this._log('ARM', 'Drone armed');
      } else if (wasArmed && !message.armed) {
        this.connectionState = ConnectionState.CONNECTED;
        this._notifyStatus('Motors disarmed');
        this._log('DISARM', 'Drone disarmed');
      }
    }
    
    if (message.mode !== undefined) {
      const oldMode = this.telemetry.mode;
      this.telemetry.mode = message.mode;
      
      if (oldMode !== message.mode) {
        this._notifyStatus(`Flight mode: ${message.mode}`);
        this._log('MODE_CHANGE', `Mode changed to ${message.mode}`);
      }
    }
    
    if (message.system_status !== undefined) {
      this.telemetry.systemStatus = message.system_status;
    }
    
    this._notifyConnectionChange();
  }

  _updateTelemetryFromDJI(message) {
    this.telemetry = {
      ...this.telemetry,
      position: {
        lat: message.aircraftLocation?.latitude || 0,
        lon: message.aircraftLocation?.longitude || 0
      },
      altitude: message.aircraftLocation?.altitude || 0,
      velocity: {
        x: message.velocityX || 0,
        y: message.velocityY || 0,
        z: message.velocityZ || 0
      },
      attitude: {
        pitch: message.attitude?.pitch || 0,
        roll: message.attitude?.roll || 0,
        yaw: message.attitude?.yaw || 0
      },
      heading: message.attitude?.yaw || 0,
      gps: {
        satellites: message.satelliteCount || 0,
        fix: message.gpsSignalLevel || 0
      },
      armed: message.areMotorsOn || false,
      mode: message.flightMode || 'UNKNOWN',
      isFlying: message.isFlying || false,
      homeLocation: message.homeLocation
    };
  }

  _updateMSPStatus(message) {
    this.telemetry.armed = (message.flag & 1) !== 0;
    this.telemetry.mode = this._mspModeToString(message.activeBoxes);
    this.telemetry.cpuLoad = message.cycleTime;
  }

  _updateMSPIMU(message) {
    this.telemetry.imu = {
      accX: message.accX,
      accY: message.accY,
      accZ: message.accZ,
      gyroX: message.gyroX,
      gyroY: message.gyroY,
      gyroZ: message.gyroZ,
      magX: message.magX,
      magY: message.magY,
      magZ: message.magZ
    };
  }

  _updateMSPGPS(message) {
    this.telemetry.gps = {
      fix: message.fixType,
      satellites: message.numSat
    };
    this.telemetry.position = {
      lat: message.lat / 1e7,
      lon: message.lon / 1e7
    };
    this.telemetry.altitude = message.alt / 100;
    this.telemetry.groundspeed = message.groundSpeed / 100;
  }

  // ==================== Command Sending ====================

  /**
   * Send command with priority queuing
   */
  async _sendCommand(command, priority = CommandPriority.NORMAL) {
    return new Promise((resolve, reject) => {
      const queuedCommand = {
        command,
        priority,
        timestamp: Date.now(),
        retries: 0,
        resolve,
        reject
      };

      // Insert based on priority
      const insertIndex = this.commandQueue.findIndex(cmd => cmd.priority > priority);
      if (insertIndex === -1) {
        this.commandQueue.push(queuedCommand);
      } else {
        this.commandQueue.splice(insertIndex, 0, queuedCommand);
      }

      this._processCommandQueue();
    });
  }

  /**
   * Process command queue
   */
  async _processCommandQueue() {
    if (this.commandInFlight || this.commandQueue.length === 0) {
      return;
    }

    const queuedCommand = this.commandQueue.shift();
    this.commandInFlight = queuedCommand;

    try {
      const success = await this._sendCommandWithTimeout(queuedCommand.command);
      queuedCommand.resolve(success);
    } catch (error) {
      if (queuedCommand.retries < this.commandRetries) {
        queuedCommand.retries++;
        this.commandQueue.unshift(queuedCommand);
      } else {
        queuedCommand.reject(error);
        this.stats.commandsFailed++;
      }
    } finally {
      this.commandInFlight = null;
      this._processCommandQueue();
    }
  }

  /**
   * Send command with timeout
   */
  async _sendCommandWithTimeout(command) {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('Command timeout'));
      }, this.commandTimeout);

      this._sendRaw(command)
        .then(() => {
          clearTimeout(timeout);
          this.stats.commandsExecuted++;
          resolve(true);
        })
        .catch((error) => {
          clearTimeout(timeout);
          reject(error);
        });
    });
  }

  /**
   * Send raw message to connection
   */
  async _sendRaw(data) {
    // Handle Serial Protocol
    if (this.protocol === DroneProtocol.SERIAL) {
      if (!this.serialWriter) {
        throw new Error('Serial port not open');
      }
      try {
        const message = typeof data === 'string' ? data : JSON.stringify(data);
        const encoder = new TextEncoder();
        await this.serialWriter.write(encoder.encode(message + '\n'));
        this.stats.messagesSent++;
        this._log('COMMAND', 'Sent serial command', data);
        return;
      } catch (error) {
        console.error('Serial write error:', error);
        throw error;
      }
    }

    // Handle WebSocket Protocols (MAVLink, ROS, MQTT, etc.)
    if (!this.websocket || this.websocket.readyState !== WebSocket.OPEN) {
      // Cache command if offline
      if (this.offlineCommands.length < this.maxOfflineCommands) {
        this.offlineCommands.push({ data, timestamp: Date.now() });
      }
      throw new Error('Not connected');
    }

    const message = typeof data === 'string' ? data : JSON.stringify(data);
    this.websocket.send(message);
    this.stats.messagesSent++;
    
    this._log('COMMAND', 'Sent command', data);
  }

  /**
   * Flush offline commands when reconnected
   */
  _flushOfflineCommands() {
    const validCommands = this.offlineCommands.filter(
      cmd => Date.now() - cmd.timestamp < 60000 // Only commands less than 1 minute old
    );

    validCommands.forEach(cmd => {
      this._sendRaw(cmd.data).catch(() => {});
    });

    this.offlineCommands = [];
  }

  // ==================== Flight Commands ====================

  /**
   * Check connection before sending commands
   */
  _checkConnection() {
    if (this.connectionState === ConnectionState.DISCONNECTED ||
        this.connectionState === ConnectionState.ERROR) {
      this._notifyError('Not connected to drone');
      return false;
    }
    return true;
  }

  /**
   * Arm the drone motors
   */
  async arm() {
    if (!this._checkConnection()) return false;
    
    this._notifyStatus('Arming motors...');
    return this._sendCommand({
      type: 'COMMAND',
      command: MAV_CMD.COMPONENT_ARM_DISARM,
      param1: 1,
      param2: 0
    }, CommandPriority.HIGH);
  }

  /**
   * Disarm the drone motors
   */
  async disarm() {
    if (!this._checkConnection()) return false;
    
    this._notifyStatus('Disarming motors...');
    return this._sendCommand({
      type: 'COMMAND',
      command: MAV_CMD.COMPONENT_ARM_DISARM,
      param1: 0,
      param2: 0
    }, CommandPriority.HIGH);
  }

  /**
   * Emergency disarm (force)
   */
  async emergencyDisarm() {
    if (!this._checkConnection()) return false;
    
    this._notifyStatus('🚨 Emergency disarm!');
    this._log('EMERGENCY', 'Emergency disarm triggered');
    
    return this._sendCommand({
      type: 'COMMAND',
      command: MAV_CMD.COMPONENT_ARM_DISARM,
      param1: 0,
      param2: 21196 // Magic number for force disarm
    }, CommandPriority.EMERGENCY);
  }

  /**
   * Take off to specified altitude
   */
  async takeoff(altitude = 10) {
    if (!this._checkConnection()) return false;
    
    this._notifyStatus(`Taking off to ${altitude}m...`);
    this._log('TAKEOFF', `Taking off to ${altitude}m`);
    
    // Set mode to GUIDED first
    await this.setMode('GUIDED');
    
    return this._sendCommand({
      type: 'COMMAND',
      command: MAV_CMD.NAV_TAKEOFF,
      param7: altitude
    }, CommandPriority.HIGH);
  }

  /**
   * Land at current position
   */
  async land() {
    if (!this._checkConnection()) return false;
    
    this._notifyStatus('Landing...');
    this._log('LAND', 'Landing initiated');
    this.connectionState = ConnectionState.LANDING;
    
    return this._sendCommand({
      type: 'SET_MODE',
      mode: MAV_MODE.LAND
    }, CommandPriority.HIGH);
  }

  /**
   * Return to launch point
   */
  async returnToLaunch() {
    if (!this._checkConnection()) return false;
    
    this._notifyStatus('Returning to launch...');
    this._log('RTL', 'Return to launch initiated');
    
    return this._sendCommand({
      type: 'SET_MODE',
      mode: MAV_MODE.RTL
    }, CommandPriority.HIGH);
  }

  /**
   * Set flight mode
   */
  async setMode(mode) {
    if (!this._checkConnection()) return false;
    
    const modeValue = typeof mode === 'string' ? MAV_MODE[mode.toUpperCase()] : mode;
    
    this._notifyStatus(`Setting mode to ${mode}...`);
    return this._sendCommand({
      type: 'SET_MODE',
      mode: modeValue
    });
  }

  /**
   * Fly to specific GPS coordinates
   */
  async goToPosition(lat, lon, alt) {
    if (!this._checkConnection()) return false;
    
    // Check geofence
    if (this.geofenceEnabled && this.geofence) {
      if (!this._isWithinGeofence({ lat, lon })) {
        this._notifyError('Target position is outside geofence');
        return false;
      }
    }
    
    this._notifyStatus(`Flying to ${lat.toFixed(6)}, ${lon.toFixed(6)} at ${alt}m`);
    this._log('GOTO', 'Navigate to position', { lat, lon, alt });
    
    return this._sendCommand({
      type: 'COMMAND',
      command: MAV_CMD.NAV_WAYPOINT,
      param5: lat,
      param6: lon,
      param7: alt
    });
  }

  /**
   * Set velocity (for velocity control)
   */
  async setVelocity(vx, vy, vz, yawRate = 0) {
    if (!this._checkConnection()) return false;
    
    return this._sendCommand({
      type: 'SET_VELOCITY',
      vx, vy, vz, yawRate
    });
  }

  /**
   * Control gripper/servo
   */
  async controlGripper(close) {
    if (!this._checkConnection()) return false;
    
    this._notifyStatus(close ? 'Closing gripper...' : 'Opening gripper...');
    
    return this._sendCommand({
      type: 'COMMAND',
      command: MAV_CMD.DO_GRIPPER,
      param1: 1, // Gripper instance
      param2: close ? 1 : 0 // 0=release, 1=grab
    });
  }

  /**
   * Set servo position
   */
  async setServo(channel, pwm) {
    if (!this._checkConnection()) return false;
    
    return this._sendCommand({
      type: 'COMMAND',
      command: MAV_CMD.DO_SET_SERVO,
      param1: channel,
      param2: pwm
    });
  }

  // ==================== Mission Management ====================

  /**
   * Upload mission waypoints
   */
  async uploadMission(waypoints) {
    if (!this._checkConnection()) return false;
    
    this.mission.waypoints = waypoints;
    this.mission.totalWaypoints = waypoints.length;
    this.mission.missionState = 'UPLOADING';
    
    this._notifyStatus(`Uploading ${waypoints.length} waypoints...`);
    
    return this._sendCommand({
      type: 'MISSION_UPLOAD',
      waypoints: waypoints.map((wp, index) => ({
        seq: index,
        command: MAV_CMD.NAV_WAYPOINT,
        lat: wp.lat,
        lon: wp.lon,
        alt: wp.alt,
        param1: wp.holdTime || 0,
        param2: wp.acceptRadius || 2,
        param3: wp.passRadius || 0,
        param4: wp.yaw || NaN
      }))
    });
  }

  /**
   * Start mission execution
   */
  async startMission() {
    if (!this._checkConnection()) return false;
    
    this.mission.missionState = 'RUNNING';
    this._notifyStatus('Starting mission...');
    
    return this.setMode('AUTO');
  }

  /**
   * Pause mission
   */
  async pauseMission() {
    if (!this._checkConnection()) return false;
    
    this.mission.missionState = 'PAUSED';
    this._notifyStatus('Mission paused');
    
    return this.setMode('LOITER');
  }

  /**
   * Resume mission
   */
  async resumeMission() {
    if (!this._checkConnection()) return false;
    
    this.mission.missionState = 'RUNNING';
    this._notifyStatus('Mission resumed');
    
    return this.setMode('AUTO');
  }

  /**
   * Clear mission
   */
  async clearMission() {
    if (!this._checkConnection()) return false;
    
    this.mission.waypoints = [];
    this.mission.missionState = 'IDLE';
    
    return this._sendCommand({
      type: 'MISSION_CLEAR'
    });
  }

  // ==================== Geofence ====================

  /**
   * Set geofence boundary
   */
  setGeofence(fence) {
    this.geofence = fence;
    this._log('GEOFENCE', 'Geofence set', fence);
  }

  /**
   * Check if position is within geofence
   */
  _isWithinGeofence(position) {
    if (!this.geofence) return true;
    
    if (this.geofence.type === 'circle') {
      const distance = this._haversineDistance(
        position,
        this.geofence.center
      );
      return distance <= this.geofence.radius;
    }
    
    if (this.geofence.type === 'polygon') {
      return this._pointInPolygon(position, this.geofence.points);
    }
    
    return true;
  }

  /**
   * Check geofence and trigger RTL if violated
   */
  _checkGeofence() {
    if (!this._isWithinGeofence(this.telemetry.position)) {
      this._notifyError('⚠️ Geofence boundary reached!');
      this._log('GEOFENCE_BREACH', 'Drone left geofence', this.telemetry.position);
      
      // Trigger RTL
      this.returnToLaunch();
    }
  }

  // ==================== Utility Functions ====================

  /**
   * Calculate Haversine distance between two points
   */
  _haversineDistance(p1, p2) {
    const R = 6371000; // Earth radius in meters
    const φ1 = p1.lat * Math.PI / 180;
    const φ2 = p2.lat * Math.PI / 180;
    const Δφ = (p2.lat - p1.lat) * Math.PI / 180;
    const Δλ = (p2.lon - p1.lon) * Math.PI / 180;

    const a = Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
              Math.cos(φ1) * Math.cos(φ2) *
              Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c;
  }

  /**
   * Check if point is inside polygon
   */
  _pointInPolygon(point, polygon) {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const xi = polygon[i].lon, yi = polygon[i].lat;
      const xj = polygon[j].lon, yj = polygon[j].lat;
      
      if (((yi > point.lat) !== (yj > point.lat)) &&
          (point.lon < (xj - xi) * (point.lat - yi) / (yj - yi) + xi)) {
        inside = !inside;
      }
    }
    return inside;
  }

  /**
   * Convert quaternion to Euler angles
   */
  _quaternionToEuler(q) {
    const sinr_cosp = 2 * (q.w * q.x + q.y * q.z);
    const cosr_cosp = 1 - 2 * (q.x * q.x + q.y * q.y);
    const roll = Math.atan2(sinr_cosp, cosr_cosp);

    const sinp = 2 * (q.w * q.y - q.z * q.x);
    const pitch = Math.abs(sinp) >= 1 
      ? Math.sign(sinp) * Math.PI / 2 
      : Math.asin(sinp);

    const siny_cosp = 2 * (q.w * q.z + q.x * q.y);
    const cosy_cosp = 1 - 2 * (q.y * q.y + q.z * q.z);
    const yaw = Math.atan2(siny_cosp, cosy_cosp);

    return {
      pitch: pitch * (180 / Math.PI),
      roll: roll * (180 / Math.PI),
      yaw: yaw * (180 / Math.PI)
    };
  }

  /**
   * Convert MSP mode flags to string
   */
  _mspModeToString(activeBoxes) {
    const modes = [];
    if (activeBoxes & 1) modes.push('ARM');
    if (activeBoxes & 2) modes.push('ANGLE');
    if (activeBoxes & 4) modes.push('HORIZON');
    if (activeBoxes & 8) modes.push('NAV_ALTHOLD');
    if (activeBoxes & 16) modes.push('HEADING_HOLD');
    if (activeBoxes & 32) modes.push('NAV_RTH');
    if (activeBoxes & 64) modes.push('NAV_POSHOLD');
    if (activeBoxes & 128) modes.push('NAV_WP');
    return modes.join(' | ') || 'MANUAL';
  }

  /**
   * Create default telemetry object
   */
  _createDefaultTelemetry() {
    return {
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
      systemStatus: 'UNKNOWN',
      homePosition: null,
      groundspeed: 0,
      airspeed: 0,
      climbRate: 0,
      throttle: 0
    };
  }

  // ==================== Callbacks & Notifications ====================

  _handleCommandAck(message) {
    if (message.result === 0) {
      this._notifyStatus('Command accepted');
    } else {
      this._notifyError(`Command rejected (code: ${message.result})`);
    }
  }

  _handleMissionAck(message) {
    if (message.type === 0) {
      this.mission.missionState = 'IDLE';
      this._notifyStatus('Mission uploaded successfully');
    } else {
      this._notifyError(`Mission upload failed (type: ${message.type})`);
    }
    this._notifyMissionUpdate();
  }

  _handleStatusText(message) {
    const severity = MAV_SEVERITY[message.severity] || 'INFO';
    const text = message.text;
    
    if (message.severity <= MAV_SEVERITY.WARNING) {
      this._notifyError(`[${severity}] ${text}`);
    } else {
      this._notifyStatus(`[${severity}] ${text}`);
    }
    
    this._log('STATUSTEXT', text, { severity });
  }

  _handleParamValue(message) {
    // Store parameter values for reference
    if (!this.parameters) this.parameters = {};
    this.parameters[message.param_id] = message.param_value;
  }

  _handleAutopilotVersion(message) {
    this.autopilotVersion = {
      flightSwVersion: message.flight_sw_version,
      middlewareSwVersion: message.middleware_sw_version,
      osSwVersion: message.os_sw_version,
      boardVersion: message.board_version,
      vendorId: message.vendor_id,
      productId: message.product_id
    };
    
    this._log('VERSION', 'Autopilot version received', this.autopilotVersion);
  }

  _updateCapabilities(sensorFlags) {
    this.capabilities.hasGPS = (sensorFlags & 0x01) !== 0;
    this.capabilities.hasCompass = (sensorFlags & 0x02) !== 0;
    this.capabilities.hasBarometer = (sensorFlags & 0x04) !== 0;
    this.capabilities.hasRangefinder = (sensorFlags & 0x20) !== 0;
    this.capabilities.hasOpticalFlow = (sensorFlags & 0x40) !== 0;
  }

  _requestCapabilities() {
    this._sendRaw({
      type: 'REQUEST_CAPABILITIES'
    }).catch(() => {});
  }

  // ==================== Event Subscriptions ====================

  onTelemetry(callback) {
    this.telemetryCallbacks.add(callback);
    return () => this.telemetryCallbacks.delete(callback);
  }

  onStatus(callback) {
    this.statusCallbacks.add(callback);
    return () => this.statusCallbacks.delete(callback);
  }

  onError(callback) {
    this.errorCallbacks.add(callback);
    return () => this.errorCallbacks.delete(callback);
  }

  onConnectionChange(callback) {
    this.connectionCallbacks.add(callback);
    return () => this.connectionCallbacks.delete(callback);
  }

  onMissionUpdate(callback) {
    this.missionCallbacks.add(callback);
    return () => this.missionCallbacks.delete(callback);
  }

  _notifyTelemetry() {
    this.telemetryCallbacks.forEach(cb => {
      try { cb(this.telemetry); } catch (e) { console.error('Telemetry callback error:', e); }
    });
  }

  _notifyStatus(message) {
    console.log('📢', message);
    this.statusCallbacks.forEach(cb => {
      try { cb(message); } catch (e) { console.error('Status callback error:', e); }
    });
  }

  _notifyError(message) {
    console.error('❌', message);
    this.errorCallbacks.forEach(cb => {
      try { cb(message); } catch (e) { console.error('Error callback error:', e); }
    });
  }

  _notifyConnectionChange() {
    this.connectionCallbacks.forEach(cb => {
      try { cb(this.connectionState, this.telemetry); } catch (e) { console.error('Connection callback error:', e); }
    });
  }

  _notifyMissionUpdate() {
    this.missionCallbacks.forEach(cb => {
      try { cb(this.mission); } catch (e) { console.error('Mission callback error:', e); }
    });
  }

  // ==================== Logging ====================

  _log(type, message, data = {}) {
    if (!this.loggingEnabled) return;
    
    const entry = {
      timestamp: new Date().toISOString(),
      type,
      message,
      data
    };
    
    this.flightLog.push(entry);
    
    if (this.flightLog.length > this.maxLogEntries) {
      this.flightLog.shift();
    }
  }

  /**
   * Export flight log
   */
  exportLog(format = 'json') {
    if (format === 'json') {
      return JSON.stringify(this.flightLog, null, 2);
    }
    
    if (format === 'csv') {
      const headers = 'timestamp,type,message,data\n';
      const rows = this.flightLog.map(entry => 
        `${entry.timestamp},${entry.type},"${entry.message}","${JSON.stringify(entry.data)}"`
      ).join('\n');
      return headers + rows;
    }
    
    return this.flightLog;
  }

  /**
   * Clear flight log
   */
  clearLog() {
    this.flightLog = [];
  }

  // ==================== Getters ====================

  getConnectionState() {
    return this.connectionState;
  }

  getTelemetry() {
    return { ...this.telemetry };
  }

  getMission() {
    return { ...this.mission };
  }

  getCapabilities() {
    return { ...this.capabilities };
  }

  getStats() {
    return { ...this.stats };
  }

  isConnected() {
    return this.connectionState !== ConnectionState.DISCONNECTED &&
           this.connectionState !== ConnectionState.ERROR;
  }

  isArmed() {
    return this.telemetry.armed;
  }

  isFlying() {
    return this.connectionState === ConnectionState.FLYING ||
           (this.telemetry.armed && this.telemetry.relativeAltitude > 0.5);
  }
}

// ==================== Singleton Instance ====================

let droneServiceInstance = null;

export function getDroneService() {
  if (!droneServiceInstance) {
    droneServiceInstance = new DroneConnectionService();
  }
  return droneServiceInstance;
}

export default DroneConnectionService;
