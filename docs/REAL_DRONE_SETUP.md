# Real Drone Connection Setup Guide

This guide explains how to connect the Shape-Morphing Drone Control UI to real drone hardware for autonomous navigation.

## Table of Contents

1. [Overview](#overview)
2. [Hardware Requirements](#hardware-requirements)
3. [Software Setup](#software-setup)
4. [Connecting to Your Drone](#connecting-to-your-drone)
5. [Using the Controls](#using-the-controls)
6. [Autonomous Navigation](#autonomous-navigation)
7. [Safety Guidelines](#safety-guidelines)
8. [Troubleshooting](#troubleshooting)

---

## Overview

The application supports both simulation mode (default) and real drone control mode. The architecture consists of:

```
┌─────────────────┐     WebSocket      ┌─────────────────┐     MAVLink/Serial    ┌──────────────┐
│                 │◄──────────────────►│                 │◄────────────────────►│              │
│   React App     │     Port 8765      │  Python Bridge  │     /dev/ttyUSB0     │    Drone     │
│   (Browser)     │                    │     Server      │     or UDP           │  (PX4/ArduPilot)
│                 │                    │                 │                      │              │
└─────────────────┘                    └─────────────────┘                      └──────────────┘
```

**Supported Drone Platforms:**
- ArduPilot (ArduCopter, ArduPlane)
- PX4 Flight Stack
- Any MAVLink-compatible flight controller

---

## Hardware Requirements

### Required
- **Flight Controller**: Pixhawk, Pixhawk 4, Cube, or compatible MAVLink controller
- **Companion Computer**: Raspberry Pi 4, Jetson Nano, or laptop
- **Telemetry Connection**: USB, Serial UART, or UDP radio link
- **Drone Frame**: Any multirotor capable of autonomous flight

### Recommended
- **GPS Module**: u-blox M8N or better for outdoor flights
- **Safety Switch**: External arming switch
- **Telemetry Radio**: SiK radio or ESP8266 for wireless connection
- **Battery Monitor**: For accurate battery telemetry

---

## Software Setup

### 1. Install Python Dependencies

```bash
cd server
pip install -r requirements.txt
```

Or install manually:
```bash
pip install pymavlink>=2.4.40 websockets>=12.0 asyncio-throttle>=1.0.2
```

### 2. Start the MAVLink Bridge Server

**USB Connection (most common):**
```bash
python mavlink_server.py --port /dev/ttyUSB0 --baud 57600
```

**Serial UART (Raspberry Pi):**
```bash
python mavlink_server.py --port /dev/ttyAMA0 --baud 921600
```

**UDP Connection (SITL or WiFi):**
```bash
python mavlink_server.py --port udp:127.0.0.1:14550
```

**Common Baud Rates:**
- 57600: Default for USB telemetry
- 115200: High-speed serial
- 921600: Companion computer links

### 3. Start the Web Application

```bash
npm install
npm run dev
```

The app will be available at `http://localhost:5173`

---

## Connecting to Your Drone

### Step 1: Prepare the Drone
1. Place drone on a flat surface
2. Connect battery
3. Wait for GPS lock (outdoor) or calibration (indoor)
4. Ensure propellers are attached (or removed for testing)

### Step 2: Start the Bridge Server
```bash
cd server
python mavlink_server.py --port /dev/ttyUSB0
```

You should see:
```
🚁 MAVLink Bridge Server Starting...
📡 MAVLink: Connecting to /dev/ttyUSB0...
✅ MAVLink: Connected! Waiting for heartbeat...
💓 Heartbeat received from MAV 1 (ArduPilot)
🌐 WebSocket: Listening on ws://localhost:8765
```

### Step 3: Connect from the Web UI
1. Open the app in your browser
2. Click **"🚁 Real Drone"** in the Drone Connection panel
3. Enter the WebSocket URL (default: `ws://localhost:8765`)
4. Click **"Connect"**

### Step 4: Verify Connection
- Green indicator shows "Connected"
- Live telemetry displays GPS, altitude, battery
- Flight mode shows current autopilot mode

---

## Using the Controls

### Basic Flight Controls

| Button | Function |
|--------|----------|
| 🔓 Arm | Arm motors (safety check required) |
| 🔒 Disarm | Disarm motors |
| 🚀 Takeoff | Take off to 10m altitude |
| 🛬 Land | Land at current position |
| 🏠 RTL | Return to launch point |
| 🚨 Emergency Stop | Immediately land (emergency only) |

### Manual Control (Arrow Keys)
When in manual mode, use the directional buttons to control:
- **▲** Forward
- **▼** Backward
- **◄** Left
- **►** Right
- **●** Return to Base

### Real-Time Telemetry
The UI displays:
- GPS coordinates (lat/lon)
- Altitude (relative and absolute)
- Heading (degrees)
- Battery percentage and voltage
- GPS satellite count
- Flight mode

---

## Autonomous Navigation

### Delivery Mission

The autonomous navigation system supports full delivery missions:

1. **Set Home Position**: Automatically recorded on arm
2. **Set Pickup Location**: Click on map or enter coordinates
3. **Set Delivery Location**: Click on map or enter coordinates
4. **Start Mission**: Click "START AUTO SIMULATION"

The drone will:
1. Take off to cruise altitude
2. Navigate to pickup location
3. Descend and activate gripper
4. Ascend and fly to delivery
5. Descend and release payload
6. Return to home

### Waypoint Missions

Create custom waypoint missions:

```javascript
// In code
const waypoints = [
  { lat: 37.7749, lon: -122.4194, alt: 20 },
  { lat: 37.7750, lon: -122.4195, alt: 25 },
  { lat: 37.7751, lon: -122.4196, alt: 20 }
];
startSurveyMission(waypoints);
```

### Geofencing

Set geofence boundaries to keep the drone within safe areas:

```javascript
// Circular geofence (center + radius)
setGeofence({
  type: 'circle',
  center: { lat: 37.7749, lon: -122.4194 },
  radius: 100 // meters
});

// Polygon geofence
setGeofence({
  type: 'polygon',
  points: [
    { lat: 37.7749, lon: -122.4194 },
    { lat: 37.7759, lon: -122.4194 },
    { lat: 37.7759, lon: -122.4184 },
    { lat: 37.7749, lon: -122.4184 }
  ]
});
```

---

## Safety Guidelines

### ⚠️ CRITICAL SAFETY RULES

1. **Always test in simulation first** before connecting to real hardware
2. **Remove propellers** when testing indoors or for first connection
3. **Have a spotter** who can operate the safety switch
4. **Know your emergency procedures** before every flight
5. **Check weather conditions** - no flying in rain or high winds
6. **Maintain line of sight** at all times
7. **Respect no-fly zones** and local regulations

### Pre-Flight Checklist

- [ ] Battery charged (>50% for testing, >80% for missions)
- [ ] GPS has fix (outdoor) - minimum 6 satellites
- [ ] Compass calibrated
- [ ] Accelerometer calibrated
- [ ] Motors spin freely
- [ ] Propellers secure
- [ ] Safety switch accessible
- [ ] Return-to-Launch altitude set
- [ ] Geofence configured (if available)

### Emergency Procedures

1. **Loss of Control**: Press 🚨 Emergency Stop
2. **Communication Loss**: Drone will RTL automatically
3. **Low Battery**: Drone will auto-land
4. **Flyaway**: Use safety switch to disarm

---

## Troubleshooting

### Connection Issues

**"No heartbeat received"**
- Check USB cable connection
- Verify correct serial port (`ls /dev/tty*`)
- Ensure flight controller is powered
- Try different baud rate

**"WebSocket connection failed"**
- Verify Python server is running
- Check firewall allows port 8765
- Try `ws://127.0.0.1:8765` instead of `localhost`

**"Permission denied on serial port"**
```bash
sudo chmod 666 /dev/ttyUSB0
# Or add user to dialout group:
sudo usermod -a -G dialout $USER
```

### Flight Issues

**"Pre-arm: GPS not healthy"**
- Wait for GPS lock (blinking -> solid LED)
- Move to area with clear sky view
- Check GPS antenna connection

**"Pre-arm: Compass not calibrated"**
- Run compass calibration in QGroundControl
- Move away from metal objects

**Motors won't arm**
- Check battery voltage (>21V for 6S)
- Disable safety switch or press it
- Verify RC failsafe not triggered

### Performance Issues

**High latency**
- Reduce telemetry rate in Python server
- Use wired connection instead of WiFi
- Close other applications using serial port

**Jerky movement**
- Adjust PID gains in flight controller
- Reduce control rate in application
- Check for interference

---

## Architecture Details

### DroneConnectionService.js
Handles all drone communication:
- WebSocket connection management
- MAVLink message parsing
- Command queuing with acknowledgments
- Telemetry distribution to UI

### AutonomousNavigation.js
Provides navigation algorithms:
- A* pathfinding for obstacle avoidance
- Waypoint mission execution
- Geofence boundary checking
- GPS coordinate calculations

### mavlink_server.py
Python bridge server:
- Connects to drone via pymavlink
- Broadcasts telemetry over WebSocket
- Relays commands from web app
- Handles reconnection logic

---

## Tested Configurations

| Drone | Flight Controller | Connection | Status |
|-------|------------------|------------|--------|
| Generic Quad | Pixhawk 4 | USB | ✅ Working |
| DJI F450 | APM 2.8 | Serial | ✅ Working |
| SITL | ArduCopter | UDP | ✅ Working |
| PX4 SITL | PX4 | UDP | ✅ Working |

---

## Support

For issues or questions:
1. Check the troubleshooting section above
2. Review the console logs in browser DevTools
3. Check Python server output for MAVLink errors
4. Test with SITL simulator first

### Running SITL for Testing

**ArduPilot SITL:**
```bash
sim_vehicle.py -v ArduCopter --console --map
```

**PX4 SITL:**
```bash
make px4_sitl gazebo
```

Then connect the bridge server:
```bash
python mavlink_server.py --port udp:127.0.0.1:14550
```

---

## License

MIT License - See LICENSE file for details.
