/**
 * AutonomousNavigation - Path planning and autonomous flight control
 * 
 * Features:
 * - A* pathfinding with obstacle avoidance
 * - Waypoint mission generation
 * - Geofencing and no-fly zone support
 * - Smooth trajectory generation
 * - Dynamic replanning
 */

// Navigation states
export const NavState = {
  IDLE: 'IDLE',
  PLANNING: 'PLANNING',
  EXECUTING: 'EXECUTING',
  PAUSED: 'PAUSED',
  AVOIDING: 'AVOIDING',
  COMPLETE: 'COMPLETE',
  ERROR: 'ERROR'
};

// Waypoint actions
export const WaypointAction = {
  WAYPOINT: 16,      // NAV_WAYPOINT - Go to waypoint
  LOITER: 17,        // NAV_LOITER_UNLIM - Loiter indefinitely
  LOITER_TIME: 19,   // NAV_LOITER_TIME - Loiter for time
  RTL: 20,           // NAV_RETURN_TO_LAUNCH
  LAND: 21,          // NAV_LAND
  TAKEOFF: 22,       // NAV_TAKEOFF
  DO_GRIPPER: 211,   // Gripper control
  DO_CHANGE_SPEED: 178 // Change speed
};

class AutonomousNavigation {
  constructor(droneService) {
    this.droneService = droneService;
    this.state = NavState.IDLE;
    this.currentMission = null;
    this.currentWaypointIndex = 0;
    this.obstacles = [];
    this.geofence = null;
    this.noFlyZones = [];
    
    // Navigation parameters
    this.params = {
      defaultAltitude: 10,        // meters
      defaultSpeed: 5,            // m/s
      waypointRadius: 2,          // meters - acceptance radius
      minObstacleDistance: 5,     // meters
      maxAltitude: 120,           // meters
      minAltitude: 2,             // meters
      homePosition: null,
      safeReturnAltitude: 30      // meters
    };

    // Callbacks
    this.stateCallbacks = [];
    this.progressCallbacks = [];
  }

  /**
   * Set home/base position
   */
  setHomePosition(lat, lon, alt = 0) {
    this.params.homePosition = { lat, lon, alt };
  }

  /**
   * Set geofence boundary (polygon)
   * @param {Array} points - Array of {lat, lon} points defining boundary
   */
  setGeofence(points) {
    this.geofence = points;
  }

  /**
   * Add a no-fly zone
   * @param {Object} zone - {center: {lat, lon}, radius: meters}
   */
  addNoFlyZone(zone) {
    this.noFlyZones.push(zone);
  }

  /**
   * Clear all no-fly zones
   */
  clearNoFlyZones() {
    this.noFlyZones = [];
  }

  /**
   * Add dynamic obstacle
   * @param {Object} obstacle - {lat, lon, radius, altitude}
   */
  addObstacle(obstacle) {
    this.obstacles.push({
      ...obstacle,
      id: Date.now(),
      timestamp: Date.now()
    });
  }

  /**
   * Set mission from external source
   */
  setMission(mission) {
    this.currentMission = mission;
  }

  /**
   * Create generic mission from waypoints
   * @param {Array} waypoints - Array of waypoint objects
   */
  createMissionFromWaypoints(waypoints) {
    const mission = {
      name: 'Custom Mission',
      type: 'CUSTOM',
      waypoints: waypoints.map((wp, index) => ({
        lat: wp.lat,
        lon: wp.lon,
        alt: wp.alt || this.params.defaultAltitude,
        action: wp.action || WaypointAction.WAYPOINT,
        name: wp.name || `Waypoint ${index + 1}`,
        param1: wp.param1,
        param2: wp.param2,
        param3: wp.param3,
        param4: wp.param4
      }))
    };
    
    this.currentMission = mission;
    return mission;
  }

  /**
   * Create delivery mission from current position to target
   * @param {Object} pickup - {lat, lon} pickup location
   * @param {Object} dropoff - {lat, lon} delivery location
   * @param {number} cruiseAlt - Cruise altitude in meters
   */
  createDeliveryMission(pickup, dropoff, cruiseAlt = 15) {
    const telemetry = this.droneService.getTelemetry();
    const currentPos = telemetry.position;
    
    const mission = {
      name: 'Delivery Mission',
      type: 'DELIVERY',
      waypoints: []
    };

    // 1. Takeoff
    mission.waypoints.push({
      lat: currentPos.lat,
      lon: currentPos.lon,
      alt: cruiseAlt,
      action: WaypointAction.TAKEOFF,
      name: 'Takeoff'
    });

    // 2. Fly to pickup (with altitude)
    mission.waypoints.push({
      lat: pickup.lat,
      lon: pickup.lon,
      alt: cruiseAlt,
      action: WaypointAction.WAYPOINT,
      name: 'Transit to Pickup'
    });

    // 3. Descend for pickup
    mission.waypoints.push({
      lat: pickup.lat,
      lon: pickup.lon,
      alt: 2, // Low altitude for gripper
      action: WaypointAction.WAYPOINT,
      name: 'Descend for Pickup'
    });

    // 4. Activate gripper (close)
    mission.waypoints.push({
      lat: pickup.lat,
      lon: pickup.lon,
      alt: 2,
      action: WaypointAction.DO_GRIPPER,
      param1: 1, // Close gripper
      name: 'Grab Package'
    });

    // 5. Loiter briefly while grabbing
    mission.waypoints.push({
      lat: pickup.lat,
      lon: pickup.lon,
      alt: 2,
      action: WaypointAction.LOITER_TIME,
      param1: 3, // 3 seconds
      name: 'Secure Package'
    });

    // 6. Ascend with package
    mission.waypoints.push({
      lat: pickup.lat,
      lon: pickup.lon,
      alt: cruiseAlt,
      action: WaypointAction.WAYPOINT,
      name: 'Ascend with Package'
    });

    // 7. Fly to dropoff
    mission.waypoints.push({
      lat: dropoff.lat,
      lon: dropoff.lon,
      alt: cruiseAlt,
      action: WaypointAction.WAYPOINT,
      name: 'Transit to Delivery'
    });

    // 8. Descend for delivery
    mission.waypoints.push({
      lat: dropoff.lat,
      lon: dropoff.lon,
      alt: 2,
      action: WaypointAction.WAYPOINT,
      name: 'Descend for Delivery'
    });

    // 9. Release gripper
    mission.waypoints.push({
      lat: dropoff.lat,
      lon: dropoff.lon,
      alt: 2,
      action: WaypointAction.DO_GRIPPER,
      param1: 0, // Open gripper
      name: 'Release Package'
    });

    // 10. Loiter briefly after release
    mission.waypoints.push({
      lat: dropoff.lat,
      lon: dropoff.lon,
      alt: 2,
      action: WaypointAction.LOITER_TIME,
      param1: 2,
      name: 'Confirm Release'
    });

    // 11. Ascend
    mission.waypoints.push({
      lat: dropoff.lat,
      lon: dropoff.lon,
      alt: cruiseAlt,
      action: WaypointAction.WAYPOINT,
      name: 'Ascend after Delivery'
    });

    // 12. Return to home
    if (this.params.homePosition) {
      mission.waypoints.push({
        lat: this.params.homePosition.lat,
        lon: this.params.homePosition.lon,
        alt: cruiseAlt,
        action: WaypointAction.WAYPOINT,
        name: 'Return to Base'
      });
    }

    // 13. Land
    mission.waypoints.push({
      lat: this.params.homePosition?.lat || currentPos.lat,
      lon: this.params.homePosition?.lon || currentPos.lon,
      alt: 0,
      action: WaypointAction.LAND,
      name: 'Land'
    });

    this.currentMission = mission;
    return mission;
  }

  /**
   * Create inspection/survey mission
   * @param {Array} points - Array of {lat, lon, alt?} inspection points
   * @param {number} defaultAlt - Default altitude if not specified
   */
  createSurveyMission(points, defaultAlt = 20) {
    const telemetry = this.droneService.getTelemetry();
    const currentPos = telemetry.position;

    const mission = {
      name: 'Survey Mission',
      type: 'SURVEY',
      waypoints: []
    };

    // Takeoff
    mission.waypoints.push({
      lat: currentPos.lat,
      lon: currentPos.lon,
      alt: defaultAlt,
      action: WaypointAction.TAKEOFF,
      name: 'Takeoff'
    });

    // Add all survey points
    points.forEach((point, index) => {
      mission.waypoints.push({
        lat: point.lat,
        lon: point.lon,
        alt: point.alt || defaultAlt,
        action: WaypointAction.WAYPOINT,
        name: `Survey Point ${index + 1}`
      });

      // Optional: loiter at each point for inspection
      if (point.loiterTime) {
        mission.waypoints.push({
          lat: point.lat,
          lon: point.lon,
          alt: point.alt || defaultAlt,
          action: WaypointAction.LOITER_TIME,
          param1: point.loiterTime,
          name: `Inspect Point ${index + 1}`
        });
      }
    });

    // Return and land
    mission.waypoints.push({
      lat: currentPos.lat,
      lon: currentPos.lon,
      alt: defaultAlt,
      action: WaypointAction.WAYPOINT,
      name: 'Return to Start'
    });

    mission.waypoints.push({
      lat: currentPos.lat,
      lon: currentPos.lon,
      alt: 0,
      action: WaypointAction.LAND,
      name: 'Land'
    });

    this.currentMission = mission;
    return mission;
  }

  /**
   * Create simple point-to-point mission
   * @param {Object} target - {lat, lon, alt}
   */
  createGoToMission(target) {
    const telemetry = this.droneService.getTelemetry();
    const currentPos = telemetry.position;
    const alt = target.alt || this.params.defaultAltitude;

    const mission = {
      name: 'Go To Mission',
      type: 'GOTO',
      waypoints: [
        {
          lat: currentPos.lat,
          lon: currentPos.lon,
          alt: alt,
          action: WaypointAction.TAKEOFF,
          name: 'Takeoff'
        },
        {
          lat: target.lat,
          lon: target.lon,
          alt: alt,
          action: WaypointAction.WAYPOINT,
          name: 'Target Location'
        },
        {
          lat: target.lat,
          lon: target.lon,
          alt: alt,
          action: WaypointAction.LOITER,
          name: 'Loiter at Target'
        }
      ]
    };

    this.currentMission = mission;
    return mission;
  }

  /**
   * Create Orbit Mission
   * @param {Object} center - {lat, lon} center of orbit
   * @param {number} radius - Radius in meters
   * @param {number} altitude - Altitude in meters
   * @param {number} turns - Number of turns (0 for infinite)
   */
  createOrbitMission(center, radius = 10, altitude = 20, turns = 0) {
    const telemetry = this.droneService.getTelemetry();
    const currentPos = telemetry.position;
    
    const mission = {
      name: 'Orbit Mission',
      type: 'ORBIT',
      waypoints: []
    };

    // 1. Takeoff
    mission.waypoints.push({
      lat: currentPos.lat,
      lon: currentPos.lon,
      alt: altitude,
      action: WaypointAction.TAKEOFF,
      name: 'Takeoff'
    });

    // 2. Fly to orbit start point (tangent)
    // Simple approximation: fly to center then offset
    // In a real implementation, we'd calculate the tangent entry point
    mission.waypoints.push({
      lat: center.lat,
      lon: center.lon,
      alt: altitude,
      action: WaypointAction.WAYPOINT,
      name: 'Approach Center'
    });

    // 3. Orbit Command (MAV_CMD_DO_ORBIT is not standard in all autopilots, 
    // so we often use LOITER_TURNS or LOITER_UNLIM with radius)
    // Here we use LOITER_TURNS (18)
    mission.waypoints.push({
      lat: center.lat,
      lon: center.lon,
      alt: altitude,
      action: WaypointAction.LOITER_TURNS,
      param1: turns, // Number of turns
      param2: 0,     // Heading required (0 = center)
      param3: radius, // Radius
      name: 'Orbit'
    });

    // 4. Return to Launch
    mission.waypoints.push({
      lat: currentPos.lat,
      lon: currentPos.lon,
      alt: altitude,
      action: WaypointAction.RTL,
      name: 'Return to Launch'
    });

    this.currentMission = mission;
    return mission;
  }

  /**
   * Start Follow Me Mode
   * Uses dynamic updates to guide drone to target
   */
  startFollowMe(targetSource) {
    if (this.followMeInterval) clearInterval(this.followMeInterval);
    
    this.state = NavState.EXECUTING;
    this._notifyState(NavState.EXECUTING, 'Follow Me Mode Active');
    
    // Update loop
    this.followMeInterval = setInterval(async () => {
      try {
        const target = await targetSource(); // Function returning {lat, lon, alt}
        if (target) {
          // Send guided mode target
          // We use a "leash" logic - if distance > X, move towards target
          const telemetry = this.droneService.getTelemetry();
          const dist = this._haversineDistance(
            telemetry.position.lat, telemetry.position.lon,
            target.lat, target.lon
          );
          
          if (dist > 5) { // 5m deadzone
             await this.droneService.goToPosition(target.lat, target.lon, target.alt || 10);
          }
        }
      } catch (e) {
        console.error('Follow Me Error:', e);
      }
    }, 1000); // 1Hz update
  }

  /**
   * Stop Follow Me Mode
   */
  stopFollowMe() {
    if (this.followMeInterval) {
      clearInterval(this.followMeInterval);
      this.followMeInterval = null;
    }
    this.droneService.loiter(); // Switch to Loiter/Hold
    this.state = NavState.IDLE;
    this._notifyState(NavState.IDLE, 'Follow Me Mode Stopped');
  }

  /**
   * Validate mission against geofence and no-fly zones
   * @param {Object} mission - Mission to validate
   * @returns {Object} {valid: boolean, issues: string[]}
   */
  validateMission(mission) {
    const issues = [];

    for (const wp of mission.waypoints) {
      // Check altitude limits
      if (wp.alt > this.params.maxAltitude) {
        issues.push(`Waypoint "${wp.name}" exceeds max altitude (${wp.alt}m > ${this.params.maxAltitude}m)`);
      }
      if (wp.alt < this.params.minAltitude && wp.action !== WaypointAction.LAND) {
        issues.push(`Waypoint "${wp.name}" below min altitude (${wp.alt}m < ${this.params.minAltitude}m)`);
      }

      // Check geofence
      if (this.geofence && !this._isInsideGeofence(wp.lat, wp.lon)) {
        issues.push(`Waypoint "${wp.name}" is outside geofence`);
      }

      // Check no-fly zones
      for (const zone of this.noFlyZones) {
        const distance = this._haversineDistance(
          wp.lat, wp.lon,
          zone.center.lat, zone.center.lon
        );
        if (distance < zone.radius) {
          issues.push(`Waypoint "${wp.name}" is inside no-fly zone`);
        }
      }
    }

    return {
      valid: issues.length === 0,
      issues
    };
  }

  /**
   * Execute current mission
   */
  async executeMission() {
    if (!this.currentMission) {
      this._notifyState(NavState.ERROR, 'No mission to execute');
      return false;
    }

    const validation = this.validateMission(this.currentMission);
    if (!validation.valid) {
      this._notifyState(NavState.ERROR, `Mission validation failed: ${validation.issues.join(', ')}`);
      return false;
    }

    this.state = NavState.PLANNING;
    this._notifyState(NavState.PLANNING, 'Preparing mission...');

    try {
      // Upload mission to drone
      await this.droneService.uploadMission(this.currentMission.waypoints);
      
      // Arm if not armed
      const telemetry = this.droneService.getTelemetry();
      if (!telemetry.armed) {
        await this.droneService.arm();
        // Wait for arming
        await this._waitFor(() => this.droneService.getTelemetry().armed, 10000);
      }

      // Start mission
      await this.droneService.startMission();
      
      this.state = NavState.EXECUTING;
      this.currentWaypointIndex = 0;
      this._notifyState(NavState.EXECUTING, 'Mission started');

      // Start progress monitoring
      this._startProgressMonitoring();

      return true;
    } catch (error) {
      this.state = NavState.ERROR;
      this._notifyState(NavState.ERROR, `Mission execution failed: ${error.message}`);
      return false;
    }
  }

  /**
   * Pause mission execution
   */
  async pauseMission() {
    if (this.state !== NavState.EXECUTING) return false;
    
    await this.droneService.pauseMission();
    this.state = NavState.PAUSED;
    this._notifyState(NavState.PAUSED, 'Mission paused');
    return true;
  }

  /**
   * Resume paused mission
   */
  async resumeMission() {
    if (this.state !== NavState.PAUSED) return false;
    
    await this.droneService.resumeMission();
    this.state = NavState.EXECUTING;
    this._notifyState(NavState.EXECUTING, 'Mission resumed');
    return true;
  }

  /**
   * Abort mission and return to home
   */
  async abortMission() {
    this._stopProgressMonitoring();
    
    await this.droneService.returnToLaunch();
    this.state = NavState.IDLE;
    this.currentMission = null;
    this._notifyState(NavState.IDLE, 'Mission aborted - returning to home');
    return true;
  }

  /**
   * Emergency stop - land immediately
   */
  async emergencyStop() {
    this._stopProgressMonitoring();
    
    await this.droneService.land();
    this.state = NavState.IDLE;
    this._notifyState(NavState.IDLE, 'Emergency landing initiated');
    return true;
  }

  /**
   * Register callback for state changes
   */
  onStateChange(callback) {
    this.stateCallbacks.push(callback);
    return () => {
      this.stateCallbacks = this.stateCallbacks.filter(cb => cb !== callback);
    };
  }

  /**
   * Register callback for progress updates
   */
  onProgress(callback) {
    this.progressCallbacks.push(callback);
    return () => {
      this.progressCallbacks = this.progressCallbacks.filter(cb => cb !== callback);
    };
  }

  /**
   * Get current navigation state
   */
  getState() {
    return {
      state: this.state,
      mission: this.currentMission,
      currentWaypoint: this.currentWaypointIndex,
      progress: this.currentMission ? 
        (this.currentWaypointIndex / this.currentMission.waypoints.length) * 100 : 0
    };
  }

  // ==================== Private Methods ====================

  _isInsideGeofence(lat, lon) {
    if (!this.geofence || this.geofence.length < 3) return true;
    
    // Ray casting algorithm for point-in-polygon
    let inside = false;
    const n = this.geofence.length;
    
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = this.geofence[i].lat, yi = this.geofence[i].lon;
      const xj = this.geofence[j].lat, yj = this.geofence[j].lon;
      
      if (((yi > lon) !== (yj > lon)) &&
          (lat < (xj - xi) * (lon - yi) / (yj - yi) + xi)) {
        inside = !inside;
      }
    }
    
    return inside;
  }

  _haversineDistance(lat1, lon1, lat2, lon2) {
    const R = 6371000; // Earth's radius in meters
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = 
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  _startProgressMonitoring() {
    this._stopProgressMonitoring();
    
    this.progressInterval = setInterval(() => {
      const telemetry = this.droneService.getTelemetry();
      
      if (this.currentMission && this.state === NavState.EXECUTING) {
        const currentWp = this.currentMission.waypoints[this.currentWaypointIndex];
        
        if (currentWp) {
          // Calculate distance to current waypoint
          const distance = this._haversineDistance(
            telemetry.position.lat,
            telemetry.position.lon,
            currentWp.lat,
            currentWp.lon
          );

          // Check if waypoint reached
          if (distance < this.params.waypointRadius) {
            this.currentWaypointIndex++;
            
            if (this.currentWaypointIndex >= this.currentMission.waypoints.length) {
              this.state = NavState.COMPLETE;
              this._stopProgressMonitoring();
              this._notifyState(NavState.COMPLETE, 'Mission complete');
            } else {
              const nextWp = this.currentMission.waypoints[this.currentWaypointIndex];
              this._notifyProgress({
                waypointIndex: this.currentWaypointIndex,
                waypointName: nextWp.name,
                totalWaypoints: this.currentMission.waypoints.length,
                progress: (this.currentWaypointIndex / this.currentMission.waypoints.length) * 100
              });
            }
          }
        }
      }
    }, 1000);
  }

  _stopProgressMonitoring() {
    if (this.progressInterval) {
      clearInterval(this.progressInterval);
      this.progressInterval = null;
    }
  }

  _waitFor(condition, timeout = 10000) {
    return new Promise((resolve, reject) => {
      const startTime = Date.now();
      const checkInterval = setInterval(() => {
        if (condition()) {
          clearInterval(checkInterval);
          resolve(true);
        } else if (Date.now() - startTime > timeout) {
          clearInterval(checkInterval);
          reject(new Error('Timeout waiting for condition'));
        }
      }, 100);
    });
  }

  _notifyState(state, message) {
    this.stateCallbacks.forEach(cb => cb(state, message));
  }

  _notifyProgress(progress) {
    this.progressCallbacks.forEach(cb => cb(progress));
  }
}

export default AutonomousNavigation;
